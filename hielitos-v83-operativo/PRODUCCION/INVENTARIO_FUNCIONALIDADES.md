# Inventario de funcionalidades (alcance auditoría)

## Módulos existentes

1. **Inicio / Dashboard** — KPIs diarios, periodo, stock, CxC, Klar, operación.
2. **Ventas** — alta (efectivo/transf/crédito/parcial), historial, edición inline, cobro modal, eliminación, donaciones.
3. **Cobros / CxC** — cobro total/parcial, anti-duplicado, Súper Sánchez forzando transferencia.
4. **Gastos** — categorías/métodos (efectivo, transferencia, Apartado Klar), edición/borrado.
5. **Inventario** — producción, compra hielo, merma, donación, ajuste; stock cubo/cilindro.
6. **Finanzas Klar / fondos** — corte bancario, saldos operativos, apartados, reserva bolsas.
7. **Conciliación Súper Sánchez** — import Excel, merges, exclusiones auditables, CxC SS.
8. **Reportes / exportación** — filtros periodo, Excel/CSV/JSON.
9. **Mantenimiento / activos / checklist** — altas, costos vinculados a gastos.
10. **Persistencia / sync** — IDB, localStorage, cola, CAS epoch, tombstones, multi-dispositivo.

Ninguna funcionalidad nueva ajena a la auditoría fue añadida; solo integridad de actualización KPI y endurecimiento de rutas de guardado/edición.
