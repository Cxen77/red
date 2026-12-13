"use client";

import {
  CaretDownIcon,
  CaretRightIcon,
  ChatCircleDotsIcon,
  ListIcon,
  PencilSimpleIcon,
  XIcon,
} from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { GITHUB_URL } from "@/modules/marketing/constants";
import { GROUPS, href, PAGES } from "../nav";

type Heading = { id: string; text: string; level: 2 | 3; el: HTMLElement };

/**
 * The article for this URL. Next keeps the pages you left mounted but hidden, so Back is
 * instant; there can be several docs articles in the document at once, and only this one counts.
 */
function currentArticle(pathname: string) {
  return document.querySelector<HTMLElement>(`[data-docs-article="${CSS.escape(pathname)}"]`);
}

/** The open page's h2 and h3 headings, read from its own article once that renders. */
function useHeadings() {
  const pathname = usePathname();
  const [headings, setHeadings] = useState<Heading[]>([]);
  useEffect(() => {
    let frame = 0;
    const read = () => {
      const article = currentArticle(pathname);
      // The new page can commit a frame after the path changes; look again until it's there.
      if (!article) {
        frame = requestAnimationFrame(read);
        return;
      }
      setHeadings(
        [...article.querySelectorAll<HTMLElement>("[data-toc]")].map((el) => ({
          id: el.id,
          text: el.textContent ?? "",
          level: el.dataset.toc === "3" ? 3 : 2,
          el,
        })),
      );
    };
    setHeadings([]);
    read();
    return () => cancelAnimationFrame(frame);
  }, [pathname]);
  return headings;
}

/**
 * The heading the reader is in: the last one whose top has passed the reading line, just under
 * where a jump puts a heading. At the very bottom of the page, the last heading.
 */
