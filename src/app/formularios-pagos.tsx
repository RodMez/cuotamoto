"use client";

import { useState } from "react";
import { Field, Modal } from "@/components/admin/ui";
import type { LedgerTablePago, LedgerTableRow } from "@/components/ledger-table";
import { EstadoOperacion, useOperacion } from "@/components/operacion";
import { fmtCOP, fmtFecha } from "@/lib/utils";

const METODOS = ["efectivo", "nequi", "bancolombia", "daviplata"];

function MedioPago({ valor, onChange }: { valor: string; onChange: (valor: string) => void }) {
  return (
    <Field label="Medio de pago">
      <select className="input w-full capitalize" value={valor} onChange={(e) => onChange(e.target.value)}>
        {METODOS.map((medio) => <option key={medio}>{medio}</option>)}
        {!METODOS.includes(valor) && <option>{valor}</option>}
      </select>
    </Field>
  );
}

type ModalProps = { onClose: () => void; onDone: (mensaje: string) => void };
export type CobradorPago = { id: string; nombre: string | null; cerrada?: boolean };

export function NuevoPago({
  contractId, placa, conductor, cuota, deuda, hoy, cobradores, operacionId, onClose, onDone,
}: ModalProps & {
  contractId: string; placa: string; conductor: string; cuota: number; deuda: number; hoy: string;
  cobradores: CobradorPago[]; operacionId: string;
}) {
  const op = useOperacion();
  const [monto, setMonto] = useState("");
  const [metodo, setMetodo] = useState("efectivo");
  const [nota, setNota] = useState("");
  const disponibles = cobradores.filter((c) => !c.cerrada);
  const [cobradorId, setCobrador] = useState(disponibles.length === 1 ? disponibles[0].id : "");
  return (
    <Modal title="Registrar pago" onClose={() => { if (!op.guardando) onClose(); }}>
      <div className="rounded-xl bg-surface-alt p-3">
        <p className="break-words font-bold">{placa} · {conductor}</p>
        <p className="text-sm text-muted">Hoy, <time dateTime={hoy}>{fmtFecha(hoy)}</time> · hora de Bogotá</p>
      </div>
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault();
        if (await op.guardar("/api/payments", "POST", {
          contractId, monto, metodo, nota, cobradorId: cobradorId || undefined, operacionId,
        })) onDone(`Pago registrado por ${fmtCOP(Number(monto))}.`);
      }}>
        <div className="flex flex-wrap gap-2">
          {cuota > 0 && <button type="button" className="btn btn-ghost flex-1" onClick={() => setMonto(String(cuota))}>
            Cuota {fmtCOP(cuota)}
          </button>}
          {deuda > 0 && <button type="button" className="btn btn-ghost flex-1" onClick={() => setMonto(String(deuda))}>
            Deuda {fmtCOP(deuda)}
          </button>}
        </div>
        <Field label="Monto en COP"><input className="input w-full font-mono-num" type="number" min="1" step="1"
          inputMode="numeric" required value={monto} onChange={(e) => setMonto(e.target.value)} /></Field>
        {cobradores.length > 0 && (
          <Field label="Cobrador que recibió el dinero">
            <select className="input w-full" value={cobradorId} onChange={(e) => setCobrador(e.target.value)} required>
              <option value="" disabled>Selecciona un cobrador</option>
              {cobradores.map((c) => <option key={c.id} value={c.id} disabled={c.cerrada}>
                {c.nombre ?? "Cobrador"}{c.cerrada ? " · caja cerrada" : ""}
              </option>)}
            </select>
          </Field>
        )}
        <MedioPago valor={metodo} onChange={setMetodo} />
        <Field label="Nota (opcional)"><input className="input w-full" value={nota} onChange={(e) => setNota(e.target.value)} /></Field>
        <EstadoOperacion {...op} texto="Guardar pago" />
      </form>
    </Modal>
  );
}

