"use client";

import { useRef, useState } from "react";
import { fmtCOP } from "@/lib/utils";

export function useOperacion() {
  const bloqueo = useRef(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [diferencia, setDiferencia] = useState<number | null>(null);

  async function guardar(url: string, method: "POST" | "PATCH", body: Record<string, unknown>) {
    if (bloqueo.current) return false;
    bloqueo.current = true;
    setGuardando(true);
    setError("");
    try {
      const res = await fetch(url, {
        method, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...body, diferenciaConfirmada: diferencia ?? undefined }),
      });
      if (res.ok) return true;
      const datos = await res.json().catch(() => ({}));
      if (datos.codigo === "DIFERENCIA_CAJA" && typeof datos.diferencia === "number") {
        setDiferencia(datos.diferencia);
      } else {
        setError(datos.error ?? `Error ${res.status}`);
      }
      return false;
    } catch {
      setError("Sin conexión. Puedes reintentar desde este formulario.");
      return false;
    } finally {
      bloqueo.current = false;
      setGuardando(false);
    }
  }

  return { guardar, error, guardando, diferencia, descartarDiferencia: () => setDiferencia(null) };
}

export function EstadoOperacion({
  error, guardando, diferencia, texto, disabled,
}: {
  error: string; guardando: boolean; diferencia: number | null; texto: string; disabled?: boolean;
}) {
  return (
    <>
      {error && <p role="alert" className="notice notice-error">{error}</p>}
      {diferencia !== null && (
        <p role="alert" className="notice notice-warning">
          Esta operación deja <strong>{fmtCOP(diferencia)} por conciliar</strong>.
        </p>
      )}
      <button className="btn btn-primary w-full" type="submit" disabled={guardando || disabled}>
        {guardando ? "Guardando…" : diferencia === null ? texto : "Confirmar diferencia y guardar"}
      </button>
    </>
  );
}
