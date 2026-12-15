import { identity } from "@/server/authz";
import { redirect } from "next/navigation";
import Link from "next/link";
import { Car, ChevronRight } from "lucide-react";
import { db } from "@/server/db";
import { contracts, vehicles, clients } from "@/server/db/schema";
import { getLedger } from "@/server/db/ledger";
import { ensureDays } from "@/server/db/ensure";
import { fmtCOP, fmtFecha, hoyBogota, hrefContrato } from "@/lib/utils";
import { contarDiasPendientes } from "@/lib/pendientes";
import { AppShell } from "@/components/app-shell";
import { Empty } from "@/components/admin/ui";

export const metadata = { title: "Pendientes" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function Pendientes() {
  const me = await identity();
  if (!me) redirect("/login");
  if (me.rol === "conductor") redirect("/mi-cuenta");

  const cts = await db.select().from(contracts);
  const vehs = await db.select().from(vehicles);
  const clis = await db.select().from(clients);

  const rows: { id: string; placa: string; nombre: string; deuda: number; diasPend: number }[] = [];
  const vehiculos = new Map(vehs.map((v) => [v.id, v.placa]));
  const conductores = new Map(clis.map((c) => [c.id, c.nombre]));
  const hoy = hoyBogota();
  for (const ct of cts.filter((c) => c.activo === 1)) {
    try {
      ensureDays(ct.id, hoy);
    } catch {
      // si falla, se calcula sobre los días que ya existan
    }
    const ledger = await getLedger(ct.id);
    const last = ledger[ledger.length - 1];
    const deuda = last?.deudaAcumulada ?? 0;
    if (deuda > 0) {
      rows.push({
        id: ct.id,
        placa: vehiculos.get(ct.vehicleId) ?? "Vehículo sin placa",
        nombre: conductores.get(ct.clientId) ?? "Sin conductor",
        deuda,
        diasPend: contarDiasPendientes(ledger),
      });
    }
  }
  rows.sort((a, b) => b.deuda - a.deuda);
  const total = rows.reduce((saldo, row) => saldo + row.deuda, 0);

  return (
    <AppShell rol={me.rol} active="/pendientes">
      <header className="page-header">
        <div><h1>Pendientes</h1><p>Contratos activos ordenados de mayor a menor deuda.</p></div>
        <time className="page-date" dateTime={hoy}>{fmtFecha(hoy, "full")}</time>
      </header>
      <div className="max-w-4xl space-y-4">
        {rows.length > 0 ? (
          <>
            <div className="balance-card flex flex-wrap items-end justify-between gap-4">
              <dl><dt className="metric-label">Cartera pendiente</dt><dd className="metric-value mt-1" data-large>{fmtCOP(total)}</dd></dl>
              <p className="text-[#cde1d5]">{rows.length} {rows.length === 1 ? "contrato con deuda" : "contratos con deuda"}</p>
            </div>
            <ul className="card divide-y divide-line px-2" aria-label="Contratos con deuda">
              {rows.map((r) => (
                <li key={r.id}>
                  <Link className="contract-link my-1" href={hrefContrato(r.id)}>
                    <span className="item-icon"><Car size={20} aria-hidden /></span>
                    <span className="min-w-0">
                      <strong>{r.placa}</strong>
                      <span className="block break-words text-muted">{r.nombre}</span>
                      <span className="block text-sm text-muted">{r.diasPend} {r.diasPend === 1 ? "día pendiente" : "días pendientes"}</span>
                    </span>
                    <span className="flex items-center gap-1.5"><strong className="text-right text-warning">{fmtCOP(r.deuda)}</strong><ChevronRight size={17} aria-hidden /></span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <Empty title="Todo al día" hint="Los contratos activos están al corriente." />
        )}
      </div>
    </AppShell>
  );
}