export function CorregirPago({
  pago, contractId, contratos, esAdmin, anular, onClose, onDone,
}: ModalProps & {
  pago: LedgerTablePago; contractId: string; contratos: { id: string; nombre: string }[]; esAdmin: boolean; anular: boolean;
}) {
  const op = useOperacion();
  const [monto, setMonto] = useState(String(pago.monto));
  const [metodo, setMetodo] = useState(pago.metodo);
  const [nota, setNota] = useState(pago.nota ?? "");
  const [destino, setDestino] = useState(contractId);
  return (
    <Modal title={anular ? "Anular pago" : "Corregir pago"} onClose={() => { if (!op.guardando) onClose(); }}>
      {anular && <p className="notice notice-warning">Se retirará el abono de {fmtCOP(pago.monto)} de la cuenta del conductor.</p>}
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault();
        const motivo = String(new FormData(e.currentTarget).get("motivo") ?? "").trim();
        const datos = anular ? {} : { metodo, nota, contractId: destino, ...(esAdmin && { monto }) };
        if (await op.guardar("/api/payments", "PATCH", {
          id: pago.id, revision: pago.revision, motivo, accion: anular ? "anular" : "editar", ...datos,
        })) onDone(anular ? "Pago anulado." : "Pago corregido.");
      }}>
        {!anular && <>
          {esAdmin ? (
            <Field label="Monto en COP"><input className="input w-full font-mono-num" type="number" min="1" step="1"
              inputMode="numeric" required value={monto} onChange={(e) => {
                setMonto(e.target.value);
                op.descartarDiferencia();
              }} /></Field>
          ) : <p className="font-mono-num">{fmtCOP(pago.monto)}</p>}
          <MedioPago valor={metodo} onChange={setMetodo} />
          <Field label="Contrato">
            <select className="input w-full" value={destino} onChange={(e) => setDestino(e.target.value)}>
              {contratos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </Field>
          <Field label="Nota del pago (opcional)"><input className="input w-full" value={nota} onChange={(e) => setNota(e.target.value)} /></Field>
        </>}
        <Field label="Motivo"><input className="input w-full" name="motivo" maxLength={500} required /></Field>
        <EstadoOperacion {...op} texto={anular ? "Anular pago" : "Guardar corrección"} />
      </form>
    </Modal>
  );
}

export type AjusteDia = "cuota" | "eximir" | "restaurar";
const titulosDia: Record<AjusteDia, string> = { cuota: "Corregir cuota", eximir: "Eximir día", restaurar: "Quitar exención" };

export function CorregirDia({ dia, contractId, accion, onClose, onDone }: ModalProps & {
  dia: LedgerTableRow; contractId: string; accion: AjusteDia;
}) {
  const op = useOperacion();
  const titulo = titulosDia[accion];
  const mostrarCuota = accion === "cuota" || (accion === "restaurar" && dia.ajustes?.cuotaAnterior == null);
  return (
    <Modal title={`${titulo} · ${dia.fecha}`} onClose={() => { if (!op.guardando) onClose(); }}>
      {accion === "eximir" && dia.totalPagado > 0 && (
        <p className="notice notice-warning">El abono se aplicará al saldo del conductor. Un excedente queda a favor.</p>
      )}
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault();
        const datos = new FormData(e.currentTarget);
        if (await op.guardar("/api/ledger", "PATCH", {
          contractId, fecha: dia.fecha, revision: dia.ajustes?.revision, accion,
          cuotaDia: datos.get("cuotaDia") ?? undefined, motivo: datos.get("motivo"),
        })) onDone("Día actualizado.");
      }}>
        {mostrarCuota && <Field label="Cuota en COP">
          <input className="input w-full font-mono-num" type="number" min="1" step="1" inputMode="numeric"
            required name="cuotaDia" defaultValue={accion === "cuota" ? dia.cuotaDia : dia.ajustes?.cuotaNormal} />
        </Field>}
        <Field label="Motivo"><input className="input w-full" name="motivo" maxLength={500} required /></Field>
        <EstadoOperacion {...op} texto={titulo} />
      </form>
    </Modal>
  );
}
