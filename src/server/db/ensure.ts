import { db } from "./index";
import { ledgerDays, contracts, vehicles, omisiones } from "./schema";
import { and, desc, eq, isNotNull, lt, sql } from "drizzle-orm";
import { uid, nowISO, esDomingo, esFechaValida, sumarDias } from "@/lib/utils";

/** Tipo del `tx` de db.transaction (better-sqlite3: síncrono). */
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function referenciaCuota(tx: Tx, contractId: string, vehicleId: string, antesDe?: string): number {
  const referencia = sql<number>`coalesce(${ledgerDays.cuotaReferencia},
    case when ${ledgerDays.exento} = 0 and ${ledgerDays.cuotaDia} > 0 then ${ledgerDays.cuotaDia} end)`;
  const anterior = tx.select({ cuota: referencia }).from(ledgerDays).where(and(
    eq(ledgerDays.contractId, contractId),
    isNotNull(referencia),
    antesDe ? lt(ledgerDays.fecha, antesDe) : undefined,
  )).orderBy(desc(ledgerDays.fecha), desc(ledgerDays.diaSeq)).limit(1).get();
  if (anterior) return anterior.cuota;
  return tx.select({ cuota: vehicles.cuotaBase }).from(vehicles).where(eq(vehicles.id, vehicleId)).get()?.cuota ?? 17000;
}

/**
 * SÍNCRONA a propósito: drizzle+better-sqlite3 serializa las transacciones
 * en el proceso, así dos peticiones concurrentes no chocan con el índice único.
 * El callback de db.transaction no puede ser async ni usar await.
 */
function ensureDaysTx(
  tx: Tx,
  contractId: string,
  hastaFecha: string,
  cuotaDefault?: number,
  garantizarFecha = false,
): number {
  if (!esFechaValida(hastaFecha)) throw new Error("fecha inválida (YYYY-MM-DD)");
  const ct = tx.select().from(contracts).where(eq(contracts.id, contractId)).get();
  if (!ct) throw new Error("contrato no existe");
  if (hastaFecha < ct.fechaInicio) {
    if (garantizarFecha) throw new Error("el contrato aún no inicia en esa fecha");
    return 0;
  }

  const days = tx.select().from(ledgerDays).where(eq(ledgerDays.contractId, contractId)).all();
  const existentes = new Set(days.map((d) => d.fecha));
  const maxSeq = days.reduce((m, d) => Math.max(m, d.diaSeq), 0);
  const maxFecha = days.reduce((m, d) => (d.fecha > m ? d.fecha : m), "");
  let desde = maxFecha && maxFecha >= ct.fechaInicio ? sumarDias(maxFecha, 1) : ct.fechaInicio;
  const cubrirHueco = garantizarFecha && hastaFecha < desde && !existentes.has(hastaFecha);
  if (cubrirHueco) desde = hastaFecha;
  if (desde > hastaFecha) return 0;

  const omis = tx.select().from(omisiones).where(eq(omisiones.contractId, contractId)).all();
  const omisMap = new Map(omis.map((o) => [o.fecha, o.motivo]));

  const base = cuotaDefault ?? referenciaCuota(tx, contractId, ct.vehicleId, desde);

  let seq = maxSeq;
  let creados = 0;
  for (let f = desde; f <= hastaFecha; f = sumarDias(f, 1)) {
    if (existentes.has(f)) continue;
    const motivoOmi = omisMap.get(f) ?? null;
    const domingoOmi = ct.omitirDomingos === 1 && esDomingo(f);
    const exento = motivoOmi !== null || domingoOmi;
    seq += 1;
    tx.insert(ledgerDays)
      .values({
        id: uid(),
        contractId,
        diaSeq: seq,
        fecha: f,
        cuotaDia: exento ? 0 : base,
        cuotaReferencia: base,
        exento: exento ? 1 : 0,
        motivo: motivoOmi ?? (domingoOmi ? "Domingo" : null),
        createdAt: nowISO(),
      })
      .onConflictDoNothing()
      .run();
    existentes.add(f);
    creados += 1;
  }
  return creados;
}

/**
 * Crea los días faltantes hasta `hastaFecha`. Idempotente.
 * Domingos con omitirDomingos y fechas en `omisiones` → exentos (cuota 0).
 */
export function ensureDays(contractId: string, hastaFecha: string, cuotaDefault?: number): number {
  return db.transaction((tx) => ensureDaysTx(tx, contractId, hastaFecha, cuotaDefault));
}

/** Generación + inserto extra dentro de UNA transacción del llamador. */
export function ensureDaysInTx(tx: Tx, contractId: string, hastaFecha: string): number {
  return ensureDaysTx(tx, contractId, hastaFecha);
}

/** Un pago siempre requiere su fecha, incluso si ya hay días posteriores. */
export function ensurePaymentDayInTx(tx: Tx, contractId: string, fecha: string): void {
  ensureDaysTx(tx, contractId, fecha, undefined, true);
}

/** ¿Existe el día (contractId, fecha)? */
export function diaExiste(contractId: string, fecha: string) {
  const rows = db
    .select({ id: ledgerDays.id })
    .from(ledgerDays)
    .where(and(eq(ledgerDays.contractId, contractId), eq(ledgerDays.fecha, fecha)))
    .all();
  return rows.length > 0;
}
