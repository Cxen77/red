"use client";

import { ArrowRightIcon } from "@phosphor-icons/react";
import { format } from "date-fns";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { HeaderTabs, PageBody, PageHeader } from "@/components/shell/page-header";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { replaceUrl } from "@/lib/shallow-url";
import { useMe } from "@/modules/auth/hooks/use-auth";
import { useAnalytics } from "../hooks/use-analytics";
import { useOverview } from "../hooks/use-overview";
import { AnalyticsView } from "./analytics-view";
import { OnCallCard, OverviewCard, SignalsCard, WorkingOnCard } from "./dashboard-cards";
import { SetupBanner, useSetupSteps } from "./setup-checklist";

function greeting(date: Date) {
  const h = date.getHours();
  if (h < 5) return "Good evening";
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

export function OverviewView() {
  const me = useMe();
  const { data: stats } = useOverview();
  const params = useSearchParams();
  const tab = params.get("tab") === "analytics" ? "analytics" : "overview";
  const setup = useSetupSteps();
  const activity = useAnalytics("7d");
  // Everything the first screen depends on. Until it's all here the page shows one skeleton,
  // then swaps to the real page in a single step instead of cards and banners popping in one by one.
  const ready = !!me.data && !!stats && !setup.loading && (tab === "analytics" || !!activity.data);
  const now = new Date();
  const first = me.data?.name.split(" ")[0];

  const summary = !stats
    ? "Checking on production…"
    : stats.openIncidents === 0
      ? "All quiet. Nothing is on fire."
      : stats.workingCount
        ? `${stats.openIncidents} open, IncidentLens is working on ${stats.workingCount} right now.`
        : `${stats.openIncidents} open incident${stats.openIncidents === 1 ? "" : "s"}.`;

  return (
    <>
      <PageHeader
        title={
          ready ? (
            `${greeting(now)}${first ? `, ${first}` : ""}`
          ) : (
            // Same box as the greeting, so nothing moves when it arrives.
            <Skeleton className="my-0.5 h-5 w-56" />
          )
        }
        description={
          ready ? (
            `${format(now, "EEEE, MMM d")} · ${summary}`
          ) : (
            <Skeleton className="my-[3px] h-3 w-72" />
          )
        }
        actions={
          <Button asChild variant="outline">
            <Link href="/incidents">
              Incidents <ArrowRightIcon data-icon="inline-end" />
            </Link>
          </Button>
        }
      >
        <HeaderTabs
          value={tab}
          onChange={(t) => replaceUrl(t === "overview" ? "/overview" : "/overview?tab=analytics")}
          tabs={[
            { key: "overview", label: "Overview" },
            { key: "analytics", label: "Analytics" },
          ]}
        />
      </PageHeader>
      <PageBody className="space-y-4">
        {!ready ? (
          <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
            <div className="grid min-w-0 gap-4">
              <Skeleton className="h-[420px] rounded-[14px]" />
              <Skeleton className="h-[300px] rounded-[14px]" />
            </div>
            <div className="grid min-w-0 gap-4">
              <Skeleton className="h-[320px] rounded-[14px]" />
              <Skeleton className="h-[340px] rounded-[14px]" />
            </div>
          </div>
        ) : tab === "overview" ? (
          <>
            <SetupBanner />
            <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
              <div className="grid min-w-0 gap-4">
                <OverviewCard />
                <WorkingOnCard stats={stats} />
              </div>
              <div className="grid min-w-0 gap-4">
                <OnCallCard stats={stats} />
                <SignalsCard stats={stats} />
              </div>
            </div>
          </>
        ) : (
          <>
            <SetupBanner />
            <AnalyticsView />
          </>
        )}
      </PageBody>
    </>
  );
}
