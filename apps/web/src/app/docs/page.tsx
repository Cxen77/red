import type { Metadata } from "next";
import { DocArticle } from "@/modules/docs/components/article";
import { findPage } from "@/modules/docs/nav";

export const metadata: Metadata = {
  title: { absolute: "Introduction · IncidentLens docs" },
  description: findPage("")?.page.description,
};

export default function DocsHome() {
  return <DocArticle slug="" />;
}
