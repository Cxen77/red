import type { IngestResultDTO } from "@hotfix/shared";
import type { DetectedError } from "@hotfix/shared/logs";
import { urlProblem } from "./config";

const ISSUES = "https://github.com/101xAnshu/hotfix/issues/new/choose";

/**
 * A failed response. A 402 means the workspace has no subscription (on the hosted service), so it
 * points at Billing; a 5xx is likely a Hotfix bug, so it points at the issue tracker.
 */
function responded(status: number, url: string): Error {
  if (status === 402)
    return new Error(
      `This project's workspace has no active subscription. Subscribe under Billing: ${url}/billing`,
    );
  return new Error(
    status >= 500
      ? `Hotfix responded ${status}. Looks like a Hotfix bug? Report it: ${ISSUES}`
      : `Hotfix responded ${status}`,
  );
}

export class HotfixClient {
  private readonly url: string;

  constructor(
    url: string,
    private readonly key: string,
  ) {
    this.url = url.replace(/\/+$/, "");
    const problem = urlProblem(this.url);
    if (problem) throw new Error(problem);
  }

  private endpoint(path = "") {
    return `${this.url}/api/v1/ingest/${encodeURIComponent(this.key)}${path}`;
  }

  async verify(): Promise<{ name: string; repo: string }> {
    const res = await fetch(this.endpoint(), { signal: AbortSignal.timeout(10_000) });
    if (res.status === 404)
      throw new Error("Unknown ingest key. Copy it from the project's Connect tab.");
    if (!res.ok) throw responded(res.status, this.url);
    const body = (await res.json()) as { project: { name: string; repo: string } };
    return body.project;
  }

  async report(
    error: DetectedError,
    meta: { environment: string; service?: string; command?: string; release?: string | null },
  ): Promise<IngestResultDTO> {
    // Local absolute paths → repo-relative, so frames map cleanly onto the repository.
    const cwd = `${process.cwd().replace(/\\/g, "/")}/`;
    const relative = (s: string) => s.split(`file://${cwd}`).join("").split(cwd).join("");
    const res = await fetch(this.endpoint("/events"), {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "hotfix-cli" },
      signal: AbortSignal.timeout(15_000),
      body: JSON.stringify({
        message: relative(error.message),
        source: "cli",
        errorType: error.errorType ?? undefined,
        stack: relative(error.stack),
        level: error.level,
        environment: meta.environment,
        release: meta.release ?? undefined,
        service: meta.service,
        context: { source: "cli", command: meta.command, cwd: process.cwd() },
      }),
    });
    if (!res.ok) throw responded(res.status, this.url);
    return (await res.json()) as IngestResultDTO;
  }

  /** The coding-agent brief for an incident (`HF-012`, an id, or "latest"). */
  async agentPrompt(ref: string): Promise<{ shortId: string; prompt: string }> {
    const res = await fetch(this.endpoint(`/incidents/${encodeURIComponent(ref)}/prompt`), {
      headers: { "user-agent": "hotfix-cli" },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 404) throw new Error(`No incident ${ref} in this project`);
    if (!res.ok) throw responded(res.status, this.url);
    return (await res.json()) as { shortId: string; prompt: string };
  }
}
