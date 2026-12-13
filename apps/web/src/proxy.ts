import { type NextRequest, NextResponse } from "next/server";

// Better Auth session cookie (`__Secure-` prefixed on HTTPS).
const SESSION_COOKIES = ["hotfix.session_token", "__Secure-hotfix.session_token"];
const APP_ROUTES = ["/overview", "/incidents", "/projects", "/settings", "/onboarding", "/billing"];
const AUTH_ROUTES = ["/login", "/signup"];

/**
 * Optimistic auth redirects based on cookie presence only.
 * The API validates the session on every request; this just avoids flashing pages.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const hasRealSession = SESSION_COOKIES.some((c) => request.cookies.has(c));
  const hasTestBypass = request.cookies.get("hotfix.test_bypass")?.value === "1";
  const hasSession = hasRealSession || hasTestBypass;

  // The API rejected this session (revoked, database reset, new secret). Drop the cookies so the
  // login page can render instead of bouncing straight back to the app.
  if (AUTH_ROUTES.includes(pathname) && request.nextUrl.searchParams.has("expired")) {
    const url = request.nextUrl.clone();
    url.searchParams.delete("expired");
    const response = NextResponse.redirect(url);
    for (const { name } of request.cookies.getAll())
      if (/^(__Secure-)?hotfix\./.test(name)) response.cookies.delete(name);
    return response;
  }

  if (!hasSession && APP_ROUTES.some((r) => pathname === r || pathname.startsWith(`${r}/`))) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", pathname + search);
    return NextResponse.redirect(url);
  }
  if (hasRealSession && AUTH_ROUTES.includes(pathname)) {
    return NextResponse.redirect(new URL("/overview", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/overview/:path*",
    "/incidents/:path*",
    "/projects/:path*",
    "/settings/:path*",
    "/onboarding/:path*",
    "/billing/:path*",
    "/login",
    "/signup",
  ],
};
