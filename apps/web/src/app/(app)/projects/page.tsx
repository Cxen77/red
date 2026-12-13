import type { Metadata } from "next";
import { Suspense } from "react";
import { ProjectsView } from "@/modules/projects/components/projects-view";

// Client-rendered after hydration (per-user data behind auth), so skip instant-navigation validation.
export const instant = false;

export const metadata: Metadata = { title: "Projects" };

export default function ProjectsPage() {
  return (
    <Suspense>
      <ProjectsView />
    </Suspense>
  );
}
