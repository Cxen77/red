/** Browser-safe helpers shared by UI, CLI and notifications. */

export function maskSecret(value: string | null | undefined, visible = 4): string | null {
  if (!value) return null;
  if (value.length <= visible * 2) return "•".repeat(value.length);
  return `${value.slice(0, visible)}••••${value.slice(-visible)}`;
}

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1))}…`;
}

/** "HF-1A2B" style short id derived from a sequence number. */
export function formatShortId(seq: number): string {
  return `HF-${seq.toString(36).toUpperCase().padStart(3, "0")}`;
}

/** A slug cut to at most `max` characters at a word boundary, never mid-word. */
export function shortSlug(text: string, max: number): string {
  const slug = slugify(text);
  if (slug.length <= max) return slug;
  const cut = slug.slice(0, max + 1);
  const end = cut.lastIndexOf("-");
  return end > 0 ? cut.slice(0, end) : slug.slice(0, max);
}

export function slugify(text: string): string {
  return (
    text
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^\w\s-]/g, "")
      .trim()
      .replace(/[\s_-]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "project"
  );
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

// Built from code points so the source itself stays free of the characters it removes.
const EM_DASH = String.fromCodePoint(0x2014);
const EN_DASH = String.fromCodePoint(0x2013);
const D = `[${EN_DASH}${EM_DASH}]`;
const RANGE = new RegExp(`(\\d)\\s*${D}\\s*(\\d)`, "g");
const LINE_START = new RegExp(`^[ \\t]*${D}[ \\t]*`, "gm");
const LINE_END = new RegExp(`[ \\t]*${D}[ \\t]*$`, "gm");
const INNER = new RegExp(`[ \\t]*${D}+[ \\t]*`, "g");

/**
 * House style: no em or en dashes in anything Hotfix shows, including model output.
 * Number ranges ("3 to 5" written with a dash) become "3-5"; every other dash becomes a
 * comma, or nothing at the start or end of a line. Only for prose: never run this over code.
 */
export function plainDashes(text: string): string {
  if (!text.includes(EM_DASH) && !text.includes(EN_DASH)) return text;
  return (
    text
      .replace(RANGE, "$1-$2")
      .replace(LINE_START, "")
      .replace(LINE_END, "")
      .replace(INNER, ", ")
      // tidy what that can leave behind: ", ," / ", ." / "(, "
      .replace(/,\s*([,.;:!?)])/g, "$1")
      .replace(/\(\s*,\s*/g, "(")
  );
}
