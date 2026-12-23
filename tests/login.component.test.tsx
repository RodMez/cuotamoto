// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const signInMock = vi.fn();
const navegarMock = vi.fn();
vi.mock("next-auth/react", () => ({
  signIn: (...args: unknown[]) => signInMock(...args),
}));

import { LoginForm, rutaSegura } from "@/app/login/login-form";

afterEach(() => cleanup());

async function llenarYEnviar(ident: string, pass: string, next?: string) {
  const user = userEvent.setup();
  render(<LoginForm next={next} navegar={navegarMock} />);
  await user.type(screen.getByLabelText("Correo o teléfono"), ident);
  await user.type(screen.getByLabelText("Contraseña"), pass);
  await user.click(screen.getByRole("button", { name: "Entrar" }));
}

describe("rutaSegura", () => {
  it("permite rutas relativas internas", () => {
    expect(rutaSegura("/")).toBe("/");
    expect(rutaSegura("/pendientes")).toBe("/pendientes");
    expect(rutaSegura("/?contrato=abc")).toBe("/?contrato=abc");
    expect(rutaSegura("/caja#resumen")).toBe("/caja#resumen");
  });

  it("rechaza URLs externas, protocol-relative, /login y /api", () => {
    for (const bad of [
      undefined,
      null,
      "",
      "https://evil.com",
      "//evil.com",
      "/\\evil.com",
      "/login",
      "/login?next=/admin",
      "/login/otra",
      "/api/auth/session",
      "/ruta\r\nSet-Cookie: x",
    ]) {
      expect(rutaSegura(bad)).toBe("/");
    }
  });
});

describe("LoginForm", () => {
  beforeEach(() => {
    signInMock.mockClear();
    navegarMock.mockClear();
  });

  it("llama signIn con credenciales sin redirect y navega al destino por defecto", async () => {
    signInMock.mockResolvedValue({ ok: true });
    await llenarYEnviar("admin@cuotamoto.local", "clave123");
    expect(signInMock).toHaveBeenCalledWith("credentials", {
      identificador: "admin@cuotamoto.local",
      password: "clave123",
      redirect: false,
    });
    expect(navegarMock).toHaveBeenCalledWith("/");
  });

  it("respeta next seguro y bloquea next inseguro", async () => {
    signInMock.mockResolvedValue({ ok: true });
    await llenarYEnviar("admin@cuotamoto.local", "clave123", "/pendientes?x=1");
    expect(navegarMock).toHaveBeenCalledWith("/pendientes?x=1");

    cleanup();
    navegarMock.mockClear();
    await llenarYEnviar("admin@cuotamoto.local", "clave123", "//evil.com");
    expect(navegarMock).toHaveBeenCalledWith("/");
  });

  it("muestra error y no navega con credenciales inválidas", async () => {
    signInMock.mockResolvedValue({ error: "CredentialsSignin" });
    await llenarYEnviar("nadie", "mala");
    expect(screen.getByText("Credenciales inválidas")).toBeInTheDocument();
    expect(navegarMock).not.toHaveBeenCalled();
  });

  it("permite mostrar y volver a ocultar la contraseña", async () => {
    const user = userEvent.setup();
    render(<LoginForm />);
    const password = screen.getByLabelText("Contraseña");
    expect(password).toHaveAttribute("type", "password");
    await user.click(screen.getByRole("button", { name: "Mostrar contraseña" }));
    expect(password).toHaveAttribute("type", "text");
    await user.click(screen.getByRole("button", { name: "Ocultar contraseña" }));
    expect(password).toHaveAttribute("type", "password");
  });
});
