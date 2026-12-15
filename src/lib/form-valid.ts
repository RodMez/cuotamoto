/** Validaciones de formularios (réplica exacta de Forms.tsx). */

export function isValidVehiculo(placa: string, cuota: string): boolean {
  const n = Number(cuota);
  return placa.trim().length >= 4 && Number.isInteger(n) && n > 0;
}

export function isValidCliente(nombre: string, tel: string): boolean {
  return nombre.trim().length >= 3 && /^[0-9+ ]{7,15}$/.test(tel.trim());
}

export function isValidUsuario(tel: string, pass: string, rol: string, link: string): boolean {
  return tel.trim().length >= 5 && pass.length >= 8 && (rol !== "conductor" || link !== "");
}

/** Vehículos activos sin contrato activo (wizard paso 1). */
export function vehiculosLibres<
  V extends { id: string; activa?: number },
  C extends { vehicleId: string; activo: number },
>(vehs: V[], cts: C[]): V[] {
  return vehs.filter(
    (v) => (v.activa ?? 1) !== 0 && !cts.some((c) => c.vehicleId === v.id && c.activo === 1),
  );
}

/** ¿Puede el wizard avanzar desde este paso? (1 exige vehículo, 2 conductor, 3 ambos). */
export function puedeAvanzarWizard(step: number, vehSel: string, cliSel: string): boolean {
  if (step === 1) return vehSel !== "";
  if (step === 2) return cliSel !== "";
  return vehSel !== "" && cliSel !== "";
}

/** El formulario envía el saldo inicial cuando se edita y la opción elegida para los domingos. */
export function ajustePayload(
  contractId: string,
  saldo: string,
  omitirDomingos: boolean,
): { contractId: string; saldoInicial?: number; omitirDomingos: number } {
  const body: { contractId: string; saldoInicial?: number; omitirDomingos: number } = {
    contractId,
    omitirDomingos: omitirDomingos ? 1 : 0,
  };
  if (saldo !== "") body.saldoInicial = Number(saldo);
  return body;
}
