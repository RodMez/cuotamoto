"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { fmtCOP, fmtFecha, hoyBogota, hrefContrato } from "@/lib/utils";
import { ajustePayload, isValidCliente, isValidUsuario, isValidVehiculo, puedeAvanzarWizard, vehiculosLibres } from "@/lib/form-valid";
import { EstadoOperacion, useOperacion } from "@/components/operacion";
import { useDatos } from "@/components/use-datos";
import type { Cli, Ct, Omi, Usuario, Veh } from "./types";
import { Confirm, Empty, ErrorCarga, Field, LoadingPanel, Modal } from "./ui";
import { useToast } from "./Toast";

type AltaProps = { onClose: () => void; onDone: () => void };

async function enviar(url: string, method: "POST" | "PATCH" | "DELETE", body?: unknown) {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(datos?.error ?? "No se pudo guardar el cambio.");
  return datos;
}

export async function patchJSON(url: string, body: unknown) {
  return enviar(url, "PATCH", body);
}

export async function delJSON(url: string) {
  return enviar(url, "DELETE");
}

export function nombreUsuario(u: { name?: string | null; telefono?: string | null; email?: string | null }) {
  return u.name ?? u.telefono ?? u.email ?? "usuario";
}

export function VehiculoForm({
  vehicle,
  ocupado = false,
  onClose,
  onDone,
}: AltaProps & { vehicle?: Veh; ocupado?: boolean }) {
  const { push } = useToast();
  const op = useOperacion();
  const esEdicion = Boolean(vehicle);
  const [placa, setPlaca] = useState(vehicle?.placa ?? "");
  const [alias, setAlias] = useState(vehicle?.alias ?? "");
  const [cuota, setCuota] = useState(String(vehicle?.cuotaBase ?? 17000));
  const [activa, setActiva] = useState((vehicle?.activa ?? 1) !== 0);
  const valid = isValidVehiculo(placa, cuota);
  const cambioCuotaOcupado = esEdicion && ocupado && Number(cuota) !== vehicle?.cuotaBase;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!valid) return;
    if (!vehicle) {
      if (await op.guardar("/api/vehicles", "POST", { placa, cuotaBase: Number(cuota), alias })) {
        push("ok", `Vehículo ${placa.trim().toUpperCase()} registrado.`);
        onDone();
      }
      return;
    }
    const placaNorm = placa.trim().toUpperCase();
    const aliasNorm = alias.trim();
    const body: Record<string, unknown> = { vehicleId: vehicle.id };
    if (placaNorm !== vehicle.placa) body.placa = placaNorm;
    if (aliasNorm !== (vehicle.alias ?? "")) body.alias = aliasNorm || null;
    if (Number(cuota) !== vehicle.cuotaBase) body.cuotaBase = Number(cuota);
    if ((activa ? 1 : 0) !== (vehicle.activa ?? 1)) body.activa = activa ? 1 : 0;

    if (Object.keys(body).length === 1) {
      onClose();
      return;
    }
    if (await op.guardar("/api/vehicles", "PATCH", body)) {
      push("ok", `Vehículo ${placaNorm} actualizado.`);
      onDone();
      onClose();
    }
  }

  return (
    <Modal title={esEdicion ? "Editar vehículo" : "Nuevo vehículo"} onClose={() => { if (!op.guardando) onClose(); }}>
      <form className="grid gap-3" onSubmit={submit}>
        <Field label="Placa">
          <input className="input uppercase" placeholder="PMO-002" value={placa} onChange={(e) => setPlaca(e.target.value)} required />
        </Field>
        <Field label="Alias (opcional)">
          <input className="input" value={alias} onChange={(e) => setAlias(e.target.value)} />
        </Field>
        <Field
          label="Cuota base en COP"
          hint={cambioCuotaOcupado ? "Actualiza la cuota base del vehículo; no modifica días ya generados del contrato activo." : undefined}
        >
          <input className="input font-mono-num" type="number" min="1" step="1" inputMode="numeric"
            value={cuota} onChange={(e) => setCuota(e.target.value)} required />
        </Field>
        {esEdicion && (
          <label className="flex min-h-11 items-center gap-3 rounded-lg border border-line px-3 py-2">
            <input
              type="checkbox"
              checked={activa}
              disabled={ocupado && activa}
              onChange={(e) => setActiva(e.target.checked)}
              className="size-4 accent-primary"
            />
            <span>
              Vehículo activo
              {ocupado && activa && <span className="block text-sm text-muted">Cierra el contrato activo para desactivarlo.</span>}
            </span>
          </label>
        )}
        <EstadoOperacion {...op} texto={esEdicion ? "Guardar vehículo" : "Crear vehículo"} disabled={!valid} />
      </form>
    </Modal>
  );
}

