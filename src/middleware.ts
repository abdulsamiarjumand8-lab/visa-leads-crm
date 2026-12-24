// Sends visitors without a session cookie to /login. The cookie itself is fully
// checked (decrypted, user active) by requireUser() on every page and action.
import { NextResponse, type NextRequest } from "next/server";

const PUBLIC = ["/login", "/api/webhooks", "/api/files/checklist", "/api/health"];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  // Privacy notice is intentionally public; no CRM data or actions are exposed.
  if (pathname === "/privacy-policy" || PUBLIC.some((p) => pathname.startsWith(p))) return NextResponse.next();
  if (!req.cookies.get("vcrm_session")) {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
