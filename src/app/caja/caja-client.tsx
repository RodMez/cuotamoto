"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowDownLeft, ArrowUpRight, CalendarCheck, CircleAlert, Ellipsis, History, LockKeyhole, PencilLine,
  RefreshCw, SlidersHorizontal, Wallet,
} from "lucide-react";
import { Empty, Field, LoadingPanel } from "@/components/admin/ui";
import { fmtCOP, fmtFecha, uid } from "@/lib/utils";
import type { CajaVista } from "@/server/db/caja";
import type { AccionCaja } from "@/server/db/operaciones-caja";
import { CajaFormulario, ResumenArqueo, type Movimiento, type SolicitudCaja } from "./formulario-caja";

const movimientos: Record<Movimiento["tipo"], string> = {
  apertura: "Apertura de caja", cobro: "Cobro", ajuste_pago: "Corrección de pago",
  anulacion_pago: "Pago anulado", entrega: "Entrega recibida", reversion_entrega: "Entrega revertida",
  correccion_apertura: "Corrección de apertura", ajuste: "Ajuste de caja", cierre_jornada: "Cierre de jornada",
  cierre: "Cierre definitivo", reapertura: "Reapertura de caja",
};

const fechaRegistro = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota", dateStyle: "short", timeStyle: "short",
});

function MasAcciones({ iniciar, verCierres }: {
  iniciar: (tipo: AccionCaja) => void; verCierres: () => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!abierto) return;
    function cerrar(e: PointerEvent) {
      if (!panel.current?.contains(e.target as Node)) setAbierto(false);
    }
    document.addEventListener("pointerdown", cerrar);
    return () => document.removeEventListener("pointerdown", cerrar);
  }, [abierto]);

  return (
    <div className="relative" ref={panel} onKeyDown={(e) => {
      if (e.key === "Escape") { setAbierto(false); boton.current?.focus(); }
    }}>
      <button ref={boton} className="btn btn-ghost h-full px-3!" aria-label="Más acciones de caja" aria-expanded={abierto}
        onClick={() => setAbierto(!abierto)}>
        <Ellipsis size={20} aria-hidden />
      </button>
      {abierto && <div className="card absolute right-0 z-10 mt-2 grid w-60 p-1.5 shadow-lg" onClick={() => {
        setAbierto(false);
        boton.current?.focus();
      }}>
        <button className="btn btn-text !justify-start" onClick={() => iniciar("corregir_apertura")}>
          <PencilLine size={17} aria-hidden />Corregir apertura
        </button>
        <button className="btn btn-text !justify-start" onClick={() => iniciar("ajustar")}>
          <SlidersHorizontal size={17} aria-hidden />Realizar ajuste
        </button>
        <button className="btn btn-text !justify-start" onClick={verCierres}>
          <History size={17} aria-hidden />Historial de cierres
        </button>
        <div className="mt-1 border-t border-line pt-1">
          <button className="btn btn-text w-full !justify-start text-negative!" onClick={() => iniciar("cerrar")}>
            <LockKeyhole size={17} aria-hidden />Cerrar caja
          </button>
        </div>
      </div>}
    </div>
  );
}

