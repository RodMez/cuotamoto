import { describe, expect, it } from "vitest";
import {
  ajustePayload,
  isValidCliente,
  isValidUsuario,
  isValidVehiculo,
  puedeAvanzarWizard,
  vehiculosLibres,
} from "@/lib/form-valid";

describe("isValidVehiculo", () => {
  it("placa ≥4 y cuota entera >0", () => {
    expect(isValidVehiculo("PMO-1", "17000")).toBe(true);
    expect(isValidVehiculo("  PMO-1  ", "17000")).toBe(true);
    expect(isValidVehiculo("PM", "17000")).toBe(false);
    expect(isValidVehiculo("", "17000")).toBe(false);
    expect(isValidVehiculo("PMO-1", "0")).toBe(false);
    expect(isValidVehiculo("PMO-1", "-5")).toBe(false);
    expect(isValidVehiculo("PMO-1", "17.5")).toBe(false);
    expect(isValidVehiculo("PMO-1", "abc")).toBe(false);
    expect(isValidVehiculo("PMO-1", "")).toBe(false);
  });
});

describe("isValidCliente", () => {
  it("nombre ≥3 y teléfono 7–15 dígitos/+ /espacio", () => {
    expect(isValidCliente("Juan", "3001234567")).toBe(true);
    expect(isValidCliente("  Ana  ", "  3001234  ")).toBe(true);
    expect(isValidCliente("Jo", "3001234567")).toBe(false);
    expect(isValidCliente("Juan", "123")).toBe(false);
    expect(isValidCliente("Juan", "300-1234")).toBe(false);
  });
});

describe("isValidUsuario", () => {
  it("tel ≥5, pass ≥8 y link solo exigido a conductor", () => {
    expect(isValidUsuario("30011", "12345678", "cobrador", "")).toBe(true);
    expect(isValidUsuario("30011", "12345678", "conductor", "")).toBe(false);
    expect(isValidUsuario("30011", "12345678", "conductor", "ct1")).toBe(true);
    expect(isValidUsuario("123", "12345678", "cobrador", "")).toBe(false);
    expect(isValidUsuario("30011", "1234567", "cobrador", "")).toBe(false);
  });
});

describe("vehiculosLibres", () => {
  it("excluye vehículos con contrato activo o inactivos (undefined cuenta como activo)", () => {
    const vehs = [{ id: "v1" }, { id: "v2", activa: 1 }, { id: "v3" }, { id: "v4", activa: 0 }];
    const cts = [
      { vehicleId: "v1", activo: 1 },
      { vehicleId: "v2", activo: 0 },
    ];
    expect(vehiculosLibres(vehs, cts).map((v) => v.id)).toEqual(["v2", "v3"]);
  });
});

describe("puedeAvanzarWizard", () => {
  it("paso 1 exige vehículo, paso 2 conductor, paso 3 ambos", () => {
    expect(puedeAvanzarWizard(1, "", "")).toBe(false);
    expect(puedeAvanzarWizard(1, "v1", "")).toBe(true);
    expect(puedeAvanzarWizard(2, "v1", "")).toBe(false);
    expect(puedeAvanzarWizard(2, "v1", "c1")).toBe(true);
    expect(puedeAvanzarWizard(3, "v1", "")).toBe(false);
    expect(puedeAvanzarWizard(3, "v1", "c1")).toBe(true);
  });
});

describe("ajustePayload", () => {
  it("aplica la opción de domingos elegida y envía el saldo solo si se escribió", () => {
    expect(ajustePayload("ct1", "5000", true)).toEqual({
      contractId: "ct1",
      saldoInicial: 5000,
      omitirDomingos: 1,
    });
    expect(ajustePayload("ct1", "", false)).toEqual({ contractId: "ct1", omitirDomingos: 0 });
    expect(ajustePayload("ct1", "5000", false)).toEqual({ contractId: "ct1", saldoInicial: 5000, omitirDomingos: 0 });
  });
});
