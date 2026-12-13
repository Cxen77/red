"use client";

import { FileCodeIcon } from "@phosphor-icons/react";
import { useMemo } from "react";
import { cn } from "@/lib/utils";

interface DiffFile {
  path: string;
  isNew: boolean;
  lines: { kind: "add" | "del" | "ctx" | "hunk"; text: string; oldNo?: number; newNo?: number }[];
  additions: number;
  deletions: number;
}

export function parseUnifiedDiff(diff: string): DiffFile[] {
  const files: DiffFile[] = [];
  let current: DiffFile | null = null;
  let oldNo = 0;
  let newNo = 0;
  for (const raw of diff.split("\n")) {
    if (raw.startsWith("Index: ") || raw.startsWith("diff --git") || raw.startsWith("==="))
      continue;
    if (raw.startsWith("--- ")) {
      current = {
        path: "",
        isNew: raw.includes("/dev/null"),
        lines: [],
        additions: 0,
        deletions: 0,
      };
      files.push(current);
      continue;
    }
    if (raw.startsWith("+++ ") && current) {
      current.path = raw.slice(4).replace(/^b\//, "").split("\t")[0]!;
      continue;
    }
    if (!current) continue;
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(raw);
    if (hunk) {
      oldNo = Number(hunk[1]);
      newNo = Number(hunk[2]);
      current.lines.push({ kind: "hunk", text: raw });
      continue;
    }
    if (raw.startsWith("+")) {
      current.lines.push({ kind: "add", text: raw.slice(1), newNo: newNo++ });
      current.additions++;
    } else if (raw.startsWith("-")) {
      current.lines.push({ kind: "del", text: raw.slice(1), oldNo: oldNo++ });
      current.deletions++;
    } else if (raw.startsWith(" ")) {
      current.lines.push({ kind: "ctx", text: raw.slice(1), oldNo: oldNo++, newNo: newNo++ });
    } else if (raw.startsWith("\\")) {
      // "\ No newline at end of file"
    }
  }
  return files.filter((f) => f.path);
}

export function DiffViewer({
  diff,
  wrap = false,
  className,
}: {
  diff: string;
  wrap?: boolean;
  className?: string;
}) {
  const files = useMemo(() => parseUnifiedDiff(diff), [diff]);
  if (files.length === 0) return <p className="text-sm text-muted-foreground">No changes.</p>;
  return (
    <div className={cn("space-y-3", className)}>
      {files.map((file) => (
        <div
          key={file.path}
          className="rounded-lg bg-surface shadow-[0_0_0_1px_rgb(255_255_255/0.05)]"
        >
          <div className="flex h-9 items-center justify-between gap-2 border-b border-border px-3">
            <div className="flex min-w-0 items-center gap-2 font-mono text-xs">
              <FileCodeIcon className="size-4 shrink-0 text-faint" />
              <span className="truncate">{file.path}</span>
              {file.isNew && <span className="text-mint">new</span>}
            </div>
            <div className="flex gap-1.5 font-mono text-[11px]">
              <span className="border border-mint/40 px-1.5 text-mint">+{file.additions}</span>
              <span className="border border-destructive/40 px-1.5 text-destructive">
                −{file.deletions}
              </span>
            </div>
          </div>
          <div className="scrollbar-thin overflow-x-auto">
            <table className="w-full border-collapse font-mono text-[12.5px] leading-[1.6]">
              <tbody>
                {file.lines.map((line, i) =>
                  line.kind === "hunk" ? (
                    <tr key={i} className="bg-info/5 text-info/80">
                      <td colSpan={3} className="px-3 py-0.5 text-[11px]">
                        {line.text}
                      </td>
                    </tr>
                  ) : (
                    <tr
                      key={i}
                      className={cn(
                        line.kind === "add" && "bg-mint/[0.08]",
                        line.kind === "del" && "bg-destructive/[0.08]",
                      )}
                    >
                      <td className="w-10 select-none px-2 text-right text-faint/70">
                        {line.oldNo ?? ""}
                      </td>
                      <td className="w-10 select-none px-2 text-right text-faint/70">
                        {line.newNo ?? ""}
                      </td>
                      <td
                        className={cn(
                          "px-3",
                          wrap ? "whitespace-pre-wrap break-all" : "whitespace-pre",
                          line.kind === "add" && "text-mint",
                          line.kind === "del" && "text-destructive",
                        )}
                      >
                        <span className="mr-2 select-none opacity-60">
                          {line.kind === "add" ? "+" : line.kind === "del" ? "-" : " "}
                        </span>
                        {line.text}
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        </div>
      ))}
    </div>
  );
}
