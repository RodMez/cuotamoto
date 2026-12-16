"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, CalendarDays, Car, ChevronRight, CircleDollarSign, Search, X } from "lucide-react";
import { fmtCOP, fmtFecha, hoyBogota, hrefContrato, uid } from "@/lib/utils";
import { ledgerRecientePrimero, panelKpis } from "@/lib/dashboard-math";
import { LedgerTable, type LedgerTablePago, type LedgerTableRow } from "@/components/ledger-table";
import { Empty, ErrorCarga, Field, LoadingPanel } from "@/components/admin/ui";
import { useOperacion } from "@/components/operacion";
import { useDatos } from "@/components/use-datos";
import type { LedgerRow } from "@/server/db/ledger";
import type { Role } from "@/server/db/schema";
import { CorregirDia, CorregirPago, NuevoPago, type AjusteDia, type CobradorPago } from "./formularios-pagos";

type Vehiculo = { id: string; placa: string; alias: string | null; cuotaBase: number };
type Contrato = { id: string; vehicleId: string; clientId: string; fechaInicio: string; saldoInicial: number; activo: number };
type Base = {
  vehicles: Vehiculo[];
  contracts: Contrato[];
  clients: { id: string; nombre: string }[];
  cobradores?: CobradorPago[];
  miCajaCerrada?: boolean;
};
type ContratoVista = Contrato & { placa: string; conductor: string; vehiculo?: Vehiculo };

function normalizar(value: string) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}

function buscar(contrato: ContratoVista, consulta: string) {
  const texto = normalizar(consulta);
  const placa = texto.replace(/[^a-z0-9]/g, "");
  return normalizar(`${contrato.placa} ${contrato.conductor} ${contrato.vehiculo?.alias ?? ""}`).includes(texto)
    || Boolean(placa && normalizar(contrato.placa).replace(/[^a-z0-9]/g, "").includes(placa));
}

function EstadoContrato({ activo }: { activo: number }) {
  return <span className={activo === 1 ? "badge badge-ok" : "badge"}>{activo === 1 ? "Activo" : "Histórico"}</span>;
}

