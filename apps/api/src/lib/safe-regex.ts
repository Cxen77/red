import { RE2JS } from "re2js";

/**
 * Ignore patterns are regexes that users type and that run on every ingested error. JavaScript's
 * own engine backtracks, so a pattern like /(a+)+$/ could pin the API's CPU on one crafted
 * message. These patterns run on RE2 instead, which matches in time linear in the input and
 * doesn't support the features that need backtracking (backreferences, lookaround).
 */
export const MAX_IGNORE_INPUT = 2_000;
/** RE2 is linear but not free; with the input cap this bounds the regex work per event. */
export const MAX_REGEX_PATTERNS = 10;

export type IgnoreMatcher = (text: string) => boolean;

/** Why `source` can't be used as an ignore regex, or null if it can. */
export function unsupportedRegexReason(source: string): string | null {
  try {
    RE2JS.compile(source, RE2JS.CASE_INSENSITIVE);
    return null;
  } catch (err) {
    return (err as Error).message.replace(/^error parsing regexp: /, "");
  }
}

const compiled = new Map<string, IgnoreMatcher | null>();

/** A compiled, case-insensitive ignore regex, or null if RE2 can't compile it. */
export function ignoreRegex(source: string): IgnoreMatcher | null {
  let matcher = compiled.get(source);
  if (matcher === undefined) {
    try {
      const re = RE2JS.compile(source, RE2JS.CASE_INSENSITIVE);
      matcher = (text) => re.matcher(text.slice(0, MAX_IGNORE_INPUT)).find();
    } catch {
      matcher = null;
    }
    if (compiled.size >= 1_000) compiled.clear();
    compiled.set(source, matcher);
  }
  return matcher;
}
