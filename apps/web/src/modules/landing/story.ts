/**
 * The one illustrative incident the whole page tells: every ID, SHA, time and count shown on
 * the landing page comes from here, so they can't drift apart.
 */
export const STORY = {
  id: "IL-002",
  title: "Checkout fails on an empty cart",
  error: "TypeError: Reduce of empty array with no initial value",
  route: "/api/checkout",
  file: "src/lib/cart.ts",
  testFile: "src/lib/cart.empty.test.ts",
  prodSha: "7c1e9a0",
  releaseSha: "e3f9a17",
  pr: 138,
  events: 58,
  requests: "1,204",
  watchMin: 60,
  rateBefore: "1.4%",
  rateAfter: "24%",
  checks: "typecheck, test, build",
  cause: "calcTotal() calls reduce() without an initial value, so an empty cart throws.",
  diff: {
    minus: "return items.reduce((sum, i) => sum + i.price * i.qty);",
    plus: "return items.reduce((sum, i) => sum + i.price * i.qty, 0);",
  },
} as const;

export const STEPS = [
  { key: "caught", label: "Caught", at: "03:12:08", line: `${STORY.events} errors from Vercel.` },
  {
    key: "grouped",
    label: "Grouped",
    at: "03:12:09",
    line: `One incident, not ${STORY.events} alerts.`,
  },
  { key: "diagnosed", label: "Diagnosed", at: "03:13:40", line: "reduce() has no initial value." },
  {
    key: "reproduced",
    label: "Reproduced",
    at: "03:16:02",
    line: `Fails 3/3 on ${STORY.prodSha}.`,
  },
  { key: "pr", label: "PR & CI", at: "03:24:51", line: `PR #${STORY.pr}, CI passed.` },
  { key: "merged", label: "Merged", at: "06:41:15", line: "From Telegram, 3h 16m later." },
  {
    key: "recovered",
    label: "Recovered",
    at: "07:48:10",
    line: `0 errors in ${STORY.watchMin} min on ${STORY.releaseSha}.`,
  },
] as const;

export type StepKey = (typeof STEPS)[number]["key"];
