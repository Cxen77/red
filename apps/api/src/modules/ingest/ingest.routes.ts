import { prisma } from "@hotfix/db";
import { formatShortId, genericIngestSchema, textIngestSchema } from "@hotfix/shared";
import {
  extractRequestMetrics,
  normalizeGeneric,
  normalizeSentry,
  normalizeText,
  normalizeVercel,
  samplesFromGeneric,
} from "@hotfix/shared/logs";
import { type Request, Router } from "express";
import { hmac, safeEqual } from "../../lib/crypto";
import { HttpError, notFound } from "../../lib/errors";
import { param } from "../../lib/http";
import { rateLimit } from "../../middleware/rate-limit";
import { assertSubscribed } from "../billing/billing.service";
import { recordReleases } from "../deploys/deploys.service";
import { buildAgentPrompt } from "../incidents/agent-prompt";
import { loadIncidentForContext } from "../incidents/incident-context";
import { recordSamples } from "../metrics/metrics.service";
import { ingestEvents } from "./ingest.service";

export const ingestRouter = Router({ mergeParams: true });

// Per key. Ingest keys are random UUIDs, so guessing them is hopeless, and the limiter's memory
// is capped however many made-up keys arrive.
ingestRouter.use(
  rateLimit({ limit: 1200, windowMs: 60_000, key: (req) => `ingest:${param(req, "key")}` }),
);

async function projectFor(req: Request) {
  const project = await prisma.project.findUnique({ where: { ingestKey: param(req, "key") } });
  if (!project) throw notFound("Ingest key");
  await assertSubscribed(project.workspaceId);
  return project;
}

function rawBody(req: Request): Buffer {
  if (req.rawBody) return req.rawBody;
  return Buffer.from(typeof req.body === "string" ? req.body : JSON.stringify(req.body ?? ""));
}

/** Lets `hotfix init` (CLI) and the dashboard verify an ingest URL. */
ingestRouter.get("/", async (req, res) => {
  const project = await projectFor(req);
  res.json({
    ok: true,
    project: {
      id: project.id,
      name: project.name,
      repo: `${project.repoOwner}/${project.repoName}`,
    },
  });
});

// ── Vercel log drain ───────────────────────────────────────────────────────
ingestRouter.all("/vercel", async (req, res) => {
  const project = await projectFor(req);
  if (project.vercelVerifyToken) res.setHeader("x-vercel-verify", project.vercelVerifyToken);
  if (req.method !== "POST") return void res.status(200).json({ ok: true });

  if (project.vercelSecret) {
    const signature = String(req.headers["x-vercel-signature"] ?? "");
    if (!signature || !safeEqual(signature, hmac(rawBody(req), project.vercelSecret, "sha1"))) {
      throw new HttpError(401, "invalid_signature", "x-vercel-signature does not match");
    }
  }
  // Every request counts toward error rates and latency, not only the errors.
  const samples = extractRequestMetrics(req.body);
  await recordSamples(project.id, samples);
  await recordReleases(project.id, samples);
  const result = await ingestEvents(project, normalizeVercel(req.body));
  res.json({ ...result, requests: samples.length });
});

// ── Sentry webhook (internal integration or legacy webhooks plugin) ───────
ingestRouter.post("/sentry", async (req, res) => {
  const project = await projectFor(req);
  if (project.sentrySecret) {
    const signature = String(req.headers["sentry-hook-signature"] ?? "");
    if (!signature || !safeEqual(signature, hmac(rawBody(req), project.sentrySecret))) {
      throw new HttpError(401, "invalid_signature", "sentry-hook-signature does not match");
    }
  }
  const resource = String(req.headers["sentry-hook-resource"] ?? "");
  if (resource === "installation" || resource === "metric_alert")
    return void res.json({ accepted: 0, ignored: 1, incidents: [] });
  const events = normalizeSentry(req.body);
  await recordReleases(project.id, events);
  res.json(await ingestEvents(project, events));
});

// ── Generic JSON events ────────────────────────────────────────────────────
ingestRouter.post("/events", async (req, res) => {
  const project = await projectFor(req);
  const body = genericIngestSchema.parse(req.body);
  const list = Array.isArray(body) ? body : "events" in body ? body.events : [body];
  // Events with a status or duration also count as requests (spikes and slowdowns).
  const samples = samplesFromGeneric(list);
  await recordSamples(project.id, samples);
  const normalized = list.map((e) => normalizeGeneric(e));
  await recordReleases(project.id, normalized);
  // Successful requests sent only for metrics aren't errors.
  const metricOnly = (e: (typeof list)[number]) =>
    e.status !== undefined &&
    e.status < 500 &&
    !e.stack &&
    e.level !== "error" &&
    e.level !== "fatal";
  const result = await ingestEvents(
    project,
    normalized.filter((_, i) => !metricOnly(list[i]!)),
  );
  res.json({ ...result, requests: samples.length });
});

// ── Raw text logs: CLI wrapper, `docker logs | hotfix pipe`, etc. ──────────
ingestRouter.post("/text", async (req, res) => {
  const project = await projectFor(req);
  const input = textIngestSchema.parse(
    typeof req.body === "string" ? { text: req.body } : req.body,
  );
  const events = normalizeText(input);
  await recordReleases(project.id, events);
  res.json(await ingestEvents(project, events));
});

// ── Agent hand-off for the CLI: `hotfix fix HF-012` ────────────────────────
/** The ingest key already lives in the project's CLI config; it scopes this to one project. */
ingestRouter.get("/incidents/:ref/prompt", async (req, res) => {
  const project = await projectFor(req);
  const ref = param(req, "ref");
  const short = /^HF-([0-9A-Z]+)$/i.exec(ref);
  const found =
    ref === "latest"
      ? await prisma.incident.findFirst({
          where: { projectId: project.id, status: "open" },
          orderBy: { lastSeenAt: "desc" },
          select: { id: true },
        })
      : await prisma.incident.findFirst({
          where: {
            projectId: project.id,
            ...(short ? { seq: Number.parseInt(short[1]!, 36) } : { id: ref }),
          },
          select: { id: true },
        });
  if (!found) throw notFound("Incident");
  const incident = await loadIncidentForContext(project.workspaceId, found.id);
  res.json({ shortId: formatShortId(incident.seq), prompt: buildAgentPrompt(incident) });
});