function Historial({ caja, esAdmin, onRevertir, cambiarPagina }: {
  caja: CajaVista; esAdmin: boolean; onRevertir: (entrega: Movimiento) => void; cambiarPagina: (pagina: number) => void;
}) {
  return (
    <section className="card card-pad space-y-3" aria-labelledby="movimientos-titulo">
      <h2 className="text-lg" id="movimientos-titulo">{caja.soloCierres ? "Historial de cierres" : "Movimientos de caja"}</h2>
      {caja.movimientos.length === 0 && <p className="text-muted">{caja.soloCierres ? "Aún no hay cierres." : "Aún no hay movimientos."}</p>}
      <ul className="divide-y divide-line">
        {caja.movimientos.map((m) => {
          const desc = [fmtFecha(m.fecha), m.placa, m.metodo, m.registradoPor].filter(Boolean).join(" · ");
          const Icon = m.arqueo ? CalendarCheck : m.monto < 0 ? ArrowUpRight : m.monto > 0 ? ArrowDownLeft : Wallet;
          return (
            <li key={m.id} className="flex flex-wrap items-start gap-2 py-3 sm:gap-3">
              <span className="item-icon max-sm:hidden"><Icon size={18} aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{movimientos[m.tipo]}{m.revertida && <span className="badge ml-1">Revertida</span>}</p>
                <p className="break-words text-sm text-muted">{desc}</p>
                {m.motivo && <p className="break-words text-sm text-muted">{m.motivo}</p>}
                {m.tipo !== "cobro" && <p className="text-xs text-muted">
                  Registro {fechaRegistro.format(new Date(m.creadoEn))}
                </p>}
                {m.arqueo && <details className="mt-2 max-w-lg" open={caja.soloCierres}>
                  <summary className="cursor-pointer py-1 text-sm font-semibold text-primary">
                    Arqueo · {fmtCOP(Math.abs(m.arqueo.saldo))} {m.arqueo.saldo < 0 ? "por conciliar" : "por entregar"}
                  </summary>
                  <ResumenArqueo arqueo={m.arqueo} />
                </details>}
              </div>
              <div className="max-w-[52%] shrink-0 text-right">
                {(m.monto !== 0 || m.tipo === "apertura") && (
                  <p className={`break-words font-mono-num font-bold ${m.monto > 0 ? "text-positive" : "text-ink"}`}>
                    {m.monto < 0 ? "−" : m.monto > 0 ? "+" : ""}{fmtCOP(Math.abs(m.monto))}
                  </p>
                )}
                {esAdmin && !caja.seleccion?.cerrada && m.tipo === "entrega" && !m.revertida && (
                  <button className="ledger-action mt-1" onClick={() => onRevertir(m)}>Revertir entrega</button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
      {(caja.pagina > 1 || caja.hayMas) && (
        <nav className="flex flex-wrap items-center gap-2" aria-label="Páginas de movimientos">
          <span className="mr-auto text-sm text-muted">Página {caja.pagina}</span>
          <button className="btn btn-ghost" disabled={caja.pagina <= 1} onClick={() => cambiarPagina(caja.pagina - 1)}>Anterior</button>
          <button className="btn btn-ghost" disabled={!caja.hayMas} onClick={() => cambiarPagina(caja.pagina + 1)}>Siguiente</button>
        </nav>
      )}
    </section>
  );
}

export function CajaClient({ esAdmin }: { esAdmin: boolean }) {
  const [datos, setDatos] = useState<CajaVista | null>(null);
  const [cobradorId, setCobrador] = useState("");
  const [pagina, setPagina] = useState(1);
  const [refrescar, setRefrescar] = useState(0);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [accion, setAccion] = useState<SolicitudCaja | null>(null);
  const [soloCierres, setSoloCierres] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams({ pagina: String(pagina) });
    if (cobradorId) params.set("cobradorId", cobradorId);
    if (soloCierres) params.set("vista", "cierres");
    let pendiente: AbortController | undefined;
    function cargar() {
      pendiente?.abort();
      const ctrl = new AbortController();
      pendiente = ctrl;
      void fetch(`/api/caja?${params}`, { cache: "no-store", signal: ctrl.signal })
        .then(async (res) => {
          const json = await res.json();
          if (!res.ok) throw new Error(json.error ?? `Error ${res.status}`);
          if (!ctrl.signal.aborted) {
            setError("");
            setDatos(json);
          }
        }).catch((e: unknown) => {
          if (!ctrl.signal.aborted) setError(e instanceof Error ? e.message : "No se pudo cargar Caja");
        });
    }
    cargar();
    window.addEventListener("focus", cargar);
    return () => {
      pendiente?.abort();
      window.removeEventListener("focus", cargar);
    };
  }, [cobradorId, pagina, refrescar, soloCierres]);

  const caja = !cobradorId || datos?.seleccion?.cobradorId === cobradorId ? datos?.seleccion : undefined;
  const historialVisible = datos?.pagina === pagina && datos.soloCierres === soloCierres && caja;
  const activo = caja?.activo === 1 && caja.rol === "cobrador";
  const corte = datos?.corteHoy;
  const cambioTrasCorte = corte && caja && (caja.saldo !== corte.saldo || caja.entregadoHoy !== corte.entregado
    || caja.cobradoHoy !== corte.cobros.reduce((total, cobro) => total + cobro.monto, 0));
  function cambiarVista(cierres: boolean) {
    setPagina(1);
    setSoloCierres(cierres);
  }
  function iniciar(tipo: AccionCaja, entrega?: Movimiento) {
    if (!caja || !datos) return;
    setAccion({ tipo, operacionId: uid(), caja, entrega, hoy: datos.hoy, arqueo: datos.arqueo });
  }
  return (
    <>
      <header className="page-header">
        <div><h1>Caja</h1><p>{esAdmin ? "Gestiona las entregas, los ajustes y los cierres de cada cobrador." : "Revisa tus cobros, entregas y saldo por entregar."}</p></div>
        <button className="btn btn-ghost" onClick={() => setRefrescar((v) => v + 1)}><RefreshCw size={17} aria-hidden />Actualizar</button>
      </header>
      <div className="max-w-5xl space-y-4">
      {esAdmin && datos && datos.cajas.length > 0 && (
        <div className="card card-pad max-w-md">
          <Field label="Cobrador">
            <select className="input w-full" value={cobradorId || datos.seleccion?.cobradorId || ""} onChange={(e) => {
              cambiarVista(false);
              setAviso("");
              setCobrador(e.target.value);
            }}>
              {datos.cajas.map((c) => <option key={c.cobradorId} value={c.cobradorId}>
                {c.nombre}{c.cerrada ? " · cerrada" : ""}{!c.activo || c.rol !== "cobrador" ? " · fuera de servicio" : ""}
              </option>)}
            </select>
          </Field>
        </div>
      )}

      {aviso && <p className="notice notice-ok" role="status">{aviso}</p>}
      {error && <p className="notice notice-error" role="alert">{error}</p>}
      {!error && !caja && (datos?.cajas.length === 0
        ? <Empty title="Aún no hay cajas" hint={esAdmin ? "Crea un usuario cobrador para abrir su caja." : "Tu administrador puede ayudarte con la apertura."}
          action={esAdmin && <Link className="btn btn-ghost" href="/admin">Ir a Administración</Link>} />
        : <LoadingPanel label="Cargando caja…" />)}

      {caja && datos && (caja.apertura ? (
        <>
          <section className="space-y-3" aria-label="Resumen de caja">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="break-words text-lg">{caja.nombre}</h2>
                  <span className={caja.cerrada ? "badge" : "badge badge-ok"}>{caja.cerrada ? "Cerrada" : "Abierta"}</span>
                </div>
                <p className="text-sm text-muted">Apertura del {fmtFecha(caja.apertura)} · {fmtCOP(caja.montoApertura)}</p>
              </div>
              {esAdmin && !caja.cerrada && (
                <div className="ml-auto flex w-full justify-end gap-2 sm:w-auto">
                  <button className="btn btn-primary max-sm:flex-auto max-sm:px-2! max-sm:text-sm!"
                    onClick={() => iniciar("registrar_entrega")}>Registrar entrega</button>
                  {!corte && <button className="btn btn-ghost max-sm:flex-auto max-sm:px-2! max-sm:text-sm!"
                    onClick={() => iniciar("cerrar_jornada")}>
                    <CalendarCheck size={17} aria-hidden className="max-sm:hidden" />Cerrar jornada
                  </button>}
                  <MasAcciones key={caja.cobradorId} iniciar={iniciar} verCierres={() => cambiarVista(true)} />
                </div>
              )}
              {esAdmin && caja.cerrada && activo && (
                <button className="btn btn-primary" onClick={() => iniciar("reabrir")}>Reabrir caja</button>
              )}
            </div>
            {caja.cerrada && <p className="notice notice-warning">
              {esAdmin && !activo ? "Para reabrir la caja se necesita un cobrador activo."
                : "Caja cerrada. Los cobros y movimientos están bloqueados hasta la reapertura."}
            </p>}
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-[1.45fr_1fr_1fr]">
              <div className="balance-card col-span-2 lg:col-span-1">
                <dt className="metric-label">Saldo por entregar</dt>
                <dd className="metric-value mt-1" data-large>{fmtCOP(Math.max(0, caja.saldo))}</dd>
              </div>
              <div className="card card-pad">
                <dt className="metric-label">Cobrado hoy</dt>
                <dd className="metric-value mt-1">{fmtCOP(caja.cobradoHoy)}</dd>
                {caja.apertura === datos.hoy && <dd className="mt-1 text-xs text-muted">Desde la apertura</dd>}
              </div>
              <div className="card card-pad">
                <dt className="metric-label">Entregado hoy</dt>
                <dd className="metric-value mt-1">{fmtCOP(caja.entregadoHoy)}</dd>
              </div>
            </dl>
            {caja.saldo < 0 && (
              <div className="notice notice-warning flex items-center gap-2">
                <CircleAlert size={19} aria-hidden /><span>Por conciliar</span><strong className="ml-auto">{fmtCOP(-caja.saldo)}</strong>
              </div>
            )}
            {corte && <p className="notice notice-ok">
              Jornada cerrada hoy. El saldo al corte fue de {fmtCOP(corte.saldo)}.
              {cambioTrasCorte && " Los importes cambiaron después del corte."}
            </p>}
          </section>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Ver historial de caja">
            <button className={soloCierres ? "btn btn-ghost" : "btn btn-primary"} aria-pressed={!soloCierres}
              onClick={() => cambiarVista(false)}>Movimientos</button>
            <button className={soloCierres ? "btn btn-primary" : "btn btn-ghost"} aria-pressed={soloCierres}
              onClick={() => cambiarVista(true)}>Historial de cierres</button>
          </div>
          {historialVisible ? <Historial caja={datos} esAdmin={esAdmin} cambiarPagina={setPagina}
            onRevertir={(entrega) => iniciar("revertir_entrega", entrega)} />
            : <LoadingPanel label="Cargando movimientos…" />}
        </>
      ) : (
        <div className="card card-pad space-y-3">
          <span className="item-icon"><Wallet size={20} aria-hidden /></span>
          <h2 className="text-lg">Caja por abrir</h2>
          {esAdmin && activo
            ? <button className="btn btn-primary" onClick={() => iniciar("abrir")}>Abrir caja</button>
            : <p className="text-muted">La apertura se registra desde una cuenta administradora.</p>}
        </div>
      ))}

      {accion && <CajaFormulario solicitud={accion}
        onClose={() => setAccion(null)} onDone={(mensaje) => {
          setAccion(null);
          setAviso(mensaje);
          cambiarVista(accion.tipo === "cerrar_jornada" || accion.tipo === "cerrar" || accion.tipo === "reabrir");
          setRefrescar((v) => v + 1);
        }} />}
      </div>
    </>
  );
}
