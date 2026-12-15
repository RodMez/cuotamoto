// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ContractsTable, FleetTable, PeopleTable } from "@/components/admin/Tables";
import type { Cli, ContractHealth, Ct, Usuario, Veh } from "@/components/admin/types";

afterEach(() => cleanup());

const vehs: Veh[] = [
  { id: "v1", placa: "PMO-002", alias: "Norte", cuotaBase: 17000, activa: 1 },
  { id: "v2", placa: "ABC-999", alias: null, cuotaBase: 25000, activa: 1 },
];

const cts: Ct[] = [
  {
    id: "ct1", vehicleId: "v1", clientId: "c1", fechaInicio: "2026-09-01",
    activo: 1, saldoInicial: 0, omitirDomingos: 0,
  },
];

const health: Record<string, ContractHealth> = {
  ct1: { contractId: "ct1", deuda: 34000, diasPend: 2, diasTotal: 2, recaudoMes: 0, alDia: false },
};

function filasBody() {
  return screen.getAllByRole("row").slice(1);
}

describe("FleetTable", () => {
  it("muestra vehículos con badge Libre/Ocupado/Inactivo y deuda del health", () => {
    const conInactivo: Veh[] = [...vehs, { id: "v3", placa: "INA-001", alias: null, cuotaBase: 15000, activa: 0 }];
    render(<FleetTable vehs={conInactivo} cts={cts} health={health} loading={false} query="" />);
    expect(screen.getByText("PMO-002")).toBeInTheDocument();
    expect(screen.getByText("Norte")).toBeInTheDocument();
    expect(screen.getByText("Ocupado")).toBeInTheDocument();
    expect(screen.getByText("Libre")).toBeInTheDocument();
    expect(screen.getByText("Inactivo")).toBeInTheDocument();
    const rows = filasBody();
    expect(rows[1].textContent).toContain("ABC-999");
  });

  it("filtra por placa o alias (case-insensitive)", () => {
    const { rerender } = render(
      <FleetTable vehs={vehs} cts={cts} health={health} loading={false} query="" />,
    );
    expect(filasBody()).toHaveLength(2);
    rerender(<FleetTable vehs={vehs} cts={cts} health={health} loading={false} query="pmo" />);
    expect(filasBody()).toHaveLength(1);
    rerender(<FleetTable vehs={vehs} cts={cts} health={health} loading={false} query="NORTE" />);
    expect(filasBody()).toHaveLength(1);
    expect(screen.getByText("PMO-002")).toBeInTheDocument();
  });

  it("ordena por deuda asc/desc al clickear el header", async () => {
    const user = userEvent.setup();
    render(<FleetTable vehs={vehs} cts={cts} health={health} loading={false} query="" />);
    await user.click(screen.getByRole("button", { name: /deuda/i }));
    let rows = filasBody();
    expect(rows[0].textContent).toContain("ABC-999"); // 0 primero
    expect(rows[1].textContent).toContain("PMO-002");
    await user.click(screen.getByRole("button", { name: /deuda/i }));
    rows = filasBody();
    expect(rows[0].textContent).toContain("PMO-002");
  });

  it("ordena por placa", async () => {
    const user = userEvent.setup();
    render(<FleetTable vehs={vehs} cts={cts} health={health} loading={false} query="" />);
    await user.click(screen.getByRole("button", { name: /placa/i }));
    const rows = filasBody();
    expect(rows[0].textContent).toContain("ABC-999");
  });

  it("dispara acciones de Editar, Desactivar/Reactivar y Borrar (solo sin contratos)", async () => {
    const user = userEvent.setup();
    const onEditar = vi.fn();
    const onActivar = vi.fn();
    const onBorrar = vi.fn();
    render(
      <FleetTable
        vehs={vehs}
        cts={cts}
        health={health}
        loading={false}
        query=""
        onEditar={onEditar}
        onActivar={onActivar}
        onBorrar={onBorrar}
      />,
    );
    const editBtns = screen.getAllByRole("button", { name: "Editar" });
    await user.click(editBtns[0]);
    expect(onEditar).toHaveBeenCalledWith(vehs[0], true);

    const desactBtns = screen.getAllByRole("button", { name: "Desactivar" });
    expect(desactBtns[0]).toBeDisabled(); // ocupado
    await user.click(desactBtns[1]);
    expect(onActivar).toHaveBeenCalledWith(vehs[1]);

    // Solo v2 (sin contratos) tiene botón Borrar
    const borrarBtns = screen.getAllByRole("button", { name: "Borrar" });
    expect(borrarBtns).toHaveLength(1);
    await user.click(borrarBtns[0]);
    expect(onBorrar).toHaveBeenCalledWith(vehs[1]);
  });

  it("loading muestra skeleton y vacío muestra Empty", () => {
    const { rerender } = render(
      <FleetTable vehs={[]} cts={[]} health={{}} loading={true} query="" />,
    );
    expect(screen.queryByText("PMO-002")).not.toBeInTheDocument();
    rerender(<FleetTable vehs={[]} cts={[]} health={{}} loading={false} query="" />);
    expect(screen.getByText("Sin vehículos")).toBeInTheDocument();
  });
});