function LedgerPanel({ contrato, rol, contratos, cobradores, miCajaCerrada }: {
  contrato: ContratoVista;
  rol: Role;
  contratos: ContratoVista[];
  cobradores: CobradorPago[];
  miCajaCerrada?: boolean;
}) {
  const hoy = hoyBogota();
  const { datos, error, recargar } = useDatos<{ ledger: LedgerRow[] }>(`/api/ledger?contractId=${encodeURIComponent(contrato.id)}`);
  const ledger = useMemo(() => ledgerRecientePrimero(datos?.ledger ?? []), [datos]);
  const [fecha, setFecha] = useState(hoy);
  const [cuotaInicial, setCuotaInicial] = useState("");
  const [aviso, setAviso] = useState("");
  const [modal, setModal] = useState<
    { tipo: "nuevo"; operacionId: string }
    | { tipo: "pago"; pago: LedgerTablePago; anular: boolean }
    | { tipo: "dia"; dia: LedgerTableRow; accion: AjusteDia }
    | null
  >(null);
  const generacion = useOperacion();
  const esAdmin = rol === "admin";
  const operador = esAdmin || rol === "cobrador";
  const sinCajaDisponible = esAdmin && cobradores.length > 0 && cobradores.every((c) => c.cerrada);
  const permiteCuotaInicial = esAdmin && (!ledger.length || fecha > ledger[0].fecha);
  const { deuda, credito, pend, recaudo } = panelKpis(ledger, { saldoInicial: contrato.saldoInicial, hoy });
  const diaHoy = ledger.find((dia) => dia.fecha === hoy);

  function actualizar(mensaje: string) {
    setModal(null);
    setAviso(mensaje);
    recargar();
  }

  return (
    <div className="space-y-4">
      {aviso && <p className="notice notice-ok" role="status">{aviso}</p>}
      {error && <ErrorCarga error={error} reintentar={recargar} />}
      {!datos && !error && <LoadingPanel label="Cargando saldo e historial…" />}
      {datos && (
        <>
          <div className="balance-card">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-4 xl:grid-cols-[1.2fr_1fr_1fr]">
              <div className="col-span-2 xl:col-span-1">
                <dt className="metric-label">Deuda total</dt>
                <dd className="metric-value mt-1" data-large>{fmtCOP(deuda)}</dd>
              </div>
              <div>
                <dt className="metric-label">Cuota de hoy</dt>
                <dd className="metric-value mt-1">{diaHoy ? fmtCOP(diaHoy.cuotaDia) : "—"}</dd>
                {diaHoy?.exento && <dd className="text-sm text-[#cde1d5]">Día exento</dd>}
              </div>
              <div>
                <dt className="metric-label">Saldo a favor</dt>
                <dd className="metric-value mt-1">{fmtCOP(credito)}</dd>
              </div>
            </dl>
            {miCajaCerrada || sinCajaDisponible ? (
              <p className="notice notice-warning mt-5">
                {miCajaCerrada ? "Tu caja está cerrada. Solicita la reapertura al administrador."
                  : "Las cajas de los cobradores activos están cerradas."}{" "}
                <Link href="/caja" className="font-semibold underline">Ir a Caja</Link>
              </p>
            ) : operador && (
              <button
                className="btn btn-accent mt-5 !min-h-12 w-full sm:w-auto"
                onClick={() => { setAviso(""); setModal({ tipo: "nuevo", operacionId: uid() }); }}
              >
                <CircleDollarSign size={19} aria-hidden /> Registrar pago
              </button>
            )}
          </div>

          <section className="card overflow-hidden" aria-labelledby="historial-titulo">
            <header className="card-pad flex flex-wrap items-baseline justify-between gap-x-5 gap-y-2">
              <h3 className="text-lg" id="historial-titulo">Historial del contrato</h3>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
                <span><strong className="text-ink">{pend}</strong> de {ledger.length} días pendientes</span>
                <span>Recaudo del mes <strong className="text-ink">{fmtCOP(recaudo)}</strong></span>
              </div>
            </header>
            {ledger.length ? (
              <LedgerTable
                rows={ledger}
                onPago={operador ? (pago) => setModal({ tipo: "pago", pago, anular: false }) : undefined}
                onAnular={esAdmin ? (pago) => setModal({ tipo: "pago", pago, anular: true }) : undefined}
                onAjuste={operador ? (dia, accion) => setModal({ tipo: "dia", dia, accion }) : undefined}
              />
            ) : (
              <div className="px-4 pb-4">
                <Empty title="Sin días registrados" hint={operador ? "Puedes registrar el primer pago o generar los días." : undefined} />
              </div>
            )}
          </section>

          {operador && (
            <details className="card">
              <summary className="cursor-pointer px-4 py-3.5 font-semibold text-primary">Generar días manualmente</summary>
              <form className="flex flex-wrap items-end gap-3 border-t border-line px-4 py-4" onSubmit={async (e) => {
                e.preventDefault();
                if (await generacion.guardar("/api/ledger", "POST", {
                  contractId: contrato.id, fecha, cuotaDia: permiteCuotaInicial && cuotaInicial ? cuotaInicial : undefined,
                })) actualizar("Días actualizados.");
              }}>
                <Field label="Generar hasta">
                  <input className="input" type="date" value={fecha} required
                    max={esAdmin ? undefined : hoy} onChange={(e) => setFecha(e.target.value)} />
                </Field>
                {permiteCuotaInicial && (
                  <Field label="Cuota inicial (opcional)">
                    <input className="input font-mono-num" type="number" min="1" step="1" inputMode="numeric"
                      value={cuotaInicial} onChange={(e) => setCuotaInicial(e.target.value)} />
                  </Field>
                )}
                <button className="btn btn-ghost" disabled={generacion.guardando}>Generar días</button>
                {generacion.error && <p role="alert" className="notice notice-error w-full">{generacion.error}</p>}
              </form>
            </details>
          )}
        </>
      )}

      {modal?.tipo === "nuevo" && (
        <NuevoPago contractId={contrato.id} placa={contrato.placa} conductor={contrato.conductor}
          cuota={diaHoy?.cuotaDia ?? contrato.vehiculo?.cuotaBase ?? 17000}
          deuda={deuda} hoy={hoy} cobradores={cobradores} operacionId={modal.operacionId}
          onClose={() => setModal(null)} onDone={actualizar} />
      )}
      {modal?.tipo === "pago" && (
        <CorregirPago pago={modal.pago} contractId={contrato.id} contratos={contratos.map((ct) => ({
          id: ct.id, nombre: `${ct.placa} · ${ct.conductor} · ${fmtFecha(ct.fechaInicio)}`,
        }))}
          esAdmin={esAdmin} anular={modal.anular} onClose={() => setModal(null)} onDone={actualizar} />
      )}
      {modal?.tipo === "dia" && (
        <CorregirDia dia={modal.dia} contractId={contrato.id} accion={modal.accion}
          onClose={() => setModal(null)} onDone={actualizar} />
      )}
    </div>
  );
}

