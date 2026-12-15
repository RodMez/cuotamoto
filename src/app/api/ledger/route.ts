import { and, eq } from "drizzle-orm";
import { esFechaValida, hoyBogota, nowISO, uid } from "@/lib/utils";
import { identity, requireRole } from "@/server/authz";
import { db } from "@/server/db";
import { audit } from "@/server/db/audit";
import { cuotaNormalDelDia, exencionAutomatica, puedeCorregirDia, tienePagosVigentes } from "@/server/db/dias";
import { ensureDays, ensureDaysInTx, type Tx } from "@/server/db/ensure";
import { getLedger } from "@/server/db/ledger";
import { clients, contracts, ledgerDays, omisiones, payments } from "@/server/db/schema";
import { enteroCOP, motivoRequerido, MutationError, mutationResponse, readObject } from "@/server/mutation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function versionDia(actual: number, revision: unknown) {
  if (revision !== actual) throw new MutationError(409, "Este día cambió. Actualiza el contrato antes de corregirlo.");
}

function hayHistorialDePago(tx: Tx, contractId: string, fecha: string) {
  return !!tx.select({ id: payments.id }).from(payments).where(and(
    eq(payments.contractId, contractId), eq(payments.fecha, fecha),
  )).limit(1).get();
}

export async function GET(req: Request) {
  const me = await identity();
  if (!me) return Response.json({ error: "no auth" }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const contractId = searchParams.get("contractId");
  if (!contractId) return Response.json({ error: "contractId requerido" }, { status: 400 });

  if (me.rol === "conductor") {
    const ct = db.select().from(contracts).where(eq(contracts.id, contractId)).get();
    if (!ct) return Response.json({ error: "no existe" }, { status: 404 });
    const cli = db.select().from(clients).where(eq(clients.id, ct.clientId)).get();
    if (cli?.userId !== me.id) return Response.json({ error: "no es tu contrato" }, { status: 403 });
  }
  const hoy = hoyBogota();
  try {
    ensureDays(contractId, hoy);
  } catch {
    // Devuelve los días ya disponibles si la generación no se pudo completar.
  }
  return Response.json({ ledger: await getLedger(contractId, me, hoy) });
}

// Genera los días faltantes. La cuota opcional se aplica a la fecha elegida.
export async function POST(req: Request) {
  try {
    const me = await requireRole("admin", "cobrador");
    const b = await readObject(req);
    const { contractId, fecha } = b;
    if (typeof contractId !== "string" || !contractId || typeof fecha !== "string" || !esFechaValida(fecha)) {
      throw new MutationError(400, "Ingresa un contrato y una fecha válida (YYYY-MM-DD)");
    }
    const cuota = b.cuotaDia === undefined ? undefined : enteroCOP(b.cuotaDia);
    if (cuota !== undefined && cuota <= 0) throw new MutationError(400, "cuotaDia inválida");
    const creados = db.transaction((tx) => {
      const hoy = hoyBogota();
      if (me.rol === "cobrador" && fecha > hoy) throw new MutationError(400, "fecha futura no permitida");
      const ct = tx.select({ id: contracts.id }).from(contracts).where(eq(contracts.id, contractId)).get();
      if (!ct) throw new MutationError(400, "contrato no existe");
      const filtro = and(eq(ledgerDays.contractId, contractId), eq(ledgerDays.fecha, fecha));
      const previa = cuota === undefined ? undefined : tx.select().from(ledgerDays).where(filtro).get();
      if (cuota !== undefined && !puedeCorregirDia(me.rol, fecha, hoy)) {
        throw new MutationError(403, "Solo puedes corregir las cuotas de hoy o ayer");
      }
      const motivo = cuota !== undefined && (previa || me.rol === "cobrador")
        ? motivoRequerido(b.motivo) : null;
      if (previa && (me.rol === "cobrador" || b.revision !== undefined)) versionDia(previa.revision, b.revision);

      const n = ensureDaysInTx(tx, contractId, fecha);
      const dia = cuota === undefined ? undefined : tx.select().from(ledgerDays).where(filtro).get();
      if (cuota !== undefined && dia && !dia.exento && dia.cuotaDia !== cuota) {
        const cambios = {
          cuotaDia: cuota, revision: dia.revision + 1,
          cuotaReferencia: !previa && me.rol === "admin" ? cuota : cuotaNormalDelDia(tx, dia),
          ...(motivo ? { motivo } : {}),
        };
        tx.update(ledgerDays).set(cambios).where(eq(ledgerDays.id, dia.id)).run();
        audit(tx, {
          userId: me.id, accion: "editar_dia", entidad: "ledger_days", entidadId: dia.id,
          antes: dia, despues: { ...dia, ...cambios, motivoCambio: motivo },
        });
      }
      audit(tx, {
        userId: me.id, accion: "generar_dias", entidad: "ledger_days", entidadId: contractId,
        despues: { hasta: fecha, creados: n, cuotaDia: cuota ?? null },
      });
      return n;
    }, { behavior: "immediate" });
    return Response.json({ ok: true, creados });
  } catch (error) {
    return error instanceof Response ? error : mutationResponse(error);
  }
}

export async function PATCH(req: Request) {
  try {
    const me = await requireRole("admin", "cobrador");
    const b = await readObject(req);
    const { contractId, fecha, accion } = b;
    if (typeof contractId !== "string" || !contractId || typeof fecha !== "string" || !esFechaValida(fecha)) {
      throw new MutationError(400, "Ingresa un contrato y una fecha válida (YYYY-MM-DD)");
    }
    if (accion !== undefined && accion !== "cuota" && accion !== "eximir" && accion !== "restaurar") {
      throw new MutationError(400, "Ajuste de día inválido");
    }
    if ((accion === undefined || b.nuevaFecha !== undefined) && me.rol !== "admin") {
      throw new MutationError(403, "Solo el admin puede cambiar fechas del contrato");
    }

    db.transaction((tx) => {
      if (!puedeCorregirDia(me.rol, fecha, hoyBogota())) {
        throw new MutationError(403, "Solo puedes corregir las cuotas o exenciones de hoy o ayer");
      }
      const filtro = and(eq(ledgerDays.contractId, contractId), eq(ledgerDays.fecha, fecha));
      const dia = tx.select().from(ledgerDays).where(filtro).get();
      if (!dia) throw new MutationError(404, "día no existe");
      if (accion || b.revision !== undefined) versionDia(dia.revision, b.revision);
      const motivo = accion || b.motivo ? motivoRequerido(b.motivo) : "Ajuste administrativo";
      const cambios: Partial<typeof ledgerDays.$inferSelect> = {};
      const filtroOmision = and(eq(omisiones.contractId, contractId), eq(omisiones.fecha, fecha));

      if (accion === "eximir" || accion === "restaurar") {
        if (me.rol !== "admin" && tienePagosVigentes(tx, contractId, fecha)) {
          throw new MutationError(403, "Solo el admin puede ajustar la exención de un día con pagos");
        }
        const omision = tx.select().from(omisiones).where(filtroOmision).get();
        cambios.cuotaReferencia = cuotaNormalDelDia(tx, dia);
        if (accion === "eximir") {
          if (dia.exento) throw new MutationError(409, "Este día ya está exento");
          const datos = { motivo, cuotaAnterior: dia.cuotaDia > 0 ? dia.cuotaDia : null };
          if (omision) tx.update(omisiones).set(datos).where(filtroOmision).run();
          else tx.insert(omisiones).values({ id: uid(), contractId, fecha, createdAt: nowISO(), ...datos }).run();
          Object.assign(cambios, { cuotaDia: 0, exento: 1, motivo });
        } else {
          const ct = tx.select({ domingos: contracts.omitirDomingos }).from(contracts)
            .where(eq(contracts.id, contractId)).get();
          const domingo = exencionAutomatica(fecha, ct?.domingos ?? 0);
          if (!dia.exento || (!omision && (domingo || dia.motivo === "Domingo"))) {
            throw new MutationError(409, "El día no tiene una exención manual");
          }
          const cuota = omision?.cuotaAnterior ?? (b.cuotaDia === undefined ? cambios.cuotaReferencia : enteroCOP(b.cuotaDia));
          if (cuota <= 0) throw new MutationError(400, "Ingresa una cuota mayor a cero");
          if (omision) tx.delete(omisiones).where(filtroOmision).run();
          Object.assign(cambios, { cuotaDia: domingo ? 0 : cuota, exento: domingo ? 1 : 0, motivo: domingo ? "Domingo" : null });
        }
      } else if (accion === "cuota" || b.cuotaDia !== undefined) {
        const cuota = enteroCOP(b.cuotaDia);
        if (cuota < 0 || (accion && cuota === 0)) throw new MutationError(400, "Ingresa una cuota mayor a cero");
        if (accion && dia.exento) throw new MutationError(409, "Quita la exención manual para cambiar la cuota");
        cambios.cuotaReferencia = cuotaNormalDelDia(tx, dia);
        cambios.cuotaDia = cuota;
        if (accion === "cuota") cambios.motivo = motivo;
      }

      if (accion === undefined && b.nuevaFecha !== undefined) {
        if (hayHistorialDePago(tx, contractId, fecha)) {
          throw new MutationError(400, "el día tiene pagos: mueve los pagos antes de cambiar la fecha");
        }
        const nueva = b.nuevaFecha;
        if (typeof nueva !== "string" || !esFechaValida(nueva)) throw new MutationError(400, "nuevaFecha inválida");
        if (tx.select({ id: ledgerDays.id }).from(ledgerDays).where(and(
          eq(ledgerDays.contractId, contractId), eq(ledgerDays.fecha, nueva),
        )).get()) throw new MutationError(400, "ya existe un día con esa fecha");
        cambios.fecha = nueva;
      }
      if (accion === undefined && b.motivo !== undefined) cambios.motivo = b.motivo ? motivo : null;
      if (!Object.keys(cambios).length) throw new MutationError(400, "nada que actualizar");
      cambios.revision = dia.revision + 1;
      tx.update(ledgerDays).set(cambios).where(eq(ledgerDays.id, dia.id)).run();
      audit(tx, {
        userId: me.id, accion: "editar_dia", entidad: "ledger_days", entidadId: dia.id,
        antes: dia, despues: { ...dia, ...cambios, accion, motivoCambio: motivo },
      });
    }, { behavior: "immediate" });
    return Response.json({ ok: true });
  } catch (error) {
    return error instanceof Response ? error : mutationResponse(error);
  }
}

export async function DELETE(req: Request) {
  try {
    const me = await requireRole("admin");
    const { searchParams } = new URL(req.url);
    const contractId = searchParams.get("contractId");
    const fecha = searchParams.get("fecha");
    if (!contractId || !fecha) throw new MutationError(400, "contractId y fecha");
    db.transaction((tx) => {
      if (hayHistorialDePago(tx, contractId, fecha)) throw new MutationError(400, "el día tiene historial de pagos");
      const dia = tx.select().from(ledgerDays).where(and(
        eq(ledgerDays.contractId, contractId), eq(ledgerDays.fecha, fecha),
      )).get();
      if (!dia) throw new MutationError(404, "día no existe");
      tx.delete(ledgerDays).where(eq(ledgerDays.id, dia.id)).run();
      audit(tx, { userId: me.id, accion: "borrar_dia", entidad: "ledger_days", entidadId: dia.id, antes: dia });
    }, { behavior: "immediate" });
    return Response.json({ ok: true });
  } catch (error) {
    return error instanceof Response ? error : mutationResponse(error);
  }
}
