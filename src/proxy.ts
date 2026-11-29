import { NextResponse, type NextRequest } from "next/server";
import {
  ACCESS_COOKIE,
  CRON_PREFIX,
  hasCronAccess,
  hasAccess,
  hasHeaderAccess,
  isHeaderRoute,
  isPublicPath,
  isWriteKeyRoute,
  KEY_HEADER,
  WRITE_KEY_HEADER,
} from "./lib/auth/access";

/**
 * Locks the app to the seller's phone once APP_ACCESS_KEY is set: API calls
 * without the access cookie get 401, pages redirect to /unlock. The key header
 * (the seller's Claude sessions) opens only the read and propose routes in
 * HEADER_ROUTES; the write key header (interactive chat only) also opens the two
 * routes that send approved changes. A request with either header never unlocks.
 */
export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const fromSession = request.headers.has(KEY_HEADER) || request.headers.has(WRITE_KEY_HEADER);
  if (pathname === "/api/unlock" && fromSession) {
    return NextResponse.json({ error: "Claude sessions use the key header, never the phone's sign-in." }, { status: 401 });
  }
  if (isPublicPath(pathname)) return NextResponse.next();
  // Scheduled checks carry CRON_SECRET; the route checks it again.
  if (normalCron(pathname) && (await hasCronAccess(process.env.CRON_SECRET, request.headers.get("authorization")))) {
    return NextResponse.next();
  }
  if (await hasAccess(process.env.APP_ACCESS_KEY, request.cookies.get(ACCESS_COOKIE)?.value)) return NextResponse.next();
  if (pathname.startsWith("/api/")) {
    const method = request.method;
    if (isHeaderRoute(method, pathname) && (await hasHeaderAccess(process.env.APP_ACCESS_KEY, request.headers.get(KEY_HEADER)))) {
      return NextResponse.next();
    }
    if (isWriteKeyRoute(method, pathname) && (await hasHeaderAccess(process.env.APP_WRITE_KEY, request.headers.get(WRITE_KEY_HEADER)))) {
      return NextResponse.next();
    }
    return NextResponse.json({ error: "This app is locked. Open it and enter the access key." }, { status: 401 });
  }
  const url = request.nextUrl.clone();
  url.pathname = "/unlock";
  url.search = `?next=${encodeURIComponent(pathname + search)}`;
  return NextResponse.redirect(url);
}

function normalCron(pathname: string): boolean {
  return pathname.toLowerCase().startsWith(CRON_PREFIX);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
