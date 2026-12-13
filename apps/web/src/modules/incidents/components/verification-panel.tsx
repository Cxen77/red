"use client";

import type { FixDTO, ReproductionRun } from "@hotfix/shared";
import { CaretRightIcon } from "@phosphor-icons/react";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

function runResult(run: ReproductionRun | null, expect: "fail" | "pass") {
  if (!run) return { text: "not run", tone: "faint" as const };
  if (run.status === "error") return { text: "didn't finish", tone: "amber" as const };
  const n = run.runs.length;
  const failed = run.runs.filter((r) => r.exitCode !== 0).length;
  const matched = run.runs.filter((r) => r.matched).length;
  if (expect === "fail")
    return matched === n
      ? { text: `${failed}/${n} failed · production error`, tone: "plain" as const }
      : {
          text: failed ? `${failed}/${n} failed · different error` : `${n - failed}/${n} passed`,
          tone: "plain" as const,
          flag: true,
        };
  return failed === 0
    ? { text: `${n}/${n} passed`, tone: "plain" as const }
    : { text: `${n - failed}/${n} passed`, tone: "amber" as const };
}

function ciResult(fix: FixDTO) {
  const names = fix.ciChecks.map((c) => c.name).join(", ");
  switch (fix.ciStatus) {
    case "passed":
      return { text: names ? `passed · ${names}` : "passed", tone: "plain" as const };
    case "failed":
      return { text: "failed", tone: "red" as const };
    case "pending":
      return { text: "running", tone: "faint" as const };
    case "none":
      return { text: "no checks ran", tone: "amber" as const };
    case "unknown":
      return { text: "unknown", tone: "amber" as const };
    default:
      return null;
  }
}

const TONE = {
  plain: "text-foreground/85",
  faint: "text-faint",
  amber: "text-warning",
  red: "text-destructive",
};

function Row({
  label,
  hint,
  result,
}: {
  label: string;
  hint?: string;
  result: { text: string; tone: keyof typeof TONE; flag?: boolean };
}) {
  return (
    <div className="flex items-baseline justify-between gap-4 px-4 py-2.5">
      <span className="t-13 min-w-0 text-muted-foreground">
        {label}
        {hint && <span className="ml-1.5 font-mono text-[11.5px] text-faint">{hint}</span>}
      </span>
      <span className={cn("shrink-0 text-right font-mono text-[12px]", TONE[result.tone])}>
        {result.text.split(" · ").map((part, i) =>
          i === 0 ? (
            <span
              key={part}
              className={result.tone === "plain" ? "font-medium text-foreground" : ""}
            >
              {part}
            </span>
          ) : (
            <span
              key={part}
              className={
                result.flag
                  ? "text-warning"
                  : result.tone === "plain"
                    ? "text-muted-foreground"
                    : ""
              }
            >
              {" · "}
              {part}
            </span>
          ),
        )}
      </span>
    </div>
  );
}

function Disclosure({ label, children }: { label: React.ReactNode; children: React.ReactNode }) {
  return (
    <details className="group border-t border-white/[0.06]">
      <summary className="t-12 flex cursor-pointer list-none items-center gap-1.5 px-4 py-2.5 text-muted-foreground transition-colors duration-150 hover:text-foreground">
        <CaretRightIcon
          aria-hidden
          className="size-3 transition-transform duration-150 group-open:rotate-90"
        />
        {label}
      </summary>
      <div className="px-4 pb-3">{children}</div>
    </details>
  );
}

const pre =
  "scrollbar-thin max-h-72 overflow-auto rounded-md bg-black/25 p-2.5 font-mono text-[11px] leading-relaxed whitespace-pre-wrap text-muted-foreground";

/** Proof that the patch fixes the incident: the regression test before and after, and CI. */
export function VerificationPanel({ fix }: { fix: FixDTO }) {
  const r = fix.reproduction;
  const ci = fix.prNumber ? ciResult(fix) : null;
  if (!r && !fix.testPath && !ci) return null;
  const verified = r?.status === "reproduced";

  return (
    <div
      id="verification"
      className="scroll-mt-20 overflow-hidden rounded-lg border border-white/[0.07] bg-white/[0.015]"
    >
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.06] px-4 py-2.5">
        <span className="t-12 font-medium text-foreground">Verification</span>
        <span className="t-12 inline-flex items-center gap-1.5 text-muted-foreground">
          {!r ? (
            <>
              <Spinner className="size-3" /> Reproducing in a sandbox
            </>
          ) : (
            <>
              <span className={cn("size-1.5 rounded-full", verified ? "bg-mint" : "bg-warning")} />
              {verified ? "Reproduced and fixed" : "Not verified"}
            </>
          )}
        </span>
      </div>
      <div className="divide-y divide-white/[0.04]">
        {r?.before && (
          <Row
            label="Before the fix"
            hint={r.revision ? r.revision.slice(0, 7) : undefined}
            result={runResult(r.before, "fail")}
          />
        )}
        {r?.before && <Row label="With the fix" result={runResult(r.after, "pass")} />}
        {ci && <Row label="CI" result={ci} />}
      </div>
      {fix.ciStatus &&
        (fix.ciStatus === "failed" || fix.ciStatus === "unknown") &&
        fix.ciSummary && (
          <div className="border-t border-white/[0.06] px-4 py-3">
            <pre className={pre}>{fix.ciSummary}</pre>
          </div>
        )}
      {r?.revisionSource === "default_branch" && (
        <p className="t-12 border-t border-white/[0.06] px-4 py-2.5 text-muted-foreground">
          The events carry no release SHA, so the test ran on the default branch head.
        </p>
      )}
      {fix.testPath && fix.testContent && (
        <Disclosure
          label={
            <>
              Regression test <span className="font-mono text-[11.5px]">{fix.testPath}</span>
            </>
          }
        >
          <pre className={pre}>{fix.testContent}</pre>
        </Disclosure>
      )}
      {(r?.before?.output || r?.after?.output) && (
        <Disclosure label="Test output">
          <div className="space-y-2">
            {r?.before?.output && (
              <>
                <p className="t-12 text-faint">Before the fix</p>
                <pre className={pre}>{r.before.output}</pre>
              </>
            )}
            {r?.after?.output && (
              <>
                <p className="t-12 text-faint">With the fix</p>
                <pre className={pre}>{r.after.output}</pre>
              </>
            )}
          </div>
        </Disclosure>
      )}
    </div>
  );
}
