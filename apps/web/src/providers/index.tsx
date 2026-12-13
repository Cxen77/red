"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { Suspense, useState } from "react";
import { AnalyticsStart } from "@/components/analytics";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { createQueryClient } from "@/lib/query-client";

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider delayDuration={200}>
        {children}
        {/* usePathname inside needs a boundary, or dynamic pages fail to prerender. */}
        <Suspense fallback={null}>
          <AnalyticsStart />
        </Suspense>
        <Toaster position="bottom-right" theme="dark" />
      </TooltipProvider>
    </QueryClientProvider>
  );
}
