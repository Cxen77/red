"use client";

import { digestOf, openIssue } from "@/lib/report-issue";

/** The root layout itself crashed, so nothing styled is available: keep it plain. */
export default function GlobalError({
  error,
  retry,
}: {
  // Whatever was thrown, which isn't always an Error.
  error: unknown;
  retry: () => void;
}) {
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "grid",
          placeItems: "center",
          background: "#0b0d0c",
          color: "#e8ece9",
          fontFamily: "system-ui, sans-serif",
          textAlign: "center",
          padding: 16,
        }}
      >
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 500 }}>Something went wrong</h1>
          <p style={{ color: "#9aa39d" }}>IncidentLens hit an error. Try again, or tell us on GitHub.</p>
          <p style={{ display: "flex", gap: 16, justifyContent: "center" }}>
            <button
              type="button"
              onClick={retry}
              style={{
                color: "inherit",
                background: "none",
                border: "1px solid #3a403c",
                borderRadius: 8,
                padding: "8px 14px",
                cursor: "pointer",
              }}
            >
              Try again
            </button>
            <button
              type="button"
              onClick={() => openIssue(digestOf(error))}
              style={{ color: "#f97316", background: "none", border: 0, cursor: "pointer" }}
            >
              Report on GitHub
            </button>
          </p>
        </div>
      </body>
    </html>
  );
}
