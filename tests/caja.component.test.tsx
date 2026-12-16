// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { CajaClient } from "@/app/caja/caja-client";
import { CorregirPago } from "@/app/formularios-pagos";
import type { CajaVista } from "@/server/db/caja";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function cajaPrueba(): CajaVista {
  const fecha = "2026-12-14";
  const seleccion: NonNullable<CajaVista["seleccion"]> = {
    cobradorId: "cobrador-1", nombre: "Luz", activo: 1, rol: "cobrador",
    apertura: fecha, saldo: 80000, cobradoHoy: 80000, entregadoHoy: 0,
    revision: 2, montoApertura: 0, cerrada: false, saldoPrevio: 0, ultimoCorte: null,
  };
  return {
    cajas: [seleccion], seleccion, hoy: fecha, pagina: 1, movimientos: [], hayMas: false, soloCierres: false, corteHoy: null,
    arqueo: { revision: 2, saldoAnterior: 0, posteriores: 0, ajustes: 0, entregado: 0, saldo: 80000,
      cobros: [{ metodo: "nequi", monto: 80000 }] },
  };
}

it("pide confirmar el importe por conciliar y refresca la Caja al guardar", async () => {
  const vista = cajaPrueba();
  const seleccion = vista.seleccion!;
  const fecha = vista.hoy;
  const cambios: Record<string, unknown>[] = [];
  vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      const b = JSON.parse(String(init.body));
      cambios.push(b);
      if (b.diferenciaConfirmada !== 20000) {
        return Response.json({ codigo: "DIFERENCIA_CAJA", diferencia: 20000 }, { status: 409 });
      }
      seleccion.saldo = -20000;
      seleccion.entregadoHoy = 100000;
      return Response.json({ ok: true });
    }
    return Response.json(vista);
  }));
  render(<CajaClient esAdmin />);
  fireEvent.click(await screen.findByRole("button", { name: "Registrar entrega" }));
  const dialogo = within(screen.getByRole("dialog"));
  fireEvent.change(dialogo.getByLabelText("Monto recibido en COP"), { target: { value: "100000" } });
  fireEvent.click(dialogo.getByRole("button", { name: "Registrar entrega" }));
  const confirmar = await dialogo.findByRole("button", { name: "Confirmar diferencia y guardar" });
  expect(dialogo.getByRole("alert")).toHaveTextContent(/20[.,]000 COP por conciliar/);
  fireEvent.change(dialogo.getByLabelText("Motivo"), { target: { value: "Transferencia confirmada" } });
  fireEvent.click(confirmar);
  expect(await screen.findByText("Entrega registrada.")).toBeVisible();
  expect((await screen.findByText("Por conciliar")).parentElement).toHaveTextContent(/20[.,]000 COP/);
  expect(cambios).toHaveLength(2);
  expect(cambios[1]).toMatchObject({
    operacionId: cambios[0].operacionId, diferenciaConfirmada: 20000, fecha, motivo: "Transferencia confirmada",
  });
});

function simularCaja(vista: CajaVista, guardar: (peticion: Record<string, unknown>) => void) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      guardar(JSON.parse(String(init.body)));
      return Response.json({ ok: true });
    }
    return Response.json({ ...vista, soloCierres: url.includes("vista=cierres") });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

async function masAcciones(nombre: string) {
  fireEvent.click(await screen.findByRole("button", { name: "Más acciones de caja" }));
  fireEvent.click(screen.getByRole("button", { name: nombre }));
  return within(screen.getByRole("dialog"));
}

