import { and, asc, desc, eq, isNotNull, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { hoyBogota } from "@/lib/utils";
import type { Identity } from "@/server/authz";
import { motivoRequerido, MutationError } from "@/server/mutation";
import { db } from "./index";
import type { Tx } from "./ensure";
import { cajaMovimientos, contracts, payments, users, vehicles } from "./schema";

export function aperturaCaja(tx: Tx, cobradorId: string) {
  return tx.select().from(cajaMovimientos).where(and(
    eq(cajaMovimientos.cobradorId, cobradorId),
    eq(cajaMovimientos.tipo, "apertura"),
  )).get();
}

export function cobroEnCaja(tx: Tx, pagoId: string) {
  return tx.select().from(cajaMovimientos).where(and(
    eq(cajaMovimientos.pagoId, pagoId),
    eq(cajaMovimientos.tipo, "cobro"),
  )).get();
}

export function validarDiferenciaCaja(
  tx: Tx,
  cobradorId: string,
  delta: number,
  diferenciaConfirmada: unknown,
  motivo: unknown,
) {
  if (delta >= 0) return;
  const { saldo } = tx.select({ saldo: sql<number>`coalesce(sum(${cajaMovimientos.monto}), 0)` })
    .from(cajaMovimientos).where(eq(cajaMovimientos.cobradorId, cobradorId)).get()!;
  const diferencia = -(saldo + delta);
  if (diferencia <= 0) return;
  if (diferenciaConfirmada !== diferencia) {
    throw new MutationError(409, "Esta operación deja una diferencia por conciliar", {
      codigo: "DIFERENCIA_CAJA", diferencia,
    });
  }
  motivoRequerido(motivo);
}

const TAMANO_PAGINA = 30;
const reverso = alias(cajaMovimientos, "reverso");
const actor = alias(users, "actor_caja");

export function getCaja(me: Identity, solicitado: string | null, pagina: number) {
  return db.transaction((tx) => {
    const hoy = hoyBogota();
    const cajas = tx.select({
      cobradorId: users.id,
      nombre: sql<string>`coalesce(${users.name}, 'Cobrador')`,
      activo: users.activo,
      rol: users.rol,
      apertura: sql<string | null>`max(case when ${cajaMovimientos.tipo} = 'apertura' then ${cajaMovimientos.fecha} end)`,
      saldo: sql<number>`coalesce(sum(${cajaMovimientos.monto}), 0)`,
      cobradoHoy: sql<number>`sum(case
        when ${cajaMovimientos.tipo} = 'cobro' and ${payments.fecha} = ${hoy}
          and ${payments.anuladoEn} is null then ${payments.monto} else 0 end)`,
      entregadoHoy: sql<number>`sum(case
        when ${cajaMovimientos.fecha} = ${hoy} and ${cajaMovimientos.tipo} in ('entrega', 'reversion_entrega')
          then -${cajaMovimientos.monto} else 0 end)`,
    }).from(users)
      .leftJoin(cajaMovimientos, eq(users.id, cajaMovimientos.cobradorId))
      .leftJoin(payments, eq(cajaMovimientos.pagoId, payments.id))
      .where(me.rol === "admin"
        ? or(eq(users.rol, "cobrador"), isNotNull(cajaMovimientos.id))
        : eq(users.id, me.id))
      .groupBy(users.id).orderBy(desc(users.activo), asc(users.name), asc(users.id)).all();

    const seleccion = solicitado ? cajas.find((c) => c.cobradorId === solicitado) : cajas[0];
    if (solicitado && !seleccion) throw new MutationError(404, "Caja no encontrada");

    const filas = !seleccion?.apertura ? [] : tx.select({
      id: cajaMovimientos.id,
      tipo: cajaMovimientos.tipo,
      monto: cajaMovimientos.monto,
      fecha: cajaMovimientos.fecha,
      creadoEn: cajaMovimientos.creadoEn,
      motivo: cajaMovimientos.motivo,
      metodo: payments.metodo,
      placa: vehicles.placa,
      registradoPor: actor.name,
      revertida: sql<boolean>`${reverso.id} is not null`.mapWith(Boolean),
    }).from(cajaMovimientos)
      .leftJoin(reverso, eq(reverso.entregaId, cajaMovimientos.id))
      .leftJoin(actor, eq(actor.id, cajaMovimientos.actorId))
      .leftJoin(payments, eq(payments.id, cajaMovimientos.pagoId))
      .leftJoin(contracts, eq(contracts.id, payments.contractId))
      .leftJoin(vehicles, eq(vehicles.id, contracts.vehicleId))
      .where(eq(cajaMovimientos.cobradorId, seleccion.cobradorId))
      .orderBy(desc(cajaMovimientos.fecha), desc(cajaMovimientos.creadoEn), desc(cajaMovimientos.id))
      .limit(TAMANO_PAGINA + 1).offset((pagina - 1) * TAMANO_PAGINA).all();

    return {
      cajas, seleccion, hoy, pagina,
      movimientos: filas.slice(0, TAMANO_PAGINA),
      hayMas: filas.length > TAMANO_PAGINA,
    };
  });
}

export type CajaVista = ReturnType<typeof getCaja>;