export function ClienteForm({ onClose, onDone }: AltaProps) {
  const { push } = useToast();
  const [nombre, setNombre] = useState("");
  const [tel, setTel] = useState("");
  const [doc, setDoc] = useState("");
  const [darAcceso, setDarAcceso] = useState(false);
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [createdClientId, setCreatedClientId] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  const accesoValido = !darAcceso || pass.length >= 8;
  const valid = isValidCliente(nombre, tel) && accesoValido;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!valid || guardando) return;
    setGuardando(true);
    setError("");
    try {
      let clientId = createdClientId;
      if (!clientId) {
        const res = await enviar("/api/clients", "POST", {
          nombre,
          telefono: tel,
          documento: doc || undefined,
        });
        clientId = res?.client?.id ?? null;
        if (clientId) setCreatedClientId(clientId);
      }
      if (darAcceso && clientId) {
        await enviar("/api/admin/users", "POST", {
          nombre: nombre.trim(),
          telefono: tel.trim(),
          email: email.trim() || null,
          password: pass,
          rol: "conductor",
          clientId,
        });
      }
      push("ok", darAcceso ? `Conductor ${nombre} y su acceso creados.` : `Conductor ${nombre} registrado.`);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar el cambio.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Modal title="Nuevo conductor" onClose={() => { if (!guardando) onClose(); }}>
      <form className="grid gap-3" onSubmit={submit}>
        <Field label="Nombre completo">
          <input className="input" value={nombre} onChange={(e) => setNombre(e.target.value)} disabled={Boolean(createdClientId)} required />
        </Field>
        <Field label="Teléfono" hint="De 7 a 15 caracteres. Se permiten espacios y el signo +.">
          <input className="input" type="tel" value={tel} onChange={(e) => setTel(e.target.value)} disabled={Boolean(createdClientId)} required />
        </Field>
        <Field label="Documento (opcional)">
          <input className="input" value={doc} onChange={(e) => setDoc(e.target.value)} disabled={Boolean(createdClientId)} />
        </Field>
        <label className="flex min-h-11 items-center gap-3 rounded-lg border border-line px-3 py-2">
          <input
            type="checkbox"
            checked={darAcceso}
            onChange={(e) => setDarAcceso(e.target.checked)}
            className="size-4 accent-primary"
          />
          <span>Dar acceso a la app <span className="text-sm text-muted">· usuario conductor</span></span>
        </label>
        {darAcceso && (
          <div className="grid gap-3 rounded-lg border border-line bg-canvas p-3">
            <Field label="Correo (opcional)">
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Contraseña de acceso" hint="Mínimo 8 caracteres.">
              <input className="input" type="password" autoComplete="new-password" minLength={8}
                value={pass} onChange={(e) => setPass(e.target.value)} required />
            </Field>
          </div>
        )}
        {error && <p role="alert" className="notice notice-error">{error}</p>}
        <button className="btn btn-primary w-full" type="submit" disabled={guardando || !valid}>
          {guardando ? "Guardando…" : darAcceso ? "Crear conductor y acceso" : "Crear conductor"}
        </button>
      </form>
    </Modal>
  );
}

