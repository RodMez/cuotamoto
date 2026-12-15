CREATE TABLE `caja_movimientos` (
	`id` text PRIMARY KEY NOT NULL,
	`cobrador_id` text NOT NULL,
	`tipo` text NOT NULL,
	`monto` integer NOT NULL,
	`fecha` text NOT NULL,
	`creado_en` text NOT NULL,
	`actor_id` text NOT NULL,
	`pago_id` text,
	`entrega_id` text,
	`motivo` text,
	`operacion_id` text,
	`huella_operacion` text,
	FOREIGN KEY (`cobrador_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`pago_id`) REFERENCES `payments`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_caja_apertura` ON `caja_movimientos` (`cobrador_id`) WHERE "caja_movimientos"."tipo" = 'apertura';--> statement-breakpoint
CREATE UNIQUE INDEX `uq_caja_cobro` ON `caja_movimientos` (`pago_id`) WHERE "caja_movimientos"."tipo" = 'cobro';--> statement-breakpoint
CREATE UNIQUE INDEX `uq_caja_entrega_revertida` ON `caja_movimientos` (`entrega_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_caja_operacion` ON `caja_movimientos` (`actor_id`,`operacion_id`);--> statement-breakpoint
CREATE INDEX `idx_caja_movimientos_fecha` ON `caja_movimientos` (`cobrador_id`,`fecha`,`creado_en`);--> statement-breakpoint
ALTER TABLE `ledger_days` ADD `cuota_referencia` integer;--> statement-breakpoint
ALTER TABLE `ledger_days` ADD `revision` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `omisiones` ADD `cuota_anterior` integer;--> statement-breakpoint
ALTER TABLE `payments` ADD `cobrador_id` text REFERENCES users(id);--> statement-breakpoint
ALTER TABLE `payments` ADD `anulado_en` text;--> statement-breakpoint
ALTER TABLE `payments` ADD `revision` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `payments` ADD `operacion_id` text;--> statement-breakpoint
ALTER TABLE `payments` ADD `huella_operacion` text;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_payment_operacion` ON `payments` (`created_by`,`operacion_id`);--> statement-breakpoint
CREATE INDEX `idx_payment_contrato_fecha` ON `payments` (`contract_id`,`fecha`);