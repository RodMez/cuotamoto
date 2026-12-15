import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { hoyBogota, sumarDias, uid } from "@/lib/utils";
import { db } from "@/server/db";
import { cajaMovimientos, ledgerDays } from "@/server/db/schema";
import { ensureDays } from "@/server/db/ensure";
import { getLedger } from "@/server/db/ledger";
import type { Role } from "@/server/db/schema";
import { GET as consultarCaja, POST as registrarCaja } from "@/app/api/caja/route";
import { POST as pago, PATCH as corregirPago } from "@/app/api/payments/route";
import { GET as consultarLedger, POST as generarLedger, PATCH as corregirDia } from "@/app/api/ledger/route";
import { DELETE as borrarUsuario } from "@/app/api/admin/users/route";
import { auditByAccion, fixture, migrateTestDb, mkUser } from "./helpers";

const authMocks = vi.hoisted(() => ({ requireRole: vi.fn(), identity: vi.fn() }));
vi.mock("@/server/authz", () => authMocks);
const ADMIN = { id: "admin-caja-prueba", rol: "admin" as const };
let cobradorId: string;

function como(id: string, rol: Role) {
  authMocks.identity.mockResolvedValue({ id, rol });
  authMocks.requireRole.mockImplementation(async (...permitidos: Role[]) => {
    if (!permitidos.includes(rol)) throw Response.json({ error: "sin permiso" }, { status: 403 });
    return { id, rol };
  });
}

function req(ruta: string, method = "GET", body?: unknown) {
  return new Request(`http://localhost/api/${ruta}`, { method, body: body === undefined ? undefined : JSON.stringify(body) });
}

function abrir(monto = 0) {
  return registrarCaja(req("caja", "POST", { accion: "abrir", cobradorId, monto, operacionId: uid() }));
}

async function cobrar(contractId: string, monto: number, extras: Record<string, unknown> = {}) {
  const res = await pago(req("payments", "POST", { contractId, monto, cobradorId, ...extras }));
  const payload = await res.json();
  expect(res.status, String(payload.error ?? "")).toBe(200);
  return payload.payment;
}

async function caja(id = cobradorId) {
  const res = await consultarCaja(req(`caja?cobradorId=${id}`));
  expect(res.status).toBe(200);
  return res.json();
}

beforeAll(() => migrateTestDb());
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-12-15T03:45:00Z"));
  cobradorId = await mkUser("cobrador");
  como(ADMIN.id, ADMIN.rol);
});
afterEach(() => vi.useRealTimers());

