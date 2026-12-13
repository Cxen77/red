"use client";

import { createContext, useContext } from "react";
import { cn } from "@/lib/utils";

/** Inside an onboarding step the step itself is the card: render only the content. */
export const SettingsCardBare = createContext(false);

export function SettingsCard({
  title,
  description,
  badge,
  ok,
  warn,
  children,
  actions,
}: {
  title: string;
  description: React.ReactNode;
  badge?: string;
  ok?: boolean;
  /** Needs attention (expired sign-in): amber, unlike an ordinary "not set up". */
  warn?: boolean;
  children: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const bare = useContext(SettingsCardBare);
  if (bare)
    return (
      <div className="[&_form>div:last-child]:mx-0 [&_form>div:last-child]:mb-0 [&_form>div:last-child]:border-0 [&_form>div:last-child]:px-0 [&_form>div:last-child]:pb-0">
        {children}
      </div>
    );
  return (
    <section className="overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.02]">
      <div className="flex flex-col gap-3 px-5 pt-5 pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="text-[16px] font-semibold tracking-[-0.01em] text-foreground">{title}</h2>
          <p className="t-13 mt-1 max-w-xl text-pretty text-muted-foreground">{description}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {badge && (
            <span className="inline-flex h-[22px] max-w-[280px] items-center gap-1.5 rounded-md bg-white/[0.05] px-1.5 text-[11.5px] font-medium text-muted-foreground shadow-[inset_0_0_0_1px_rgb(255_255_255/0.04)]">
              <span
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  ok ? "bg-mint" : warn ? "bg-warning" : "bg-faint",
                )}
              />
              <span className={cn("truncate", warn && "text-warning")}>{badge}</span>
            </span>
          )}
          {actions}
        </div>
      </div>
      <div className="border-t border-white/[0.06] p-5">{children}</div>
    </section>
  );
}
