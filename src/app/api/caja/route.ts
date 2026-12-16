import { and, eq } from "drizzle-orm";
import { esFechaValida, hoyBogota, nowISO, uid } from "@/lib/utils";
import { requireRole } from "@/server/authz";
import { db } from "@/server/db";
import { audit } from "@/server/db/audit";
import { aperturaCaja, getCaja, validarDiferenciaCaja } from "@/server/db/caja";
import { cajaMovimientos, users } from "@/server/db/schema";
import {
  enteroCOP, huellaOperacion, idOperacion, motivoRequerido, MutationError, mutationResponse, readObject,
} from "@/server/mutation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const me = await requireRole("admin", "cobrador");
    const { searchParams } = new URL(req.url);
    const cobradorId = searchParams.get("cobradorId");
    if (me.rol === "cobrador" && cobradorId && cobradorId !== me.id) {
      throw new MutationError(403, "Solo puedes consultar tu caja");
    }
    const pagina = Number(searchParams.get("pagina") ?? 1);
    if (!Number.isSafeInteger(pagina) || pagina < 1 || pagina > Number.MAX_SAFE_INTEGER / 30) {
      throw new MutationError(400, "Página inválida");
    }
    const vista = getCaja(me, cobradorId, pagina, searchParams.get("vista") === "cierres");
    return Response.json(vista, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return error instanceof Response ? error : mutationResponse(error);
  }
}

export async function POST(req: Request) {
  try {
    const me = await requireRole("admin");
    const b = await readObject(req);
    const { accion, cobradorId } = b;
    if (!cobradorId || typeof cobradorId !== "string") throw new MutationError(400, "Selecciona un cobrador");
    if (accion !== "abrir" && accion !== "registrar_entrega" && accion !== "revertir_entrega") {
      throw new MutationError(400, "Acción de caja inválida");
    }
    const operacionId = idOperacion(b.operacionId);
    const fechaEntrega = accion === "registrar_entrega" ? b.fecha : undefined;
    if (fechaEntrega !== undefined && (typeof fechaEntrega !== "string" || !esFechaValida(fechaEntrega))) {
      throw new MutationError(400, "Fecha de entrega inválida");
    }
    const entregaId = accion === "revertir_entrega" ? b.entregaId : undefined;
    if (accion === "revertir_entrega" && (typeof entregaId !== "string" || !entregaId)) {
      throw new MutationError(400, "Selecciona una entrega");
    }
    const monto = accion === "revertir_entrega" ? 0 : enteroCOP(b.monto);
    if (monto < 0 || (accion === "registrar_entrega" && monto === 0)) {
      throw new MutationError(400, "Importe inválido para este movimiento");
    }
    const motivo = accion === "revertir_entrega" || b.motivo ? motivoRequerido(b.motivo) : null;
    const huella = huellaOperacion([accion, cobradorId, monto, fechaEntrega, entregaId, motivo]);

    const movimientoId = db.transaction((tx) => {
      const anterior = tx.select().from(cajaMovimientos).where(and(
        eq(cajaMovimientos.actorId, me.id), eq(cajaMovimientos.operacionId, operacionId),
      )).get();
      if (anterior) {
        if (anterior.huellaOperacion !== huella) {
          throw new MutationError(409, "La operación ya se registró con otros datos. Actualiza Caja.");
        }
        return anterior.id;
      }

      const hoy = hoyBogota();
      const apertura = aperturaCaja(tx, cobradorId);
      const base = { id: uid(), cobradorId, actorId: me.id, creadoEn: nowISO(), motivo };
      let row: typeof cajaMovimientos.$inferInsert;
      if (accion === "abrir") {
        if (apertura) throw new MutationError(409, "Esta caja ya está abierta");
        const cobrador = tx.select().from(users).where(eq(users.id, cobradorId)).get();
        if (!cobrador || cobrador.rol !== "cobrador" || !cobrador.activo) {
          throw new MutationError(400, "Selecciona un cobrador activo");
        }
        row = { ...base, tipo: "apertura", monto, fecha: hoy };
      } else if (!apertura) {
        throw new MutationError(409, "Abre la caja antes de registrar entregas");
      } else if (accion === "registrar_entrega") {
        const fecha = fechaEntrega ?? hoy;
        if (fecha < apertura.fecha || fecha > hoy) {
          throw new MutationError(400, "La entrega debe estar entre la apertura de la caja y hoy");
        }
        validarDiferenciaCaja(tx, cobradorId, -monto, b.diferenciaConfirmada, motivo);
        row = { ...base, tipo: "entrega", monto: -monto, fecha };
      } else {
        const entrega = tx.select().from(cajaMovimientos).where(and(
          eq(cajaMovimientos.id, String(entregaId)),
          eq(cajaMovimientos.cobradorId, cobradorId),
          eq(cajaMovimientos.tipo, "entrega"),
        )).get();
        if (!entrega) throw new MutationError(404, "Entrega no encontrada en esta caja");
        if (tx.select({ id: cajaMovimientos.id }).from(cajaMovimientos)
          .where(eq(cajaMovimientos.entregaId, entrega.id)).get()) {
          throw new MutationError(409, "La entrega ya fue revertida");
        }
        row = { ...base, tipo: "reversion_entrega", monto: -entrega.monto, fecha: entrega.fecha, entregaId: entrega.id };
      }

      tx.insert(cajaMovimientos).values({ ...row, operacionId, huellaOperacion: huella }).run();
      audit(tx, {
        userId: me.id, accion: `${accion}_caja`, entidad: "caja_movimientos",
        entidadId: row.id, despues: row,
      });
      return row.id;
    }, { behavior: "immediate" });
    return Response.json({ ok: true, movimientoId });
  } catch (error) {
    return error instanceof Response ? error : mutationResponse(error);
  }
}
