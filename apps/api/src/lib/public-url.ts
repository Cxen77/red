import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { badRequest, permanent } from "./errors";

/**
 * On the hosted instance, URLs that workspaces type in (a model's base URL, a generic webhook)
 * must point at the public internet. Otherwise anyone could make our servers call internal
 * addresses: the cloud metadata service, the database, other services on the private network.
 *
 * The check resolves the name and rejects it if any address is private. A name can still change
 * what it resolves to between the check and the request (DNS rebinding); refusing redirects and
 * checking right before each request keeps that window small.
 */
export class BlockedUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BlockedUrlError";
  }
}

function v4Private(ip: string): boolean {
  const [a = 0, b = 0, c = 0] = ip.split(".").map(Number);
  return (
    a === 0 || // "this network"
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
    (a === 169 && b === 254) || // link-local, cloud metadata
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && c === 0) || // IETF protocol assignments
    (a === 192 && b === 0 && c === 2) || // documentation
    (a === 192 && b === 88 && c === 99) || // 6to4 relay anycast
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    (a === 198 && b === 51 && c === 100) ||
    (a === 203 && b === 0 && c === 113) ||
    a >= 224 // multicast, reserved, broadcast
  );
}

/** Expands an IPv6 address to 8 numeric groups. */
function v6Groups(ip: string): number[] | null {
  let s = ip.toLowerCase().split("%")[0]!;
  // A trailing dotted IPv4 part (::ffff:1.2.3.4) becomes two groups.
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (dotted) {
    const [a = 0, b = 0, c = 0, d = 0] = dotted[1]!.split(".").map(Number);
    s = `${s.slice(0, -dotted[1]!.length)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = s.split("::");
  const h = head ? head.split(":") : [];
  const t = tail ? tail.split(":") : [];
  const fill = s.includes("::") ? 8 - h.length - t.length : 0;
  const groups = [...h, ...Array(fill).fill("0"), ...t].map((g) => Number.parseInt(g, 16));
  return groups.length === 8 && groups.every((g) => g >= 0 && g <= 0xffff) ? groups : null;
}

function embeddedV4(g: number[], from: number): string {
  return [g[from]! >> 8, g[from]! & 0xff, g[from + 1]! >> 8, g[from + 1]! & 0xff].join(".");
}

/**
 * True unless `ip` is a globally routable unicast address. IPv6 is allowed only inside 2000::/3
 * (global unicast), minus its special-purpose blocks; forms that carry an IPv4 address are
 * judged by that address.
 */
export function isPrivateAddress(ip: string): boolean {
  const family = isIP(ip.split("%")[0]!);
  if (family === 4) return v4Private(ip);
  if (family !== 6) return true;
  const g = v6Groups(ip);
  if (!g) return true;
  const zeros = (n: number) => g.slice(0, n).every((x) => x === 0);
  if (zeros(5) && g[5] === 0xffff) return v4Private(embeddedV4(g, 6)); // ::ffff:a.b.c.d
  if (zeros(4) && g[4] === 0xffff && g[5] === 0) return v4Private(embeddedV4(g, 6)); // ::ffff:0:a.b.c.d
  if (zeros(6) && (g[6]! | g[7]!) > 1) return v4Private(embeddedV4(g, 6)); // ::a.b.c.d
  if (g[0] === 0x64 && g[1] === 0xff9b && g.slice(2, 6).every((x) => x === 0))
    return v4Private(embeddedV4(g, 6)); // NAT64 well-known prefix
  if ((g[0]! & 0xe000) !== 0x2000) return true; // outside global unicast: ::1, fc00::/7, fe80::/10, ff00::/8...
  if (g[0] === 0x2002) return v4Private(embeddedV4(g, 1)); // 6to4
  if (g[0] === 0x2001 && g[1]! < 0x200) return true; // IETF protocol assignments, Teredo, ORCHID
  if (g[0] === 0x2001 && g[1] === 0xdb8) return true; // documentation
  if (g[0] === 0x3fff && g[1]! < 0x1000) return true; // documentation
  return false;
}

type Resolve = (host: string) => Promise<string[]>;
const resolveAll: Resolve = async (host) =>
  (await lookup(host, { all: true, verbatim: true })).map((a) => a.address);

/** Throws a permanent BlockedUrlError unless `raw` is https on a public address. */
export async function assertPublicUrl(raw: string, resolve: Resolve = resolveAll): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw permanent(new BlockedUrlError("Enter a valid URL"));
  }
  if (url.protocol !== "https:") throw permanent(new BlockedUrlError("The URL must use https"));
  if (url.username || url.password)
    throw permanent(new BlockedUrlError("Put credentials in the key field, not the URL"));
  // "localhost." is localhost: drop trailing dots before judging the name.
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "");
  let addresses: string[];
  if (isIP(host)) addresses = [host];
  else {
    if (/(^|\.)(localhost|internal|local)$/i.test(host))
      throw permanent(new BlockedUrlError("The URL must point at a public address"));
    try {
      addresses = await resolve(host);
    } catch {
      throw permanent(new BlockedUrlError(`Could not resolve ${host}`));
    }
  }
  if (!addresses.length || addresses.some(isPrivateAddress))
    throw permanent(new BlockedUrlError("The URL must point at a public address"));
  return url;
}

/**
 * fetch for user-supplied URLs on the hosted instance: checks each request's address and refuses
 * redirects. The caller's signal and other options are kept. `onBlock` sees each refusal, so a
 * caller whose library wraps fetch errors (the model SDKs) can still tell it was blocked.
 */
export function publicOnlyFetch(
  resolve: Resolve = resolveAll,
  onBlock?: (err: BlockedUrlError) => void,
): typeof fetch {
  const wrapped = async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    try {
      await assertPublicUrl(url, resolve);
      return await fetch(input, { ...init, redirect: "error" });
    } catch (err) {
      const blocked =
        err instanceof BlockedUrlError
          ? err
          : /redirect/i.test(`${(err as Error).name} ${(err as Error).message}`)
            ? permanent(new BlockedUrlError("The server answered with a redirect"))
            : null;
      if (!blocked) throw err;
      onBlock?.(blocked);
      throw blocked;
    }
  };
  return wrapped as typeof fetch;
}

/** For settings forms: the same check, as a 400 the user can read. */
export async function checkPublicUrl(raw: string, resolve: Resolve = resolveAll): Promise<void> {
  try {
    await assertPublicUrl(raw, resolve);
  } catch (err) {
    if (err instanceof BlockedUrlError) throw badRequest(err.message);
    throw err;
  }
}
