import { identity, requireRole } from "@/server/authz";
import { db } from "@/server/db";
import { cajaCerrada } from "@/server/db/caja";
import { cajaMovimientos, vehicles, contracts, clients, users } from "@/server/db/schema";
import { and, asc, eq } from "drizzle-orm";
import { uid, nowISO } from "@/lib/utils";
import { editarVehiculoSchema } from "@/lib/validators";
import { audit } from "@/server/db/audit";
import { MutationError, mutationResponse } from "@/server/mutation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const me = await identity();
  if (!me) return Response.json({ error: "no auth" }, { status: 401 });
  // conductor solo ve su contrato (se filtra en contracts)
  const vehs = await db.select().from(vehicles);
  const cts = await db.select().from(contracts);
  const clis = await db.select().from(clients);
  if (me.rol === "conductor") {
    const myClient = clis.find((c) => c.userId === me.id);
    const myCts = cts.filter((c) => c.clientId === myClient?.id);
    const myVehIds = new Set(myCts.map((c) => c.vehicleId));
    return Response.json({
      rol: me.rol,
      vehicles: vehs.filter((v) => myVehIds.has(v.id)),
      contracts: myCts,
      clients: myClient ? [myClient] : [],
    });
  }
  const cajas = me.rol === "admin" || me.rol === "cobrador"
    ? db.select({ id: users.id, nombre: users.name, cerrada: cajaCerrada }).from(users)
        .leftJoin(cajaMovimientos, eq(users.id, cajaMovimientos.cobradorId))
        .where(and(eq(users.rol, "cobrador"), eq(users.activo, 1), me.rol === "cobrador" ? eq(users.id, me.id) : undefined))
        .groupBy(users.id).orderBy(asc(users.name), asc(users.id)).all()
    : [];
  return Response.json({
    rol: me.rol, vehicles: vehs, contracts: cts, clients: clis,
    cobradores: me.rol === "admin" ? cajas : undefined,
    miCajaCerrada: me.rol === "cobrador" ? cajas[0]?.cerrada : undefined,
  });
}

export async function POST(req: Request) {
  let me;
  try {
    me = await requireRole("admin");
  } catch (res) {
    return res as Response;
  }
  const b = await req.json();
  const placa = String(b.placa ?? "").trim().toUpperCase();
  const cuotaBase = Number(b.cuotaBase);
  if (!placa || !Number.isInteger(cuotaBase) || cuotaBase <= 0)
    return Response.json({ error: "placa y cuotaBase válidos" }, { status: 400 });
  const row = {
    id: uid(),
    placa,
    alias: String(b.alias ?? ""),
    cuotaBase,
    activa: 1,
    createdAt: nowISO(),
  };
  try {
    db.transaction((tx) => {
      tx.insert(vehicles).values(row).run();
      audit(tx, {
        userId: me.id, accion: "crear_vehiculo", entidad: "vehicles",
        entidadId: row.id, despues: row,
      });
    });
  } catch {
    return Response.json({ error: "placa ya existe" }, { status: 409 });
  }
  return Response.json({ ok: true, vehicle: row });
}

// PATCH /api/vehicles {vehicleId, placa?, alias?, cuotaBase?, activa?} (solo admin)
export async function PATCH(req: Request) {
  let me;
  try {
    me = await requireRole("admin");
  } catch (res) {
    return res as Response;
  }
  const parsed = editarVehiculoSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "datos inválidos" },
      { status: 400 },
    );
  }
  const { vehicleId, placa, alias, cuotaBase, activa } = parsed.data;
  if (placa === undefined && alias === undefined && cuotaBase === undefined && activa === undefined) {
    return Response.json({ error: "nada que actualizar" }, { status: 400 });
  }

  try {
    db.transaction((tx) => {
      const target = tx.select().from(vehicles).where(eq(vehicles.id, vehicleId)).get();
      if (!target) throw new MutationError(404, "vehículo no existe");

      if (activa === 0 && (target.activa ?? 1) !== 0) {
        const ctActivo = tx
          .select({ id: contracts.id })
          .from(contracts)
          .where(and(eq(contracts.vehicleId, vehicleId), eq(contracts.activo, 1)))
          .limit(1)
          .get();
        if (ctActivo) {
          throw new MutationError(409, "no puedes desactivar un vehículo con contrato activo");
        }
      }

      const patch: Partial<typeof vehicles.$inferInsert> = {};
      if (placa !== undefined) patch.placa = placa;
      if (alias !== undefined) patch.alias = alias === "" ? null : alias;
      if (cuotaBase !== undefined) patch.cuotaBase = cuotaBase;
      if (activa !== undefined) patch.activa = activa;

      try {
        tx.update(vehicles).set(patch).where(eq(vehicles.id, vehicleId)).run();
      } catch (err) {
        if (err instanceof Error && "code" in err && String(err.code).startsWith("SQLITE_CONSTRAINT")) {
          throw new MutationError(409, "placa ya existe");
        }
        throw err;
      }

      audit(tx, {
        userId: me.id,
        accion: "editar_vehiculo",
        entidad: "vehicles",
        entidadId: vehicleId,
        antes: target,
        despues: patch,
      });
    }, { behavior: "immediate" });
  } catch (e) {
    return mutationResponse(e);
  }
  return Response.json({ ok: true });
}

// DELETE /api/vehicles?id= (solo admin; bloqueado si tiene contratos asociados)
export async function DELETE(req: Request) {
  let me;
  try {
    me = await requireRole("admin");
  } catch (res) {
    return res as Response;
  }
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id") ?? "";
  if (!id) return Response.json({ error: "id requerido" }, { status: 400 });

  try {
    db.transaction((tx) => {
      const target = tx.select().from(vehicles).where(eq(vehicles.id, id)).get();
      if (!target) throw new MutationError(404, "vehículo no existe");
      const conContrato = tx
        .select({ id: contracts.id })
        .from(contracts)
        .where(eq(contracts.vehicleId, id))
        .limit(1)
        .get();
      if (conContrato) {
        throw new MutationError(409, "tiene contratos asociados, desactívalo en vez de borrarlo");
      }
      tx.delete(vehicles).where(eq(vehicles.id, id)).run();
      audit(tx, {
        userId: me.id,
        accion: "borrar_vehiculo",
        entidad: "vehicles",
        entidadId: id,
        antes: target,
      });
    }, { behavior: "immediate" });
  } catch (e) {
    return mutationResponse(e);
  }
  return Response.json({ ok: true });
}
