import { hoyBogota } from "./utils";
import { contarDiasPendientes } from "./pendientes";

/** Fila mínima que necesita el panel (la API devuelve más campos). */
export type PanelRow = {
  fecha: string;
  cuotaDia: number;
  deudaAcumulada: number;
  credito: number;
  estado: string;
  totalPagado: number;
};

/** La tabla muestra lo reciente arriba: invierte sin mutar. */
export function ledgerRecientePrimero<T>(ledger: T[]): T[] {
  return [...ledger].reverse();
}

/**
 * KPIs del panel. Recibe el ledger YA invertido (reciente primero).
 * deuda/crédito salen del día MÁS RECIENTE ([0]); pend se deriva de la
 * deuda final contra las cuotas (recorriendo una copia ascendente).
 */
export function panelKpis(
  ledgerReciente: PanelRow[],
  opts: { saldoInicial?: number; hoy?: string } = {},
) {
  const hoy = opts.hoy ?? hoyBogota();
  const last = ledgerReciente[0];
  const saldoInicial = opts.saldoInicial ?? 0;
  const deuda = last?.deudaAcumulada ?? Math.max(0, saldoInicial);
  const credito = last?.credito ?? Math.max(0, -saldoInicial);
  const pend = contarDiasPendientes([...ledgerReciente].reverse());
  const mes = hoy.slice(0, 7);
  const recaudo = ledgerReciente
    .filter((x) => x.fecha.startsWith(mes))
    .reduce((a, x) => a + x.totalPagado, 0);
  return { deuda, credito, pend, mes, recaudo, total: ledgerReciente.length };
}

/** Cuota precargada del generador: lo escrito por el usuario o la base. */
export function cuotaPrecargada(cuota: string | null, cuotaBase?: number): string {
  return cuota ?? String(cuotaBase ?? 17000);
}

/**
 * Tabs de contratos ordenados para cobrar: mayor deuda primero.
 * Sin dato de deuda (aún cargando) conserva el orden original.
 */
export function ordenarContratosPorDeuda<T extends { id: string }>(
  cts: T[],
  deudas: Record<string, number>,
  etiqueta?: (c: T) => string,
): T[] {
  if (Object.keys(deudas).length === 0) return cts;
  return [...cts].sort((a, b) => {
    const d = (deudas[b.id] ?? 0) - (deudas[a.id] ?? 0);
    if (d !== 0) return d;
    const ea = etiqueta ? etiqueta(a) : a.id;
    const eb = etiqueta ? etiqueta(b) : b.id;
    return ea.localeCompare(eb);
  });
}
