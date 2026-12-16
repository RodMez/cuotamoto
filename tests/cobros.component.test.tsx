// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import DashboardClient from "@/app/dashboard-client";
import { AppShell } from "@/components/app-shell";
import { LedgerTable } from "@/components/ledger-table";
import { fmtCOP, fmtFecha, hoyBogota } from "@/lib/utils";
import type { Role } from "@/server/db/schema";

const navegacion = vi.hoisted(() => ({ consulta: "" }));
vi.mock("next/navigation", async (original) => ({
  ...await original<typeof import("next/navigation")>(),
  useSearchParams: () => new URLSearchParams(navegacion.consulta),
}));

const base = {
  vehicles: [{ id: "moto", placa: "KCD-29F", alias: "La del norte", cuotaBase: 17000 }],
  contracts: [
    { id: "actual", vehicleId: "moto", clientId: "ana", fechaInicio: "2026-12-12", saldoInicial: 0, activo: 1 },
    { id: "anterior", vehicleId: "moto", clientId: "luis", fechaInicio: "2025-01-01", saldoInicial: 0, activo: 0 },
  ],
  clients: [{ id: "ana", nombre: "Ana Pérez" }, { id: "luis", nombre: "Luis Torres" }],
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  navegacion.consulta = "";
});

it("distingue contratos de la misma placa y consulta el saldo solo al abrir la ficha", async () => {
  let pagado = false;
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/vehicles") return Response.json(base);
    if (url === "/api/payments" && init?.method === "POST") {
      pagado = true;
      return Response.json({ ok: true });
    }
    return Response.json({ ledger: [{
      fecha: hoyBogota(), diaSeq: 1, cuotaDia: 17000, totalPagado: pagado ? 20000 : 0,
      deudaAcumulada: pagado ? 0 : 17000, credito: pagado ? 3000 : 0,
      exento: false, motivo: null, estado: pagado ? "Al día" : "Pendiente", pagos: [],
    }] });
  });
  vi.stubGlobal("fetch", fetchMock);

  const { rerender } = render(<DashboardClient rol="cobrador" />);
  const actual = await screen.findByRole("link", { name: /Ana Pérez/ });
  expect(actual).toHaveAttribute("href", "/?contrato=actual");
  expect(actual).toHaveTextContent("Activo");
  const anterior = screen.getByRole("link", { name: /Luis Torres/ });
  expect(anterior).toHaveAttribute("href", "/?contrato=anterior");
  expect(anterior).toHaveTextContent("Histórico");
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/api/vehicles"]);
  expect(screen.queryByRole("button", { name: "Registrar pago" })).not.toBeInTheDocument();

  fireEvent.change(screen.getByLabelText("Buscar por placa, alias o conductor"), { target: { value: "perez" } });
  expect(screen.queryByRole("link", { name: /Luis Torres/ })).not.toBeInTheDocument();

  navegacion.consulta = "contrato=actual";
  rerender(<DashboardClient rol="cobrador" />);
  const registrar = await screen.findByRole("button", { name: "Registrar pago" });
  expect(screen.getByText("Deuda total").nextElementSibling).toHaveTextContent(fmtCOP(17000));
  expect(fetchMock).toHaveBeenCalledWith("/api/ledger?contractId=actual", expect.any(Object));
  fireEvent.click(registrar);
  const formulario = within(screen.getByRole("dialog", { name: "Registrar pago" }));
  expect(formulario.getByText("KCD-29F · Ana Pérez")).toBeVisible();
  expect(formulario.getByText(fmtFecha(hoyBogota()), { selector: "time" })).toHaveAttribute("datetime", hoyBogota());
  fireEvent.change(formulario.getByLabelText("Monto en COP"), { target: { value: "20000" } });
  fireEvent.click(formulario.getByRole("button", { name: "Guardar pago" }));
  expect(await screen.findByText(`Pago registrado por ${fmtCOP(20000)}.`)).toBeVisible();
  await vi.waitFor(() => expect(screen.getByText("Saldo a favor").nextElementSibling).toHaveTextContent(fmtCOP(3000)));
  const envio = fetchMock.mock.calls.find(([url]) => url === "/api/payments");
  expect(JSON.parse(String(envio?.[1]?.body))).toMatchObject({ contractId: "actual", monto: "20000" });
});