export default function DashboardClient({ rol }: { rol: Role }) {
  const { datos, error, recargar } = useDatos<Base>("/api/vehicles");
  const id = useSearchParams().get("contrato");
  const [consulta, setConsulta] = useState("");
  const campo = useRef<HTMLInputElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const seleccionAnterior = useRef<string | null>(null);
  const hoy = hoyBogota();
  const contratos = useMemo(() => {
    if (!datos) return [];
    const vehiculos = new Map(datos.vehicles.map((v) => [v.id, v]));
    const clientes = new Map(datos.clients.map((c) => [c.id, c.nombre]));
    return datos.contracts.map((ct) => {
      const vehiculo = vehiculos.get(ct.vehicleId);
      return { ...ct, vehiculo, placa: vehiculo?.placa ?? "Vehículo sin placa", conductor: clientes.get(ct.clientId) ?? "Sin conductor" };
    }).sort((a, b) => b.activo - a.activo || a.placa.localeCompare(b.placa) || b.fechaInicio.localeCompare(a.fechaInicio));
  }, [datos]);
  const contrato = contratos.find((ct) => ct.id === id);
  const seleccionado = contrato?.id ?? null;
  const resultados = contratos.filter((ct) => buscar(ct, consulta));

  useEffect(() => {
    if (seleccionAnterior.current === seleccionado) return;
    seleccionAnterior.current = seleccionado;
    if (window.matchMedia?.("(max-width: 1199px)").matches) window.scrollTo(0, 0);
    if (seleccionado) titulo.current?.focus({ preventScroll: true });
    else campo.current?.focus({ preventScroll: true });
  }, [seleccionado]);

  return (
    <>
      <header className="page-header">
        <div>
          <h1>Cobros</h1>
          <p>{rol === "viewer" ? "Consulta el saldo y los movimientos de cada contrato." : "Consulta el saldo de un vehículo y registra su pago."}</p>
        </div>
        <time className="page-date" dateTime={hoy}><CalendarDays size={16} aria-hidden />{fmtFecha(hoy, "full")}</time>
      </header>
      {!datos && !error && <LoadingPanel label="Cargando contratos…" />}
      {error && <ErrorCarga error={error} reintentar={recargar} />}
      {datos && (
        <>
          {id && !contrato && <p role="status" className="notice notice-warning mb-4">Ese contrato ya no está disponible. Selecciona otro en la lista.</p>}
          <div className="collection-layout" data-selected={Boolean(contrato) || undefined}>
            <section className="card contract-picker" aria-labelledby="contratos-titulo">
              <div className="card-pad !pb-3 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h2 id="contratos-titulo" className="text-lg">Contratos</h2>
                  <span className="text-sm font-semibold text-muted" aria-live="polite">{resultados.length} {resultados.length === 1 ? "resultado" : "resultados"}</span>
                  {!contrato && contratos.length > 0 && (
                    <span className="hidden min-[1200px]:inline text-sm text-muted">Selecciona un contrato para consultar su saldo e historial.</span>
                  )}
                </div>
                <div className="relative w-full sm:w-72">
                  <Search className="pointer-events-none absolute left-3 top-3.5 text-muted" size={17} aria-hidden />
                  <input ref={campo} id="buscar-contrato" className="input !pl-9 !pr-11" value={consulta}
                    aria-label="Buscar por placa, alias o conductor" placeholder="Placa, alias o conductor"
                    autoComplete="off" onChange={(e) => setConsulta(e.target.value)} />
                  {consulta && (
                    <button type="button" className="btn-icon absolute inset-y-0 right-0" aria-label="Limpiar búsqueda"
                      onClick={() => { setConsulta(""); campo.current?.focus(); }}>
                      <X size={16} aria-hidden />
                    </button>
                  )}
                </div>
              </div>

              {resultados.length ? (
                <ul className="contract-list scroll-thin">
                  {resultados.map((ct) => (
                    <li key={ct.id}>
                      <Link className="contract-link" href={hrefContrato(ct.id)} scroll={false}
                        aria-current={ct.id === seleccionado ? "page" : undefined}>
                        <span className="item-icon"><Car size={20} aria-hidden /></span>
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-1.5"><strong>{ct.placa}</strong><EstadoContrato activo={ct.activo} /></span>
                          <span className="block break-words text-[0.95rem]">{ct.conductor}</span>
                          <span className="block break-words text-sm text-muted">
                            {ct.vehiculo?.alias ? `${ct.vehiculo.alias} · ` : ""}Desde {fmtFecha(ct.fechaInicio)}
                          </span>
                        </span>
                        <ChevronRight className="shrink-0 text-muted" size={17} aria-hidden />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="px-4 pb-4">
                  {contratos.length ? <Empty title="No hay coincidencias" hint="Prueba con otra placa o nombre." />
                    : <Empty title="Aún no hay contratos" action={rol === "admin" && <Link className="btn btn-ghost" href="/admin">Ir a Administración</Link>} />}
                </div>
              )}
            </section>

            {contrato && (
              <section className="min-w-0 space-y-4" aria-labelledby="contrato-titulo">
                <Link className="btn btn-text -ml-2 min-[1200px]:hidden" href="/" scroll={false}>
                  <ArrowLeft size={18} aria-hidden /> Volver a contratos
                </Link>
                <div className="card card-pad flex flex-wrap items-center gap-3">
                  <span className="item-icon item-icon-lg"><Car size={26} aria-hidden /></span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="break-words text-2xl" ref={titulo} tabIndex={-1} id="contrato-titulo">{contrato.placa}</h2>
                      <EstadoContrato activo={contrato.activo} />
                    </div>
                    <p className="break-words font-semibold">{contrato.conductor}{contrato.vehiculo?.alias && ` · ${contrato.vehiculo.alias}`}</p>
                    <p className="text-sm text-muted">
                      Desde <time dateTime={contrato.fechaInicio}>{fmtFecha(contrato.fechaInicio)}</time>
                      {contrato.saldoInicial !== 0 && ` · Saldo inicial ${fmtCOP(contrato.saldoInicial)}`}
                    </p>
                  </div>
                </div>
                <LedgerPanel key={contrato.id} contrato={contrato} rol={rol} contratos={contratos}
                  cobradores={rol === "admin" ? datos.cobradores ?? [] : []} miCajaCerrada={datos.miCajaCerrada} />
              </section>
            )}
          </div>
        </>
      )}
    </>
  );
}