function useActive(headings: Heading[]) {
  const [active, setActive] = useState<string>();
  useEffect(() => {
    setActive(headings[0]?.id);
    if (!headings.length) return;
    const update = () => {
      const line = window.innerWidth >= 1280 ? 184 : 150;
      let current = headings[0]!.id;
      for (const h of headings) if (h.el.getBoundingClientRect().top <= line) current = h.id;
      const page = document.documentElement;
      if (page.scrollTop > 0 && page.scrollTop + page.clientHeight >= page.scrollHeight - 2)
        current = headings.at(-1)!.id;
      setActive(current);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, [headings]);
  return active;
}

/**
 * In-page links (#id) jump within the article for this URL. Left to the browser, a hidden page
 * kept for Back with a heading of the same id could take the jump instead.
 */
function useHashLinks() {
  const pathname = usePathname();
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
      const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>('a[href^="#"]');
      const id = a?.getAttribute("href")?.slice(1);
      const article = currentArticle(pathname);
      if (!id || !article) return;
      const target =
        id === "docs-article" ? article : article.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
      if (!target) return;
      e.preventDefault();
      target.scrollIntoView({ block: "start" });
      if (id === "docs-article") target.focus({ preventScroll: true });
      else window.history.replaceState(window.history.state, "", `#${id}`);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [pathname]);
}

/** The docs navigation: groups that fold, each page a row, the open one lifted. */
export function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  const pathname = usePathname();
  const [closed, setClosed] = useState<string[]>([]);
  return (
    <ul className="flex flex-col gap-px">
      {GROUPS.map((g) => {
        const open = !closed.includes(g.title);
        const id = `docs-group-${g.title.toLowerCase().replace(/\s+/g, "-")}`;
        return (
          <li key={g.title}>
            <button
              type="button"
              aria-expanded={open}
              aria-controls={id}
              onClick={() =>
                setClosed((c) => (open ? [...c, g.title] : c.filter((t) => t !== g.title)))
              }
              className="flex h-9 w-full items-center rounded-md pl-2.5 text-left text-[14px] leading-5 font-medium text-[#ededed] transition-colors duration-150 hover:bg-[#1a1a1a] focus-visible:bg-[#1a1a1a]"
            >
              <span className="min-w-0 flex-1 truncate">{g.title}</span>
              {/* The chevron sits in its own 32px column and points down when the group is open. */}
              <span aria-hidden className="grid h-9 w-8 flex-none place-content-center">
                <CaretRightIcon
                  className={cn(
                    "size-4 text-[#a1a1a1] transition-transform duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none",
                    open && "rotate-90",
                  )}
                />
              </span>
            </button>
            <ul id={id} hidden={!open} className="flex flex-col gap-px pt-px pl-3">
              {g.pages.map((p) => {
                const current = pathname === href(p.slug);
                return (
                  <li key={p.slug}>
                    <Link
                      href={href(p.slug)}
                      onClick={onNavigate}
                      aria-current={current ? "page" : undefined}
                      className={cn(
                        "flex h-9 items-center rounded-md pr-1 pl-2.5 text-[14px] leading-5 transition-colors duration-150",
                        current
                          ? "bg-[#1f1f1f] text-[#ededed]"
                          : "text-[#a1a1a1] hover:bg-[#1a1a1a] hover:text-[#ededed] focus-visible:bg-[#1a1a1a] focus-visible:text-[#ededed]",
                      )}
                    >
                      <span className="min-w-0 flex-1 truncate">{p.title}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </li>
        );
      })}
    </ul>
  );
}

function TocList({
  headings,
  active,
  onNavigate,
}: {
  headings: Heading[];
  active?: string;
  onNavigate?: () => void;
}) {
  return (
    <ul className="flex flex-col">
      {headings.map((h) => (
        <li key={h.id} className="flex">
          <a
            href={`#${h.id}`}
            onClick={onNavigate}
            aria-current={active === h.id ? "location" : undefined}
            className={cn(
              "w-full border-l py-1.5 text-[14px] leading-5 [overflow-wrap:anywhere] transition-colors duration-150",
              h.level === 3 ? "pl-[26px]" : "pl-[14px]",
              active === h.id
                ? "border-[#ededed] text-[#ededed]"
                : "border-white/10 text-[#a1a1a1] hover:text-[#ededed]",
            )}
          >
            {h.text}
          </a>
        </li>
      ))}
    </ul>
  );
}

function DocsLinks({ title }: { title?: string }) {
  return (
    <div className="mt-4 flex flex-col gap-3 border-t border-white/[0.14] pt-4 text-[14px] leading-5 text-[#a1a1a1]">
      <a
        href={`${GITHUB_URL}/issues/new?title=${encodeURIComponent(`Docs: ${title ?? "feedback"}`)}`}
        target="_blank"
        rel="noreferrer"
        className="flex items-center gap-2 transition-colors duration-150 hover:text-[#ededed]"
      >
        <ChatCircleDotsIcon aria-hidden className="size-4" />
        Give feedback
      </a>
      <a
        href={`${GITHUB_URL}/tree/main/apps/web/src/modules/docs/pages`}
        target="_blank"
        rel="noreferrer"
        className="flex items-center gap-2 transition-colors duration-150 hover:text-[#ededed]"
      >
        <PencilSimpleIcon aria-hidden className="size-4" />
        Edit the docs on GitHub
      </a>
    </div>
  );
}

/** "On this page", in the right column on wide screens. */
export function Toc() {
  const headings = useHeadings();
  const active = useActive(headings);
  const pathname = usePathname();
  const page = PAGES.find((p) => href(p.slug) === pathname);
  return (
    <nav aria-label="On this page" className="ml-0.5 flex min-h-0 flex-1 flex-col">
      {headings.length > 0 && (
        <>
          <p className="mb-2 text-[14px] leading-5 font-medium text-[#ededed]">On this page</p>
          <div className="min-h-0 overflow-y-auto pb-2 [scrollbar-width:none]">
            <TocList headings={headings} active={active} />
          </div>
        </>
      )}
      <DocsLinks title={page?.title} />
    </nav>
  );
}

/**
 * Below 1280px the right column goes away: a bar under the header holds the menu (below 1024px,
 * where the sidebar goes too) and "On this page".
 */
export function MobileBar() {
  const pathname = usePathname();
  const headings = useHeadings();
  const active = useActive(headings);
  useHashLinks();
  const [menu, setMenu] = useState(false);
  const [toc, setToc] = useState(false);
  const page = PAGES.find((p) => href(p.slug) === pathname);
  const activeText = headings.find((h) => h.id === active)?.text;
  // A new page closes whatever was open.
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs on navigation only
  useEffect(() => {
    setMenu(false);
    setToc(false);
  }, [pathname]);
  useEffect(() => {
    document.documentElement.style.overflow = menu ? "hidden" : "";
    return () => {
      document.documentElement.style.overflow = "";
    };
  }, [menu]);
  return (
    <div className="sticky top-16 z-30 border-b border-white/[0.14] bg-[#0a0a0a] xl:hidden">
      <div className="mx-auto flex h-[54px] max-w-[1440px] items-center gap-2 px-4 md:px-6">
        <button
          type="button"
          aria-expanded={menu}
          aria-controls="docs-menu"
          aria-label={menu ? "Close the docs menu" : "Open the docs menu"}
          onClick={() => {
            setMenu(!menu);
            setToc(false);
          }}
          className="-ml-1.5 flex size-8 shrink-0 items-center justify-center rounded-md text-[#ededed] hover:bg-white/[0.08] lg:hidden"
        >
          {menu ? <XIcon className="size-[18px]" /> : <ListIcon className="size-[18px]" />}
        </button>
        <span className="flex min-w-0 items-center gap-1.5 text-[14px] leading-5">
          <span className="truncate text-[#a1a1a1] max-sm:hidden">{page?.group}</span>
          <CaretRightIcon aria-hidden className="size-3 shrink-0 text-[#a1a1a1] max-sm:hidden" />
          <span className="truncate font-medium text-[#ededed]">{page?.title}</span>
        </span>
        <button
          type="button"
          aria-expanded={toc}
          aria-controls="docs-toc-popover"
          onClick={() => {
            setToc(!toc);
            setMenu(false);
          }}
          className="ml-auto flex h-8 max-w-[45%] shrink-0 items-center gap-1.5 rounded-md px-2 text-[14px] text-[#a1a1a1] hover:bg-white/[0.08] hover:text-[#ededed]"
        >
          <span className="truncate">{activeText && !toc ? activeText : "On this page"}</span>
          <CaretDownIcon
            aria-hidden
            className={cn(
              "size-3.5 shrink-0 transition-transform duration-200",
              toc && "rotate-180",
            )}
          />
        </button>
      </div>
      {toc && (
        <div
          id="docs-toc-popover"
          className="animate-in fade-in-0 slide-in-from-top-1 absolute inset-x-0 top-full max-h-[60dvh] overflow-y-auto overscroll-contain motion-reduce:animate-none border-b border-white/[0.14] bg-[#0a0a0a] px-4 py-4 duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] md:px-6"
        >
          {headings.length > 0 && (
            <TocList headings={headings} active={active} onNavigate={() => setToc(false)} />
          )}
          <DocsLinks title={page?.title} />
        </div>
      )}
      {menu && (
        <nav
          id="docs-menu"
          aria-label="Docs"
          className="animate-in fade-in-0 absolute inset-x-0 top-full h-[calc(100dvh-118px)] overflow-y-auto overscroll-contain motion-reduce:animate-none bg-[#0a0a0a] px-3 pt-4 pb-10 duration-150 lg:hidden"
        >
          <SidebarNav onNavigate={() => setMenu(false)} />
        </nav>
      )}
    </div>
  );
}