describe("Caja del cobrador", () => {
  it("atribuye el recaudo al receptor, descuenta entregas parciales y admite reintentos", async () => {
    expect((await abrir(200000)).status).toBe(200);
    expect((await abrir(200000)).status).toBe(409);
    const contractId = await fixture({ inicio: hoyBogota() });
    const operacionId = uid();
    const cobro = await cobrar(contractId, 50000, { metodo: "nequi", operacionId });
    expect(cobro).toMatchObject({ cobradorId, createdBy: ADMIN.id, fecha: "2026-12-14" });
    expect((await cobrar(contractId, 50000, { metodo: "nequi", operacionId })).id).toBe(cobro.id);
    const entrega = { accion: "registrar_entrega", cobradorId, monto: 100000, operacionId: uid() };
    const primera = await registrarCaja(req("caja", "POST", entrega));
    const reintento = await registrarCaja(req("caja", "POST", entrega));
    expect(primera.status).toBe(200);
    const { movimientoId } = await primera.json();
    expect(await reintento.json()).toMatchObject({ movimientoId });
    expect((await caja()).seleccion).toMatchObject({ saldo: 150000, cobradoHoy: 50000, entregadoHoy: 100000 });
    expect((await caja()).movimientos).toEqual(expect.arrayContaining([expect.objectContaining({ tipo: "cobro", metodo: "nequi" })]));
    expect((await getLedger(contractId))[0].credito).toBe(33000);

    como(cobradorId, "cobrador");
    expect((await caja()).cajas).toHaveLength(1);
    expect((await consultarCaja(req("caja?cobradorId=otra"))).status).toBe(403);
    expect((await registrarCaja(req("caja", "POST", entrega))).status).toBe(403);
    como("lector-caja", "viewer");
    expect((await consultarCaja(req("caja"))).status).toBe(403);
    como(ADMIN.id, "admin");
    expect((await borrarUsuario(req(`admin/users?id=${cobradorId}`, "DELETE"))).status).toBe(409);
  });

  it("toma el conteo de apertura como punto de partida y revierte entregas fechadas", async () => {
    const contractId = await fixture({ inicio: sumarDias(hoyBogota(), -3) });
    vi.setSystemTime(new Date("2026-12-13T16:00:00Z"));
    const previo = await cobrar(contractId, 30000);
    expect((await abrir()).status).toBe(200);

    vi.setSystemTime(new Date("2026-12-15T03:45:00Z"));
    const res = await corregirPago(req("payments", "PATCH", { id: previo.id, revision: 0, monto: 35000, motivo: "Monto confirmado" }));
    expect(res.status).toBe(200);
    expect((await caja()).seleccion.saldo).toBe(0);
    await cobrar(contractId, 40000);
    const entrega = { accion: "registrar_entrega", cobradorId, monto: 10000 };
    expect((await registrarCaja(req("caja", "POST", { ...entrega, fecha: "2026-12-12", operacionId: uid() }))).status).toBe(400);
    const registrada = await registrarCaja(req("caja", "POST", { ...entrega, fecha: "2026-12-13", operacionId: uid() }));
    expect(registrada.status).toBe(200);
    const { movimientoId } = await registrada.json();
    expect((await caja()).seleccion).toMatchObject({ saldo: 30000, entregadoHoy: 0 });
    const revertir = { accion: "revertir_entrega", cobradorId, entregaId: movimientoId, motivo: "Entrega duplicada", operacionId: uid() };
    expect((await registrarCaja(req("caja", "POST", revertir))).status).toBe(200);
    expect((await registrarCaja(req("caja", "POST", { ...revertir, operacionId: uid() }))).status).toBe(409);
    expect((await caja()).seleccion.saldo).toBe(40000);
  });

  it("exige confirmación para una diferencia y concilia con la corrección del cobro", async () => {
    expect((await abrir()).status).toBe(200);
    const contractId = await fixture({ inicio: hoyBogota() });
    const cobro = await cobrar(contractId, 80000);
    const entrega = { accion: "registrar_entrega", cobradorId, monto: 100000, operacionId: uid() };
    const porConfirmar = await registrarCaja(req("caja", "POST", entrega));
    expect(porConfirmar.status).toBe(409);
    expect(await porConfirmar.json()).toMatchObject({ codigo: "DIFERENCIA_CAJA", diferencia: 20000 });
    expect((await caja()).seleccion.saldo).toBe(80000);
    expect((await registrarCaja(req("caja", "POST", { ...entrega, diferenciaConfirmada: 20000 }))).status).toBe(400);
    expect((await registrarCaja(req("caja", "POST", { ...entrega, diferenciaConfirmada: 20000, motivo: "Transferencia verificada" }))).status).toBe(200);
    expect((await caja()).seleccion.saldo).toBe(-20000);
    const ajustar = { id: cobro.id, revision: 0, monto: 100000, motivo: "Comprobante del conductor" };
    expect((await corregirPago(req("payments", "PATCH", ajustar))).status).toBe(200);
    expect((await corregirPago(req("payments", "PATCH", ajustar))).status).toBe(409);
    expect((await caja()).seleccion).toMatchObject({ saldo: 0, cobradoHoy: 100000, entregadoHoy: 100000 });
    const anular = { id: cobro.id, revision: 1, accion: "anular", motivo: "Pago duplicado" };
    expect((await corregirPago(req("payments", "PATCH", anular))).status).toBe(409);
    expect((await corregirPago(req("payments", "PATCH", { ...anular, diferenciaConfirmada: 100000 }))).status).toBe(200);
    expect((await getLedger(contractId))[0].totalPagado).toBe(0);
    expect((await caja()).seleccion).toMatchObject({ saldo: -100000, cobradoHoy: 0 });
    expect((await auditByAccion("anular_pago")).some((a) => a.entidadId === cobro.id)).toBe(true);
  });
});

