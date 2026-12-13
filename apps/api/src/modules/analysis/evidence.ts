import type { EvidenceItem, VerifiedEvidence } from "@hotfix/shared";
import { MAX_EVIDENCE } from "@hotfix/shared";
import type { RepoContext } from "./context";

/**
 * The model cites evidence for its diagnosis; this checks every citation against the real
 * source (file contents, commits, events) in code. The model's word is never taken for it.
 */

/** The parts of an event that evidence may quote. */
export interface EvidenceEvent {
  id: string;
  message: string;
  stack: string | null;
}

/** How far (in lines) outside the cited range a quote may sit, to absorb off-by-one citations. */
const SLACK_LINES = 2;
const MIN_EXCERPT_CHARS = 4;

const LINE_PREFIX = /^\s*\d+\| ?/;

/** Collapse whitespace and drop copied "  42| " prefixes so formatting differences don't matter. */
export function normalizeText(text: string): string {
  return text
    .split("\n")
    .map((l) => l.replace(LINE_PREFIX, ""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/** True when every "…"-separated piece of the excerpt appears in the haystack. */
function quoted(excerpt: string, haystack: string): boolean {
  const hay = normalizeText(haystack);
  const pieces = excerpt
    .split(/\.\.\.|…/)
    .map(normalizeText)
    .filter((p) => p.length > 0);
  if (pieces.length === 0) return false;
  return pieces.every((p) => hay.includes(p));
}

/** "src/a.ts:9-11", "src/a.ts:9", "src/a.ts#L9-L11" → { path, start, end }. */
export function parseFileRef(ref: string): { path: string; start: number; end: number } | null {
  const m = /^(.+?)(?::|#L)(\d+)(?:\s*[-\u2013]\s*L?(\d+))?$/.exec(ref.trim());
  if (!m?.[1] || !m[2]) return null;
  const start = Number(m[2]);
  const end = m[3] ? Number(m[3]) : start;
  if (start < 1 || end < start) return null;
  return { path: m[1].replace(/^\.?\/+/, ""), start, end };
}

function checkFile(item: EvidenceItem, context: RepoContext | null): VerifiedEvidence {
  const ref = parseFileRef(item.ref);
  if (!ref) return { ...item, verified: false, reason: "The reference isn't a file:line range" };
  if (!context) return { ...item, verified: false, reason: "Hotfix had no access to the code" };
  const file = context.files.find((f) => f.path === ref.path);
  if (!file)
    return { ...item, verified: false, reason: `${ref.path} wasn't one of the files read` };
  const lines = file.content.split("\n");
  if (ref.start > lines.length)
    return {
      ...item,
      verified: false,
      reason: `${ref.path} has ${lines.length} lines, not ${ref.start}`,
    };
  if (normalizeText(item.excerpt).length < MIN_EXCERPT_CHARS)
    return { ...item, verified: false, reason: "No quote from the file to check" };
  const from = Math.max(0, ref.start - 1 - SLACK_LINES);
  const to = Math.min(lines.length, ref.end + SLACK_LINES);
  if (quoted(item.excerpt, lines.slice(from, to).join("\n")))
    return {
      ...item,
      ref: `${ref.path}:${ref.start}-${ref.end}`,
      verified: true,
      reason: "Quote matches the file",
    };
  return quoted(item.excerpt, file.content)
    ? { ...item, verified: false, reason: "The quote is in the file, but not at those lines" }
    : { ...item, verified: false, reason: "The quote isn't in the file" };
}

function checkCommit(item: EvidenceItem, context: RepoContext | null): VerifiedEvidence {
  const sha = item.ref.trim().toLowerCase();
  if (!/^[0-9a-f]{7,40}$/.test(sha))
    return { ...item, verified: false, reason: "The reference isn't a commit SHA" };
  if (!context) return { ...item, verified: false, reason: "Hotfix had no access to the code" };
  const commit = context.recentCommits.find((c) => c.sha.toLowerCase().startsWith(sha));
  const diffs = context.suspectDiffs.filter((d) => d.sha.toLowerCase().startsWith(sha));
  if (!commit && diffs.length === 0)
    return { ...item, verified: false, reason: "No commit with that SHA was read" };
  const fullSha = commit?.sha ?? diffs[0]?.sha ?? sha;
  if (normalizeText(item.excerpt).length < MIN_EXCERPT_CHARS)
    return { ...item, ref: fullSha, verified: true, reason: "Commit exists" };
  const sources = [
    commit?.message ?? "",
    ...diffs.flatMap((d) => {
      const hunks = d.patch.split(/^(?:@@|--- |\+\+\+ |diff --git).*$/m);
      return [
        d.message,
        // A quote copied straight from the diff, markers and all, may span both sides.
        ...hunks,
        ...hunks.flatMap((hunk) =>
          ["+", "-"].flatMap((marker) => {
            const lines = hunk
              .split("\n")
              .filter((line) => line.startsWith(marker) || line.startsWith(" "));
            return [lines.join("\n"), lines.map((line) => line.slice(1)).join("\n")];
          }),
        ),
      ];
    }),
  ];
  return sources.some((s) => quoted(item.excerpt, s))
    ? { ...item, ref: fullSha, verified: true, reason: "Quote matches the commit" }
    : { ...item, ref: fullSha, verified: false, reason: "The quote isn't in that commit" };
}

function checkEvent(item: EvidenceItem, events: EvidenceEvent[]): VerifiedEvidence {
  const event = events.find((e) => e.id === item.ref.trim());
  if (!event)
    return { ...item, verified: false, reason: "No occurrence of this error has that id" };
  if (normalizeText(item.excerpt).length < MIN_EXCERPT_CHARS)
    return { ...item, verified: false, reason: "No quote from the event to check" };
  return quoted(item.excerpt, `${event.message}\n${event.stack ?? ""}`)
    ? { ...item, verified: true, reason: "Quote matches the event" }
    : { ...item, verified: false, reason: "The quote isn't in that event" };
}

export function verifyEvidence(
  evidence: EvidenceItem[] | undefined,
  context: RepoContext | null,
  events: EvidenceEvent[],
): VerifiedEvidence[] {
  return (evidence ?? []).slice(0, MAX_EVIDENCE).map((item) => {
    const clean = {
      claim: item.claim.slice(0, 400),
      kind: item.kind,
      ref: item.ref.slice(0, 300),
      excerpt: item.excerpt.slice(0, 1000),
    };
    switch (clean.kind) {
      case "file":
        return checkFile(clean, context);
      case "commit":
        return checkCommit(clean, context);
      default:
        return checkEvent(clean, events);
    }
  });
}

/** Confidence the diagnosis may claim when none of its evidence checked out. */
export const UNVERIFIED_CONFIDENCE_CAP = 0.5;

export function evidenceSummary(evidence: VerifiedEvidence[]): string | null {
  if (evidence.length === 0) return null;
  return `${evidence.filter((e) => e.verified).length}/${evidence.length} verified`;
}
