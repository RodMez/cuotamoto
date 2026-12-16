import { sql } from "drizzle-orm";
import { index, sqliteTable, text, integer, uniqueIndex } from "drizzle-orm/sqlite-core";

// Roles: admin todo, cobrador cobra, conductor solo lo suyo, viewer lectura global
export const users = sqliteTable("users", {
  id: text("id").primaryKey(),
  name: text("name"),
  email: text("email").unique(),
  telefono: text("telefono").unique(),
  passwordHash: text("password_hash").notNull(),
  rol: text("rol", { enum: ["admin", "cobrador", "conductor", "viewer"] })
    .notNull()
    .default("viewer"),
  activo: integer("activo").notNull().default(1),
  tokenVersion: integer("token_version").notNull().default(0),
  createdAt: text("created_at").notNull(),
});

export const vehicles = sqliteTable("vehicles", {
  id: text("id").primaryKey(),
  placa: text("placa").notNull().unique(),
  alias: text("alias"),
  cuotaBase: integer("cuota_base").notNull(), // COP enteros, ej 17000
  activa: integer("activa").notNull().default(1),
  createdAt: text("created_at").notNull(),
});

export const clients = sqliteTable("clients", {
  id: text("id").primaryKey(),
  nombre: text("nombre").notNull(),
  telefono: text("telefono").notNull().unique(),
  documento: text("documento"),
  userId: text("user_id"), // link a users.id si el conductor entra a la app
  createdAt: text("created_at").notNull(),
});

export const contracts = sqliteTable("contracts", {
  id: text("id").primaryKey(),
  vehicleId: text("vehicle_id").notNull(),
  clientId: text("client_id").notNull(),
  fechaInicio: text("fecha_inicio").notNull(), // YYYY-MM-DD
  activo: integer("activo").notNull().default(1),
  saldoInicial: integer("saldo_inicial").notNull().default(0), // COP: deuda anterior al contrato
  omitirDomingos: integer("omitir_domingos").notNull().default(0), // 1 = domingos exentos
  createdAt: text("created_at").notNull(),
});

// Un día de cuota. cuotaDia puede variar respecto a cuotaBase.
// exento=1 (cuota 0): domingo omitido o día específico (taller, etc.)
export const ledgerDays = sqliteTable(
  "ledger_days",
  {
    id: text("id").primaryKey(),
    contractId: text("contract_id").notNull(),
    diaSeq: integer("dia_seq").notNull(), // consecutivo de creación
    fecha: text("fecha").notNull(), // YYYY-MM-DD
    cuotaDia: integer("cuota_dia").notNull(),
    cuotaReferencia: integer("cuota_referencia"),
    revision: integer("revision").notNull().default(0),
    exento: integer("exento").notNull().default(0),
    motivo: text("motivo"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("uq_day_contract_seq").on(t.contractId, t.diaSeq),
    uniqueIndex("uq_day_contract_fecha").on(t.contractId, t.fecha),
  ],
);

// Días a omitir (taller, mantenimiento, etc.): el día se genera con cuota 0.
export const omisiones = sqliteTable(
  "omisiones",
  {
    id: text("id").primaryKey(),
    contractId: text("contract_id").notNull(),
    fecha: text("fecha").notNull(), // YYYY-MM-DD
    motivo: text("motivo"),
    cuotaAnterior: integer("cuota_anterior"),
    createdAt: text("created_at").notNull(),
  },
  (t) => [uniqueIndex("uq_omision_contract_fecha").on(t.contractId, t.fecha)],
);

// N pagos por día
export const payments = sqliteTable("payments", {
  id: text("id").primaryKey(),
  contractId: text("contract_id").notNull(),
  fecha: text("fecha").notNull(), // YYYY-MM-DD (puede repetirse N veces)
  monto: integer("monto").notNull(), // COP enteros >0
  metodo: text("metodo").notNull().default("efectivo"),
  nota: text("nota"),
  createdBy: text("created_by"),
  createdAt: text("created_at").notNull(),
  cobradorId: text("cobrador_id").references(() => users.id),
  anuladoEn: text("anulado_en"),
  revision: integer("revision").notNull().default(0),
  operacionId: text("operacion_id"),
  huellaOperacion: text("huella_operacion"),
}, (t) => [
  uniqueIndex("uq_payment_operacion").on(t.createdBy, t.operacionId),
  index("idx_payment_contrato_fecha").on(t.contractId, t.fecha),
]);

// El arqueo conserva los importes y medios de pago vistos al confirmar el corte.
export type ArqueoCaja = {
  revision: number;
  saldoAnterior: number;
  posteriores: number;
  cobros: { metodo: string; monto: number }[];
  ajustes: number;
  entregado: number;
  saldo: number;
};

// Los importes conservan su signo. Los ajustes y las reversiones se añaden al historial.
export const cajaMovimientos = sqliteTable("caja_movimientos", {
  id: text("id").primaryKey(),
  cobradorId: text("cobrador_id").notNull().references(() => users.id),
  tipo: text("tipo", {
    enum: [
      "apertura", "cobro", "ajuste_pago", "anulacion_pago", "entrega", "reversion_entrega",
      "correccion_apertura", "ajuste", "cierre_jornada", "cierre", "reapertura",
    ],
  }).notNull(),
  monto: integer("monto").notNull(),
  fecha: text("fecha").notNull(),
  creadoEn: text("creado_en").notNull(),
  actorId: text("actor_id").notNull(),
  pagoId: text("pago_id").references(() => payments.id),
  entregaId: text("entrega_id"),
  motivo: text("motivo"),
  arqueo: text("arqueo", { mode: "json" }).$type<ArqueoCaja>(),
  operacionId: text("operacion_id"),
  huellaOperacion: text("huella_operacion"),
}, (t) => [
  uniqueIndex("uq_caja_apertura").on(t.cobradorId).where(sql`${t.tipo} = 'apertura'`),
  uniqueIndex("uq_caja_cierre_jornada").on(t.cobradorId, t.fecha).where(sql`${t.tipo} = 'cierre_jornada'`),
  uniqueIndex("uq_caja_cobro").on(t.pagoId).where(sql`${t.tipo} = 'cobro'`),
  uniqueIndex("uq_caja_entrega_revertida").on(t.entregaId),
  uniqueIndex("uq_caja_operacion").on(t.actorId, t.operacionId),
  index("idx_caja_movimientos_fecha").on(t.cobradorId, t.fecha, t.creadoEn),
]);

// Intentos de login para rate limit (identificador = email o teléfono normalizado)
export const loginAttempts = sqliteTable("login_attempts", {
  identificador: text("identificador").primaryKey(),
  intentos: integer("intentos").notNull().default(0),
  bloqueadoHasta: text("bloqueado_hasta"),
  actualizadoEn: text("actualizado_en").notNull(),
});

// Trazabilidad: quién cambió qué. Nunca passwordHash ni secretos.
export const auditLog = sqliteTable("audit_log", {
  id: text("id").primaryKey(),
  ts: text("ts").notNull(),
  userId: text("user_id"),
  accion: text("accion").notNull(), // crear_pago, borrar_pago, editar_dia, ...
  entidad: text("entidad").notNull(), // payments, ledger_days, contracts, users
  entidadId: text("entidad_id"),
  antes: text("antes"), // JSON
  despues: text("despues"), // JSON
});

export type Role = "admin" | "cobrador" | "conductor" | "viewer";