it("muestra las cajas cerradas y selecciona al único cobrador disponible", async () => {
  navegacion.consulta = "contrato=actual";
  const cobradores = [{ id: "a", nombre: "Luz", cerrada: true }, { id: "b", nombre: "Luis", cerrada: false }];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(
    url === "/api/vehicles" ? { ...base, cobradores } : { ledger: [] },
  )));
  render(<DashboardClient rol="admin" />);
  fireEvent.click(await screen.findByRole("button", { name: "Registrar pago" }));
  expect(screen.getByRole("option", { name: /Luz · caja cerrada/ })).toBeDisabled();
  expect(screen.getByLabelText("Cobrador que recibió el dinero")).toHaveValue("b");
});

it("impide iniciar un pago si la caja del cobrador está cerrada", async () => {
  navegacion.consulta = "contrato=actual";
  vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json(
    url === "/api/vehicles" ? { ...base, miCajaCerrada: true } : { ledger: [] },
  )));
  render(<DashboardClient rol="cobrador" />);
  expect(await screen.findByRole("link", { name: "Ir a Caja" })).toHaveAttribute("href", "/caja");
  expect(screen.queryByRole("button", { name: "Registrar pago" })).not.toBeInTheDocument();
});

it("recupera la lista con un aviso cuando un enlace apunta a un contrato ausente", async () => {
  navegacion.consulta = "contrato=ausente";
  const fetchMock = vi.fn(async () => Response.json(base));
  vi.stubGlobal("fetch", fetchMock);
  render(<DashboardClient rol="viewer" />);
  expect(await screen.findByText(/contrato ya no está disponible/)).toHaveAttribute("role", "status");
  expect(screen.getByRole("link", { name: /Ana Pérez/ })).toBeVisible();
  expect(fetchMock).toHaveBeenCalledTimes(1);
});

const linksPorRol: [Role, string[]][] = [
  ["admin", ["Cobros", "Pendientes", "Caja", "Admin"]],
  ["cobrador", ["Cobros", "Pendientes", "Caja"]],
  ["viewer", ["Cobros", "Pendientes"]],
  ["conductor", ["Mi cuenta"]],
];

it.each(linksPorRol)("muestra la navegación de %s", (rol, links) => {
  render(<AppShell rol={rol} active={rol === "conductor" ? "/mi-cuenta" : "/"}>Contenido</AppShell>);
  const menu = within(screen.getByRole("navigation", { name: "Navegación principal" }));
  expect(menu.getAllByRole("link").map((link) => link.textContent)).toEqual(links);
});

it("muestra motivos en días con ajuste o exención y notas en pagos dentro de la tabla", () => {
  render(
    <LedgerTable
      rows={[
        {
          diaSeq: 2, fecha: "2026-12-15", cuotaDia: 19000, exento: false,
          motivo: "Acuerdo temporal", totalPagado: 19000, deudaAcumulada: 0, estado: "Al día",
          pagos: [{ id: "p1", monto: 19000, metodo: "efectivo", nota: "Recibido en taller" }],
        },
        {
          diaSeq: 1, fecha: "2026-12-14", cuotaDia: 0, exento: true,
          motivo: "Mantenimiento", totalPagado: 0, deudaAcumulada: 0, estado: "Al día",
          pagos: [],
        },
      ]}
    />,
  );
  expect(screen.getByText("Motivo: Acuerdo temporal")).toBeVisible();
  expect(screen.getByText(/Exento: Mantenimiento/)).toBeVisible();
  expect(screen.getByText(/Recibido en taller/)).toBeVisible();
});