export function ConductorEditModal({
  cli,
  user,
  onClose,
  onDone,
}: AltaProps & { cli: Cli; user: Usuario | null }) {
  const { push } = useToast();
  const op = useOperacion();
  const [nombre, setNombre] = useState(cli.nombre);
  const [tel, setTel] = useState(cli.telefono);
  const [doc, setDoc] = useState(cli.documento ?? "");
  const [darAcceso, setDarAcceso] = useState(false);
  const [email, setEmail] = useState(user?.email ?? "");
  const [pass, setPass] = useState("");
  const [rol, setRol] = useState(user?.rol ?? "conductor");

  const validCliente = isValidCliente(nombre, tel);
  const validAcceso = user ? (!pass || pass.length >= 8) : (!darAcceso || pass.length >= 8);
  const valid = validCliente && validAcceso;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!valid) return;

    const nombreTrim = nombre.trim();
    const telTrim = tel.trim();
    const docTrim = doc.trim();
    const clientBody: Record<string, unknown> = { clientId: cli.id };
    if (nombreTrim !== cli.nombre) clientBody.nombre = nombreTrim;
    if (telTrim !== cli.telefono) clientBody.telefono = telTrim;
    if (docTrim !== (cli.documento ?? "")) clientBody.documento = docTrim || null;

    if (Object.keys(clientBody).length > 1) {
      if (!(await op.guardar("/api/clients", "PATCH", clientBody))) return;
    }

    if (user) {
      const emailTrim = email.trim();
      const userBody: Record<string, unknown> = { userId: user.id };
      if (emailTrim === "" && user.email) userBody.email = null;
      else if (emailTrim !== "" && emailTrim !== (user.email ?? "")) userBody.email = emailTrim;
      if (pass) userBody.newPassword = pass;
      if (rol !== user.rol) userBody.rol = rol;

      if (Object.keys(userBody).length > 1) {
        if (!(await op.guardar("/api/admin/users", "PATCH", userBody))) return;
      }
    } else if (darAcceso) {
      if (!(await op.guardar("/api/admin/users", "POST", {
        nombre: nombreTrim,
        telefono: telTrim,
        email: email.trim() || null,
        password: pass,
        rol: "conductor",
        clientId: cli.id,
      }))) return;
    }

    push("ok", `Conductor ${nombreTrim} actualizado.`);
    onDone();
    onClose();
  }

  async function desvincular() {
    if (!user) return;
    if (await op.guardar("/api/admin/users", "PATCH", { userId: user.id, clientId: null })) {
      push("ok", "Usuario desvinculado del conductor.");
      onDone();
      onClose();
    }
  }

  return (
    <Modal title="Editar conductor" onClose={() => { if (!op.guardando) onClose(); }}>
      <form className="grid gap-3" onSubmit={submit}>
        <Field label="Nombre completo">
          <input className="input" value={nombre} onChange={(e) => setNombre(e.target.value)} required />
        </Field>
        <Field label="Teléfono" hint="De 7 a 15 caracteres. Si tiene usuario vinculado, también actualiza su acceso.">
          <input className="input" type="tel" value={tel} onChange={(e) => setTel(e.target.value)} required />
        </Field>
        <Field label="Documento (opcional)">
          <input className="input" value={doc} onChange={(e) => setDoc(e.target.value)} />
        </Field>

        {user ? (
          <div className="grid gap-3 rounded-lg border border-line bg-canvas p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold">Acceso a Rodavía</p>
              <button type="button" className="btn btn-ghost text-sm" disabled={op.guardando} onClick={() => void desvincular()}>
                Desvincular acceso
              </button>
            </div>
            <Field label="Correo (opcional)">
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Nueva contraseña (opcional)" hint="Mínimo 8 caracteres. El cambio cierra las sesiones abiertas.">
              <input className="input" type="password" autoComplete="new-password" minLength={8}
                value={pass} onChange={(e) => setPass(e.target.value)} />
            </Field>
            <SeleccionRol value={rol} onChange={setRol} />
          </div>
        ) : (
          <>
            <label className="flex min-h-11 items-center gap-3 rounded-lg border border-line px-3 py-2">
              <input
                type="checkbox"
                checked={darAcceso}
                onChange={(e) => setDarAcceso(e.target.checked)}
                className="size-4 accent-primary"
              />
              <span>Dar acceso a la app <span className="text-sm text-muted">· crear usuario</span></span>
            </label>
            {darAcceso && (
              <div className="grid gap-3 rounded-lg border border-line bg-canvas p-3">
                <Field label="Correo (opcional)">
                  <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
                </Field>
                <Field label="Contraseña de acceso" hint="Mínimo 8 caracteres.">
                  <input className="input" type="password" autoComplete="new-password" minLength={8}
                    value={pass} onChange={(e) => setPass(e.target.value)} required />
                </Field>
              </div>
            )}
          </>
        )}

        <EstadoOperacion {...op} texto="Guardar cambios" disabled={!valid} />
      </form>
    </Modal>
  );
}

