import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { hoyBogota, sumarDias, uid } from "@/lib/utils";
import { db } from "@/server/db";
import { cajaMovimientos, ledgerDays, payments, users } from "@/server/db/schema";
import * as auditoria from "@/server/db/audit";
import { MutationError } from "@/server/mutation";
import { ensureDays } from "@/server/db/ensure";
import { getLedger } from "@/server/db/ledger";
import type { Role } from "@/server/db/schema";
import { GET as consultarCaja, POST as registrarCaja } from "@/app/api/caja/route";
import { DELETE as anularPago, POST as pago, PATCH as corregirPago } from "@/app/api/payments/route";
import { GET as consultarVehiculos } from "@/app/api/vehicles/route";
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

async function operar(accion: string, extras: Record<string, unknown> = {}) {
  const { seleccion } = await caja();
  return registrarCaja(req("caja", "POST", {
    accion, cobradorId, operacionId: uid(), revision: seleccion.revision, ...extras,
  }));
}

async function cierres() {
  const res = await consultarCaja(req(`caja?cobradorId=${cobradorId}&vista=cierres`));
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

describe("Administración de caja", () => {
  it("corrige la última apertura sin alterar el original ni la cuenta del conductor", async () => {
    await abrir(500000);
    const contractId = await fixture({ inicio: hoyBogota() });
    await cobrar(contractId, 25000);
    const { seleccion } = await caja();
    const op = {
      monto: 350000, motivo: "Conteo inicial corregido", revision: seleccion.revision, operacionId: uid(),
    };
    const primera = await operar("corregir_apertura", op);
    expect(primera.status).toBe(200);
    const { movimientoId } = await primera.json();
    expect(await (await operar("corregir_apertura", op)).json()).toEqual({ ok: true, movimientoId });
    expect((await operar("corregir_apertura", { ...op, monto: 250000 })).status).toBe(409);
    expect((await operar("corregir_apertura", { ...op, operacionId: uid() })).status).toBe(409);
    const registros = (await auditByAccion("corregir_apertura_caja")).filter((r) => r.entidadId === movimientoId);
    expect(registros).toHaveLength(1);
    expect(registros[0].userId).toBe(ADMIN.id);
    expect(JSON.parse(registros[0].antes!)).toMatchObject({ saldo: 525000, montoApertura: 500000 });
    expect(JSON.parse(registros[0].despues!)).toMatchObject({
      saldo: 375000, montoApertura: 350000, monto: -150000, motivo: op.motivo,
    });
    expect((await operar("corregir_apertura", { monto: 350000, motivo: "Sin cambio" })).status).toBe(400);
    expect((await operar("corregir_apertura", { monto: 360000, motivo: "Recibo adicional" })).status).toBe(200);
    expect((await operar("ajustar", { monto: -10000, motivo: "Salida justificada" })).status).toBe(200);
    expect((await operar("ajustar", { monto: 5000, motivo: "Reintegro" })).status).toBe(200);
    const vista = await caja();
    expect(vista.seleccion).toMatchObject({ saldo: 380000, montoApertura: 360000, cobradoHoy: 25000 });
    expect(vista.movimientos).toEqual(expect.arrayContaining([
      expect.objectContaining({ tipo: "apertura", monto: 500000 }),
      expect.objectContaining({ tipo: "correccion_apertura", monto: -150000 }),
      expect.objectContaining({ tipo: "correccion_apertura", monto: 10000 }),
    ]));
    expect(vista.arqueo).toMatchObject({ saldoAnterior: 500000, ajustes: -145000, saldo: 380000 });
    expect((await getLedger(contractId)).at(-1)?.totalPagado).toBe(25000);
  });

  it("valida importes, motivos y diferencias, incluso cuando se intenta cerrar con excedente", async () => {
    expect((await operar("ajustar", { monto: 150, motivo: "Sin apertura" })).status).toBe(409);
    await abrir(100);
    for (const monto of [0, 0.1, "x", null, Number.MAX_SAFE_INTEGER]) {
      expect((await operar("ajustar", { monto, motivo: "Prueba" })).status).toBe(400);
    }
    expect((await operar("corregir_apertura", { monto: -1, motivo: "Negativo" })).status).toBe(400);
    for (const accion of ["ajustar", "corregir_apertura", "cerrar", "reabrir"]) {
      const monto = accion === "ajustar" || accion === "corregir_apertura" ? 50 : undefined;
      expect((await operar(accion, { monto, motivo: "  " })).status).toBe(400);
    }
    const ajuste = { monto: -150, motivo: "Faltante verificado" };
    const respuesta = await operar("ajustar", ajuste);
    expect(respuesta.status).toBe(409);
    expect(await respuesta.json()).toMatchObject({ codigo: "DIFERENCIA_CAJA", diferencia: 50 });
    expect((await operar("ajustar", { ...ajuste, diferenciaConfirmada: 50 })).status).toBe(200);
    expect((await operar("cerrar", { motivo: "Fin" })).status).toBe(409);
    expect((await caja()).seleccion).toMatchObject({ saldo: -50, cerrada: false });
    expect((await operar("corregir_apertura", { monto: 0, motivo: "Recuento" })).status).toBe(409);
    expect((await operar("cerrar_jornada", { fecha: hoyBogota() })).status).toBe(200);
    expect((await caja()).corteHoy.saldo).toBe(-50);
  });

  it("guarda un solo arqueo por fecha de Bogotá y arrastra también los cobros tardíos", async () => {
    await abrir(100000);
    const contractId = await fixture({ inicio: hoyBogota() });
    await cobrar(contractId, 250000);
    const nequi = await cobrar(contractId, 150000, { metodo: "nequi" });
    await operar("registrar_entrega", { monto: 450000 });
    const vista = await caja();
    const corte = { fecha: vista.hoy, operacionId: uid(), revision: vista.seleccion.revision };
    expect(corte.fecha).toBe("2026-12-14");
    expect(vista.arqueo).toMatchObject({
      saldoAnterior: 100000, posteriores: 0, entregado: 450000, saldo: 50000, ajustes: 0,
      cobros: [{ metodo: "efectivo", monto: 250000 }, { metodo: "nequi", monto: 150000 }],
    });
    const res = await operar("cerrar_jornada", { ...corte, saldo: 0, arqueo: { saldo: 0 } });
    expect(res.status).toBe(200);
    const id = (await res.json()).movimientoId;
    expect((await operar("cerrar_jornada", corte)).status).toBe(200);
    expect((await operar("cerrar_jornada", { fecha: vista.hoy })).status).toBe(409);
    expect((await caja()).seleccion).toMatchObject({ saldo: 50000, cerrada: false, ultimoCorte: vista.hoy });
    expect((await caja()).corteHoy).toEqual(vista.arqueo);
    expect((await auditByAccion("cerrar_jornada_caja")).filter((r) => r.entidadId === id)).toHaveLength(1);

    await cobrar(contractId, 30000);
    vi.setSystemTime(new Date("2026-12-15T05:00:00Z"));
    expect((await operar("cerrar_jornada", { fecha: vista.hoy })).status).toBe(409);
    expect((await corregirPago(req("payments", "PATCH", {
      id: nequi.id, revision: 0, monto: 160000, metodo: "efectivo", motivo: "Recibo revisado",
    }))).status).toBe(200);
    const siguiente = await caja();
    expect(siguiente.corteHoy).toBeNull();
    expect(siguiente.arqueo).toMatchObject({
      saldoAnterior: 50000, posteriores: 30000, cobros: [], ajustes: 10000, entregado: 0, saldo: 90000,
    });
    expect((await operar("cerrar_jornada", { fecha: hoyBogota() })).status).toBe(200);
    const historial = await cierres();
    expect(historial.movimientos).toHaveLength(2);
    expect(historial.movimientos[0].arqueo).toEqual(siguiente.arqueo);
    expect(historial.movimientos[1]).toMatchObject({ id, monto: 0, arqueo: vista.arqueo });
    expect((await caja()).seleccion.saldo).toBe(90000);
  });

  it("rechaza un arqueo desactualizado y usa los cobros corregidos del mismo día solo una vez", async () => {
    await abrir();
    const contractId = await fixture({ inicio: hoyBogota() });
    const cobro = await cobrar(contractId, 40000, { metodo: "nequi" });
    const { seleccion } = await caja();
    await corregirPago(req("payments", "PATCH", {
      id: cobro.id, revision: 0, monto: 50000, metodo: "efectivo", motivo: "Recibo",
    }));
    expect((await operar("cerrar_jornada", { revision: seleccion.revision, fecha: hoyBogota() })).status).toBe(409);
    expect((await cierres()).movimientos).toHaveLength(0);
    expect((await caja()).arqueo).toMatchObject({
      cobros: [{ metodo: "efectivo", monto: 50000 }], ajustes: 0, saldo: 50000,
    });
  });

  it("concilia reversiones de entregas anteriores y conserva el acumulado si se omite un día", async () => {
    await abrir(100000);
    const recibo = await operar("registrar_entrega", { monto: 80000 });
    const entregaId = (await recibo.json()).movimientoId;
    expect((await operar("cerrar_jornada", { fecha: hoyBogota() })).status).toBe(200);
    vi.setSystemTime(new Date("2026-12-15T15:00:00Z"));
    expect((await operar("revertir_entrega", { entregaId, motivo: "Recibo equivocado" })).status).toBe(200);
    expect((await caja()).arqueo).toMatchObject({ saldoAnterior: 20000, posteriores: 80000, entregado: 0, saldo: 100000 });
    expect((await cierres()).movimientos[0].arqueo).toMatchObject({ entregado: 80000, saldo: 20000 });
    vi.setSystemTime(new Date("2026-12-16T15:00:00Z"));
    expect((await caja()).arqueo).toMatchObject({ saldoAnterior: 100000, posteriores: 0, saldo: 100000 });
  });

  it("rechaza solicitudes incompletas o intentos de asignar un monto al cierre", async () => {
    await abrir();
    const enviar = (campos: Record<string, unknown>) => registrarCaja(req("caja", "POST", {
      operacionId: uid(), cobradorId, ...campos,
    }));
    for (const campos of [
      { accion: "cerrar_jornada", revision: 1 },
      { accion: "cerrar_jornada", fecha: "2026-02-31", revision: 1 },
      { accion: "ajustar", monto: 1000, motivo: "Sin revisión" },
      { accion: "cerrar", monto: 1000, motivo: "Prueba", revision: 1 },
      { accion: "editar_saldo", monto: 50000, revision: 1 },
    ]) expect((await enviar(campos)).status).toBe(400);
    expect((await caja()).seleccion).toMatchObject({ revision: 1, saldo: 0, cerrada: false });
  });

  it("bloquea cobros, ajustes, anulaciones y reversiones hasta reabrir con saldo cero", async () => {
    await abrir();
    const contractId = await fixture({ inicio: hoyBogota() });
    const cobro = await cobrar(contractId, 17000);
    const cierre = { motivo: "Fin de ruta" };
    expect((await operar("cerrar", cierre)).status).toBe(409);
    const entrega = await operar("registrar_entrega", { monto: 17000 });
    const entregaId = (await entrega.json()).movimientoId;
    expect((await operar("cerrar", cierre)).status).toBe(200);
    const estado = await caja();
    expect(estado.seleccion).toMatchObject({ saldo: 0, cerrada: true, montoApertura: 0 });
    expect(estado.arqueo).toBeNull();
    const vehiculos = await (await consultarVehiculos()).json();
    expect(vehiculos.cobradores).toContainEqual(expect.objectContaining({ id: cobradorId, cerrada: true }));
    expect((await abrir(5000)).status).toBe(409);
    expect((await operar("cerrar", cierre)).status).toBe(409);
    expect((await operar("ajustar", { monto: 1000, motivo: "Cambio" })).status).toBe(409);
    expect((await operar("revertir_entrega", { entregaId, motivo: "Duplicada" })).status).toBe(409);
    expect((await operar("registrar_entrega", { monto: 1000 })).status).toBe(409);
    expect((await operar("cerrar_jornada", { fecha: hoyBogota() })).status).toBe(409);
    expect((await corregirPago(req("payments", "PATCH", {
      id: cobro.id, revision: 0, monto: 18000, motivo: "Recibo",
    }))).status).toBe(409);
    expect((await anularPago(req(`payments?id=${cobro.id}`, "DELETE"))).status).toBe(409);
    const nuevo = await fixture({ inicio: hoyBogota() });
    const intento = () => pago(req("payments", "POST", { contractId: nuevo, monto: 30000, cobradorId }));
    expect((await intento()).status).toBe(409);
    como(cobradorId, "cobrador");
    expect((await (await consultarVehiculos()).json()).miCajaCerrada).toBe(true);
    expect((await intento()).status).toBe(409);
    expect(db.select().from(payments).where(eq(payments.contractId, nuevo)).all()).toHaveLength(0);
    expect(db.select().from(ledgerDays).where(eq(ledgerDays.contractId, nuevo)).all()).toHaveLength(0);
    expect((await getLedger(contractId)).at(-1)?.totalPagado).toBe(17000);
    expect((await caja()).seleccion.revision).toBe(estado.seleccion.revision);

    como(ADMIN.id, "admin");
    const reabrir = { motivo: "Reasignación de ruta" };
    db.update(users).set({ activo: 0 }).where(eq(users.id, cobradorId)).run();
    expect((await operar("reabrir", reabrir)).status).toBe(400);
    db.update(users).set({ activo: 1 }).where(eq(users.id, cobradorId)).run();
    expect((await operar("reabrir", reabrir)).status).toBe(200);
    expect((await operar("reabrir", reabrir)).status).toBe(409);
    expect((await intento()).status).toBe(200);
    expect((await caja()).seleccion).toMatchObject({ saldo: 30000, cerrada: false });
    expect((await cierres()).movimientos).toMatchObject([
      { tipo: "reapertura", motivo: reabrir.motivo }, { tipo: "cierre", motivo: cierre.motivo },
    ]);
  });

  it("reserva las acciones al admin y limita la consulta de cierres al cobrador correspondiente", async () => {
    await abrir();
    await operar("cerrar_jornada", { fecha: hoyBogota() });
    const otro = await mkUser("cobrador");
    for (const rol of ["cobrador", "conductor", "viewer"] as const) {
      como(cobradorId, rol);
      for (const accion of ["corregir_apertura", "ajustar", "cerrar_jornada", "cerrar", "reabrir"]) {
        expect((await registrarCaja(req("caja", "POST", { accion, cobradorId }))).status).toBe(403);
      }
      expect((await consultarCaja(req(`caja?cobradorId=${otro}&vista=cierres`))).status).toBe(403);
      if (rol === "cobrador") expect((await cierres()).movimientos).toHaveLength(1);
      else expect((await consultarCaja(req("caja?vista=cierres"))).status).toBe(403);
    }
  });

  it("revierte el movimiento si falla la auditoría", async () => {
    await abrir(100000);
    const audit = vi.spyOn(auditoria, "audit").mockImplementationOnce(() => {
      throw new MutationError(500, "Fallo de auditoría simulado");
    });
    try {
      expect((await operar("cerrar_jornada", { fecha: hoyBogota() })).status).toBe(500);
      expect((await caja()).seleccion).toMatchObject({ revision: 1, ultimoCorte: null, saldo: 100000 });
      expect((await cierres()).movimientos).toHaveLength(0);
    } finally {
      audit.mockRestore();
    }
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