it("previsualiza el efecto de corregir la apertura y de descontar un ajuste con motivo", async () => {
  const vista = cajaPrueba();
  const guardar = vi.fn();
  simularCaja(vista, guardar);
  render(<CajaClient esAdmin />);
  const apertura = await masAcciones("Corregir apertura");
  const confirmar = apertura.getByRole("button", { name: "Corregir apertura" });
  expect(confirmar).toBeDisabled();
  fireEvent.change(apertura.getByLabelText("Nuevo saldo de apertura en COP"), { target: { value: "20000" } });
  expect(apertura.getByText("Saldo después del cambio").nextElementSibling).toHaveTextContent(/100[.,]000 COP/);
  expect(apertura.getByLabelText("Motivo")).toBeRequired();
  fireEvent.change(apertura.getByLabelText("Motivo"), { target: { value: "Recibo inicial" } });
  fireEvent.click(confirmar);
  expect(await screen.findByText("Apertura corregida.")).toBeVisible();
  expect(guardar).toHaveBeenCalledWith(expect.objectContaining({
    accion: "corregir_apertura", revision: 2, monto: 20000, motivo: "Recibo inicial",
  }));

  const ajuste = await masAcciones("Realizar ajuste");
  fireEvent.change(ajuste.getByLabelText("Tipo de ajuste"), { target: { value: "-1" } });
  fireEvent.change(ajuste.getByLabelText("Monto del ajuste en COP"), { target: { value: "10000" } });
  fireEvent.change(ajuste.getByLabelText("Motivo"), { target: { value: "Ajuste autorizado" } });
  expect(ajuste.getByText("Saldo después del cambio").nextElementSibling).toHaveTextContent(/70[.,]000 COP/);
  fireEvent.click(ajuste.getByRole("button", { name: "Realizar ajuste" }));
  expect(await screen.findByText("Ajuste registrado.")).toBeVisible();
  expect(guardar).toHaveBeenCalledWith(expect.objectContaining({
    accion: "ajustar", monto: -10000, motivo: "Ajuste autorizado",
  }));
});

it("muestra el arqueo, confirma la jornada y navega al historial sin reenviar los totales", async () => {
  const vista = cajaPrueba();
  const guardar = vi.fn(() => {
    vista.corteHoy = vista.arqueo;
    vista.arqueo = null;
    vista.seleccion!.ultimoCorte = vista.hoy;
    vista.seleccion!.revision++;
    vista.movimientos = [{
      id: "corte1", tipo: "cierre_jornada", monto: 0, fecha: vista.hoy, creadoEn: "2026-12-15T01:00:00Z",
      registradoPor: "Admin", arqueo: vista.corteHoy, motivo: null, metodo: null, placa: null, revertida: false,
    }];
  });
  const cargar = simularCaja(vista, guardar);
  render(<CajaClient esAdmin />);
  fireEvent.click(await screen.findByRole("button", { name: "Cerrar jornada" }));
  const dialogo = within(screen.getByRole("dialog"));
  expect(dialogo.getByText("Cobros · nequi").nextElementSibling).toHaveTextContent(/80[.,]000 COP/);
  fireEvent.click(dialogo.getByRole("button", { name: "Cerrar jornada" }));
  expect(await screen.findByText("Cierre de jornada")).toBeVisible();
  expect(guardar).toHaveBeenCalledWith({
    accion: "cerrar_jornada", cobradorId: "cobrador-1", operacionId: expect.any(String), revision: 2, fecha: vista.hoy,
  });
  expect(cargar).toHaveBeenCalledWith(expect.stringContaining("vista=cierres"), expect.any(Object));
  expect(screen.queryByRole("button", { name: "Cerrar jornada" })).not.toBeInTheDocument();
  expect(screen.getByText("Total esperado")).toBeVisible();
  expect(screen.getByRole("button", { name: "Registrar entrega" })).toBeEnabled();
});

it("avisa si cambian los importes tras el corte y omite el aviso por una simple reapertura", async () => {
  const vista = cajaPrueba();
  vista.seleccion!.revision = 5;
  vista.corteHoy = vista.arqueo;
  vista.arqueo = null;
  simularCaja(vista, vi.fn());
  render(<CajaClient esAdmin />);
  const aviso = await screen.findByText(/Jornada cerrada hoy/);
  expect(aviso).not.toHaveTextContent("Los importes cambiaron");
  vista.seleccion!.entregadoHoy = 80000;
  vista.seleccion!.saldo = 0;
  fireEvent.click(screen.getByRole("button", { name: "Actualizar" }));
  expect(await screen.findByText(/Los importes cambiaron después del corte/)).toBeVisible();
});

