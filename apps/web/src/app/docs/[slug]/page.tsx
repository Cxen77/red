import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DocArticle } from "@/modules/docs/components/article";
import { findPage, PAGES } from "@/modules/docs/nav";

// Every page is prerendered from generateStaticParams, so a navigation only waits for a static
// payload; there's nothing to stream behind a placeholder.
export const instant = false;

export function generateStaticParams() {
  return PAGES.filter((p) => p.slug).map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: PageProps<"/docs/[slug]">): Promise<Metadata> {
  const found = findPage((await params).slug);
  return found ? { title: found.page.title, description: found.page.description } : {};
}

export default async function DocsPage({ params }: PageProps<"/docs/[slug]">) {
  const { slug } = await params;
  if (!findPage(slug)) notFound();
  return <DocArticle slug={slug} />;
}
