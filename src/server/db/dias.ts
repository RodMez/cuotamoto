import { and, eq, isNull } from "drizzle-orm";
import { esDomingo, sumarDias } from "@/lib/utils";
import { referenciaCuota, type Tx } from "./ensure";
import { contracts, ledgerDays, payments, type Role } from "./schema";

export type Dia = typeof ledgerDays.$inferSelect;

export function puedeCorregirDia(rol: Role, fecha: string, hoy: string): boolean {
  return rol === "admin" || (rol === "cobrador" && fecha >= sumarDias(hoy, -1) && fecha <= hoy);
}

export function tienePagosVigentes(tx: Tx, contractId: string, fecha: string): boolean {
  return !!tx.select({ id: payments.id }).from(payments).where(and(
    eq(payments.contractId, contractId), eq(payments.fecha, fecha), isNull(payments.anuladoEn),
  )).limit(1).get();
}

export function cuotaNormalDelDia(tx: Tx, dia: Dia): number {
  if (dia.cuotaReferencia !== null) return dia.cuotaReferencia;
  if (!dia.exento && dia.cuotaDia > 0) return dia.cuotaDia;
  const ct = tx.select({ vehicleId: contracts.vehicleId }).from(contracts).where(eq(contracts.id, dia.contractId)).get();
  return referenciaCuota(tx, dia.contractId, ct?.vehicleId ?? "", dia.fecha);
}

export function exencionAutomatica(fecha: string, omitirDomingos: number): boolean {
  return omitirDomingos === 1 && esDomingo(fecha);
}
