"use client";

import {
  CaretDownIcon,
  FileIcon,
  FolderSimpleIcon,
  SidebarSimpleIcon,
} from "@phosphor-icons/react";
import { Fragment, useMemo, useState } from "react";
import { HighlightedLine, languageFor } from "@/lib/highlight";
import { cn } from "@/lib/utils";
import { parseUnifiedDiff } from "./diff-viewer";

export interface PanelLine {
  no: number | null;
  oldNo?: number | null;
  text: string;
  kind: "add" | "del" | "ctx" | "hunk";
}

export interface PanelFile {
  path: string;
  lines: PanelLine[];
  additions?: number;
  deletions?: number;
  isNew?: boolean;
}

/** Build panel files from a unified diff. */
export function filesFromDiff(diff: string): PanelFile[] {
  return parseUnifiedDiff(diff).map((f) => ({
    path: f.path,
    isNew: f.isNew,
    additions: f.additions,
    deletions: f.deletions,
    lines: f.lines.map((l) => ({
      no: l.newNo ?? null,
      oldNo: l.oldNo ?? null,
      text: l.text,
      kind: l.kind,
    })),
  }));
}

interface TreeNode {
  name: string;
  path: string;
  children: TreeNode[];
  file?: PanelFile;
}

function buildTree(files: PanelFile[]): TreeNode[] {
  const root: TreeNode = { name: "", path: "", children: [] };
  for (const file of files) {
    const parts = file.path.split("/");
    let node = root;
    parts.forEach((part, i) => {
      const path = parts.slice(0, i + 1).join("/");
      let child = node.children.find((c) => c.name === part);
      if (!child) {
        child = { name: part, path, children: [] };
        node.children.push(child);
      }
      if (i === parts.length - 1) child.file = file;
      node = child;
    });
  }
  // Collapse single-child folder chains: src/lib/auth.ts → "src/lib" › auth.ts
  const collapse = (n: TreeNode): TreeNode => {
    let cur = n;
    while (!cur.file && cur.children.length === 1 && !cur.children[0]!.file) {
      const only = cur.children[0]!;
      cur = { ...only, name: cur.name ? `${cur.name}/${only.name}` : only.name };
    }
    return { ...cur, children: cur.children.map(collapse) };
  };
  return root.children.map(collapse);
}

function Tree({
  nodes,
  active,
  onSelect,
  depth = 0,
}: {
  nodes: TreeNode[];
  active: string;
  onSelect: (path: string) => void;
  depth?: number;
}) {
  return (
    <>
      {nodes.map((n) =>
        n.file ? (
          <button
            key={n.path}
            type="button"
            onClick={() => onSelect(n.path)}
            className={cn(
              "flex w-full items-center gap-2 py-1.5 pr-2 text-left font-mono text-[12px] hover:bg-highlight focus-visible:bg-highlight",
              active === n.path
                ? "bg-mint/10 text-mint"
                : "text-muted-foreground hover:text-foreground focus-visible:text-foreground",
            )}
            style={{ paddingLeft: 12 + depth * 14 }}
          >
            <FileIcon
              className="size-3.5 shrink-0"
              weight={active === n.path ? "fill" : "regular"}
            />
            <span className="truncate">{n.name}</span>
            {(n.file.additions ?? 0) + (n.file.deletions ?? 0) > 0 && (
              <span className="ml-auto shrink-0 text-[10.5px]">
                <span className="text-mint">+{n.file.additions}</span>{" "}
                <span className="text-destructive">−{n.file.deletions}</span>
              </span>
            )}
          </button>
        ) : (
          <Fragment key={n.path}>
            <div
              className="flex items-center gap-1.5 py-1.5 font-mono text-[12px] text-faint"
              style={{ paddingLeft: 8 + depth * 14 }}
            >
              <CaretDownIcon className="size-3" />
              <FolderSimpleIcon className="size-3.5" />
              <span className="truncate">{n.name}/</span>
            </div>
            <Tree nodes={n.children} active={active} onSelect={onSelect} depth={depth + 1} />
          </Fragment>
        ),
      )}
    </>
  );
}

/**
 * IDE-style panel: file tree, breadcrumb and highlighted code with line numbers.
 * `mode` "code" shows the file after the fix (added lines marked);
 * "diff" shows removed and added lines.
 */