describe("Correcciones del cobrador", () => {
  it("mueve un pago propio anterior al contrato correcto y conserva su fecha", async () => {
    expect((await abrir()).status).toBe(200);
    const hoy = hoyBogota();
    const inicio = sumarDias(hoy, -5);
    const origen = await fixture({ inicio });
    const destino = await fixture({ inicio });
    como(cobradorId, "cobrador");
    const registrado = await cobrar(origen, 17000);
    expect(registrado.createdBy).toBe(cobradorId);
    const otroCobrador = await mkUser("cobrador");
    como(otroCobrador, "cobrador");
    const editar = { id: registrado.id, revision: 0, contractId: destino, motivo: "Moto equivocada" };
    expect((await corregirPago(req("payments", "PATCH", editar))).status).toBe(403);
    como(cobradorId, "cobrador");
    expect((await corregirPago(req("payments", "PATCH", { ...editar, monto: 18000 }))).status).toBe(403);
    expect((await corregirPago(req("payments", "PATCH", { ...editar, accion: "anular" }))).status).toBe(403);
    const despues = sumarDias(hoy, 6);
    ensureDays(destino, despues);
    db.delete(ledgerDays).where(and(eq(ledgerDays.contractId, destino), eq(ledgerDays.fecha, hoy))).run();
    vi.setSystemTime(new Date("2026-12-21T15:00:00Z"));
    const movido = await corregirPago(req("payments", "PATCH", { ...editar, metodo: "efectivo", nota: "Moto verificada" }));
    expect(movido.status).toBe(200);
    expect((await movido.json()).payment).toMatchObject({ contractId: destino, fecha: hoy, monto: 17000 });
    expect((await getLedger(origen)).find((r) => r.fecha === hoy)?.totalPagado).toBe(0);
    expect((await getLedger(destino)).find((r) => r.fecha === hoy)?.totalPagado).toBe(17000);
    expect((await caja()).seleccion.saldo).toBe(17000);
    expect(db.select().from(cajaMovimientos).where(eq(cajaMovimientos.pagoId, registrado.id)).all()).toHaveLength(2);
  });

  it("limita los ajustes a hoy y ayer y reserva para admin la exención con pagos", async () => {
    const hoy = hoyBogota();
    const ayer = sumarDias(hoy, -1);
    const anterior = sumarDias(hoy, -2);
    const contractId = await fixture({ inicio: anterior });
    ensureDays(contractId, hoy);
    expect((await abrir()).status).toBe(200);
    await cobrar(contractId, 5000);
    como(cobradorId, "cobrador");
    const ajuste = { contractId, revision: 0, accion: "cuota", cuotaDia: 15000, motivo: "Cuota anotada con error" };
    expect((await corregirDia(req("ledger", "PATCH", { ...ajuste, fecha: anterior }))).status).toBe(403);
    expect((await generarLedger(req("ledger", "POST", { ...ajuste, fecha: anterior }))).status).toBe(403);
    expect((await corregirDia(req("ledger", "PATCH", { ...ajuste, fecha: ayer }))).status).toBe(200);
    expect((await corregirDia(req("ledger", "PATCH", { ...ajuste, fecha: hoy }))).status).toBe(200);
    const eximir = { contractId, fecha: hoy, accion: "eximir", revision: 1, motivo: "Taller" };
    expect((await corregirDia(req("ledger", "PATCH", eximir))).status).toBe(403);

    como(ADMIN.id, "admin");
    expect((await corregirDia(req("ledger", "PATCH", eximir))).status).toBe(200);
    const exento = (await getLedger(contractId)).at(-1)!;
    expect(exento).toMatchObject({ cuotaDia: 0, exento: true, totalPagado: 5000, deudaAcumulada: 27000 });
    const restaurar = { ...eximir, revision: 2, accion: "restaurar", motivo: "Omisión cargada por error" };
    como(cobradorId, "cobrador");
    expect((await corregirDia(req("ledger", "PATCH", restaurar))).status).toBe(403);
    como(ADMIN.id, "admin");
    expect((await corregirDia(req("ledger", "PATCH", restaurar))).status).toBe(200);
    expect((await getLedger(contractId)).at(-1)).toMatchObject({ cuotaDia: 15000, exento: false });
    ensureDays(contractId, sumarDias(hoy, 1));
    expect((await getLedger(contractId)).at(-1)?.cuotaDia).toBe(17000);
    expect((await caja()).seleccion.saldo).toBe(5000);
    const api = await consultarLedger(req(`ledger?contractId=${contractId}`));
    expect((await api.json()).ledger.find((d: { fecha: string }) => d.fecha === hoy).ajustes.cuota).toBe(true);
  });
});
