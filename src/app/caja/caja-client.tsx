"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowDownLeft, ArrowUpRight, CircleAlert, RefreshCw, Wallet } from "lucide-react";
import { Empty, Field, LoadingPanel, Modal } from "@/components/admin/ui";
import { EstadoOperacion, useOperacion } from "@/components/operacion";
import { fmtCOP, fmtFecha, uid } from "@/lib/utils";
import type { CajaVista } from "@/server/db/caja";

type Movimiento = CajaVista["movimientos"][number];
type CajaSeleccion = NonNullable<CajaVista["seleccion"]>;
type AccionCaja = { tipo: "abrir" | "registrar_entrega"; operacionId: string }
  | { tipo: "revertir_entrega"; operacionId: string; entrega: Movimiento };

const movimientos: Record<Movimiento["tipo"], string> = {
  apertura: "Apertura de caja", cobro: "Cobro", ajuste_pago: "Corrección de pago",
  anulacion_pago: "Pago anulado", entrega: "Entrega recibida", reversion_entrega: "Entrega revertida",
  correccion_apertura: "Corrección de apertura", ajuste: "Ajuste de caja", cierre_jornada: "Cierre de jornada",
  cierre: "Cierre definitivo", reapertura: "Reapertura de caja",
};

const fechaRegistro = new Intl.DateTimeFormat("es-CO", {
  timeZone: "America/Bogota", dateStyle: "short", timeStyle: "short",
});

function CajaFormulario({ accion, caja, hoy, onClose, onDone }: {
  accion: AccionCaja; caja: CajaSeleccion; hoy: string; onClose: () => void; onDone: (mensaje: string) => void;
}) {
  const op = useOperacion();
  const apertura = accion.tipo === "abrir";
  const entrega = accion.tipo === "registrar_entrega";
  const titulo = apertura ? "Abrir caja" : entrega ? "Registrar entrega" : "Revertir entrega";

  return (
    <Modal title={titulo} onClose={() => { if (!op.guardando) onClose(); }}>
      <p className="font-semibold">{caja.nombre}</p>
      {apertura && <p className="text-muted">Incluye el efectivo y las transferencias pendientes de entrega.</p>}
      {accion.tipo === "revertir_entrega" && (
        <p className="notice notice-warning">Se revertirá la entrega de {fmtCOP(-accion.entrega.monto)} del {fmtFecha(accion.entrega.fecha)}.</p>
      )}
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault();
        const datos = new FormData(e.currentTarget);
        if (await op.guardar("/api/caja", "POST", {
          accion: accion.tipo, cobradorId: caja.cobradorId, operacionId: accion.operacionId,
          monto: datos.get("monto") ?? undefined, fecha: datos.get("fecha") ?? undefined,
          entregaId: accion.tipo === "revertir_entrega" ? accion.entrega.id : undefined,
          motivo: String(datos.get("motivo") ?? "").trim() || undefined,
        })) onDone(apertura ? "Caja abierta." : entrega ? "Entrega registrada." : "Entrega revertida.");
      }}>
        {(apertura || entrega) && (
          <Field label={apertura ? "Saldo de apertura en COP" : "Monto recibido en COP"}>
            <input className="input w-full font-mono-num" type="number" min={apertura ? 0 : 1} step="1"
              inputMode="numeric" name="monto" required defaultValue={apertura ? 0 : undefined}
              onChange={op.descartarDiferencia} />
          </Field>
        )}
        {entrega && <Field label="Fecha en que recibiste la entrega">
          <input className="input w-full" type="date" name="fecha" min={caja.apertura ?? undefined} max={hoy}
            defaultValue={hoy} required onChange={op.descartarDiferencia} />
        </Field>}
        {(!apertura || op.diferencia !== null) && (
          <Field label={entrega && op.diferencia === null ? "Nota (opcional)" : "Motivo"}>
            <input className="input w-full" name="motivo" maxLength={500}
              required={!entrega || op.diferencia !== null} />
          </Field>
        )}
        <EstadoOperacion {...op} texto={titulo} />
      </form>
    </Modal>
  );
}