it("explica la conciliación pendiente y oculta los controles administrativos al cobrador", async () => {
  const vista = cajaPrueba();
  simularCaja(vista, vi.fn());
  const { unmount } = render(<CajaClient esAdmin />);
  const cerrar = await masAcciones("Cerrar caja");
  expect(cerrar.getByRole("alert")).toHaveTextContent(/80[.,]000 COP por entregar/);
  expect(cerrar.queryByLabelText("Motivo")).not.toBeInTheDocument();
  unmount();
  render(<CajaClient esAdmin={false} />);
  expect(await screen.findByRole("button", { name: "Historial de cierres" })).toBeVisible();
  expect(screen.queryByRole("button", { name: /acciones de caja|Cerrar jornada|Registrar entrega/ })).not.toBeInTheDocument();
});

it("cierra y reabre una caja conciliada con motivo obligatorio", async () => {
  const vista = cajaPrueba();
  vista.seleccion!.saldo = 0;
  const guardar = vi.fn((b: Record<string, unknown>) => {
    vista.seleccion!.cerrada = b.accion === "cerrar";
    vista.seleccion!.revision++;
  });
  simularCaja(vista, guardar);
  render(<CajaClient esAdmin />);
  const cerrar = await masAcciones("Cerrar caja");
  fireEvent.change(cerrar.getByLabelText("Motivo"), { target: { value: "Última ruta" } });
  fireEvent.click(cerrar.getByRole("button", { name: "Cerrar caja definitivamente" }));
  const reabrir = await screen.findByRole("button", { name: "Reabrir caja" });
  expect(screen.queryByRole("button", { name: "Registrar entrega" })).not.toBeInTheDocument();
  fireEvent.click(reabrir);
  const modal = within(screen.getByRole("dialog"));
  expect(modal.getByLabelText("Motivo")).toBeRequired();
  fireEvent.change(modal.getByLabelText("Motivo"), { target: { value: "Nueva ruta" } });
  fireEvent.click(modal.getByRole("button", { name: "Reabrir caja" }));
  expect(await screen.findByRole("button", { name: "Registrar entrega" })).toBeEnabled();
  expect(guardar).toHaveBeenLastCalledWith(expect.objectContaining({
    accion: "reabrir", revision: 3, motivo: "Nueva ruta",
  }));
});

it("envía solamente los datos autorizados cuando el cobrador cambia de contrato un pago", async () => {
  const guardar = vi.fn(async () => Response.json({ ok: true }));
  vi.stubGlobal("fetch", guardar);
  const listo = vi.fn();
  render(<CorregirPago pago={{ id: "pago", monto: 17000, revision: 2, metodo: "nequi", nota: null }}
    esAdmin={false} anular={false} contractId="contrato-1"
    contratos={[{ id: "contrato-1", nombre: "Moto 1" }, { id: "contrato-2", nombre: "Moto 2" }]}
    onClose={() => {}} onDone={listo} />);
  expect(screen.queryByLabelText("Monto en COP")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Contrato"), { target: { value: "contrato-2" } });
  fireEvent.change(screen.getByLabelText("Motivo"), { target: { value: "Moto equivocada" } });
  fireEvent.click(screen.getByRole("button", { name: "Guardar corrección" }));
  await vi.waitFor(() => expect(listo).toHaveBeenCalled());
  expect(guardar).toHaveBeenCalledWith("/api/payments", expect.objectContaining({
    method: "PATCH", body: JSON.stringify({
      id: "pago", revision: 2, motivo: "Moto equivocada", accion: "editar",
      metodo: "nequi", nota: "", contractId: "contrato-2",
    }),
  }));
});