export function CodePanel({
  files,
  className,
  height = 360,
  defaultMode = "code",
  showModes = true,
  showTree = true,
  wrap = false,
  toolbar,
}: {
  files: PanelFile[];
  className?: string;
  height?: number;
  defaultMode?: "code" | "diff";
  showModes?: boolean;
  showTree?: boolean;
  wrap?: boolean;
  toolbar?: React.ReactNode;
}) {
  const [mode, setMode] = useState<"code" | "diff">(defaultMode);
  const [active, setActive] = useState(files[0]?.path ?? "");
  // A tree for a single file is just a wasted column: only offer it when there's a choice.
  const hasTree = showTree && files.length > 1;
  const [treeOpen, setTreeOpen] = useState(hasTree);
  const tree = useMemo(() => buildTree(files), [files]);
  const file = files.find((f) => f.path === active) ?? files[0];
  if (!file) return null;

  const lang = languageFor(file.path);
  const lines = file.lines.filter((l) => (mode === "code" ? l.kind !== "del" : true));
  const crumbs = file.path.split("/");
  const pathCrumbs = (
    <>
      {crumbs.map((c, i) => (
        <Fragment key={`${c}-${i}`}>
          {i > 0 && <span className="text-faint">/</span>}
          {i === crumbs.length - 1 ? (
            <span className="inline-flex items-center gap-1.5 text-foreground">
              <FileIcon className="size-3.5" weight="fill" /> {c}
            </span>
          ) : (
            <span className="text-faint">{c}</span>
          )}
        </Fragment>
      ))}
      {file.isNew && <span className="ml-2 text-[11px] text-mint">new file</span>}
    </>
  );
  // With no tree the path fits in the toolbar, so the panel has one header row, not two.
  const inlinePath = !treeOpen && (showModes || toolbar);

  return (
    <div
      className={cn(
        "flex flex-col overflow-hidden rounded-lg bg-card shadow-[0_0_0_1px_rgb(255_255_255/0.06)]",
        className,
      )}
    >
      {(showModes || toolbar) && (
        <div className="flex h-10 items-center gap-2 border-b border-white/[0.05] px-2.5">
          {hasTree && (
            <button
              type="button"
              onClick={() => setTreeOpen((v) => !v)}
              className={cn(
                "press flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-white/[0.06] hover:text-foreground",
                treeOpen && "bg-white/[0.06] text-foreground",
              )}
              aria-label="Toggle file tree"
            >
              <SidebarSimpleIcon className="size-3.5" />
            </button>
          )}
          {inlinePath && (
            <div className="flex min-w-0 items-center gap-1.5 truncate pl-1 font-mono text-[12px]">
              {pathCrumbs}
            </div>
          )}
          <div className="ml-auto flex items-center gap-1.5">
            {toolbar}
            {showModes && (
              <div className="flex rounded-lg bg-white/[0.04] p-0.5">
                {(["code", "diff"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={cn(
                      "h-6 rounded-md px-2.5 text-xs capitalize transition-colors duration-150",
                      mode === m
                        ? "bg-selected text-foreground shadow-[0_1px_2px_rgb(0_0_0/0.3)]"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {m}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
      <div className="flex min-h-0 flex-1">
        {hasTree && treeOpen && (
          <div
            className="w-56 shrink-0 overflow-y-auto border-r border-white/[0.05] py-2 scrollbar-thin"
            style={{ maxHeight: height }}
          >
            <div className="mb-1 px-3 text-[11px] text-faint">Files</div>
            <Tree nodes={tree} active={file.path} onSelect={setActive} />
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          {!inlinePath && (
            <div className="flex h-9 items-center gap-1.5 border-b border-white/[0.05] px-3 font-mono text-[12px]">
              {pathCrumbs}
            </div>
          )}
          <div className="overflow-auto scrollbar-thin" style={{ maxHeight: height }}>
            <table className="w-full border-collapse font-mono text-[12.5px] leading-[1.75]">
              <tbody>
                {lines.map((l, i) =>
                  l.kind === "hunk" ? (
                    <tr key={i}>
                      <td colSpan={3} className="bg-info/[0.05] px-3 text-[11px] text-info/70">
                        {mode === "code" ? "⋯" : l.text}
                      </td>
                    </tr>
                  ) : (
                    <tr
                      key={i}
                      className={cn(
                        l.kind === "add" && "bg-mint/[0.07]",
                        l.kind === "del" && "bg-destructive/[0.07]",
                      )}
                    >
                      <td
                        className={cn(
                          "w-1 p-0",
                          l.kind === "add" && "bg-mint",
                          l.kind === "del" && "bg-destructive",
                        )}
                      />
                      <td className="w-12 select-none pr-3 pl-2 text-right text-faint/70">
                        {(l.kind === "del" ? l.oldNo : l.no) ?? ""}
                      </td>
                      <td
                        className={cn(
                          "pr-4",
                          wrap ? "whitespace-pre-wrap break-all" : "whitespace-pre",
                        )}
                      >
                        {mode === "diff" && (
                          <span
                            className={cn(
                              "mr-2 select-none",
                              l.kind === "add"
                                ? "text-mint"
                                : l.kind === "del"
                                  ? "text-destructive"
                                  : "text-transparent",
                            )}
                          >
                            {l.kind === "add" ? "+" : l.kind === "del" ? "−" : " "}
                          </span>
                        )}
                        {/* Removed lines stay readable: highlighted, just quieter. No strikethrough. */}
                        <span className={cn(l.kind === "del" && "opacity-60")}>
                          <HighlightedLine text={l.text} lang={lang} />
                        </span>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
