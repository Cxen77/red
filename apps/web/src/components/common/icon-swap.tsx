import { cn } from "@/lib/utils";

const layer =
  "transition-[opacity,scale,filter] duration-300 ease-[cubic-bezier(0.25,0.1,0,1)] motion-reduce:transition-none";

/**
 * Cross-fades between two icons that stand for one state each (copy, then copied). Both stay
 * mounted and stacked, so the swap runs the same way in both directions and can reverse midway.
 */
export function IconSwap({
  on,
  from,
  to,
  className,
}: {
  on: boolean;
  from: React.ReactNode;
  to: React.ReactNode;
  className?: string;
}) {
  return (
    <span aria-hidden className={cn("relative inline-grid place-items-center", className)}>
      <span
        className={cn(
          "col-start-1 row-start-1 flex",
          layer,
          on ? "scale-30 opacity-0 blur-[3px]" : "scale-100 opacity-100 blur-0",
        )}
      >
        {from}
      </span>
      <span
        className={cn(
          "col-start-1 row-start-1 flex",
          layer,
          on ? "scale-100 opacity-100 blur-0" : "scale-30 opacity-0 blur-[3px]",
        )}
      >
        {to}
      </span>
    </span>
  );
}
