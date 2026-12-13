import type { Metadata } from "next";
import { Suspense } from "react";
import { ProjectDetailView } from "@/modules/projects/components/project-detail-view";

// Client-rendered after hydration (per-user data behind auth), so skip instant-navigation validation.
export const instant = false;

export const metadata: Metadata = { title: "Project" };

export default function ProjectPage() {
  return (
    <Suspense>
      <ProjectDetailView />
    </Suspense>
  );
}
