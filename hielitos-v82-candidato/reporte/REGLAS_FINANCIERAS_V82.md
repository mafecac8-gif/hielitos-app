# Reglas financieras V8.2
- Efectivo/Transferencia: cobrado=total, debe=0, Pagado
- Debe: cobrado=0, pendiente=total
- Parcial: captura monto+método, sin sobrepago
- Donación: stock↓, ingreso0, CxC0, reserva0; valor comercial referencial; costo empaque asociado no es salida bancaria nueva
- Compra hielo: movimiento+gasto linked (isInventoryPurchase); empaque propio suma costo no pago extra
- Reserva: teórica sobre cobrado elegible con empaque propio; transferida es movimiento interno aparte
