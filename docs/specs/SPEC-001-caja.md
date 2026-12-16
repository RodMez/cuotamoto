# SPEC-001 · Administración de la caja del cobrador

## Objetivo

Permitir que el administrador corrija importes, haga un arqueo y cierre o reactive una caja sin sobrescribir su historial. El saldo sigue siendo la suma de los movimientos firmados en pesos colombianos. Ninguna acción manual de caja cambia la cuenta de un conductor.

## Plan de implementación

1. Ampliar los tipos de movimiento, guardar el resumen del arqueo en el propio cierre y generar con Drizzle la migración aditiva. Las cajas existentes conservan su apertura y su saldo.
2. Calcular el estado en el servidor. Validar permisos, importes, motivos y vigencia del formulario dentro del flujo de escritura. Guardar cada operación y su auditoría en una misma transacción. Aplicar la restricción de caja cerrada también al registrar, corregir y anular pagos.
3. Mostrar en Caja el estado, las acciones administrativas, el efecto en el saldo antes de confirmar y el historial paginado de cierres. Indicar en Cobros qué cajas están cerradas.
4. Probar la migración, los permisos, los reintentos, los cambios concurrentes, el cambio de día en Bogotá, el arrastre del saldo y la interfaz. Ejecutar en orden lint, tipos, cobertura y compilación.

## Decisiones de operación

- **Corregir apertura** recibe el nuevo valor inicial. Se registra solo la diferencia frente al último valor corregido. **Realizar ajuste** suma o resta un importe distinto de cero. Ambos exigen motivo. Una disminución que deje saldo negativo requiere la misma confirmación de diferencia que una entrega.
- **Cerrar jornada** guarda un corte opcional por cobrador y fecha de Bogotá. Incluye saldo anterior, cobros por medio, ajustes, entregas netas y saldo final. La primera jornada parte de la apertura. El corte tiene importe cero, por lo que el saldo pasa al día siguiente sin duplicarse.
- El corte conserva los valores revisados. Un pago tardío sigue entrando con la fecha real de Bogotá. La pantalla identifica los movimientos posteriores y el arqueo siguiente concilia la diferencia con el último saldo de la víspera. Si se omite un día, el siguiente arqueo parte del acumulado anterior a esa fecha.
- **Cerrar caja** requiere motivo y saldo exactamente cero, incluso si hay un excedente por conciliar. Bloquea nuevos movimientos y operaciones sobre pagos vinculados. **Reabrir caja** requiere un cobrador activo y un motivo. Conserva la apertura original y el historial.
- Solo el administrador ejecuta estas acciones. El cobrador puede consultar su propia caja. Se conserva el tratamiento de pagos anteriores a la primera apertura.

## Validación

El caso de referencia parte de 100.000 COP, suma 250.000 en efectivo y 150.000 por Nequi, descuenta una entrega de 450.000 y deja 50.000 pendientes. El cierre debe conservar esos importes tras una corrección posterior. Un reintento de la misma operación no puede crear un segundo movimiento ni duplicar la auditoría.