describe("PeopleTable", () => {
  const letras = "ABCDEFGHIJK".split("");
  const clis: Cli[] = letras.map((l) => ({ id: `c${l}`, nombre: `Cliente ${l}`, telefono: `300${l}` }));
  const conLink: Cli[] = [
    { id: "cA", nombre: "Cliente A", telefono: "300111", userId: "u1" },
    { id: "cB", nombre: "Cliente B", telefono: "300222" },
  ];
  const users: Usuario[] = [
    {
      id: "u1", name: "Cliente A", email: "a@test.com", telefono: "300111",
      rol: "conductor", activo: 1, createdAt: "2026-01-01",
      cliente: { id: "cA", nombre: "Cliente A" }, borrable: false,
    },
    {
      id: "u2", name: "Admin Uno", email: "admin@test.com", telefono: "300999",
      rol: "admin", activo: 1, createdAt: "2026-01-01",
      cliente: null, borrable: true,
    },
  ];
  const ccts: Ct[] = [
    { id: "x1", vehicleId: "v1", clientId: "cA", fechaInicio: "2026-09-01", activo: 1, saldoInicial: 0, omitirDomingos: 0 },
    { id: "x2", vehicleId: "v2", clientId: "cA", fechaInicio: "2026-09-01", activo: 0, saldoInicial: 0, omitirDomingos: 0 },
  ];
  const handlers = {
    onEditarConductor: vi.fn(),
    onDarAcceso: vi.fn(),
    onBorrarConductor: vi.fn(),
    onEditarUsuario: vi.fn(),
    onActivarUsuario: vi.fn(),
    onBorrarUsuario: vi.fn(),
  };

  it("pagina de 10 en 10 con contador", async () => {
    const user = userEvent.setup();
    render(<PeopleTable clis={clis} users={[]} cts={[]} loading={false} query="" {...handlers} />);
    expect(screen.getByText("1/2 · 11 registros")).toBeInTheDocument();
    expect(screen.getByText("Cliente A")).toBeInTheDocument();
    expect(screen.queryByText("Cliente K")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Siguiente" }));
    expect(screen.getByText("2/2 · 11 registros")).toBeInTheDocument();
    expect(screen.getByText("Cliente K")).toBeInTheDocument();
    expect(screen.queryByText("Cliente A")).not.toBeInTheDocument();
  });

  it("unifica conductores vinculados, conductores sin acceso y usuarios de equipo", () => {
    render(<PeopleTable clis={conLink} users={users} cts={ccts} loading={false} query="" {...handlers} />);
    expect(screen.getAllByText("Activo")).toHaveLength(2);
    expect(screen.getByText("Sin acceso")).toBeInTheDocument();
    expect(screen.getByText("Administrador")).toBeInTheDocument();
    const rowA = screen.getByText("Cliente A").closest("tr")!;
    expect(within(rowA).getByText("2 contratos")).toBeInTheDocument();
  });

  it("filtra por tipo de persona y búsqueda", () => {
    const { rerender } = render(
      <PeopleTable clis={conLink} users={users} cts={[]} loading={false} query="" filter="sin_acceso" {...handlers} />,
    );
    expect(screen.queryByText("Cliente A")).not.toBeInTheDocument();
    expect(screen.getByText("Cliente B")).toBeInTheDocument();
    expect(screen.queryByText("Admin Uno")).not.toBeInTheDocument();

    rerender(<PeopleTable clis={conLink} users={users} cts={[]} loading={false} query="" filter="equipo" {...handlers} />);
    expect(screen.getByText("Admin Uno")).toBeInTheDocument();
    expect(screen.queryByText("Cliente B")).not.toBeInTheDocument();

    rerender(<PeopleTable clis={conLink} users={users} cts={[]} loading={false} query="cliente b" filter="todos" {...handlers} />);
    expect(screen.getByText("Cliente B")).toBeInTheDocument();
    expect(screen.queryByText("Cliente A")).not.toBeInTheDocument();
  });

  it("dispara acciones de editar conductor, dar acceso y borrar", async () => {
    const user = userEvent.setup();
    const onEditarConductor = vi.fn();
    const onDarAcceso = vi.fn();
    const onBorrarConductor = vi.fn();
    render(
      <PeopleTable
        clis={conLink}
        users={users}
        cts={ccts}
        loading={false}
        query=""
        {...handlers}
        onEditarConductor={onEditarConductor}
        onDarAcceso={onDarAcceso}
        onBorrarConductor={onBorrarConductor}
      />,
    );
    const rowB = screen.getByText("Cliente B").closest("tr")!;
    await user.click(within(rowB).getByRole("button", { name: "Editar" }));
    expect(onEditarConductor).toHaveBeenCalledWith(conLink[1], null, 0);
    await user.click(within(rowB).getByRole("button", { name: "Dar acceso" }));
    expect(onDarAcceso).toHaveBeenCalledWith(conLink[1]);
    await user.click(within(rowB).getByRole("button", { name: "Borrar" }));
    expect(onBorrarConductor).toHaveBeenCalledWith(conLink[1]);
  });

  it("vacío muestra Empty", () => {
    render(<PeopleTable clis={[]} users={[]} cts={[]} loading={false} query="" {...handlers} />);
    expect(screen.getByText("Sin registros")).toBeInTheDocument();
  });
});

describe("ContractsTable", () => {
  const vehsC: Veh[] = [
    { id: "v1", placa: "PMO-001", alias: null, cuotaBase: 17000 },
    { id: "v2", placa: "PMO-002", alias: null, cuotaBase: 17000 },
    { id: "v3", placa: "PMO-003", alias: null, cuotaBase: 17000 },
  ];
  const clisC: Cli[] = [{ id: "c1", nombre: "Ana", telefono: "300" }];
  const mk = (id: string, vehicleId: string, omitir: number): Ct => ({
    id, vehicleId, clientId: "c1", fechaInicio: "2026-09-01",
    activo: 1, saldoInicial: 0, omitirDomingos: omitir,
  });
  const ctsC = [mk("a", "v1", 0), mk("b", "v2", 1), mk("c", "v3", 0)];
  const healthC: Record<string, ContractHealth> = {
    a: { contractId: "a", deuda: 5000, diasPend: 1, diasTotal: 2, recaudoMes: 0, alDia: false },
    b: { contractId: "b", deuda: 0, diasPend: 0, diasTotal: 1, recaudoMes: 17000, alDia: true },
    c: { contractId: "c", deuda: 20000, diasPend: 2, diasTotal: 2, recaudoMes: 0, alDia: false },
  };
  const base = { cts: ctsC, vehs: vehsC, clis: clisC, health: healthC, loading: false, query: "" };

  it("ordena por deuda desc y filtra pendientes/aldia", () => {
    const { rerender } = render(<ContractsTable {...base} filter="todos" onAjustar={() => {}} />);
    let rows = filasBody();
    expect(rows.map((r) => r.textContent)).toMatchObject([
      expect.stringContaining("PMO-003"), // 20k
      expect.stringContaining("PMO-001"), // 5k
      expect.stringContaining("PMO-002"), // 0
    ]);
    rerender(<ContractsTable {...base} filter="pendientes" onAjustar={() => {}} />);
    expect(filasBody()).toHaveLength(2);
    rerender(<ContractsTable {...base} filter="aldia" onAjustar={() => {}} />);
    rows = filasBody();
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain("PMO-002");
  });

  it("badges de domingos y estado + callback Ajustar", async () => {
    const user = userEvent.setup();
    const onAjustar = vi.fn();
    render(<ContractsTable {...base} filter="todos" onAjustar={onAjustar} />);
    expect(screen.getByText("Sin domingos")).toBeInTheDocument();
    expect(screen.getAllByText("Con domingos")).toHaveLength(2);
    expect(screen.getByText("Al día")).toBeInTheDocument();
    const btns = screen.getAllByRole("button", { name: "Ajustar" });
    await user.click(btns[0]); // primera fila = mayor deuda (c)
    expect(onAjustar).toHaveBeenCalledWith("c");
  });

  it("filtra por query placa/cliente", () => {
    const { rerender } = render(
      <ContractsTable {...base} filter="todos" query="ana" onAjustar={() => {}} />,
    );
    expect(filasBody()).toHaveLength(3);
    rerender(<ContractsTable {...base} filter="todos" query="PMO-001" onAjustar={() => {}} />);
    expect(filasBody()).toHaveLength(1);
  });
});