export function ContratoWizard({ vehs, clis, cts, onClose, onDone }: AltaProps & { vehs: Veh[]; clis: Cli[]; cts: Ct[] }) {
  const { push } = useToast();
  const op = useOperacion();
  const libres = vehiculosLibres(vehs, cts);
  const [step, setStep] = useState(1);
  const [vehSel, setVehSel] = useState("");
  const [cliSel, setCliSel] = useState("");
  const [inicio, setInicio] = useState(hoyBogota());
  const [saldo, setSaldo] = useState("0");
  const [omitDom, setOmitDom] = useState(false);
  const pasos = ["Vehículo", "Conductor", "Condiciones"];
  const valido = puedeAvanzarWizard(step, vehSel, cliSel);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!valido) return;
    if (step < 3) {
      setStep(step + 1);
      return;
    }
    if (await op.guardar("/api/contracts", "POST", {
      vehicleId: vehSel,
      clientId: cliSel,
      fechaInicio: inicio,
      saldoInicial: Number(saldo) || 0,
      omitirDomingos: omitDom ? 1 : 0,
    })) {
      push("ok", "Contrato creado.");
      onDone();
    }
  }

  return (
    <Modal title="Nuevo contrato" onClose={() => { if (!op.guardando) onClose(); }}>
      <ol className="grid grid-cols-3 gap-1.5 text-center text-sm font-semibold" aria-label="Pasos del contrato">
        {pasos.map((paso, index) => (
          <li key={paso} aria-current={step === index + 1 ? "step" : undefined}
            className={`rounded-lg px-1 py-2 ${step === index + 1 ? "bg-positive-bg text-positive" : "bg-canvas text-muted"}`}>
            {paso}
          </li>
        ))}
      </ol>
      <form className="grid gap-3" onSubmit={submit}>
        {step === 1 && (
          <Field label="Vehículo libre">
            <select className="input" value={vehSel} onChange={(e) => setVehSel(e.target.value)} required>
              <option value="">Selecciona un vehículo</option>
              {libres.map((v) => <option key={v.id} value={v.id}>{v.placa} · {fmtCOP(v.cuotaBase)}</option>)}
            </select>
          </Field>
        )}
        {step === 2 && <SeleccionConductor clis={clis} value={cliSel} onChange={setCliSel} />}
        {step === 3 && (
          <>
            <p className="rounded-lg bg-surface-alt px-3 py-2 font-semibold">
              {libres.find((v) => v.id === vehSel)?.placa} · {clis.find((c) => c.id === cliSel)?.nombre}
            </p>
            <Field label="Fecha de inicio">
              <input className="input" type="date" value={inicio} onChange={(e) => setInicio(e.target.value)} required />
            </Field>
            <Field label="Saldo inicial en COP" hint="Escribe 0 si el conductor empieza sin deuda.">
              <input className="input font-mono-num" type="number" min="0" step="1" inputMode="numeric"
                value={saldo} onChange={(e) => setSaldo(e.target.value)} />
            </Field>
            <OmitirDomingos checked={omitDom} onChange={setOmitDom} />
          </>
        )}
        <div className="flex gap-2">
          {step > 1 && <button type="button" className="btn btn-ghost" onClick={() => setStep(step - 1)} disabled={op.guardando}>Atrás</button>}
          {step < 3 ? <button className="btn btn-primary flex-1" disabled={!valido}>Continuar</button>
            : <button className="btn btn-primary flex-1" disabled={!valido || op.guardando}>{op.guardando ? "Guardando…" : "Crear contrato"}</button>}
        </div>
        {op.error && <p role="alert" className="notice notice-error">{op.error}</p>}
      </form>
    </Modal>
  );
}

