import { requireRole } from "@/server/authz";
import { getCaja } from "@/server/db/caja";
import { registrarMovimientoCaja } from "@/server/db/operaciones-caja";
import { MutationError, mutationResponse, readObject } from "@/server/mutation";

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
    const movimientoId = registrarMovimientoCaja(me.id, await readObject(req));
    return Response.json({ ok: true, movimientoId });
  } catch (error) {
    return error instanceof Response ? error : mutationResponse(error);
  }
}
