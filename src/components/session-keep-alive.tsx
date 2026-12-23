"use client";

import { useEffect, useRef } from "react";

export const SESSION_SYNC_KEY = "rodavia.session-sync";
export const SESSION_SYNC_INTERVAL_MS = 12 * 60 * 60 * 1000;

function redirigirALogin() {
  window.location.replace("/login");
}

function leerUltimaSync(): number {
  try {
    const valor = Number(window.localStorage.getItem(SESSION_SYNC_KEY) ?? "0");
    return Number.isFinite(valor) && valor > 0 ? valor : 0;
  } catch {
    return 0;
  }
}

function guardarUltimaSync(ts: number) {
  try {
    window.localStorage.setItem(SESSION_SYNC_KEY, String(ts));
  } catch {
    // Safari privado o almacenamiento restringido: ignorar.
  }
}

export function limpiarSyncSesion() {
  try {
    window.localStorage.removeItem(SESSION_SYNC_KEY);
  } catch {
    // Ignorar si localStorage no está disponible.
  }
}

export function SessionKeepAlive({ onExpired = redirigirALogin }: { onExpired?: () => void }) {
  const onExpiredRef = useRef(onExpired);

  useEffect(() => {
    onExpiredRef.current = onExpired;
  }, [onExpired]);

  useEffect(() => {
    let activo = true;
    let enCurso = false;
    let ultimoOk = leerUltimaSync();
    let controller: AbortController | null = null;

    async function sincronizar() {
      if (enCurso) return;
      const ahora = Date.now();
      if (ultimoOk > 0 && ahora - ultimoOk < SESSION_SYNC_INTERVAL_MS) return;
      enCurso = true;
      controller = new AbortController();
      try {
        const res = await fetch("/api/auth/session", {
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });
        if (!activo || !res.ok) return;
        const body: unknown = await res.json().catch(() => undefined);
        if (!activo) return;
        if (body === null) {
          limpiarSyncSesion();
          onExpiredRef.current();
          return;
        }
        if (body && typeof body === "object" && "user" in body) {
          ultimoOk = ahora;
          guardarUltimaSync(ahora);
        }
      } catch {
        // Sin conexión o petición abortada: no cerrar sesión por fallo de red.
      } finally {
        enCurso = false;
      }
    }

    function alCambiarVisibilidad() {
      if (document.visibilityState === "visible") void sincronizar();
    }

    void sincronizar();
    document.addEventListener("visibilitychange", alCambiarVisibilidad);
    return () => {
      activo = false;
      controller?.abort();
      document.removeEventListener("visibilitychange", alCambiarVisibilidad);
    };
  }, []);

  return null;
}
