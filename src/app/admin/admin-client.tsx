"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Bike, CalendarMinus, FileText, LayoutDashboard, Plus, RefreshCw, Search,
  TrendingUp, TriangleAlert, UserRoundCog, Users, Wallet,
} from "lucide-react";
import { fmtCOP } from "@/lib/utils";
import { useAdminData } from "@/components/admin/useAdminData";
import { useToast, ToastProvider } from "@/components/admin/Toast";
import { AjusteModal, ClienteForm, ContratoWizard, MotoForm, OmisionesPanel, UserEditModal, UsuarioForm, delJSON, nombreUsuario, patchJSON } from "@/components/admin/Forms";
import { AreaTrend, Donut, TopBars } from "@/components/admin/Charts";
import { Bullet, KpiCard } from "@/components/admin/Kpi";
import { ClientsTable, ContractsTable, FleetTable, UsersTable } from "@/components/admin/Tables";
import { Confirm, Modal } from "@/components/admin/ui";
import type { AdminSnapshot, Usuario } from "@/components/admin/types";

const secciones = [
  { id: "resumen", label: "Resumen", Icon: LayoutDashboard },
  { id: "motos", label: "Motos", Icon: Bike },
  { id: "conductores", label: "Conductores", Icon: Users },
  { id: "contratos", label: "Contratos", Icon: FileText },
  { id: "omisiones", label: "Omisiones", Icon: CalendarMinus },
  { id: "usuarios", label: "Usuarios", Icon: UserRoundCog },
] as const;

type Seccion = (typeof secciones)[number]["id"];
type Alta = Exclude<Seccion, "resumen" | "omisiones">;
type Filtro = "todos" | "pendientes" | "aldia";

const filtros: { id: Filtro; label: string }[] = [
  { id: "todos", label: "Todos" }, { id: "pendientes", label: "Con mora" }, { id: "aldia", label: "Al día" },
];

const listados = {
  motos: { nombre: "Motos", crear: "Nueva moto", buscar: "Placa o alias" },
  conductores: { nombre: "Conductores", crear: "Nuevo conductor", buscar: "Nombre o teléfono" },
  contratos: { nombre: "Contratos", crear: "Nuevo contrato", buscar: "Placa o conductor" },
  usuarios: { nombre: "Usuarios", crear: "Nuevo usuario", buscar: "Nombre, correo, teléfono o rol" },
};

function Resumen({ datos, cargando, meta, setMeta, crear, verOmisiones }: {
  datos: AdminSnapshot; cargando: boolean; meta: string; setMeta: (meta: string) => void;
  crear: (alta: Alta) => void; verOmisiones: () => void;
}) {
  const pendientes = datos.contratosActivos.filter((ct) => (datos.healthByContract[ct.id]?.diasPend ?? 0) > 0).length;

  return (
    <div className="space-y-4">
      <section aria-label="Indicadores de la operación" className="grid grid-cols-2 gap-2.5 xl:grid-cols-4 xl:gap-3">
        <KpiCard label="Deuda de la flota" value={fmtCOP(datos.deudaTotal)} sub={`${datos.contratosActivos.length} contratos activos`}
          icon={<Wallet size={20} />} accent="red" loading={cargando} />
        <KpiCard label="Recaudo del mes" value={fmtCOP(datos.recaudoMesTotal)}
          icon={<TrendingUp size={20} />} accent="green" loading={cargando} />
        <KpiCard label="Días pendientes" value={String(datos.diasPendTotal)} sub={`${pendientes} contratos con mora`}
          icon={<TriangleAlert size={20} />} accent="amber" loading={cargando} />
        <KpiCard label="Motos libres" value={String(datos.motosLibres.length)} sub={`${datos.motosOcupadas.length} ocupadas · ${datos.vehs.length} en total`}
          icon={<Bike size={20} />} loading={cargando} />
      </section>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="card card-pad"><AreaTrend data={datos.serieDeuda14d} title="Recaudo diario · últimos 14 días" /></div>
        <div className="card card-pad space-y-5">
          <Donut ok={datos.contratosActivos.length - pendientes} pend={pendientes} title="Estado de los contratos" />
          <div className="space-y-2 border-t border-line pt-4">
            <Bullet label="Meta de recaudo mensual" value={datos.recaudoMesTotal} target={Number(meta) || 1} />
            <label className="flex flex-wrap items-center gap-2 text-sm text-muted">
              Meta en COP <input className="input max-w-36 font-mono-num" type="number" min="1" step="1"
                inputMode="numeric" value={meta} onChange={(e) => setMeta(e.target.value)} />
            </label>
          </div>
        </div>
        <div className="card card-pad flex flex-col gap-3">
          <TopBars title="Mayores deudas por moto"
            items={datos.topDeudores.map((t) => ({ label: t.placa, sub: t.cliente, value: t.deuda }))} />
          <Link href="/pendientes" className="btn btn-ghost self-start">Ver pendientes</Link>
        </div>
        <section className="card card-pad space-y-3">
          <h2 className="text-lg">Acciones rápidas</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            <button className="btn btn-ghost" onClick={() => crear("motos")}><Plus size={17} aria-hidden />Nueva moto</button>
            <button className="btn btn-ghost" onClick={() => crear("conductores")}><Plus size={17} aria-hidden />Nuevo conductor</button>
            <button className="btn btn-ghost" onClick={() => crear("contratos")}><Plus size={17} aria-hidden />Nuevo contrato</button>
            <button className="btn btn-ghost" onClick={verOmisiones}><CalendarMinus size={17} aria-hidden />Omisiones</button>
          </div>
        </section>
      </div>
    </div>
  );
}