function OmitirDomingos({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex min-h-11 items-center gap-3 rounded-lg border border-line px-3 py-2">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="size-4 accent-primary" />
      <span>Omitir domingos <span className="text-sm text-muted">· cuota de 0 COP</span></span>
    </label>
  );
}

export function AjusteModal({ cts, vehs, initialId, onClose, onDone }: AltaProps & { cts: Ct[]; vehs: Veh[]; initialId: string }) {
  const { push } = useToast();
  const op = useOperacion();
  const [id, setId] = useState(initialId);
  const [saldo, setSaldo] = useState("");
  const [omitir, setOmitir] = useState<boolean | null>(null);
  const ct = cts.find((c) => c.id === id);
  const anterior = ct?.omitirDomingos === 1;
  const elegido = omitir ?? anterior;

  return (
    <Modal title="Ajustar contrato" onClose={() => { if (!op.guardando) onClose(); }}>
      <form className="grid gap-3" onSubmit={async (e) => {
        e.preventDefault();
        if (ct && await op.guardar("/api/contracts", "PATCH", ajustePayload(id, saldo, elegido))) {
          push("ok", "Ajuste guardado. El saldo se recalculó.");
          onDone();
          onClose();
        }
      }}>
        <Field label="Contrato">
          <select className="input" value={id} onChange={(e) => { setId(e.target.value); setOmitir(null); setSaldo(""); }}>
            {cts.map((c) => (
              <option key={c.id} value={c.id}>
                {vehs.find((v) => v.id === c.vehicleId)?.placa ?? "Vehículo"} · {fmtFecha(c.fechaInicio)}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Nuevo saldo inicial en COP" hint={ct ? `Saldo inicial actual: ${fmtCOP(ct.saldoInicial)}.` : undefined}>
          <input className="input font-mono-num" type="number" min="0" step="1" inputMode="numeric"
            value={saldo} onChange={(e) => setSaldo(e.target.value)} />
        </Field>
        <OmitirDomingos checked={elegido} onChange={setOmitir} />
        <EstadoOperacion {...op} texto="Guardar ajuste" disabled={!ct || (saldo === "" && elegido === anterior)} />
      </form>
    </Modal>
  );
}

export function OmisionesPanel({ cts, vehs, onChanged }: { cts: Ct[]; vehs: Veh[]; onChanged: () => void }) {
  const { push } = useToast();
  const [ctId, setCtId] = useState("");
  const [fecha, setFecha] = useState(hoyBogota());
  const [motivo, setMotivo] = useState("Taller");
  const [dialogo, setDialogo] = useState<"crear" | Omi | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorOp, setErrorOp] = useState("");
  const [aviso, setAviso] = useState(false);
  const { datos, error, recargar } = useDatos<{ omisiones: Omi[] }>(ctId ? `/api/omisiones?contractId=${encodeURIComponent(ctId)}` : null);
  const omisiones = datos?.omisiones ?? [];

  function abrir(nuevo: "crear" | Omi) {
    setErrorOp("");
    setDialogo(nuevo);
  }

  async function guardar() {
    if (!dialogo || !ctId || busy) return;
    setBusy(true);
    setErrorOp("");
    try {
      if (dialogo === "crear") {
        const resultado = await enviar("/api/omisiones", "POST", { contractId: ctId, fecha, motivo });
        setAviso(Boolean(resultado.aviso));
        if (!resultado.aviso) push("ok", `Día ${fmtFecha(fecha)} omitido.`);
      } else {
        const params = new URLSearchParams({ contractId: ctId, fecha: dialogo.fecha });
        await delJSON(`/api/omisiones?${params}`);
        push("ok", "Omisión eliminada.");
      }
      setDialogo(null);
      recargar();
      onChanged();
    } catch (e) {
      setErrorOp(e instanceof Error ? e.message : "No se pudo guardar el cambio.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card card-pad space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h2 className="text-xl">Omisiones</h2><p className="text-muted">Consulta los días exentos de cuota por contrato.</p></div>
        <button className="btn btn-primary" disabled={!ctId} onClick={() => abrir("crear")}><Plus size={17} aria-hidden />Omitir día</button>
      </div>
      <div className="max-w-md">
        <Field label="Contrato">
          <select className="input" value={ctId} onChange={(e) => { setCtId(e.target.value); setAviso(false); }}>
            <option value="">Selecciona un contrato</option>
            {cts.map((c) => (
              <option key={c.id} value={c.id}>{vehs.find((v) => v.id === c.vehicleId)?.placa ?? "Vehículo"} · {fmtFecha(c.fechaInicio)}</option>
            ))}
          </select>
        </Field>
      </div>
      {aviso && (
        <div className="notice notice-warning flex flex-wrap items-center justify-between gap-2">
          <p role="status">Ese día ya tiene abonos. Aplica la exención desde la ficha del contrato.</p>
          <Link className="btn btn-ghost" href={hrefContrato(ctId)}>Abrir ficha</Link>
        </div>
      )}
      {error && <ErrorCarga error={error} reintentar={recargar} />}
      {ctId && !datos && !error && <LoadingPanel label="Cargando omisiones…" />}
      {!ctId && <Empty title="Selecciona un contrato" hint="Aquí encontrarás los días omitidos y sus motivos." />}
      {datos && (omisiones.length > 0 ? (
        <ul className="divide-y divide-line" aria-label="Días omitidos">
          {omisiones.map((o) => (
            <li key={o.fecha} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0 break-words"><strong>{fmtFecha(o.fecha)}</strong>{o.motivo && <span className="text-muted"> · {o.motivo}</span>}</span>
              <button className="btn btn-ghost" aria-label={`Quitar omisión ${o.fecha}`} onClick={() => abrir(o)}>Quitar omisión</button>
            </li>
          ))}
        </ul>
      ) : <Empty title="Sin omisiones para este contrato" />)}
      {dialogo === "crear" && (
        <Modal title="Omitir día" onClose={() => { if (!busy) setDialogo(null); }}>
          <p className="text-muted">La cuota del día quedará en 0 COP.</p>
          <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); void guardar(); }}>
            <Field label="Fecha"><input type="date" className="input" value={fecha} onChange={(e) => setFecha(e.target.value)} required /></Field>
            <Field label="Motivo"><input className="input" value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Field>
            {errorOp && <p role="alert" className="notice notice-error">{errorOp}</p>}
            <button className="btn btn-primary" disabled={busy}>{busy ? "Guardando…" : "Guardar omisión"}</button>
          </form>
        </Modal>
      )}
      {dialogo && dialogo !== "crear" && (
        <Confirm title="Quitar omisión" text={`Se volverá a aplicar la cuota que corresponda al ${fmtFecha(dialogo.fecha)}.`}
          confirmLabel="Quitar omisión" busy={busy} error={errorOp} onCancel={() => setDialogo(null)} onConfirm={() => void guardar()} />
      )}
    </section>
  );
}

function SeleccionRol({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Rol">
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="conductor">Conductor</option>
        <option value="cobrador">Cobrador</option>
        <option value="viewer">Consulta</option>
        <option value="admin">Administrador</option>
      </select>
    </Field>
  );
}

function SeleccionConductor({ clis, value, onChange }: { clis: Cli[]; value: string; onChange: (v: string) => void }) {
  return (
    <Field label="Conductor">
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)} required>
        <option value="">Selecciona un conductor</option>
        {clis.map((c) => <option key={c.id} value={c.id}>{c.nombre} · {c.telefono}</option>)}
      </select>
    </Field>
  );
}

