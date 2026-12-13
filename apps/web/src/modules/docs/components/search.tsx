"use client";

import { FileTextIcon, MagnifyingGlassIcon } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { cn } from "@/lib/utils";
import { type DocPage, GROUPS, href, PAGES } from "../nav";

/**
 * Every word of the query has to appear in the page: a match in the title ranks first, then in
 * its keywords, then in its description. No fuzzy letter-skipping, so "slack" finds the pages
 * about Slack and nothing else.
 */
function rank(value: string, search: string, keywords?: string[]) {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return 1;
  const [title = "", tags = "", description = ""] = [value, ...(keywords ?? [])].map((t) =>
    t.toLowerCase(),
  );
  let score = 0;
  for (const w of words) {
    if (title.startsWith(w)) score += 4;
    else if (title.includes(w)) score += 3;
    else if (tags.includes(w)) score += 2;
    else if (description.includes(w)) score += 1;
    else return 0;
  }
  return score / (words.length * 4);
}

/** "Search…" in the header, and ⌘K or Ctrl+K anywhere in the docs. */
export function Search({ className }: { className?: string }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  // Each time it opens, it opens empty.
  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);
  const item = (p: DocPage) => (
    <CommandItem
      key={p.slug}
      value={p.title}
      keywords={[p.keywords ?? "", p.description]}
      onSelect={() => {
        setOpen(false);
        router.push(href(p.slug));
      }}
      className="items-start gap-3 py-2.5"
    >
      <FileTextIcon className="mt-0.5" />
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[14px] text-foreground">{p.title}</span>
        <span className="line-clamp-1 text-[12.5px]">{p.description}</span>
      </span>
    </CommandItem>
  );
  const router = useRouter();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Search the docs"
        className={cn(
          "flex h-8 items-center gap-2 rounded-md border border-white/[0.14] bg-[#0a0a0a] pr-1.5 pl-3 text-[14px] text-[#a1a1a1] transition-colors duration-150 hover:bg-[#1a1a1a] hover:text-[#ededed] max-md:size-8 max-md:justify-center max-md:p-0",
          className,
        )}
      >
        <MagnifyingGlassIcon aria-hidden className="size-4 md:hidden" />
        <span className="w-[76px] text-left max-md:hidden">Search…</span>
        <kbd className="rounded-[4px] border border-white/[0.14] bg-[#1a1a1a] px-1 font-sans text-[12px] leading-[18px] text-[#a1a1a1] max-md:hidden">
          ⌘K
        </kbd>
      </button>
      <CommandDialog
        open={open}
        onOpenChange={setOpen}
        title="Search the docs"
        description="Find a page in the IncidentLens docs"
        // Opened now and then, not all day: it eases in (fade and a small scale from its top
        // edge, 200ms) and leaves faster (150ms). Reduced motion gets neither.
        instant={false}
        filter={rank}
        className="origin-top motion-reduce:data-closed:animate-none motion-reduce:data-open:animate-none"
      >
        <CommandInput placeholder="Search the docs…" value={query} onValueChange={setQuery} />
        {/* cmdk measures its results into --cmdk-list-height, so filtering resizes the list
            smoothly instead of jumping. */}
        <CommandList className="box-content h-(--cmdk-list-height) max-h-[360px] p-1.5 transition-[height] duration-150 ease-(--ease-out) motion-reduce:transition-none">
          <CommandEmpty>No pages match.</CommandEmpty>
          {/* Browsing, the pages sit in their sections. Searching, they're one list in rank
              order, since cmdk keeps sections in place and a weaker match could lead. */}
          {query.trim() ? (
            <CommandGroup>{PAGES.map(item)}</CommandGroup>
          ) : (
            GROUPS.map((g) => (
              <CommandGroup key={g.title} heading={g.title}>
                {g.pages.map(item)}
              </CommandGroup>
            ))
          )}
        </CommandList>
      </CommandDialog>
    </>
  );
}
