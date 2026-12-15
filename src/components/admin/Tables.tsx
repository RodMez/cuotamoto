"use client";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowDownUp, ArrowUp } from "lucide-react";
import { fmtCOP, fmtFecha } from "@/lib/utils";
import type { Cli, ContractHealth, Ct, Usuario, Veh } from "./types";
import { Empty, SkeletonRows } from "./ui";

function useSort() {
  const [key, setKey] = useState<string>("");
  const [dir, setDir] = useState<1 | -1>(1);
  const toggle = (k: string) => {
    if (key === k) setDir((d) => (d === 1 ? -1 : 1));
    else {
      setKey(k);
      setDir(1);
    }
  };
  return { key, dir, toggle };
}

function Th({ label, onClick, active, dir }: { label: string; onClick?: () => void; active?: boolean; dir?: 1 | -1 }) {
  const Icon = active ? dir === 1 ? ArrowUp : ArrowDown : ArrowDownUp;
  return (
    <th scope="col" aria-sort={active ? (dir === 1 ? "ascending" : "descending") : undefined}>
      {onClick ? (
        <button onClick={onClick} className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 hover:text-primary">
          {label}<Icon size={14} aria-hidden />
        </button>
      ) : (
        label
      )}
    </th>
  );
}

export function FleetTable({
  vehs,
  cts,
  health,
  loading,
  query,
  onEditar,
  onActivar,
  onBorrar,
}: {
  vehs: Veh[];
  cts: Ct[];
  health: Record<string, ContractHealth>;
  loading: boolean;
  query: string;
  onEditar?: (v: Veh, ocupado: boolean) => void;
  onActivar?: (v: Veh) => void;
  onBorrar?: (v: Veh) => void;
}) {
  const { key, dir, toggle } = useSort();
  const conAcciones = Boolean(onEditar || onActivar || onBorrar);
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const activeByVeh = new Map(cts.filter((c) => c.activo === 1).map((c) => [c.vehicleId, c]));
    const countByVeh = new Map<string, number>();
    for (const c of cts) countByVeh.set(c.vehicleId, (countByVeh.get(c.vehicleId) ?? 0) + 1);
    let list = vehs.map((v) => {
      const ct = activeByVeh.get(v.id);
      const h = ct ? health[ct.id] : undefined;
      return {
        v,
        ct,
        deuda: h?.deuda ?? ct?.saldoInicial ?? 0,
        diasPend: h?.diasPend ?? 0,
        libre: !ct,
        activa: (v.activa ?? 1) !== 0,
        borrable: (countByVeh.get(v.id) ?? 0) === 0,
      };
    });
    if (q) list = list.filter((r) => `${r.v.placa} ${r.v.alias ?? ""}`.toLowerCase().includes(q));
    if (key === "placa") list = [...list].sort((a, b) => dir * a.v.placa.localeCompare(b.v.placa));
    if (key === "deuda") list = [...list].sort((a, b) => dir * (a.deuda - b.deuda));
    if (key === "dias") list = [...list].sort((a, b) => dir * (a.diasPend - b.diasPend));
    if (key === "cuota") list = [...list].sort((a, b) => dir * (a.v.cuotaBase - b.v.cuotaBase));
    return list;
  }, [vehs, cts, health, query, key, dir]);

  if (loading) return <SkeletonRows n={5} />;
  if (rows.length === 0) return <div className="px-4 pb-4"><Empty title="Sin vehículos"
    hint={query.trim() ? "Prueba con otra placa o alias." : "Crea el primer vehículo con placa y cuota base."} /></div>;

  return (
    <div>
      <table className="dense stack-table" role="table">
        <thead className="sortable-head">
          <tr>
            <Th label="Placa" onClick={() => toggle("placa")} active={key === "placa"} dir={dir} />
            <Th label="Cuota base" onClick={() => toggle("cuota")} active={key === "cuota"} dir={dir} />
            <th>Estado</th>
            <Th label="Deuda" onClick={() => toggle("deuda")} active={key === "deuda"} dir={dir} />
            <Th label="Días pendientes" onClick={() => toggle("dias")} active={key === "dias"} dir={dir} />
            {conAcciones && <th><span className="sr-only">Acciones</span></th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.v.id}>
              <td>
                <p className="font-bold">{r.v.placa}</p>
                {r.v.alias && <p className="text-sm text-muted">{r.v.alias}</p>}
              </td>
              <td className="font-mono-num" data-label="Cuota base">{fmtCOP(r.v.cuotaBase)}</td>
              <td data-label="Estado">
                {!r.activa ? (
                  <span className="badge">Inactivo</span>
                ) : r.libre ? (
                  <span className="badge badge-ok">Libre</span>
                ) : (
                  <span className="badge badge-pend">Ocupado</span>
                )}
              </td>
              <td className="font-mono-num font-bold" data-label="Deuda">{fmtCOP(r.deuda)}</td>
              <td className="font-mono-num" data-label="Días pendientes">{r.diasPend}</td>
              {conAcciones && (
                <td>
                  <div className="flex flex-wrap gap-1.5">
                    {onEditar && (
                      <button className="btn btn-ghost" onClick={() => onEditar(r.v, !r.libre)}>
                        Editar
                      </button>
                    )}
                    {onActivar && (
                      <button
                        className="btn btn-ghost"
                        disabled={r.activa && !r.libre}
                        title={r.activa && !r.libre ? "Cierra el contrato activo primero" : undefined}
                        onClick={() => onActivar(r.v)}
                      >
                        {r.activa ? "Desactivar" : "Reactivar"}
                      </button>
                    )}
                    {onBorrar && r.borrable && (
                      <button className="btn btn-danger" title="Solo sin contratos" onClick={() => onBorrar(r.v)}>
                        Borrar
                      </button>
                    )}
                  </div>
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export type PersonaFiltro = "todos" | "conductores" | "con_acceso" | "sin_acceso" | "equipo";

const ROL_BADGE: Record<string, string> = {
  admin: "badge-ok",
  viewer: "badge-pend",
};
const ROLES: Record<string, string> = {
  admin: "Administrador",
  cobrador: "Cobrador",
  conductor: "Conductor",
  viewer: "Consulta",
};

export function PeopleTable({
  clis,
  users,
  cts,
  loading,
  query,
  filter = "todos",
  onEditarConductor,
  onDarAcceso,
  onBorrarConductor,
  onEditarUsuario,
  onActivarUsuario,
  onBorrarUsuario,
}: {
  clis: Cli[];
  users: Usuario[];
  cts: Ct[];
  loading: boolean;
  query: string;
  filter?: PersonaFiltro;
  onEditarConductor: (cli: Cli, user: Usuario | null, contratos: number) => void;
  onDarAcceso: (cli: Cli) => void;
  onBorrarConductor: (cli: Cli) => void;
  onEditarUsuario: (u: Usuario) => void;
  onActivarUsuario: (u: Usuario) => void;
  onBorrarUsuario: (u: Usuario) => void;
}) {
  const [page, setPage] = useState(0);
  const per = 10;

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const countByClient = new Map<string, number>();
    for (const c of cts) countByClient.set(c.clientId, (countByClient.get(c.clientId) ?? 0) + 1);

    const userById = new Map(users.map((u) => [u.id, u]));
    const matchedUserIds = new Set<string>();

    type Row = {
      key: string;
      nombre: string;
      telefono: string;
      sub: string | null;
      cli: Cli | null;
      user: Usuario | null;
      contratos: number;
    };

    const list: Row[] = [];
    for (const cli of clis) {
      const user = cli.userId ? (userById.get(cli.userId) ?? null) : null;
      if (user) matchedUserIds.add(user.id);
      const subParts = [cli.documento ? `Doc: ${cli.documento}` : null, user?.email ?? null].filter(Boolean);
      list.push({
        key: `cli-${cli.id}`,
        nombre: cli.nombre,
        telefono: cli.telefono,
        sub: subParts.length ? subParts.join(" · ") : null,
        cli,
        user,
        contratos: countByClient.get(cli.id) ?? 0,
      });
    }

    for (const u of users) {
      if (matchedUserIds.has(u.id)) continue;
      list.push({
        key: `usr-${u.id}`,
        nombre: u.name ?? u.telefono ?? u.email ?? "—",
        telefono: u.telefono ?? "—",
        sub: u.email ?? null,
        cli: null,
        user: u,
        contratos: 0,
      });
    }

    let filtered = list;
    if (filter === "conductores") filtered = filtered.filter((r) => Boolean(r.cli) || r.user?.rol === "conductor");
    if (filter === "con_acceso") filtered = filtered.filter((r) => Boolean(r.cli && r.user));
    if (filter === "sin_acceso") filtered = filtered.filter((r) => Boolean(r.cli && !r.user));
    if (filter === "equipo") filtered = filtered.filter((r) => Boolean(r.user && !r.cli && r.user.rol !== "conductor"));

    if (q) {
      filtered = filtered.filter((r) => {
        const rolLabel = r.user ? `${r.user.rol} ${ROLES[r.user.rol] ?? ""}` : "conductor";
        return `${r.nombre} ${r.telefono} ${r.cli?.documento ?? ""} ${r.user?.email ?? ""} ${rolLabel}`
          .toLowerCase()
          .includes(q);
      });
    }

    return filtered.sort((a, b) => a.nombre.localeCompare(b.nombre));
  }, [clis, users, cts, query, filter]);

  const pages = Math.max(1, Math.ceil(rows.length / per));
  const pagina = Math.min(page, pages - 1);
  const view = rows.slice(pagina * per, (pagina + 1) * per);

  if (loading) return <SkeletonRows n={5} />;
  if (rows.length === 0) {
    return (
      <div className="px-4 pb-4">
        <Empty
          title="Sin registros"
          hint={query.trim() || filter !== "todos" ? "Prueba con otros filtros o búsqueda." : "Registra un conductor o usuario."}
        />
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div>
        <table className="dense stack-table" role="table">
          <thead>
            <tr>
              <th>Persona</th>
              <th>Teléfono</th>
              <th>Rol / Contratos</th>
              <th>Acceso app</th>
              <th><span className="sr-only">Acciones</span></th>
            </tr>
          </thead>
          <tbody>
            {view.map((r) => (
              <tr key={r.key}>
                <td>
                  <p className="font-semibold">{r.nombre}</p>
                  {r.sub && <p className="text-sm text-muted">{r.sub}</p>}
                </td>
                <td className="font-mono-num" data-label="Teléfono">{r.telefono}</td>
                <td data-label="Rol / Contratos">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {r.cli ? (
                      <>
                        <span className="badge">Conductor</span>
                        <span className="text-sm text-muted">
                          {r.contratos} {r.contratos === 1 ? "contrato" : "contratos"}
                        </span>
                      </>
                    ) : r.user ? (
                      <span className={`badge ${ROL_BADGE[r.user.rol] ?? ""}`}>
                        {ROLES[r.user.rol] ?? r.user.rol}
                      </span>
                    ) : null}
                  </div>
                </td>
                <td data-label="Acceso app">
                  {!r.user ? (
                    <span className="badge badge-pend">Sin acceso</span>
                  ) : r.user.activo === 1 ? (
                    <span className="badge badge-ok">Activo</span>
                  ) : (
                    <span className="badge badge-pend">Inactivo</span>
                  )}
                </td>
                <td>
                  <div className="flex flex-wrap gap-1.5">
                    {r.cli ? (
                      <>
                        <button className="btn btn-ghost" onClick={() => onEditarConductor(r.cli!, r.user, r.contratos)}>
                          Editar
                        </button>
                        {!r.user ? (
                          <>
                            <button className="btn btn-ghost" onClick={() => onDarAcceso(r.cli!)}>
                              Dar acceso
                            </button>
                            {r.contratos === 0 && (
                              <button className="btn btn-danger" title="Solo sin contratos" onClick={() => onBorrarConductor(r.cli!)}>
                                Borrar
                              </button>
                            )}
                          </>
                        ) : (
                          <button
                            className="btn btn-ghost"
                            title={r.user.activo === 1 ? "Bloquea el acceso al instante" : "Reactiva el acceso"}
                            onClick={() => onActivarUsuario(r.user!)}
                          >
                            {r.user.activo === 1 ? "Desactivar" : "Reactivar"}
                          </button>
                        )}
                      </>
                    ) : r.user ? (
                      <>
                        <button className="btn btn-ghost" onClick={() => onEditarUsuario(r.user!)}>
                          Editar
                        </button>
                        <button
                          className="btn btn-ghost"
                          title={r.user.activo === 1 ? "Bloquea el acceso al instante" : "Reactiva el acceso"}
                          onClick={() => onActivarUsuario(r.user!)}
                        >
                          {r.user.activo === 1 ? "Desactivar" : "Reactivar"}
                        </button>
                        {r.user.borrable && (
                          <button className="btn btn-danger" title="Solo sin historial" onClick={() => onBorrarUsuario(r.user!)}>
                            Borrar
                          </button>
                        )}
                      </>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {pages > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-sm">
          <span className="text-muted">
            {pagina + 1}/{pages} · {rows.length} registros
          </span>
          <div className="flex gap-2">
            <button className="btn btn-ghost" disabled={pagina === 0} onClick={() => setPage(pagina - 1)}>
              Anterior
            </button>
            <button className="btn btn-ghost" disabled={pagina + 1 >= pages} onClick={() => setPage(pagina + 1)}>
              Siguiente
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function ContractsTable({
  cts,
  vehs,
  clis,
  health,
  loading,
  query,
  filter,
  onAjustar,
}: {
  cts: Ct[];
  vehs: Veh[];
  clis: Cli[];
  health: Record<string, ContractHealth>;
  loading: boolean;
  query: string;
  filter: "todos" | "pendientes" | "aldia";
  onAjustar: (id: string) => void;
}) {
  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = cts.map((c) => {
      const v = vehs.find((x) => x.id === c.vehicleId);
      const cli = clis.find((x) => x.id === c.clientId);
      const h = health[c.id];
      return { c, placa: v?.placa ?? "?", cliente: cli?.nombre ?? "?", deuda: h?.deuda ?? c.saldoInicial, pend: h?.diasPend ?? 0 };
    });
    if (q) list = list.filter((r) => `${r.placa} ${r.cliente}`.toLowerCase().includes(q));
    if (filter === "pendientes") list = list.filter((r) => r.pend > 0 || r.deuda > 0);
    if (filter === "aldia") list = list.filter((r) => r.pend === 0 && r.deuda <= 0);
    return list.sort((a, b) => b.deuda - a.deuda);
  }, [cts, vehs, clis, health, query, filter]);

  if (loading) return <SkeletonRows n={5} />;
  if (rows.length === 0) return <div className="px-4 pb-4"><Empty title="Sin contratos"
    hint={query.trim() || filter !== "todos" ? "Prueba con otros filtros." : "Para crear un contrato necesitas un vehículo libre y un conductor."} /></div>;
  return (
    <div>
      <table className="dense stack-table" role="table">
        <thead>
          <tr>
            <th>Vehículo / Conductor</th>
            <th>Inicio</th>
            <th>Saldo inicial</th>
            <th>Domingos</th>
            <th>Deuda</th>
            <th>Estado</th>
            <th><span className="sr-only">Acciones</span></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.c.id}>
              <td>
                <p className="font-bold">
                  {r.placa} · {r.cliente}
                </p>
                <p className="text-sm text-muted">{r.c.activo === 1 ? "Activo" : "Histórico"}</p>
              </td>
              <td data-label="Inicio">{fmtFecha(r.c.fechaInicio)}</td>
              <td className="font-mono-num" data-label="Saldo inicial">{fmtCOP(r.c.saldoInicial)}</td>
              <td data-label="Domingos">{r.c.omitirDomingos === 1 ? <span className="badge badge-ok">Sin domingos</span> : <span className="badge">Con domingos</span>}</td>
              <td className="font-mono-num font-bold" data-label="Deuda">{fmtCOP(r.deuda)}</td>
              <td data-label="Estado">
                {r.pend === 0 && r.deuda <= 0 ? <span className="badge badge-ok">Al día</span>
                  : <span className="badge badge-pend">{r.pend > 0 ? `${r.pend} pendientes` : "Con deuda"}</span>}
              </td>
              <td>
                <button className="btn btn-ghost" onClick={() => onAjustar(r.c.id)}>
                  Ajustar
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
