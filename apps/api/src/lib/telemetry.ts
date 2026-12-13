import { existsSync } from "node:fs";
import { prisma } from "@hotfix/db";
import { env, isHosted } from "../config/env";
import { logger } from "./logger";
import { VERSION } from "./version";

/**
 * Anonymous usage stats from self-hosted installs, so the project knows how many installs run
 * and whether fixes get merged. Sent under a random install id, never anything that names a
 * person, company, repository or error: the version, the platform, and a few counts.
 *
 * Off with HOTFIX_TELEMETRY_DISABLED=1 or DO_NOT_TRACK=1. HOTFIX_TELEMETRY_DEBUG=1 logs what
 * would be sent instead of sending it. The hosted instance never sends these (it has its own
 * analytics, see analytics.ts), and neither do development or test runs.
 */
const KEY = "phc_xVfXpnsjcupxkKQku6JESj4fbD8BWbEzAoS69BniFZKF";
const URL = "https://eu.i.posthog.com/i/v0/e/";
export const TELEMETRY_DOCS = "https://usehotfix.com/docs/security#telemetry";
const DAY = 24 * 60 * 60_000;

function flag(name: string): boolean {
  const v = process.env[name]?.trim().toLowerCase();
  return !!v && v !== "0" && v !== "false" && v !== "no";
}

export function telemetryMode(): "off" | "debug" | "on" {
  if (isHosted() || env.NODE_ENV !== "production") return "off";
  if (flag("HOTFIX_TELEMETRY_DISABLED") || flag("DO_NOT_TRACK")) return "off";
  return flag("HOTFIX_TELEMETRY_DEBUG") ? "debug" : "on";
}

async function installId(): Promise<string> {
  // Several workers may start on a fresh database at once: create the row if no one has yet.
  await prisma.instance.createMany({ data: [{}], skipDuplicates: true });
  const row = await prisma.instance.findUniqueOrThrow({
    where: { id: "default" },
    select: { telemetryId: true },
  });
  return row.telemetryId;
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

type Props = Record<string, string | number | boolean>;

async function send(event: string, properties: Props): Promise<void> {
  const mode = telemetryMode();
  if (mode === "off") return;
  const body = {
    api_key: KEY,
    event,
    distinct_id: await installId(),
    properties: {
      ...properties,
      version: VERSION,
      // No person profiles and no location lookup: an install is just an id.
      $process_person_profile: false,
      $geoip_disable: true,
    },
  };
  if (mode === "debug") {
    logger.info("telemetry (debug, not sent)", { event: body.event, properties: body.properties });
    return;
  }
  const res = await fetch(URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

function platform(): Props {
  return {
    os: process.platform,
    arch: process.arch,
    runtime: `bun ${Bun.version}`,
    docker: existsSync("/.dockerenv"),
    sandbox: env.SANDBOX_RUNNER,
  };
}

/** Totals for the last 7 days. Counts only. */
export async function heartbeatProps(now = new Date()): Promise<Props> {
  const since = new Date(now.getTime() - 7 * DAY);
  const real = { NOT: { fingerprint: { startsWith: "sample:" } } };
  const [users, workspaces, projects, incidents, opened, merged, verified] = await Promise.all([
    prisma.user.count(),
    prisma.workspace.count(),
    prisma.project.count(),
    prisma.incident.count({ where: { createdAt: { gte: since }, ...real } }),
    prisma.fix.count({
      where: { prNumber: { not: null }, createdAt: { gte: since }, incident: real },
    }),
    prisma.fix.count({ where: { mergedAt: { gte: since }, incident: real } }),
    prisma.fix.count({
      where: { outcome: "verified", outcomeAt: { gte: since }, incident: real },
    }),
  ]);
  return {
    users,
    workspaces,
    projects,
    incidents_7d: incidents,
    fixes_opened_7d: opened,
    fixes_merged_7d: merged,
    fixes_verified_7d: verified,
  };
}

/** On worker start: says stats are on and how to turn them off, then sends instance_started. */
export function telemetryStarted(): void {
  const mode = telemetryMode();
  if (mode === "off") return;
  logger.info(
    mode === "debug"
      ? `Anonymous usage stats in debug mode: logged here, not sent. Details: ${TELEMETRY_DOCS}`
      : `Anonymous usage stats are on: version, platform and counts, nothing that names you or your code. Turn off with HOTFIX_TELEMETRY_DISABLED=1. Details: ${TELEMETRY_DOCS}`,
  );
  send("instance_started", platform()).catch((err) =>
    logger.debug("telemetry not sent", { err: errorText(err) }),
  );
}

/**
 * At most once a day per install, however many workers run: the first to claim the day sends
 * instance_heartbeat. Called hourly by the worker.
 */
export async function telemetryHeartbeat(now = new Date()): Promise<void> {
  if (telemetryMode() === "off") return;
  await installId();
  const { count } = await prisma.instance.updateMany({
    where: {
      id: "default",
      OR: [{ lastHeartbeatAt: null }, { lastHeartbeatAt: { lt: new Date(now.getTime() - DAY) } }],
    },
    data: { lastHeartbeatAt: now },
  });
  if (!count) return;
  await send("instance_heartbeat", { ...platform(), ...(await heartbeatProps(now)) });
}