export function UsuarioForm({
  clis,
  initialCli,
  onClose,
  onDone,
}: AltaProps & { clis: Cli[]; initialCli?: Cli }) {
  const { push } = useToast();
  const op = useOperacion();
  const [nombre, setNombre] = useState(initialCli?.nombre ?? "");
  const [tel, setTel] = useState(initialCli?.telefono ?? "");
  const [email, setEmail] = useState("");
  const [pass, setPass] = useState("");
  const [rol, setRol] = useState(initialCli ? "conductor" : "cobrador");
  const [link, setLink] = useState(initialCli?.id ?? "");
  const valid = isValidUsuario(tel, pass, rol, link);
  const sinVincular = clis.filter((c) => !c.userId || c.id === initialCli?.id);

  return (
    <Modal title={initialCli ? "Dar acceso al conductor" : "Nuevo usuario"} onClose={() => { if (!op.guardando) onClose(); }}>
      <form className="grid gap-3" onSubmit={async (e) => {
        e.preventDefault();
        const selectedCli = clis.find((c) => c.id === link);
        if (valid && await op.guardar("/api/admin/users", "POST", {
          nombre: nombre.trim() || selectedCli?.nombre || tel.trim(),
          telefono: tel.trim(),
          email: email.trim() || null,
          password: pass,
          rol,
          clientId: rol === "conductor" ? link : undefined,
        })) {
          push("ok", "Usuario creado.");
          onDone();
        }
      }}>
        <Field label="Nombre (opcional)">
          <input className="input" value={nombre} onChange={(e) => setNombre(e.target.value)} />
        </Field>
        <Field label="Teléfono de acceso">
          <input className="input" type="tel" value={tel} onChange={(e) => setTel(e.target.value)} required />
        </Field>
        <Field label="Correo (opcional)">
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Contraseña" hint="Mínimo 8 caracteres.">
          <input className="input" type="password" autoComplete="new-password" minLength={8} value={pass} onChange={(e) => setPass(e.target.value)} required />
        </Field>
        <SeleccionRol value={rol} onChange={setRol} />
        {rol === "conductor" && <SeleccionConductor clis={sinVincular} value={link} onChange={(id) => {
          setLink(id);
          const found = clis.find((c) => c.id === id);
          if (found) {
            if (!nombre) setNombre(found.nombre);
            if (!tel) setTel(found.telefono);
          }
        }} />}
        <EstadoOperacion {...op} texto={initialCli ? "Crear acceso" : "Crear usuario"} disabled={!valid} />
      </form>
    </Modal>
  );
}

