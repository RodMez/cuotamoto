import { and, eq } from "drizzle-orm";
import { esFechaValida, hoyBogota, nowISO, uid } from "@/lib/utils";
import { enteroCOP, huellaOperacion, idOperacion, motivoRequerido, MutationError } from "@/server/mutation";
import { audit } from "./audit";
import { arqueoJornada, estadoCaja, validarDiferenciaCaja } from "./caja";
import type { Tx } from "./ensure";
import { db } from "./index";
import { cajaMovimientos as mov, users } from "./schema";

function leerOperacion(b: Record<string, unknown>) {
  const { accion, cobradorId } = b;
  if (!cobradorId || typeof cobradorId !== "string") throw new MutationError(400, "Selecciona un cobrador");
  if (accion !== "abrir" && accion !== "registrar_entrega" && accion !== "revertir_entrega"
    && accion !== "corregir_apertura" && accion !== "ajustar" && accion !== "cerrar_jornada"
    && accion !== "cerrar" && accion !== "reabrir") {
    throw new MutationError(400, "Acción de caja inválida");
  }
  const operacionId = idOperacion(b.operacionId);
  const fecha = accion === "registrar_entrega" || accion === "cerrar_jornada" ? b.fecha : undefined;
  if ((fecha !== undefined || accion === "cerrar_jornada") && (typeof fecha !== "string" || !esFechaValida(fecha))) {
    throw new MutationError(400, "Fecha de caja inválida");
  }
  const entregaId = accion === "revertir_entrega" ? b.entregaId : undefined;
  if (accion === "revertir_entrega" && (typeof entregaId !== "string" || !entregaId)) {
    throw new MutationError(400, "Selecciona una entrega");
  }
  const conMonto = accion === "abrir" || accion === "registrar_entrega" || accion === "ajustar" || accion === "corregir_apertura";
  const monto = conMonto ? enteroCOP(b.monto) : 0;
  if ((!conMonto && b.monto !== undefined) || (accion !== "ajustar" && monto < 0)
    || ((accion === "registrar_entrega" || accion === "ajustar") && monto === 0)) {
    throw new MutationError(400, "Importe inválido para este movimiento");
  }
  const requiereMotivo = accion !== "abrir" && accion !== "registrar_entrega" && accion !== "cerrar_jornada";
  const motivo = requiereMotivo || b.motivo ? motivoRequerido(b.motivo) : null;
  const requiereRevision = accion !== "abrir" && accion !== "registrar_entrega" && accion !== "revertir_entrega";
  const revision = b.revision;
  if ((requiereRevision || revision !== undefined)
    && (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0)) {
    throw new MutationError(400, "Falta la revisión de la caja. Actualiza Caja.");
  }
  // Conservar la huella de las entregas y aperturas de clientes anteriores.
  const huella = huellaOperacion([accion, cobradorId, monto, fecha, entregaId, motivo,
    ...(revision === undefined ? [] : [revision])]);
  return { accion, cobradorId, operacionId, fecha, entregaId, monto, motivo, revision, huella } as const;
}

type Operacion = ReturnType<typeof leerOperacion>;
export type AccionCaja = Operacion["accion"];

