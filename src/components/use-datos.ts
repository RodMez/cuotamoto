"use client";

import { useEffect, useState } from "react";

type Resultado<T> = { intento: number; url: string } & ({ datos: T; error?: never } | { error: string; datos?: never });

export function useDatos<T>(url: string | null) {
  const [intento, setIntento] = useState(0);
  const [resultado, setResultado] = useState<Resultado<T> | null>(null);

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    async function cargar(endpoint: string) {
      try {
        const res = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
        if (res.status === 401) throw new Error("Tu sesión venció. Inicia sesión de nuevo.");
        const datos = await res.json().catch(() => null);
        if (!res.ok || !datos) throw new Error(datos?.error ?? "No se pudo cargar la información.");
        if (!controller.signal.aborted) setResultado({ intento, url: endpoint, datos });
      } catch (error) {
        if (controller.signal.aborted) return;
        setResultado({
          intento, url: endpoint, error: error instanceof TypeError ? "Sin conexión. Inténtalo otra vez."
            : error instanceof Error ? error.message : "No se pudo cargar la información.",
        });
      }
    }
    void cargar(url);
    return () => controller.abort();
  }, [intento, url]);

  const actual = resultado?.intento === intento && resultado.url === url ? resultado : null;
  return { datos: actual?.datos, error: actual?.error, recargar: () => setIntento((value) => value + 1) };
}
