"use client";

import Link from "next/link";
import { authClient } from "@/lib/auth-client";
import { ButtonLink } from "./ui";

/**
 * True once the page knows this visitor is signed in. The marketing pages are static, so they
 * render signed out and switch after one session check, shared by every caller on the page.
 */
export function useSignedIn(): boolean {
  return !!authClient.useSession().data?.user;
}

/**
 * The page's main call to action: "Get started" for visitors, the dashboard (or `signedInHref`)
 * for someone already signed in.
 */
export function StartLink({
  cta,
  className,
  children = "Get started",
  signedInLabel = "Open dashboard",
  signedInHref = "/overview",
  bare = false,
}: {
  cta?: string;
  /** A plain link styled by `className` alone, not one of the landing page's buttons. */
  bare?: boolean;
  className?: string;
  children?: React.ReactNode;
  signedInLabel?: React.ReactNode;
  signedInHref?: string;
}) {
  const signedIn = useSignedIn();
  if (bare)
    return (
      <Link href={signedIn ? signedInHref : "/login"} className={className}>
        {signedIn ? signedInLabel : children}
      </Link>
    );
  return (
    <ButtonLink
      href={signedIn ? signedInHref : "/login"}
      cta={signedIn ? undefined : cta}
      className={className}
    >
      {signedIn ? signedInLabel : children}
    </ButtonLink>
  );
}
