import { useState } from "react";
import { Field, Modal } from "@/components/admin/ui";
import { EstadoOperacion, useOperacion } from "@/components/operacion";
import { fmtCOP, fmtFecha } from "@/lib/utils";
import type { CajaVista } from "@/server/db/caja";
import type { AccionCaja } from "@/server/db/operaciones-caja";
import type { ArqueoCaja } from "@/server/db/schema";

export type Movimiento = CajaVista["movimientos"][number];
export type CajaSeleccion = NonNullable<CajaVista["seleccion"]>;

export type SolicitudCaja = {
  tipo: AccionCaja;
  operacionId: string;
  caja: CajaSeleccion;
  hoy: string;
  arqueo: ArqueoCaja | null;
  entrega?: Movimiento;
};

const titulos: Record<AccionCaja, string> = {
  abrir: "Abrir caja", registrar_entrega: "Registrar entrega", revertir_entrega: "Revertir entrega",
  corregir_apertura: "Corregir apertura", ajustar: "Realizar ajuste", cerrar_jornada: "Cerrar jornada",
  cerrar: "Cerrar caja definitivamente", reabrir: "Reabrir caja",
};

const mensajes: Record<AccionCaja, string> = {
  abrir: "Caja abierta.", registrar_entrega: "Entrega registrada.", revertir_entrega: "Entrega revertida.",
  corregir_apertura: "Apertura corregida.", ajustar: "Ajuste registrado.", cerrar_jornada: "Jornada cerrada.",
  cerrar: "Caja cerrada.", reabrir: "Caja reabierta.",
};

function Importe({ concepto, monto }: { concepto: string; monto: number }) {
  return (
    <div className="flex flex-wrap justify-between gap-x-3 gap-y-1">
      <dt className="min-w-0 break-words">{concepto}</dt>
      <dd className="ml-auto font-mono-num">{fmtCOP(monto)}</dd>
    </div>
  );
}

export function ResumenArqueo({ arqueo }: { arqueo: ArqueoCaja }) {
  const { saldoAnterior, posteriores, cobros, ajustes, entregado, saldo } = arqueo;
  return (
    <dl className="space-y-2 rounded-xl bg-surface-alt p-3 text-sm">
      <Importe concepto="Saldo anterior" monto={saldoAnterior} />
      {posteriores !== 0 && <Importe concepto="Cambios posteriores al corte anterior" monto={posteriores} />}
      {cobros.length === 0 && <Importe concepto="Cobros" monto={0} />}
      {cobros.map(({ metodo, monto }) => (
        <Importe key={metodo} concepto={`Cobros · ${metodo}`} monto={monto} />
      ))}
      {ajustes !== 0 && <Importe concepto="Ajustes y correcciones" monto={ajustes} />}
      <div className="border-t border-line pt-2 font-semibold">
        <Importe concepto="Total esperado" monto={saldo + entregado} />
      </div>
      <Importe concepto="Entregas netas" monto={entregado} />
      <div className="border-t border-line pt-2 text-base font-bold">
        <Importe concepto={saldo < 0 ? "Por conciliar" : "Pendiente por entregar"} monto={Math.abs(saldo)} />
      </div>
    </dl>
  );
}