export function UserEditModal({ user, clis, onClose, onDone }: AltaProps & { user: Usuario; clis: Cli[] }) {
  const { push } = useToast();
  const op = useOperacion();
  const [nombre, setNombre] = useState(user.name ?? "");
  const [tel, setTel] = useState(user.telefono ?? "");
  const [email, setEmail] = useState(user.email ?? "");
  const [pass, setPass] = useState("");
  const [rol, setRol] = useState(user.rol);
  const [link, setLink] = useState(user.cliente?.id ?? "");

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const emailVal = email.trim();
    const nombreVal = nombre.trim();
    if (await op.guardar("/api/admin/users", "PATCH", {
      userId: user.id,
      ...(nombreVal && nombreVal !== (user.name ?? "") ? { nombre: nombreVal } : {}),
      ...(tel.trim() !== (user.telefono ?? "") ? { telefono: tel.trim() } : {}),
      ...(emailVal === "" ? { email: null } : emailVal !== (user.email ?? "") ? { email: emailVal } : {}),
      ...(pass ? { newPassword: pass } : {}),
      ...(rol !== user.rol ? { rol } : {}),
      ...(rol === "conductor" ? { clientId: link || null } : {}),
    })) {
      push("ok", "Usuario actualizado.");
      onDone();
      onClose();
    }
  }

  return (
    <Modal title="Editar usuario" onClose={() => { if (!op.guardando) onClose(); }}>
      <form className="grid gap-3" onSubmit={submit}>
        <Field label="Nombre">
          <input className="input" value={nombre} onChange={(e) => setNombre(e.target.value)} />
        </Field>
        <Field label="Teléfono de acceso">
          <input className="input" type="tel" value={tel} onChange={(e) => setTel(e.target.value)} required />
        </Field>
        <Field label="Correo (opcional)">
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </Field>
        <Field label="Nueva contraseña (opcional)" hint="Mínimo 8 caracteres. El cambio cierra las sesiones abiertas.">
          <input className="input" type="password" autoComplete="new-password" minLength={8} value={pass} onChange={(e) => setPass(e.target.value)} />
        </Field>
        <SeleccionRol value={rol} onChange={setRol} />
        {rol === "conductor" && <SeleccionConductor clis={clis} value={link} onChange={setLink} />}
        <EstadoOperacion {...op} texto="Guardar usuario" />
      </form>
    </Modal>
  );
}