function Historial({ caja, esAdmin, onRevertir, cambiarPagina }: {
  caja: CajaVista; esAdmin: boolean; onRevertir: (entrega: Movimiento) => void; cambiarPagina: (pagina: number) => void;
}) {
  return (
    <section className="card card-pad space-y-3" aria-labelledby="movimientos-titulo">
      <h2 className="text-lg" id="movimientos-titulo">Movimientos de caja</h2>
      {caja.movimientos.length === 0 && <p className="text-muted">Aún no hay movimientos.</p>}
      <ul className="divide-y divide-line">
        {caja.movimientos.map((m) => {
          const desc = [fmtFecha(m.fecha), m.placa, m.metodo, m.registradoPor].filter(Boolean).join(" · ");
          const Icon = m.monto < 0 ? ArrowUpRight : m.monto > 0 ? ArrowDownLeft : Wallet;
          return (
            <li key={m.id} className="flex flex-wrap items-start gap-2 py-3 sm:gap-3">
              <span className="item-icon max-sm:hidden"><Icon size={18} aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{movimientos[m.tipo]}{m.revertida && <span className="badge ml-1">Revertida</span>}</p>
                <p className="break-words text-sm text-muted">{desc}</p>
                {m.motivo && <p className="break-words text-sm text-muted">{m.motivo}</p>}
                {(m.tipo === "entrega" || m.tipo === "reversion_entrega") && (
                  <p className="text-xs text-muted">Registro {fechaRegistro.format(new Date(m.creadoEn))}</p>
                )}
              </div>
              <div className="max-w-[52%] shrink-0 text-right">
                {(m.monto !== 0 || m.tipo === "apertura") && (
                  <p className={`break-words font-mono-num font-bold ${m.monto > 0 ? "text-positive" : "text-ink"}`}>
                    {m.monto < 0 ? "−" : m.monto > 0 ? "+" : ""}{fmtCOP(Math.abs(m.monto))}
                  </p>
                )}
                {esAdmin && m.tipo === "entrega" && !m.revertida && (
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
  const [accion, setAccion] = useState<{ detalle: AccionCaja; caja: CajaSeleccion } | null>(null);

  useEffect(() => {
    const params = new URLSearchParams({ pagina: String(pagina) });
    if (cobradorId) params.set("cobradorId", cobradorId);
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
  }, [cobradorId, pagina, refrescar]);

  const caja = !cobradorId || datos?.seleccion?.cobradorId === cobradorId ? datos?.seleccion : undefined;
  const historialVisible = datos?.pagina === pagina && caja;
  return (
    <>
      <header className="page-header">
        <div><h1>Caja</h1><p>{esAdmin ? "Consulta los saldos y registra las entregas de cada cobrador." : "Revisa tus cobros, entregas y saldo por entregar."}</p></div>
        <button className="btn btn-ghost" onClick={() => setRefrescar((v) => v + 1)}><RefreshCw size={17} aria-hidden />Actualizar</button>
      </header>
      <div className="max-w-5xl space-y-4">
      {esAdmin && datos && datos.cajas.length > 0 && (
        <div className="card card-pad max-w-md">
          <Field label="Cobrador">
            <select className="input w-full" value={cobradorId || datos.seleccion?.cobradorId || ""} onChange={(e) => {
              setPagina(1);
              setAviso("");
              setCobrador(e.target.value);
            }}>
              {datos.cajas.map((c) => <option key={c.cobradorId} value={c.cobradorId}>
                {c.nombre}{!c.activo || c.rol !== "cobrador" ? " · fuera de servicio" : ""}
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
              <div><h2 className="text-lg">{caja.nombre}</h2><p className="text-sm text-muted">Abierta el {fmtFecha(caja.apertura)}</p></div>
              {esAdmin && <button className="btn btn-primary" onClick={() => setAccion({ detalle: { tipo: "registrar_entrega", operacionId: uid() }, caja })}>
                Registrar entrega
              </button>}
            </div>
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
          </section>
          {historialVisible ? <Historial caja={datos} esAdmin={esAdmin} cambiarPagina={setPagina}
            onRevertir={(entrega) => setAccion({ detalle: { tipo: "revertir_entrega", entrega, operacionId: uid() }, caja })} />
            : <LoadingPanel label="Cargando movimientos…" />}
        </>
      ) : (
        <div className="card card-pad space-y-3">
          <span className="item-icon"><Wallet size={20} aria-hidden /></span>
          <h2 className="text-lg">Caja por abrir</h2>
          {esAdmin && caja.activo === 1 && caja.rol === "cobrador"
            ? <button className="btn btn-primary" onClick={() => setAccion({ detalle: { tipo: "abrir", operacionId: uid() }, caja })}>Abrir caja</button>
            : <p className="text-muted">La apertura se registra desde una cuenta administradora.</p>}
        </div>
      ))}

      {accion && datos && <CajaFormulario accion={accion.detalle} caja={accion.caja} hoy={datos.hoy}
        onClose={() => setAccion(null)} onDone={(mensaje) => {
          setAccion(null);
          setAviso(mensaje);
          setPagina(1);
          setRefrescar((v) => v + 1);
        }} />}
      </div>
    </>
  );
}
