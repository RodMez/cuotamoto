import { and, eq } from "drizzle-orm";
import { hoyBogota, nowISO, uid } from "@/lib/utils";
import { requireRole, type Identity } from "@/server/authz";
import { db } from "@/server/db";
import { audit } from "@/server/db/audit";
import { cobroEnCaja, validarCajaPago } from "@/server/db/caja";
import { ensurePaymentDayInTx, type Tx } from "@/server/db/ensure";
import { cajaMovimientos, contracts, payments, users } from "@/server/db/schema";
import {
  enteroCOP, huellaOperacion, idOperacion, motivoRequerido, MutationError, mutationResponse, readObject,
} from "@/server/mutation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Pago = typeof payments.$inferSelect;
type DatosPago = Pick<Pago, "contractId" | "monto" | "metodo" | "nota">;

function devolverPago(p: Omit<Pago, "operacionId" | "huellaOperacion">) {
  return {
    id: p.id, contractId: p.contractId, fecha: p.fecha, monto: p.monto, metodo: p.metodo, nota: p.nota,
    createdBy: p.createdBy, createdAt: p.createdAt, cobradorId: p.cobradorId, revision: p.revision, anuladoEn: p.anuladoEn,
  };
}

function montoPago(value: unknown): number {
  const monto = enteroCOP(value);
  if (monto <= 0) throw new MutationError(400, "El monto del pago debe ser mayor a cero");
  return monto;
}

function metodoPago(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new MutationError(400, "Ingresa un medio de pago");
  return value.trim();
}

function validarContrato(tx: Tx, contractId: string, fecha: string) {
  const ct = tx.select().from(contracts).where(eq(contracts.id, contractId)).get();
  if (!ct) throw new MutationError(404, "contrato no existe");
  if (fecha < ct.fechaInicio) throw new MutationError(400, "El contrato aún no inicia en la fecha del pago");
}

function receptorPago(tx: Tx, me: Identity, solicitado: string | null): string | null {
  if (me.rol === "cobrador") {
    if (solicitado && solicitado !== me.id) throw new MutationError(403, "Registra el cobro en tu propia caja");
    return me.id;
  }
  const activo = tx.select({ id: users.id }).from(users).where(and(
    eq(users.rol, "cobrador"), eq(users.activo, 1), solicitado ? eq(users.id, solicitado) : undefined,
  )).limit(1).get();
  if (solicitado && activo) return activo.id;
  if (solicitado || activo) throw new MutationError(400, "Selecciona el cobrador activo que recibió el pago");
  return null;
}

// La fecha del pago siempre es hoy en Bogotá. Jornada, pago, caja y auditoría comparten la transacción.
export async function POST(req: Request) {
  try {
    const me = await requireRole("admin", "cobrador");
    const b = await readObject(req);
    if (typeof b.contractId !== "string" || !b.contractId) throw new MutationError(400, "contractId requerido");
    if (b.cobradorId != null && typeof b.cobradorId !== "string") throw new MutationError(400, "Cobrador inválido");
    if (b.nota != null && typeof b.nota !== "string") throw new MutationError(400, "Nota inválida");
    const datos: DatosPago = {
      contractId: b.contractId, monto: montoPago(b.monto), metodo: metodoPago(b.metodo ?? "efectivo"),
      nota: b.nota?.trim() || null,
    };
    const solicitado = b.cobradorId || null;
    const operacionId = b.operacionId === undefined ? null : idOperacion(b.operacionId);
    const huella = operacionId ? huellaOperacion([datos, solicitado]) : null;

    const payment = db.transaction((tx) => {
      if (operacionId) {
        const anterior = tx.select().from(payments).where(and(
          eq(payments.createdBy, me.id), eq(payments.operacionId, operacionId),
        )).get();
        if (anterior) {
          if (anterior.huellaOperacion !== huella) {
            throw new MutationError(409, "La operación ya se registró con otros datos. Actualiza los pagos.");
          }
          return devolverPago(anterior);
        }
      }

      const fecha = hoyBogota();
      validarContrato(tx, datos.contractId, fecha);
      const cobradorId = receptorPago(tx, me, solicitado);
      const enCaja = cobradorId && validarCajaPago(tx, cobradorId, datos.monto);
      const row = {
        ...datos, id: uid(), fecha, createdBy: me.id, createdAt: nowISO(), cobradorId, revision: 0, anuladoEn: null,
      };
      ensurePaymentDayInTx(tx, datos.contractId, fecha);
      tx.insert(payments).values({ ...row, operacionId, huellaOperacion: huella }).run();
      if (cobradorId && enCaja) {
        tx.insert(cajaMovimientos).values({
          id: uid(), cobradorId, tipo: "cobro", monto: row.monto, fecha, creadoEn: row.createdAt,
          pagoId: row.id, actorId: me.id,
        }).run();
      }
      audit(tx, { userId: me.id, accion: "crear_pago", entidad: "payments", entidadId: row.id, despues: row });
      return devolverPago(row);
    }, { behavior: "immediate" });
    return Response.json({ ok: true, payment });
  } catch (error) {
    return error instanceof Response ? error : mutationResponse(error);
  }
}

