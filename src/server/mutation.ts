import { createHash } from "node:crypto";

export class MutationError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export function mutationResponse(error: unknown) {
  if (error instanceof MutationError) {
    return Response.json({ error: error.message, ...error.details }, { status: error.status });
  }
  if (error instanceof Error && "code" in error && String(error.code).startsWith("SQLITE_BUSY")) {
    return Response.json({ error: "Hay otro cambio en curso. Reintenta." }, { status: 409 });
  }
  console.error(error);
  return Response.json({ error: "No se pudo completar la operación" }, { status: 500 });
}

export async function readObject(req: Request): Promise<Record<string, unknown>> {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new MutationError(400, "Datos de la operación inválidos");
  }
  return body;
}

export function enteroCOP(value: unknown): number {
  const numero = typeof value === "number" || (typeof value === "string" && value.trim())
    ? Number(value)
    : NaN;
  if (!Number.isSafeInteger(numero)) throw new MutationError(400, "Ingresa un importe entero en COP");
  return numero;
}

export function motivoRequerido(motivo: unknown): string {
  if (typeof motivo !== "string" || !motivo.trim() || motivo.trim().length > 500) {
    throw new MutationError(400, "Ingresa un motivo de hasta 500 caracteres");
  }
  return motivo.trim();
}

export function idOperacion(value: unknown): string {
  if (typeof value !== "string" || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) {
    throw new MutationError(400, "Identificador de operación inválido");
  }
  return value.toLowerCase();
}

export function huellaOperacion(datos: unknown[]): string {
  return createHash("sha256").update(JSON.stringify(datos)).digest("hex");
}
