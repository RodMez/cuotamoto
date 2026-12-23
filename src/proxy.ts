import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

// Decisión pura de routing (sin NextRequest: testeable).
// La frescura del rol se valida en cada API con requireRole().
export type ProxyDecision = { type: "next" } | { type: "redirect"; to: string };

export function decidirRuta(pathname: string, token: { rol?: string } | null): ProxyDecision {
  if (!token) return { type: "redirect", to: "/login" };
  const rol = token.rol;
  if (pathname.startsWith("/admin") && rol !== "admin") {
    return { type: "redirect", to: "/" };
  }
  if (pathname.startsWith("/pendientes") && rol === "conductor") {
    return { type: "redirect", to: "/mi-cuenta" };
  }
  if (pathname.startsWith("/mi-cuenta") && rol !== "conductor") {
    return { type: "redirect", to: "/" };
  }
  return { type: "next" };
}

export function esCookieSegura(
  env: { AUTH_URL?: string; NEXTAUTH_URL?: string },
  headers: Pick<Headers, "get">,
  protocol: string,
): boolean {
  const envUrl = env.AUTH_URL ?? env.NEXTAUTH_URL;
  if (envUrl) {
    try {
      return new URL(envUrl).protocol === "https:";
    } catch {
      // URL inválida: usar el protocolo real o el encabezado del proxy.
    }
  }
  const forwarded = headers.get("x-forwarded-proto")?.split(",")[0]?.trim().toLowerCase();
  if (forwarded) return forwarded === "https";
  return protocol === "https:";
}

export default async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  // Igual que Auth.js: prioriza AUTH_URL/NEXTAUTH_URL y cae a x-forwarded-proto/protocol.
  const secure = esCookieSegura(
    { AUTH_URL: process.env.AUTH_URL, NEXTAUTH_URL: process.env.NEXTAUTH_URL },
    req.headers,
    req.nextUrl.protocol,
  );
  const secret = process.env.AUTH_SECRET ?? process.env.NEXTAUTH_SECRET;
  const token = await getToken({ req, secret, secureCookie: secure });
  const decision = decidirRuta(
    pathname,
    (token as unknown as { rol?: string } | null) ?? null,
  );
  if (decision.type === "next") return NextResponse.next();
  if (decision.to === "/login") {
    const url = req.nextUrl.clone();
    url.pathname = "/login";
    url.search = "";
    const destino = `${pathname}${search}`;
    if (destino !== "/") url.searchParams.set("next", destino);
    return NextResponse.redirect(url);
  }
  return NextResponse.redirect(new URL(decision.to, req.url));
}

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|login|manifest\\.webmanifest|robots\\.txt|sitemap\\.xml|apple-touch-icon.*|.*\\.(?:svg|png|jpg|jpeg|webp|ico|woff2)$).*)",
  ],
};
