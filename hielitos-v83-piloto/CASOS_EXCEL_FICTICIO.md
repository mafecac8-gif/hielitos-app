# Excel ficticio — casos esperados

Archivo: `PLANTILLA_SS_CONTROL_FOLIO_FICTICIA.xlsx`  
Hoja usada: **Súper Sánchez** (hay una hoja distractora "Resumen" que debe ignorarse)

| Factura | Caso | Resultado esperado |
|---|---|---|
| 9001 | Factura nueva | Alta a crédito (Debe), sin cobro |
| 9002 | Pago nuevo sobre venta existente | Cobro Transferencia; deuda → 0 |
| 9003 | ENVIADA sin fecha de pago | Alta/queda a crédito; **no** cobro |
| 9004 | Pagada con fecha | Alta + cobro si no existe |
| 9005 | ENVIADA **con** fecha de pago válida | Cobro Transferencia reconocido |
| 9006 | Existente sin discrepancias | `sin_cambios` |
| 9007 | Importe incorrecto | Propuesta de corrección de importe |
| 9008 | Cancelada / relacionada | Conflicto a revisión individual |
| 9009 | Ya pagada en app | No generar segundo cobro |
| 9010 | ENVIADA tras fila con pago (celda vacía) | No heredar pago de otra factura |

Reimportar el mismo archivo: **0 cambios nuevos** (idempotente).
