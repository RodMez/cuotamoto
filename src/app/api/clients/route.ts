import { identity, requireRole } from "@/server/authz";
import { db } from "@/server/db";
import { clients, contracts, users } from "@/server/db/schema";
import { eq } from "drizzle-orm";
import { uid, nowISO } from "@/lib/utils";
import { crearClienteSchema, editarClienteSchema } from "@/lib/validators";
import { audit } from "@/server/db/audit";
import { MutationError, mutationResponse } from "@/server/mutation";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/clients -> lista (conductor: solo su ficha)
export async function GET() {
  const me = await identity();
  if (!me) return Response.json({ error: "no auth" }, { status: 401 });
  const all = await db.select().from(clients);
  if (me.rol === "conductor") {
    return Response.json({ clients: all.filter((c) => c.userId === me.id) });
  }
  return Response.json({ clients: all });
}

// POST /api/clients {nombre, telefono, documento?} (admin/cobrador)
export async function POST(req: Request) {
  let me;
  try {
    me = await requireRole("admin", "cobrador");
  } catch (res) {
    return res as Response;
  }
  const parsed = crearClienteSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success)
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "datos inválidos" },
      { status: 400 },
    );
  const { nombre, telefono, documento } = parsed.data;
  const row = { id: uid(), nombre, telefono, documento: documento ?? null, createdAt: nowISO() };
  try {
    db.transaction((tx) => {
      tx.insert(clients).values(row).run();
      audit(tx, {
        userId: me.id, accion: "crear_cliente", entidad: "clients",
        entidadId: row.id, despues: row,
      });
    });
  } catch {
    return Response.json({ error: "teléfono ya existe" }, { status: 409 });
  }
  return Response.json({ ok: true, client: row });
}

// PATCH /api/clients {clientId, nombre?, telefono?, documento?} (admin/cobrador)
// Si el conductor está vinculado a un usuario, sincroniza nombre y teléfono en la misma transacción.
export async function PATCH(req: Request) {
  let me;
  try {
    me = await requireRole("admin", "cobrador");
  } catch (res) {
    return res as Response;
  }
  const parsed = editarClienteSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return Response.json(
      { error: parsed.error.issues[0]?.message ?? "datos inválidos" },
      { status: 400 },
    );
  }
  const { clientId, nombre, telefono, documento } = parsed.data;
  if (nombre === undefined && telefono === undefined && documento === undefined) {
    return Response.json({ error: "nada que actualizar" }, { status: 400 });
  }

  try {
    db.transaction((tx) => {
      const target = tx.select().from(clients).where(eq(clients.id, clientId)).get();
      if (!target) throw new MutationError(404, "el conductor no existe");

      const patch: Partial<typeof clients.$inferInsert> = {};
      if (nombre !== undefined) patch.nombre = nombre;
      if (telefono !== undefined) patch.telefono = telefono;
      if (documento !== undefined) patch.documento = documento === "" ? null : documento;

      try {
        tx.update(clients).set(patch).where(eq(clients.id, target.id)).run();
        if (target.userId && (nombre !== undefined || telefono !== undefined)) {
          const userPatch: Partial<typeof users.$inferInsert> = {};
          if (nombre !== undefined) userPatch.name = nombre;
          if (telefono !== undefined) userPatch.telefono = telefono;
          tx.update(users).set(userPatch).where(eq(users.id, target.userId)).run();
        }
      } catch (err) {
        if (err instanceof Error && "code" in err && String(err.code).startsWith("SQLITE_CONSTRAINT")) {
          throw new MutationError(409, "teléfono ya existe");
        }
        throw err;
      }

      audit(tx, {
        userId: me.id,
        accion: "editar_cliente",
        entidad: "clients",
        entidadId: target.id,
        antes: target,
        despues: patch,
      });
    }, { behavior: "immediate" });
  } catch (e) {
    return mutationResponse(e);
  }
  return Response.json({ ok: true });
}

// DELETE /api/clients?id= (solo admin; bloqueado si tiene contratos asociados)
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
      const target = tx.select().from(clients).where(eq(clients.id, id)).get();
      if (!target) throw new MutationError(404, "el conductor no existe");
      const conContrato = tx
        .select({ id: contracts.id })
        .from(contracts)
        .where(eq(contracts.clientId, id))
        .limit(1)
        .get();
      if (conContrato) {
        throw new MutationError(409, "tiene contratos asociados, no se puede borrar");
      }
      tx.delete(clients).where(eq(clients.id, id)).run();
      audit(tx, {
        userId: me.id,
        accion: "borrar_cliente",
        entidad: "clients",
        entidadId: id,
        antes: target,
      });
    }, { behavior: "immediate" });
  } catch (e) {
    return mutationResponse(e);
  }
  return Response.json({ ok: true });
}
