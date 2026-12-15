"use client";
import { fmtCOP, fmtFecha } from "@/lib/utils";
import type { LedgerRow } from "@/server/db/ledger";

export type LedgerTablePago = LedgerRow["pagos"][number];

export type LedgerTableRow = {
  diaSeq: number;
  fecha: string;
  cuotaDia: number;
  exento: boolean;
  motivo: string | null;
  totalPagado: number;
  deudaAcumulada: number;
  estado: string;
  pagos: LedgerTablePago[];
  ajustes?: LedgerRow["ajustes"];
};

export function LedgerTable({
  rows,
  onPago,
  onAnular,
  onAjuste,
}: {
  rows: LedgerTableRow[];
  onPago?: (pago: LedgerTablePago) => void;
  onAnular?: (pago: LedgerTablePago) => void;
  onAjuste?: (dia: LedgerTableRow, accion: "cuota" | "eximir" | "restaurar") => void;
}) {
  return (
    <table className="dense stack-table" role="table">
      <thead><tr><th scope="col">Fecha</th><th scope="col">Cuota</th><th scope="col">Pagos del día</th><th scope="col">Deuda</th><th scope="col">Estado</th></tr></thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.fecha}>
            <td className="align-top">
              <time className="whitespace-nowrap font-bold" dateTime={r.fecha}>{fmtFecha(r.fecha)}</time>
              <div className="break-words text-sm text-muted">
                Día {r.diaSeq}{r.exento ? ` · Exento${r.motivo ? `: ${r.motivo}` : ""}` : ""}
              </div>
              {!r.exento && r.motivo && (
                <div className="break-words text-sm text-muted">Motivo: {r.motivo}</div>
              )}
            </td>
            <td className="align-top" data-label="Cuota">
              <div>
                <span className="font-mono-num">{fmtCOP(r.exento ? 0 : r.cuotaDia)}</span>
                {onAjuste && r.ajustes && (
                  <div className="mt-0.5 flex flex-wrap gap-x-3">
                    {r.ajustes.cuota && <button className="ledger-action" onClick={() => onAjuste(r, "cuota")}>Editar cuota</button>}
                    {r.ajustes.eximir && <button className="ledger-action" onClick={() => onAjuste(r, "eximir")}>Eximir</button>}
                    {r.ajustes.restaurar && <button className="ledger-action" onClick={() => onAjuste(r, "restaurar")}>Quitar exención</button>}
                  </div>
                )}
              </div>
            </td>
            <td className="font-mono-num align-top" data-label="Pagos del día">
              <div className="min-w-0">
                <strong>{fmtCOP(r.totalPagado)}</strong>
                {r.pagos.length > 1 && <span className="text-xs text-muted"> ({r.pagos.length})</span>}
                {r.pagos.length > 0 && (
                  <ul className="mt-1 space-y-1 text-sm text-muted">
                    {r.pagos.map((p) => (
                      <li key={p.id} className="leading-tight">
                        <span className="break-words [overflow-wrap:anywhere]">
                          {fmtCOP(p.monto)} · {p.metodo}{p.nota ? ` · ${p.nota}` : ""}
                        </span>
                        {p.revision !== undefined && (onPago || onAnular) && (
                          <div className="flex flex-wrap items-center gap-x-3">
                            {onPago && <button className="ledger-action" onClick={() => onPago(p)}>Editar pago</button>}
                            {onAnular && <button className="ledger-action text-negative!" onClick={() => onAnular(p)}>Anular pago</button>}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </td>
            <td className="font-mono-num align-top font-bold" data-label="Deuda">{fmtCOP(r.deudaAcumulada)}</td>
            <td className="align-top" data-label="Estado"><span className={`badge ${r.estado === "Al día" ? "badge-ok" : "badge-pend"}`}>{r.estado === "Al día" ? "Al día" : "Pendiente"}</span></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
