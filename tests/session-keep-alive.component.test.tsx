// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import {
  limpiarSyncSesion,
  SESSION_SYNC_INTERVAL_MS,
  SESSION_SYNC_KEY,
  SessionKeepAlive,
} from "@/components/session-keep-alive";

beforeEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("SessionKeepAlive", () => {
  it("consulta /api/auth/session al montar y guarda la marca de sincronización", async () => {
    const fetchMock = vi.fn(async () => Response.json({ user: { id: "u1" } }));
    const onExpired = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    render(<SessionKeepAlive onExpired={onExpired} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/auth/session",
      expect.objectContaining({ credentials: "same-origin", cache: "no-store" }),
    );
    await waitFor(() => expect(Number(window.localStorage.getItem(SESSION_SYNC_KEY))).toBeGreaterThan(0));
    expect(onExpired).not.toHaveBeenCalled();
  });

  it("respeta el throttle de 12 horas si la sincronización es reciente", async () => {
    window.localStorage.setItem(SESSION_SYNC_KEY, String(Date.now()));
    const fetchMock = vi.fn(async () => Response.json({ user: { id: "u1" } }));
    vi.stubGlobal("fetch", fetchMock);

    render(<SessionKeepAlive onExpired={vi.fn()} />);
    await Promise.resolve();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("vuelve a sincronizar en visibilitychange cuando expira la ventana de throttle", async () => {
    let ahora = new Date("2026-12-22T12:00:00Z").getTime();
    vi.spyOn(Date, "now").mockImplementation(() => ahora);
    const fetchMock = vi.fn(async () => Response.json({ user: { id: "u1" } }));
    vi.stubGlobal("fetch", fetchMock);

    render(<SessionKeepAlive onExpired={vi.fn()} />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    // Dentro de las 12h no vuelve a consultar al volver a primer plano.
    ahora += 60 * 60 * 1000;
    Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Pasadas las 12h sí renueva la sesión al volver a primer plano.
    ahora += SESSION_SYNC_INTERVAL_MS + 1000;
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

    limpiarSyncSesion();
    expect(window.localStorage.getItem(SESSION_SYNC_KEY)).toBeNull();
  });

  it("llama onExpired solo cuando /api/auth/session devuelve 200 con body null", async () => {
    const fetchMock = vi.fn(async () => Response.json(null));
    const onExpired = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    render(<SessionKeepAlive onExpired={onExpired} />);
    await waitFor(() => expect(onExpired).toHaveBeenCalledTimes(1));
  });

  it("no cierra sesión ante fallo de red o error 500", async () => {
    const onExpired = vi.fn();
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }));
    render(<SessionKeepAlive onExpired={onExpired} />);
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 10));
    expect(onExpired).not.toHaveBeenCalled();

    cleanup();
    vi.stubGlobal("fetch", vi.fn(async () => new Response("error", { status: 500 })));
    render(<SessionKeepAlive onExpired={onExpired} />);
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 10));
    expect(onExpired).not.toHaveBeenCalled();
  });
});