export function CajaFormulario({ solicitud, onClose, onDone }: {
  solicitud: SolicitudCaja; onClose: () => void; onDone: (mensaje: string) => void;
}) {
  const { tipo, operacionId, caja, hoy, arqueo, entrega } = solicitud;
  const op = useOperacion();
  const apertura = tipo === "abrir";
  const registrar = tipo === "registrar_entrega";
  const correccion = tipo === "corregir_apertura";
  const ajuste = tipo === "ajustar";
  const jornada = tipo === "cerrar_jornada";
  const sinConciliar = tipo === "cerrar" && caja.saldo !== 0;
  const requiereMotivo = (!apertura && !registrar && !jornada) || op.diferencia !== null;
  const conMonto = apertura || registrar || correccion || ajuste;
  const [monto, setMonto] = useState(apertura ? "0" : correccion ? String(caja.montoApertura) : "");
  const [signo, setSigno] = useState(1);
  const valor = Number(monto) * signo;
  const delta = correccion ? valor - caja.montoApertura : valor;
  const valido = monto !== "" && Number.isSafeInteger(valor) && Number(monto) >= (apertura || correccion ? 0 : 1);
  const etiqueta = apertura ? "Saldo de apertura en COP" : registrar ? "Monto recibido en COP"
    : correccion ? "Nuevo saldo de apertura en COP" : "Monto del ajuste en COP";

  return (
    <Modal title={titulos[tipo]} onClose={() => { if (!op.guardando) onClose(); }}>
      <p className="font-semibold">{caja.nombre}{jornada && ` · ${fmtFecha(hoy)}`}</p>
      {apertura && <p className="text-muted">Incluye el efectivo y las transferencias pendientes de entrega.</p>}
      {entrega && <p className="notice notice-warning">
        Se revertirá la entrega de {fmtCOP(-entrega.monto)} del {fmtFecha(entrega.fecha)}.
      </p>}
      {jornada && arqueo && <>
        <ResumenArqueo arqueo={arqueo} />
        <p className="text-sm text-muted">
          Se guardará un único corte de hoy, hora de Bogotá. El saldo se conserva y puedes seguir recibiendo cobros.
        </p>
      </>}
      {tipo === "cerrar" && (sinConciliar ? (
        <p className="notice notice-warning" role="alert">
          Quedan {fmtCOP(Math.abs(caja.saldo))} {caja.saldo < 0 ? "por conciliar" : "por entregar"}. Para cerrar la caja, el saldo debe quedar en cero.
        </p>
      ) : (
        <p className="notice notice-warning">
          El saldo es cero. Se bloquearán los cobros, las correcciones de pagos vinculados y los movimientos hasta que un administrador reabra la caja.
        </p>
      ))}
      {tipo === "reabrir" && <p className="text-muted">Se habilitarán los cobros y las entregas con saldo cero. Se conserva el historial.</p>}
      {correccion && <p className="text-muted">La apertura actual es de {fmtCOP(caja.montoApertura)}. Solo se registrará la diferencia.</p>}
      {ajuste && <p className="text-muted">Este ajuste afecta solo la caja. Para corregir un pago, edítalo en el contrato.</p>}
      {sinConciliar ? <button className="btn btn-ghost w-full" onClick={onClose}>Volver a Caja</button> : (
        <form className="space-y-3" onSubmit={async (e) => {
          e.preventDefault();
          const datos = new FormData(e.currentTarget);
          if (await op.guardar("/api/caja", "POST", {
            accion: tipo, cobradorId: caja.cobradorId, operacionId, revision: caja.revision,
            monto: conMonto ? valor : undefined, fecha: jornada ? hoy : datos.get("fecha") ?? undefined,
            entregaId: entrega?.id, motivo: String(datos.get("motivo") ?? "").trim() || undefined,
          })) onDone(mensajes[tipo]);
        }}>
          {ajuste && <Field label="Tipo de ajuste">
            <select className="input" value={signo} onChange={(e) => {
              setSigno(Number(e.target.value));
              op.descartarDiferencia();
            }}>
              <option value={1}>Sumar al saldo por entregar</option>
              <option value={-1}>Restar del saldo por entregar</option>
            </select>
          </Field>}
          {conMonto && <Field label={etiqueta}>
            <input className="input font-mono-num" type="number" min={apertura || correccion ? 0 : 1} step="1"
              inputMode="numeric" name="monto" required value={monto} onChange={(e) => {
                setMonto(e.target.value);
                op.descartarDiferencia();
              }} />
          </Field>}
          {(ajuste || correccion) && valido && (
            <dl className="space-y-1 rounded-xl bg-surface-alt p-3 text-sm" aria-live="polite">
              <Importe concepto="Saldo actual" monto={caja.saldo} />
              <Importe concepto="Cambio" monto={delta} />
              <div className="font-bold"><Importe concepto="Saldo después del cambio" monto={caja.saldo + delta} /></div>
            </dl>
          )}
          {registrar && <Field label="Fecha en que recibiste la entrega">
            <input className="input" type="date" name="fecha" min={caja.apertura ?? undefined} max={hoy}
              defaultValue={hoy} required onChange={op.descartarDiferencia} />
          </Field>}
          {(!apertura || requiereMotivo) && (
            <Field label={requiereMotivo ? "Motivo" : "Nota (opcional)"}>
              <input className="input" name="motivo" maxLength={500} required={requiereMotivo} />
            </Field>
          )}
          <EstadoOperacion {...op} texto={titulos[tipo]}
            disabled={(conMonto && !valido) || (correccion && !delta) || (jornada && !arqueo)} />
        </form>
      )}
    </Modal>
  );
}
