/**
 * Outbound HTTP to third parties (chat apps, webhooks). Every call gets a timeout so a slow
 * endpoint can't hold a worker slot, and redirects are refused so an allowed URL can't bounce
 * the request somewhere else.
 */
import { BlockedUrlError } from "./public-url";

export const OUTBOUND_TIMEOUT_MS = 10_000;

export class OutboundError extends Error {}

export async function postJson(
  url: string,
  body: unknown,
  opts: {
    headers?: Record<string, string>;
    timeoutMs?: number;
    label: string;
    /** publicOnlyFetch() for user-supplied URLs on the hosted instance. */
    fetchImpl?: typeof fetch;
  },
): Promise<void> {
  let res: Response;
  try {
    res = await (opts.fetchImpl ?? fetch)(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...opts.headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
      redirect: "error",
      signal: AbortSignal.timeout(opts.timeoutMs ?? OUTBOUND_TIMEOUT_MS),
    });
  } catch (err) {
    if (err instanceof BlockedUrlError) throw err;
    const name = (err as Error).name;
    if (name === "TimeoutError" || name === "AbortError")
      throw new OutboundError(`${opts.label} did not answer in time`);
    // Network errors and refused redirects. Their messages can carry internal addresses.
    throw new OutboundError(`${opts.label} could not be reached`);
  }
  // Only the status matters. The body is the remote server's: never read, never shown (errors are
  // in the dashboard), and dropped so a large one doesn't hold the connection open.
  await res.body?.cancel().catch(() => {});
  if (!res.ok) throw new OutboundError(`${opts.label} responded ${res.status}`);
}
