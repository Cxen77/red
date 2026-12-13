"use client";

import { ListIcon, XIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { LogoMark } from "@/components/common/logo";
import { HOSTED } from "@/lib/hosted";
import { cn } from "@/lib/utils";
import { DOCS_URL, GITHUB_URL } from "@/modules/marketing/constants";
import { SectionLinks, scrollToTop } from "./section-links";
import { useSignedIn } from "./start-link";
import { BUTTON, Container } from "./ui";

// Hosted builds add Pricing; Detection makes room for it (the footer still links it).
const LINKS = [
  { href: "#how-it-works", label: "How it works" },
  ...(HOSTED ? [] : [{ href: "#detection", label: "Detection" }]),
  { href: "#proof", label: "Proof" },
  { href: "#integrations", label: "Integrations" },
  ...(HOSTED ? [{ href: "/pricing", label: "Pricing" }] : []),
  { href: "#faq", label: "FAQ" },
  { href: DOCS_URL, label: "Docs" },
];

/** Home. On the home page itself, back to the top: smoothly, or at once under reduced motion. */
export function Brand({ className, onHome }: { className?: string; onHome?: () => void }) {
  const home = usePathname() === "/";
  return (
    <Link
      href="/"
      aria-label="IncidentLens home"
      className={cn("flex items-center gap-2", className)}
      onClick={(e) => {
        if (!home || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        onHome?.();
        scrollToTop();
      }}
    >
      <LogoMark className="size-5" />
      <span className="text-[15px] font-medium tracking-[-0.02em]">IncidentLens</span>
    </Link>
  );
}

/** `base` prefixes the in-page links, so the nav on another page (terms, privacy) leads home. */
export function Nav({ base = "" }: { base?: string }) {
  const to = (href: string) => (href.startsWith("#") ? base + href : href);
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const signedIn = useSignedIn();
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  const link =
    "text-[14px] whitespace-nowrap text-[var(--l-dim)] transition-colors duration-150 hover:text-[var(--l-text)]";

  return (
    <header
      className={cn(
        "sticky top-0 z-40 border-b transition-[background-color,border-color] duration-200",
        scrolled || open
          ? "border-[var(--l-line)] bg-[#0a0a0a]/80 backdrop-blur-md"
          : "border-transparent bg-transparent",
      )}
    >
      <SectionLinks />
      <Container className="relative flex h-16 items-center gap-10">
        <Brand onHome={() => setOpen(false)} />
        <nav
          aria-label="Main"
          className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-7 min-[960px]:flex"
        >
          {LINKS.map((l) => (
            <a
              key={l.label}
              href={to(l.href)}
              className={link}
              {...(l.href.startsWith("http") ? { target: "_blank", rel: "noreferrer" } : {})}
            >
              {l.label}
            </a>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          {!signedIn && (
            <Link href="/login" className={cn(link, "hidden px-2 min-[960px]:block")}>
              Sign in
            </Link>
          )}
          <Link
            href={signedIn ? "/overview" : "/login"}
            data-cta={signedIn ? undefined : "login:nav"}
            className={cn(BUTTON.primary, "h-8 px-3 text-[13px]")}
          >
            {signedIn ? "Dashboard" : "Get started"}
          </Link>
          <button
            type="button"
            aria-expanded={open}
            aria-controls="mobile-nav"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen(!open)}
            className="flex size-9 items-center justify-center rounded-lg text-[var(--l-dim)] hover:text-[var(--l-text)] min-[960px]:hidden"
          >
            {open ? <XIcon className="size-5" /> : <ListIcon className="size-5" />}
          </button>
        </div>
      </Container>
      {open && (
        <nav
          id="mobile-nav"
          aria-label="Main"
          className="animate-in fade-in-0 slide-in-from-top-1 l-rule duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] min-[960px]:hidden"
        >
          <Container className="flex flex-col py-2">
            {[
              ...LINKS,
              { href: GITHUB_URL, label: "GitHub" },
              signedIn
                ? { href: "/overview", label: "Dashboard" }
                : { href: "/login", label: "Sign in" },
            ].map((l) => (
              <a
                key={l.label}
                href={to(l.href)}
                onClick={() => setOpen(false)}
                className="flex h-11 items-center text-[15px] text-[var(--l-dim)] hover:text-[var(--l-text)]"
              >
                {l.label}
              </a>
            ))}
          </Container>
        </nav>
      )}
    </header>
  );
}
