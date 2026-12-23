import { beforeEach, describe, expect, it, vi } from "vitest";

const identityMock = vi.hoisted(() => vi.fn());
const redirectMock = vi.hoisted(() =>
  vi.fn((to: string) => {
    throw new Error(`REDIRECT:${to}`);
  }),
);

vi.mock("@/server/authz", () => ({ identity: identityMock }));
vi.mock("next/navigation", () => ({ redirect: redirectMock }));

import LoginPage from "@/app/login/page";

describe("LoginPage (Server Component)", () => {
  beforeEach(() => {
    identityMock.mockReset();
    redirectMock.mockClear();
  });

  it("renderiza LoginForm cuando no hay sesión válida", async () => {
    identityMock.mockResolvedValue(null);
    const el = await LoginPage({ searchParams: Promise.resolve({ next: "/caja" }) });
    expect(redirectMock).not.toHaveBeenCalled();
    expect(el.props).toEqual({ next: "/caja" });
  });

  it("redirige a next seguro si admin/cobrador/viewer ya tiene sesión", async () => {
    identityMock.mockResolvedValue({ id: "u1", rol: "admin" });
    await expect(
      LoginPage({ searchParams: Promise.resolve({ next: "/pendientes" }) }),
    ).rejects.toThrow("REDIRECT:/pendientes");
  });

  it("redirige a / si next es inseguro y ya hay sesión", async () => {
    identityMock.mockResolvedValue({ id: "u1", rol: "cobrador" });
    await expect(
      LoginPage({ searchParams: Promise.resolve({ next: "//evil.com" }) }),
    ).rejects.toThrow("REDIRECT:/");
  });

  it("redirige a /mi-cuenta si un conductor ya tiene sesión", async () => {
    identityMock.mockResolvedValue({ id: "u2", rol: "conductor" });
    await expect(
      LoginPage({ searchParams: Promise.resolve({ next: "/admin" }) }),
    ).rejects.toThrow("REDIRECT:/mi-cuenta");
  });
});
