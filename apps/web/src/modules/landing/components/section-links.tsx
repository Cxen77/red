"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useLayoutEffect } from "react";

/** The home-page section another page's link asked for, read once the home page renders. */
let pending: string | null = null;

/** Height of the sticky header, so a section lands just below it. */
const HEADER = 64;

/** Points at one card among its siblings for a moment, then lets them all settle back. */
function spotlight(card: HTMLElement) {
  const group = [
    ...(card.parentElement?.parentElement?.querySelectorAll<HTMLElement>("[data-spotlight]") ?? []),
  ];
  for (const c of group) c.dataset.spot = c === card ? "on" : "off";
  setTimeout(() => {
    for (const c of group) delete c.dataset.spot;
  }, 1400);
}

/** A section on the page being shown. Next keeps recently visited pages in the DOM, hidden, and
 * one of them may have an element with the same id. */
function section(id: string): HTMLElement | null {
  if (!id) return null;
  const all = document.querySelectorAll<HTMLElement>(`[id="${CSS.escape(id)}"]`);
  return [...all].find((el) => el.getClientRects().length > 0) ?? null;
}

/** The id in the address's hash, or "" when there's none or it's malformed (say /#100%). */
function hashId(): string {
  try {
    return decodeURIComponent(window.location.hash.slice(1));
  } catch {
    return "";
  }
}

/** Keyboard users continue from the section, as they would after following a plain #link. */
function focus(el: HTMLElement) {
  if (!el.hasAttribute("tabindex")) el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
}

/** Scrolls a home-page section into view, clear of the sticky header. */
function goTo(el: HTMLElement, smooth: boolean) {
  // A link to one card (data-spotlight) brings its whole section into view, then points at the
  // card for a moment: its border lights, the others dim.
  const spot = el.hasAttribute("data-spotlight") ? el : null;
  // Side by side, the section fits the screen; stacked on a phone, go to the card itself.
  const dest = (spot && window.innerWidth >= 960 && spot.closest("section")) || el;
  const top = dest.getBoundingClientRect().top + window.scrollY - HEADER;
  focus(dest);
  if (!smooth) {
    window.scrollTo({ top, behavior: "instant" });
    if (spot) spotlight(spot);
    return;
  }
  smoothScroll(top, () => spot && spotlight(spot));
}

/** Back to the top of the home page, from the logo. */
export function scrollToTop() {
  // Keyboard focus starts over from the top too, not from a section jumped to earlier.
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    window.scrollTo({ top: 0, behavior: "instant" });
  else smoothScroll(0);
}

function smoothScroll(top: number, after?: () => void) {
  // Sticky columns follow the reader's own scrolling, not a jump between sections: hold them in
  // place until this scroll ends.
  const held = [...document.querySelectorAll<HTMLElement>(".l-sticky")];
  for (const s of held) s.style.position = "static";
  let ended = false;
  const done = () => {
    if (ended) return;
    ended = true;
    for (const s of held) s.style.position = "";
    window.removeEventListener("scrollend", done);
    clearTimeout(timer);
    after?.();
  };
  const timer = setTimeout(done, 1500);
  window.addEventListener("scrollend", done);
  if (Math.abs(top - window.scrollY) < 2) return done();
  window.scrollTo({ top, behavior: "smooth" });
}

/**
 * Links to home-page sections ("#proof" on the home page, "/#proof" elsewhere) scroll to the
 * section without putting a #hash in the address bar. From another page, the home page opens
 * already at the section, without a reload or a flash of the hero first. Reduced motion jumps
 * instead of scrolling. Renders nothing.
 */
export function SectionLinks() {
  const router = useRouter();
  const pathname = usePathname();
  const home = pathname === "/";

  // Before the home page is painted: go to the section a link asked for, or the one in an
  // address someone typed or shared (incidentlens.dev/#faq).
  useLayoutEffect(() => {
    if (!home) return;
    const asked = pending;
    pending = null;
    const el = section(asked ?? hashId());
    if (el) goTo(el, false);
    // The router kept the last page's scroll position for the jump; without a section, start at
    // the top as any other arrival would.
    else if (asked) window.scrollTo({ top: 0, behavior: "instant" });
  }, [home]);

  // A section asked for on a page that was left before the home page arrived (Back, another
  // link) is forgotten, so a later visit to the home page starts where it should.
  // Also on leaving, for pages without these links (sign-in): the home page, if it's where this
  // led, has read it by then.
  useEffect(() => {
    if (pathname !== "/") pending = null;
    return () => {
      pending = null;
    };
  }, [pathname]);

  // The router writes the address once more as it starts, so the hash goes after that. A hash
  // typed into the address while already here gets the same treatment.
  useEffect(() => {
    if (!home) return;
    // Null state: the router then records the new address as its own.
    const clear = () =>
      history.replaceState(null, "", window.location.pathname + window.location.search);
    const t = window.location.hash ? setTimeout(clear) : undefined;
    const onHash = () => {
      if (!window.location.hash) return;
      const el = section(hashId());
      if (el) goTo(el, false);
      clear();
    };
    window.addEventListener("hashchange", onHash);
    return () => {
      clearTimeout(t);
      window.removeEventListener("hashchange", onHash);
    };
  }, [home]);

  useEffect(() => {
    if (!home) router.prefetch("/");
  }, [home, router]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a");
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const href = a.getAttribute("href") ?? "";
      const id = href.startsWith("/#")
        ? href.slice(2)
        : home && href.startsWith("#")
          ? href.slice(1)
          : "";
      if (!id) return;
      if (home) {
        const el = section(id);
        if (!el) return;
        e.preventDefault();
        const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        // After this frame: a link in the phone menu closes it first, and the page moves up by
        // the menu's height, so measuring now would overshoot.
        requestAnimationFrame(() => {
          if (el.isConnected && el.getClientRects().length > 0) goTo(el, smooth);
        });
        return;
      }
      e.preventDefault();
      pending = id;
      router.push("/", { scroll: false });
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [home, router]);

  return null;
}