function movimiento(
  tx: Tx, op: Operacion, caja: ReturnType<typeof estadoCaja>, hoy: string, actorId: string,
): typeof mov.$inferInsert {
  const { accion, cobradorId, monto, motivo } = op;
  const base = { id: uid(), cobradorId, actorId, creadoEn: nowISO(), motivo, fecha: hoy, monto: 0 };
  if (op.revision !== undefined && op.revision !== caja.revision) {
    throw new MutationError(409, "La caja cambió. Actualiza Caja y revisa los movimientos antes de confirmar.");
  }
  if (accion === "abrir" || accion === "reabrir") {
    if (accion === "abrir" && caja.apertura) throw new MutationError(409, "Esta caja ya tiene una apertura");
    if (accion === "reabrir" && !caja.cerrada) throw new MutationError(409, "La caja no está cerrada");
    const cobrador = tx.select({ id: users.id }).from(users).where(and(
      eq(users.id, cobradorId), eq(users.rol, "cobrador"), eq(users.activo, 1),
    )).get();
    if (!cobrador) throw new MutationError(400, "Selecciona un cobrador activo");
    return { ...base, tipo: accion === "abrir" ? "apertura" : "reapertura", monto };
  }
  if (!caja.apertura) throw new MutationError(409, "Abre la caja antes de registrar movimientos");
  if (caja.cerrada) throw new MutationError(409, "La caja está cerrada. Reábrela antes de operar.");

  switch (accion) {
    case "registrar_entrega": {
      const fecha = op.fecha ?? hoy;
      if (fecha < caja.apertura || fecha > hoy) {
        throw new MutationError(400, "La entrega debe estar entre la apertura de la caja y hoy");
      }
      return { ...base, tipo: "entrega", monto: -monto, fecha };
    }
    case "revertir_entrega": {
      const entrega = tx.select().from(mov).where(and(
        eq(mov.id, String(op.entregaId)), eq(mov.cobradorId, cobradorId), eq(mov.tipo, "entrega"),
      )).get();
      if (!entrega) throw new MutationError(404, "Entrega no encontrada en esta caja");
      if (tx.select({ id: mov.id }).from(mov).where(eq(mov.entregaId, entrega.id)).get()) {
        throw new MutationError(409, "La entrega ya fue revertida");
      }
      return { ...base, tipo: "reversion_entrega", monto: -entrega.monto, fecha: entrega.fecha, entregaId: entrega.id };
    }
    case "corregir_apertura": {
      const delta = monto - caja.montoApertura;
      if (!delta) throw new MutationError(400, "El importe de apertura no cambió");
      return { ...base, tipo: "correccion_apertura", monto: delta };
    }
    case "ajustar":
      return { ...base, tipo: "ajuste", monto };
    case "cerrar_jornada":
      if (op.fecha !== hoy) throw new MutationError(409, "Cambió el día en Bogotá. Actualiza Caja.");
      if (caja.ultimoCorte === hoy) throw new MutationError(409, "Ya se cerró la jornada de hoy");
      return { ...base, tipo: "cierre_jornada", arqueo: arqueoJornada(tx, cobradorId, hoy, caja) };
    case "cerrar":
      if (caja.saldo !== 0) throw new MutationError(409, "Concilia el saldo hasta dejarlo en cero antes de cerrar la caja");
      return { ...base, tipo: "cierre" };
  }
}

export function registrarMovimientoCaja(actorId: string, datos: Record<string, unknown>) {
  const op = leerOperacion(datos);
  return db.transaction((tx) => {
    const anterior = tx.select({ id: mov.id, huella: mov.huellaOperacion }).from(mov).where(and(
      eq(mov.actorId, actorId), eq(mov.operacionId, op.operacionId),
    )).get();
    if (anterior) {
      if (anterior.huella !== op.huella) {
        throw new MutationError(409, "La operación ya se registró con otros datos. Actualiza Caja.");
      }
      return anterior.id;
    }

    const hoy = hoyBogota();
    const caja = estadoCaja(tx, op.cobradorId, hoy);
    const row = movimiento(tx, op, caja, hoy, actorId);
    validarDiferenciaCaja(caja.saldo, row.monto, datos.diferenciaConfirmada, op.motivo);
    tx.insert(mov).values({ ...row, operacionId: op.operacionId, huellaOperacion: op.huella }).run();
    audit(tx, {
      userId: actorId, accion: `${op.accion}_caja`, entidad: "caja_movimientos", entidadId: row.id,
      antes: { saldo: caja.saldo, montoApertura: caja.montoApertura, cerrada: caja.cerrada },
      despues: {
        ...row, saldo: caja.saldo + row.monto,
        montoApertura: row.tipo === "apertura" || row.tipo === "correccion_apertura" ? op.monto : caja.montoApertura,
        cerrada: row.tipo === "cierre",
      },
    });
    return row.id;
  }, { behavior: "immediate" });
}