function Administracion() {
  const { snapshot, usuarios, loading, refreshing, error, lastUpdated, refresh } = useAdminData();
  const { push } = useToast();
  const [seccion, setSeccion] = useState<Seccion>("resumen");
  const [consulta, setConsulta] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [meta, setMeta] = useState("500000");
  const [alta, setAlta] = useState<Alta | null>(null);
  const [ajuste, setAjuste] = useState<string | null>(null);
  const [edicion, setEdicion] = useState<Usuario | null>(null);
  const [confirmacion, setConfirmacion] = useState<{ usuario: Usuario; tipo: "estado" | "borrar" } | null>(null);
  const [errorUsuario, setErrorUsuario] = useState("");
  const [guardando, setGuardando] = useState(false);
  const seccionListado = seccion === "resumen" || seccion === "omisiones" ? null : seccion;
  const listado = seccionListado && listados[seccionListado];
  const accionUsuario = confirmacion?.tipo === "borrar" ? "Borrar" : confirmacion?.usuario.activo === 1 ? "Desactivar" : "Reactivar";

  function cambiarSeccion(siguiente: Seccion) {
    setSeccion(siguiente);
    setConsulta("");
  }

  function confirmado(usuario: Usuario, tipo: "estado" | "borrar") {
    setErrorUsuario("");
    setConfirmacion({ usuario, tipo });
  }

  function altaGuardada() {
    setAlta(null);
    void refresh(true);
  }

  async function confirmarUsuario() {
    if (!confirmacion || guardando) return;
    const { usuario, tipo } = confirmacion;
    setErrorUsuario("");
    setGuardando(true);
    try {
      if (tipo === "borrar") await delJSON(`/api/admin/users?id=${encodeURIComponent(usuario.id)}`);
      else await patchJSON("/api/admin/users", { userId: usuario.id, activo: usuario.activo === 1 ? 0 : 1 });
      push("ok", `${nombreUsuario(usuario)}: ${tipo === "borrar" ? "usuario borrado" : usuario.activo === 1 ? "acceso bloqueado" : "acceso reactivado"}.`);
      setConfirmacion(null);
      void refresh(true);
    } catch (e) {
      setErrorUsuario(e instanceof Error ? e.message : "No se pudo guardar el cambio.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <>
      <header className="page-header">
        <div><h1>Administración</h1><p>Gestiona la flota, los contratos y los accesos a Rodavía.</p></div>
        <div className="flex flex-wrap items-center gap-2">
          {lastUpdated && <span className="text-sm text-muted">Actualizado {lastUpdated}</span>}
          <button className="btn btn-ghost" disabled={loading || refreshing} onClick={() => void refresh(true)}>
            <RefreshCw size={16} aria-hidden />{refreshing ? "Actualizando…" : "Actualizar"}
          </button>
        </div>
      </header>
      <nav className="admin-sections mb-4" aria-label="Secciones de Administración">
        {secciones.map(({ id, label, Icon }) => (
          <button className="btn" key={id} type="button" aria-pressed={seccion === id} onClick={() => cambiarSeccion(id)}>
            <Icon size={16} aria-hidden />{label}
          </button>
        ))}
      </nav>

      {error && (
        <div className="notice notice-error mb-4 flex flex-wrap items-center justify-between gap-2">
          <p role="alert">{error}</p><button className="btn btn-ghost" onClick={() => void refresh(false)}>Reintentar</button>
        </div>
      )}

      {seccion === "resumen" && <Resumen datos={snapshot} cargando={loading} meta={meta} setMeta={setMeta}
        crear={setAlta} verOmisiones={() => cambiarSeccion("omisiones")} />}
      {listado && seccionListado && (
        <section className="card overflow-hidden">
          <header className="card-pad space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl">{listado.nombre}</h2>
              <button className="btn btn-primary" onClick={() => setAlta(seccionListado)}>
                <Plus size={18} aria-hidden />{listado.crear}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative w-full sm:max-w-xs">
                <Search className="pointer-events-none absolute left-3 top-3.5 text-muted" size={17} aria-hidden />
                <input className="input !pl-9" placeholder={listado.buscar} value={consulta}
                  aria-label={`Buscar en ${listado.nombre.toLowerCase()}`} onChange={(e) => setConsulta(e.target.value)} />
              </div>
              {seccion === "contratos" && (
                <div className="admin-filter flex flex-wrap gap-1.5" role="group" aria-label="Estado del contrato">
                  {filtros.map(({ id, label }) => (
                    <button className="btn btn-ghost" key={id} aria-pressed={filtro === id} onClick={() => setFiltro(id)}>{label}</button>
                  ))}
                </div>
              )}
            </div>
          </header>
          {seccion === "motos" && <FleetTable vehs={snapshot.vehs} cts={snapshot.cts} health={snapshot.healthByContract} loading={loading} query={consulta} />}
          {seccion === "conductores" && <ClientsTable clis={snapshot.clis} cts={snapshot.cts} loading={loading} query={consulta} />}
          {seccion === "contratos" && <ContractsTable cts={snapshot.cts} vehs={snapshot.vehs} clis={snapshot.clis}
            health={snapshot.healthByContract} loading={loading} query={consulta} filter={filtro} onAjustar={setAjuste} />}
          {seccion === "usuarios" && <UsersTable users={usuarios} loading={loading} query={consulta}
            onEditar={setEdicion} onActivar={(user) => confirmado(user, "estado")} onBorrar={(user) => confirmado(user, "borrar")} />}
        </section>
      )}
      {seccion === "omisiones" && <OmisionesPanel cts={snapshot.cts} vehs={snapshot.vehs} onChanged={() => void refresh(true)} />}

      {alta === "motos" && <MotoForm onClose={() => setAlta(null)} onDone={altaGuardada} />}
      {alta === "conductores" && <ClienteForm onClose={() => setAlta(null)} onDone={altaGuardada} />}
      {alta === "usuarios" && <UsuarioForm clis={snapshot.clis} onClose={() => setAlta(null)} onDone={altaGuardada} />}
      {alta === "contratos" && (snapshot.motosLibres.length && snapshot.clis.length ? (
        <ContratoWizard vehs={snapshot.vehs} clis={snapshot.clis} cts={snapshot.cts} onClose={() => setAlta(null)} onDone={altaGuardada} />
      ) : (
        <Modal title="Nuevo contrato" onClose={() => setAlta(null)}>
          <p className="notice notice-warning">Para crear un contrato necesitas una moto libre y un conductor registrado.</p>
        </Modal>
      ))}
      {ajuste && <AjusteModal cts={snapshot.cts} vehs={snapshot.vehs} initialId={ajuste}
        onClose={() => setAjuste(null)} onDone={() => void refresh(true)} />}
      {edicion && <UserEditModal user={edicion} clis={snapshot.clis}
        onClose={() => setEdicion(null)} onDone={() => void refresh(true)} />}
      {confirmacion && (
        <Confirm
          title={`${accionUsuario} usuario`}
          text={confirmacion.tipo === "borrar" ? `Eliminarás definitivamente el usuario ${nombreUsuario(confirmacion.usuario)}.`
            : confirmacion.usuario.activo === 1 ? `${nombreUsuario(confirmacion.usuario)} perderá el acceso de inmediato.`
              : `${nombreUsuario(confirmacion.usuario)} volverá a tener acceso a Rodavía.`}
          error={errorUsuario} confirmLabel={accionUsuario} busy={guardando}
          onCancel={() => setConfirmacion(null)} onConfirm={() => void confirmarUsuario()}
        />
      )}
    </>
  );
}

export default function AdminClient() {
  return <ToastProvider><Administracion /></ToastProvider>;
}
