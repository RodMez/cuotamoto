import { identity } from "@/server/authz";
import { redirect } from "next/navigation";
import { db } from "@/server/db";
import { contracts, clients } from "@/server/db/schema";
import { eq } from "drizzle-orm";
import { getLedger } from "@/server/db/ledger";
import { ensureDays } from "@/server/db/ensure";
import { LedgerTable } from "@/components/ledger-table";
import { AppShell } from "@/components/app-shell";
import { Empty } from "@/components/admin/ui";
import { fmtCOP, fmtFecha, hoyBogota } from "@/lib/utils";
import { ledgerRecientePrimero, panelKpis } from "@/lib/dashboard-math";

export const metadata = { title: "Mi cuenta" };
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function MiCuenta() {
  const me = await identity();
  if (!me) redirect("/login");
  if (me.rol !== "conductor") redirect("/");

  const [ficha] = await db.select().from(clients).where(eq(clients.userId, me.id)).limit(1);
  const cts = ficha ? await db.select().from(contracts).where(eq(contracts.clientId, ficha.id)) : [];
  const ct = cts.find((c) => c.activo === 1) ?? cts[0];
  const hoy = hoyBogota();
  let historial: Awaited<ReturnType<typeof getLedger>> = [];
  if (ct) {
    try {
      ensureDays(ct.id, hoy);
    } catch {
      // Se muestra el historial disponible si faltan días.
    }
    historial = ledgerRecientePrimero(await getLedger(ct.id));
  }
  const { deuda, credito, pend } = panelKpis(historial, { saldoInicial: ct?.saldoInicial, hoy });

  return (
    <AppShell rol={me.rol} active="/mi-cuenta">
      <header className="page-header">
        <div>
          <h1>Mi cuenta</h1>
          {ficha && <p>{ficha.nombre}</p>}
        </div>
        <time className="page-date" dateTime={hoy}>{fmtFecha(hoy, "full")}</time>
      </header>
      <div className="max-w-4xl space-y-4">
        {ct ? (
          <>
            <section className="balance-card" aria-label="Resumen de mi cuenta">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-[#cde1d5]">Contrato desde <time dateTime={ct.fechaInicio}>{fmtFecha(ct.fechaInicio)}</time></p>
                <span className={`badge ${deuda > 0 ? "badge-pend" : "badge-ok"}`}>{deuda > 0 ? "Pendiente" : "Al día"}</span>
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3">
                <div className="col-span-2 sm:col-span-1">
                  <dt className="metric-label">Debes hoy</dt><dd className="metric-value mt-1" data-large>{fmtCOP(deuda)}</dd>
                </div>
                <div><dt className="metric-label">Saldo a favor</dt><dd className="metric-value mt-1">{fmtCOP(credito)}</dd></div>
                <div><dt className="metric-label">Días pendientes</dt><dd className="metric-value mt-1">{pend} de {historial.length}</dd></div>
              </dl>
              {ct.saldoInicial !== 0 && <p className="mt-4 text-sm text-[#cde1d5]">Incluye un saldo inicial de {fmtCOP(ct.saldoInicial)}.</p>}
            </section>
            <section className="card overflow-hidden" aria-labelledby="cuenta-historial">
              <h2 className="card-pad text-lg" id="cuenta-historial">Historial del contrato</h2>
              {historial.length ? <LedgerTable rows={historial} /> : (
                <div className="px-4 pb-4"><Empty title="Aún no hay días registrados" /></div>
              )}
            </section>
          </>
        ) : (
          <Empty title={ficha ? "Aún no tienes un contrato" : "Tu cuenta no tiene una ficha vinculada"}
            hint="Contacta con quien administra el alquiler para consultar tu cuenta." />
        )}
      </div>
    </AppShell>
  );
}