function corregirPago(me: Identity, id: string, b: Record<string, unknown>, desdeDelete = false) {
  const accion = b.accion ?? "editar";
  if (accion !== "editar" && accion !== "anular") throw new MutationError(400, "Acción de pago inválida");
  if (me.rol !== "admin" && (accion === "anular" || b.monto !== undefined)) {
    throw new MutationError(403, "Solo el admin puede cambiar el monto o anular un pago");
  }
  if (b.fecha !== undefined || b.cobradorId !== undefined || b.createdBy !== undefined) {
    throw new MutationError(400, "La fecha, el receptor y el autor pertenecen al registro original");
  }
  if (!desdeDelete && (typeof b.revision !== "number" || !Number.isSafeInteger(b.revision) || b.revision < 0)) {
    throw new MutationError(400, "Falta la revisión del pago. Actualiza el contrato.");
  }
  const motivo = motivoRequerido(b.motivo);

  return db.transaction((tx) => {
    const pago = tx.select().from(payments).where(eq(payments.id, id)).get();
    if (!pago) throw new MutationError(404, "pago no existe");
    if (me.rol !== "admin" && pago.createdBy !== me.id) {
      throw new MutationError(403, "Solo puedes corregir los pagos que registraste");
    }
    if (desdeDelete && pago.anuladoEn) return devolverPago(pago);
    if (pago.anuladoEn || (!desdeDelete && b.revision !== pago.revision)) {
      throw new MutationError(409, "Este pago cambió. Actualiza el contrato antes de corregirlo.");
    }

    const ahora = nowISO();
    const cambios: Partial<Pago> = { revision: pago.revision + 1 };
    if (accion === "anular") {
      cambios.anuladoEn = ahora;
    } else {
      if (b.monto !== undefined) cambios.monto = montoPago(b.monto);
      if (b.metodo !== undefined) cambios.metodo = metodoPago(b.metodo);
      if (b.nota !== undefined) {
        if (b.nota !== null && typeof b.nota !== "string") throw new MutationError(400, "Nota inválida");
        cambios.nota = b.nota?.trim() || null;
      }
      if (b.contractId !== undefined) {
        if (typeof b.contractId !== "string" || !b.contractId) throw new MutationError(400, "Contrato inválido");
        cambios.contractId = b.contractId;
      }
    }
    const nuevo = { ...pago, ...cambios };
    if (accion === "editar" && nuevo.monto === pago.monto && nuevo.metodo === pago.metodo
      && nuevo.nota === pago.nota && nuevo.contractId === pago.contractId) return devolverPago(pago);
    if (nuevo.contractId !== pago.contractId) {
      validarContrato(tx, nuevo.contractId, pago.fecha);
      ensurePaymentDayInTx(tx, nuevo.contractId, pago.fecha);
    }

    const cobro = cobroEnCaja(tx, pago.id);
    if (cobro) {
      const delta = (accion === "anular" ? 0 : nuevo.monto) - pago.monto;
      validarCajaPago(tx, cobro.cobradorId, delta, b.diferenciaConfirmada, motivo);
      tx.insert(cajaMovimientos).values({
        id: uid(), cobradorId: cobro.cobradorId, tipo: accion === "anular" ? "anulacion_pago" : "ajuste_pago",
        monto: delta, fecha: hoyBogota(), creadoEn: ahora, actorId: me.id, pagoId: pago.id, motivo,
      }).run();
    }
    tx.update(payments).set(cambios).where(eq(payments.id, pago.id)).run();
    audit(tx, {
      userId: me.id, accion: desdeDelete ? "borrar_pago" : `${accion}_pago`, entidad: "payments",
      entidadId: pago.id, antes: devolverPago(pago), despues: { ...devolverPago(nuevo), motivo },
    });
    return devolverPago(nuevo);
  }, { behavior: "immediate" });
}

export async function PATCH(req: Request) {
  try {
    const me = await requireRole("admin", "cobrador");
    const b = await readObject(req);
    if (typeof b.id !== "string" || !b.id) throw new MutationError(400, "id requerido");
    return Response.json({ ok: true, payment: corregirPago(me, b.id, b) });
  } catch (error) {
    return error instanceof Response ? error : mutationResponse(error);
  }
}

// Compatibilidad con el borrado administrativo. Conserva el pago y la auditoría.
export async function DELETE(req: Request) {
  try {
    const me = await requireRole("admin");
    const id = new URL(req.url).searchParams.get("id");
    if (!id) throw new MutationError(400, "id requerido");
    corregirPago(me, id, { accion: "anular", motivo: "Anulación administrativa" }, true);
    return Response.json({ ok: true });
  } catch (error) {
    return error instanceof Response ? error : mutationResponse(error);
  }
}
