"use client";

import { CaretUpDownIcon, CheckIcon, PlusIcon } from "@phosphor-icons/react";
import { Command as CommandPrimitive } from "cmdk";
import { useState } from "react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface ModelOption {
  id: string;
  /** A few words on when to pick it. */
  hint?: string;
  name?: string;
  free?: boolean;
}

/**
 * Pick a suggested model or type any model id. Native <datalist> renders as an unstyled
 * OS widget, so this is a small searchable list that still accepts free text.
 */
export function ModelCombobox({
  id,
  value,
  onChange,
  options,
  catalog,
  saved,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: ModelOption[];
  catalog?: ModelOption[];
  saved?: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const typed = query.trim();
  const byId = new Map(catalog?.map((option) => [option.id, option]));
  const suggested = new Map(
    options.map((option) => [option.id, { ...byId.get(option.id), ...option }]),
  );
  for (const id of [value, saved]) {
    if (id && !suggested.has(id) && !byId.has(id)) suggested.set(id, { id });
  }
  const groups = [
    { title: "Suggested", items: [...suggested.values()] },
    { title: "All models", items: (catalog ?? []).filter((option) => !suggested.has(option.id)) },
  ];
  const exact = suggested.has(typed) || byId.has(typed);
  const terms = typed.toLowerCase().split(/\s+/).filter(Boolean);

  function choose(next: string) {
    onChange(next);
    setOpen(false);
    setQuery("");
  }

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) setQuery("");
      }}
    >
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          role="combobox"
          aria-expanded={open}
          className="flex h-8 w-full items-center gap-2 rounded-lg border border-input bg-input/30 px-2.5 text-left font-mono text-[12.5px] text-foreground outline-none transition-colors duration-150 hover:bg-input/50 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/45 aria-expanded:border-ring/60"
        >
          <span className={cn("min-w-0 flex-1 truncate", !value && "text-faint")}>
            {value || "Choose a model"}
          </span>
          <CaretUpDownIcon className="size-3.5 shrink-0 text-faint" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-(--radix-popover-trigger-width) min-w-72 gap-0 overflow-hidden p-0"
      >
        <CommandPrimitive shouldFilter={false}>
          <div className="border-b border-border/70 px-2.5">
            <CommandPrimitive.Input
              value={query}
              onValueChange={setQuery}
              placeholder="Search or type a model id"
              className="h-9 w-full bg-transparent font-mono text-[12.5px] text-foreground outline-none placeholder:font-sans placeholder:text-faint"
            />
          </div>
          <CommandPrimitive.List className="max-h-80 overflow-y-auto p-1 scrollbar-thin">
            {groups.map(({ title, items }) => {
              const matches = items.filter((o) => {
                const text = `${o.id} ${o.name ?? ""}`.toLowerCase();
                return terms.every((term) => text.includes(term));
              });
              if (!matches.length) return null;
              return (
                <CommandPrimitive.Group
                  key={title}
                  heading={catalog ? title : undefined}
                  className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-faint"
                >
                  {matches.map((o) => (
                    <CommandPrimitive.Item
                      key={o.id}
                      value={o.id}
                      onSelect={() => choose(o.id)}
                      className="flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-muted-foreground data-selected:bg-highlight data-selected:text-foreground"
                    >
                      <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]">
                        {o.id}
                        {o.name && o.name !== o.id && (
                          <span className="block truncate font-sans text-xs text-faint">
                            {o.name}
                          </span>
                        )}
                      </span>
                      {o.free && (
                        <span className="rounded bg-mint/10 px-1 text-xs text-mint">Free</span>
                      )}
                      {saved === o.id && saved !== value && (
                        <span className="text-xs text-faint">Saved</span>
                      )}
                      {o.hint && (
                        <span className="shrink-0 text-[11.5px] text-faint">{o.hint}</span>
                      )}
                      <CheckIcon
                        weight="bold"
                        className={cn(
                          "size-3.5 shrink-0 text-foreground",
                          o.id === value ? "opacity-100" : "opacity-0",
                        )}
                      />
                    </CommandPrimitive.Item>
                  ))}
                </CommandPrimitive.Group>
              );
            })}
            {/* Last, so Enter picks a real model when one matches. */}
            {typed && !exact && (
              <CommandPrimitive.Item
                value={`__custom ${typed}`}
                onSelect={() => choose(typed)}
                className="flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-[12.5px] text-muted-foreground data-selected:bg-highlight data-selected:text-foreground"
              >
                <PlusIcon className="size-3.5 shrink-0" />
                Use <span className="truncate font-mono text-foreground">{typed}</span>
              </CommandPrimitive.Item>
            )}
            <CommandPrimitive.Empty className="px-2 py-3 text-[12.5px] text-faint">
              Type the exact model id your provider uses.
            </CommandPrimitive.Empty>
          </CommandPrimitive.List>
        </CommandPrimitive>
      </PopoverContent>
    </Popover>
  );
}
