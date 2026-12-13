import type { Metadata } from "next";
import { DocsHeader } from "@/modules/docs/components/header";
import { MobileBar, SidebarNav, Toc } from "@/modules/docs/components/shell";
import { Footer } from "@/modules/landing/components/footer";
import { SectionLinks } from "@/modules/landing/components/section-links";

export const metadata: Metadata = {
  title: { default: "Docs", template: "%s · IncidentLens docs" },
};

/**
 * Three columns, as nextjs.org/docs: the docs nav, the page, and "On this page". The window
 * scrolls and both sidebars are sticky. The footer sits in the middle column, so the sidebars
 * stay put all the way down instead of being pushed up by it.
 */
export default function DocsLayout({ children }: LayoutProps<"/docs">) {
  return (
    <div className="landing docs min-h-screen">
      <a
        href="#docs-article"
        className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:top-3 focus-visible:left-3 focus-visible:z-50 focus-visible:rounded-md focus-visible:bg-[#ededed] focus-visible:px-3 focus-visible:py-1.5 focus-visible:text-[14px] focus-visible:text-[#0a0a0a]"
      >
        Skip to content
      </a>
      {/* The footer's links to home-page sections. */}
      <SectionLinks />
      <DocsHeader />
      <MobileBar />
      <div className="mx-auto grid w-full max-w-[1440px] lg:grid-cols-[300px_minmax(0,1fr)] xl:grid-cols-[300px_minmax(0,1fr)_268px]">
        <aside className="sticky top-16 hidden h-[calc(100dvh-64px)] self-start overflow-y-auto pt-14 pr-6 pb-10 pl-3 lg:block">
          <nav aria-label="Docs">
            <SidebarNav />
          </nav>
        </aside>
        <div id="docs-main" className="min-w-0">
          {children}
          <div className="mt-16 border-t border-white/[0.08] bg-[#0a0a0a]">
            <Footer base="/" bare />
          </div>
        </div>
        <aside className="sticky top-16 hidden h-[calc(100dvh-64px)] flex-col self-start pt-14 pr-4 pb-2 xl:flex">
          <Toc />
        </aside>
      </div>
    </div>
  );
}
