"use client";

import { Logo } from "@/components/common/logo";
import { Button } from "@/components/ui/button";
import { digestOf, openIssue } from "@/lib/report-issue";

/** A page crashed while rendering. Offer a retry and a prefilled bug report. */
export default function ErrorPage({
  error,
  retry,
}: {
  // Whatever was thrown, which isn't always an Error.
  error: unknown;
  retry: () => void;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-8 bg-dots px-4 text-center">
      <Logo />
      <div className="surface-card px-10 py-10">
        <h1 className="t-28 font-medium">Something went wrong</h1>
        <p className="mt-3 max-w-[44ch] text-muted-foreground">
          This page hit an error. Try again, and if it keeps happening, tell us on GitHub.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button onClick={retry}>Try again</Button>
          <Button variant="outline" onClick={() => openIssue(digestOf(error))}>
            Report on GitHub
          </Button>
        </div>
      </div>
    </div>
  );
}
