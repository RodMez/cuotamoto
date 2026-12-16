import { and, asc, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { hoyBogota, sumarDias } from "@/lib/utils";
import type { Identity } from "@/server/authz";
import { motivoRequerido, MutationError } from "@/server/mutation";
import { db } from "./index";
import type { Tx } from "./ensure";
import { type ArqueoCaja, cajaMovimientos as mov, contracts, payments, users, vehicles } from "./schema";

// Las transiciones se alternan en la transacción de escritura. No dependen
// del orden de los UUID ni de que dos operaciones tengan horas distintas.
export const cajaCerrada = sql<boolean>`count(case when ${mov.tipo} = 'cierre' then 1 end)
  > count(case when ${mov.tipo} = 'reapertura' then 1 end)`.mapWith(Boolean);

function columnasCaja(hoy: string) {
  return {
    apertura: sql<string | null>`max(case when ${mov.tipo} = 'apertura' then ${mov.fecha} end)`,
    montoApertura: sql<number>`coalesce(sum(case when ${mov.tipo} in ('apertura', 'correccion_apertura')
      then ${mov.monto} end), 0)`,
    cerrada: cajaCerrada,
    revision: sql<number>`count(${mov.id})`,
    saldo: sql<number>`coalesce(sum(${mov.monto}), 0)`,
    saldoPrevio: sql<number>`coalesce(sum(case when ${mov.fecha} < ${hoy} or ${mov.tipo} = 'apertura'
      then ${mov.monto} end), 0)`,
    cobradoHoy: sql<number>`coalesce(sum(case when ${mov.tipo} = 'cobro' and ${payments.fecha} = ${hoy}
      and ${payments.anuladoEn} is null then ${payments.monto} end), 0)`,
    entregadoHoy: sql<number>`coalesce(sum(case when ${mov.fecha} = ${hoy}
      and ${mov.tipo} in ('entrega', 'reversion_entrega') then -${mov.monto} end), 0)`,
    ultimoCorte: sql<string | null>`max(case when ${mov.tipo} = 'cierre_jornada' then ${mov.fecha} end)`,
  };
}

export function estadoCaja(tx: Tx, cobradorId: string, hoy: string) {
  return tx.select(columnasCaja(hoy)).from(mov)
    .leftJoin(payments, eq(mov.pagoId, payments.id))
    .where(eq(mov.cobradorId, cobradorId)).get()!;
}

export function arqueoJornada(
  tx: Tx, cobradorId: string, hoy: string, caja: ReturnType<typeof estadoCaja>,
): ArqueoCaja {
  const ayer = sumarDias(hoy, -1);
  const previo = tx.select({ arqueo: mov.arqueo }).from(mov).where(and(
    eq(mov.cobradorId, cobradorId), eq(mov.tipo, "cierre_jornada"), eq(mov.fecha, ayer),
  )).get()?.arqueo;
  const saldoAnterior = previo?.saldo ?? caja.saldoPrevio;
  const cobros = tx.select({ metodo: payments.metodo, monto: sql<number>`sum(${payments.monto})` })
    .from(mov).innerJoin(payments, eq(mov.pagoId, payments.id))
    .where(and(eq(mov.cobradorId, cobradorId), eq(mov.tipo, "cobro"), eq(mov.fecha, hoy), isNull(payments.anuladoEn)))
    .groupBy(payments.metodo).orderBy(asc(payments.metodo)).all();

  // Los cobros de hoy ya incluyen sus correcciones. El resto corresponde
  // a ajustes manuales y correcciones de pagos de jornadas anteriores.
  return {
    revision: caja.revision, saldoAnterior, posteriores: caja.saldoPrevio - saldoAnterior,
    cobros, ajustes: caja.saldo - caja.saldoPrevio - caja.cobradoHoy + caja.entregadoHoy,
    entregado: caja.entregadoHoy, saldo: caja.saldo,
  };
}

export function validarCajaPago(
  tx: Tx, cobradorId: string, delta: number, diferenciaConfirmada?: unknown, motivo?: unknown,
) {
  const estado = tx.select({
    abierta: sql<boolean>`count(case when ${mov.tipo} = 'apertura' then 1 end) > 0`.mapWith(Boolean),
    cerrada: cajaCerrada,
    saldo: sql<number>`coalesce(sum(${mov.monto}), 0)`,
  }).from(mov).where(eq(mov.cobradorId, cobradorId)).get()!;
  if (estado.cerrada) throw new MutationError(409, "La caja está cerrada. Un administrador debe reabrirla antes de operar.");
  validarDiferenciaCaja(estado.saldo, delta, diferenciaConfirmada, motivo);
  return estado.abierta;
}

export function cobroEnCaja(tx: Tx, pagoId: string) {
  return tx.select().from(mov).where(and(eq(mov.pagoId, pagoId), eq(mov.tipo, "cobro"))).get();
}

export function validarDiferenciaCaja(
  saldo: number, delta: number, diferenciaConfirmada: unknown, motivo: unknown,
) {
  if (!Number.isSafeInteger(saldo + delta)) throw new MutationError(400, "El saldo supera el importe permitido");
  const diferencia = -(saldo + delta);
  if (delta >= 0 || diferencia <= 0) return;
  if (diferenciaConfirmada !== diferencia) {
    throw new MutationError(409, "Esta operación deja una diferencia por conciliar", {
      codigo: "DIFERENCIA_CAJA", diferencia,
    });
  }
  motivoRequerido(motivo);
}

const TAMANO_PAGINA = 30;
const reverso = alias(mov, "reverso");
const actor = alias(users, "actor_caja");

export function getCaja(me: Identity, solicitado: string | null, pagina: number, soloCierres = false) {
  return db.transaction((tx) => {
    const hoy = hoyBogota();
    const cajas = tx.select({
      cobradorId: users.id,
      nombre: sql<string>`coalesce(${users.name}, 'Cobrador')`,
      activo: users.activo,
      rol: users.rol,
      ...columnasCaja(hoy),
    }).from(users)
      .leftJoin(mov, eq(users.id, mov.cobradorId))
      .leftJoin(payments, eq(mov.pagoId, payments.id))
      .where(me.rol === "admin" ? or(eq(users.rol, "cobrador"), isNotNull(mov.id)) : eq(users.id, me.id))
      .groupBy(users.id).orderBy(desc(users.activo), asc(users.name), asc(users.id)).all();

    const seleccion = solicitado ? cajas.find((c) => c.cobradorId === solicitado) : cajas[0];
    if (solicitado && !seleccion) throw new MutationError(404, "Caja no encontrada");

    const arqueo = seleccion?.apertura && !seleccion.cerrada && seleccion.ultimoCorte !== hoy
      ? arqueoJornada(tx, seleccion.cobradorId, hoy, seleccion) : null;
    const corteHoy = seleccion?.ultimoCorte === hoy ? tx.select({ arqueo: mov.arqueo }).from(mov)
      .where(and(eq(mov.cobradorId, seleccion.cobradorId), eq(mov.tipo, "cierre_jornada"), eq(mov.fecha, hoy)))
      .get()?.arqueo ?? null : null;
    const filas = !seleccion?.apertura ? [] : tx.select({
      id: mov.id, tipo: mov.tipo, monto: mov.monto, fecha: mov.fecha,
      creadoEn: mov.creadoEn, motivo: mov.motivo, arqueo: mov.arqueo,
      metodo: payments.metodo,
      placa: vehicles.placa,
      registradoPor: actor.name,
      revertida: sql<boolean>`${reverso.id} is not null`.mapWith(Boolean),
    }).from(mov)
      .leftJoin(reverso, eq(reverso.entregaId, mov.id))
      .leftJoin(actor, eq(actor.id, mov.actorId))
      .leftJoin(payments, eq(payments.id, mov.pagoId))
      .leftJoin(contracts, eq(contracts.id, payments.contractId))
      .leftJoin(vehicles, eq(vehicles.id, contracts.vehicleId))
      .where(and(eq(mov.cobradorId, seleccion.cobradorId),
        soloCierres ? inArray(mov.tipo, ["cierre_jornada", "cierre", "reapertura"]) : undefined))
      .orderBy(desc(mov.fecha), desc(mov.creadoEn), desc(sql`"caja_movimientos".rowid`))
      .limit(TAMANO_PAGINA + 1).offset((pagina - 1) * TAMANO_PAGINA).all();

    return {
      cajas, seleccion, hoy, pagina, soloCierres, arqueo, corteHoy,
      movimientos: filas.slice(0, TAMANO_PAGINA),
      hayMas: filas.length > TAMANO_PAGINA,
    };
  });
}

export type CajaVista = ReturnType<typeof getCaja>;
