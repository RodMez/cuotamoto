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
