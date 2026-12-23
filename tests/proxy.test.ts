import { describe, expect, it } from "vitest";
import { decidirRuta, esCookieSegura } from "@/proxy";

// Decisión pura de routing: sin NextRequest ni cookies.

describe("decidirRuta", () => {
  it("sin token siempre va a /login", () => {
    for (const path of ["/", "/admin", "/pendientes", "/mi-cuenta", "/otra"]) {
      expect(decidirRuta(path, null)).toEqual({ type: "redirect", to: "/login" });
    }
  });

  it("admin pasa en /admin pero no es conductor", () => {
    expect(decidirRuta("/admin", { rol: "admin" })).toEqual({ type: "next" });
    expect(decidirRuta("/admin/usuarios", { rol: "admin" })).toEqual({ type: "next" });
    expect(decidirRuta("/mi-cuenta", { rol: "admin" })).toEqual({ type: "redirect", to: "/" });
    expect(decidirRuta("/pendientes", { rol: "admin" })).toEqual({ type: "next" });
  });

  it("cobrador y viewer: /admin bloqueado, resto según rol", () => {
    for (const rol of ["cobrador", "viewer"]) {
      expect(decidirRuta("/admin", { rol })).toEqual({ type: "redirect", to: "/" });
      expect(decidirRuta("/pendientes", { rol })).toEqual({ type: "next" });
      expect(decidirRuta("/mi-cuenta", { rol })).toEqual({ type: "redirect", to: "/" });
      expect(decidirRuta("/", { rol })).toEqual({ type: "next" });
    }
  });

  it("conductor: /mi-cuenta y redirección desde /pendientes", () => {
    expect(decidirRuta("/mi-cuenta", { rol: "conductor" })).toEqual({ type: "next" });
    expect(decidirRuta("/pendientes", { rol: "conductor" })).toEqual({
      type: "redirect",
      to: "/mi-cuenta",
    });
    expect(decidirRuta("/admin", { rol: "conductor" })).toEqual({ type: "redirect", to: "/" });
  });

  it("token sin rol se trata como no privilegiado", () => {
    expect(decidirRuta("/admin", {})).toEqual({ type: "redirect", to: "/" });
    expect(decidirRuta("/mi-cuenta", {})).toEqual({ type: "redirect", to: "/" });
  });

  it("el match es por prefijo (congela comportamiento actual)", () => {
    expect(decidirRuta("/adminx", { rol: "cobrador" })).toEqual({ type: "redirect", to: "/" });
  });
});

function hdrs(proto?: string) {
  return { get: (name: string) => (name.toLowerCase() === "x-forwarded-proto" ? (proto ?? null) : null) };
}

describe("esCookieSegura", () => {
  it("prioriza AUTH_URL cuando está definida y es válida", () => {
    expect(esCookieSegura({ AUTH_URL: "https://rodavia.app" }, hdrs("http"), "http:")).toBe(true);
    expect(esCookieSegura({ AUTH_URL: "http://localhost:3000" }, hdrs("https"), "https:")).toBe(false);
  });

  it("usa NEXTAUTH_URL como respaldo si AUTH_URL falta", () => {
    expect(esCookieSegura({ NEXTAUTH_URL: "https://rodavia.app" }, hdrs("http"), "http:")).toBe(true);
    expect(esCookieSegura({ NEXTAUTH_URL: "http://localhost:3000" }, hdrs("https"), "https:")).toBe(false);
  });

  it("usa x-forwarded-proto cuando AUTH_URL no está definida", () => {
    expect(esCookieSegura({}, hdrs("https"), "http:")).toBe(true);
    expect(esCookieSegura({}, hdrs("https, http"), "http:")).toBe(true);
    expect(esCookieSegura({}, hdrs(" HTTPS "), "http:")).toBe(true);
    expect(esCookieSegura({}, hdrs("http"), "https:")).toBe(false);
  });

  it("usa protocol de la petición cuando no hay env ni encabezado", () => {
    expect(esCookieSegura({}, hdrs(), "https:")).toBe(true);
    expect(esCookieSegura({}, hdrs(), "http:")).toBe(false);
  });

  it("cae a encabezado/protocolo si AUTH_URL es inválida", () => {
    expect(esCookieSegura({ AUTH_URL: "no-es-una-url" }, hdrs("https"), "http:")).toBe(true);
    expect(esCookieSegura({ AUTH_URL: "no-es-una-url" }, hdrs(), "http:")).toBe(false);
  });
});
