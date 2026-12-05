# HIELITOS AHH!! — Auditoría integral R2 (post PR #7)

**Rama:** `cursor/auditoria-integral-r2-4af0`  
**Alcance:** diagnóstico + correcciones + pruebas aisladas.  
**Producción:** solo lectura (Supabase id=3). **Sin** merge a `main`, **sin** publish a GitHub Pages, **sin** writes a prod.

Fecha de auditoría (Atlantic/Canary): 2026-12-05.

---

## 1. Causa raíz (incidencia reportada)

Al registrar una venta de contado en efectivo de cliente ≠ Súper Sánchez:

| Indicador | Comportamiento observado en campo | Causa |
|-----------|-----------------------------------|--------|
| Stock | ✅ Baja | `recalcStock` corre siempre |
| Bolsas vendidas / reserva teórica UI | ✅ Suben | `renderOperationalKPIs` usa fecha de **venta** |
| Cobrado hoy | ❌ No subía | `render()` base sumaba `paid` filtrando por **fecha de venta** (`s.date===today()`), no por fecha de **pago** |
| Ventas / cobros del periodo | ❌ A veces desfasados | Cadena de wrappers `render`/`save` (Klar, cashToday, honest-save) podía dejar el panel EERR con `LAST_EERR_M` stale o pintar antes del refresh final |
| Editar cantidad | Inventario sí / finanzas no o incompleto | Mutación + `save` no garantizaba el refresco canónico del panel EERR |

**Hallazgos adicionales**

1. Varias funciones calculaban “cobrado” distinto: base `cashToday`, `cobradoOnDate` (persist/klar), `computeVentasCobros`, y `renderOperationalKPIs.cobrado` (por venta).
2. `wrapSaveHonest` reemplaza `save()` y volvía a envolver a los 500 ms; wrappers posteriores perdían flags (`__v83Klar` vs `__v83CashToday`).
3. Reserva **ledger** solo aplica si `packOrigin==='own'`; la UI “Reserva bolsas” = `bolsas×1.5` (teórica de periodo), distinta del ledger.

---

## 2. Correcciones aplicadas (sin rediseño)

1. **Fórmula base `cashToday`**: suma pagos con `payment.date === today` (excluye donaciones y `__ssDupExcluded`).
2. **`v83_audit_kpi_integrity.js`** (inyectado outermost):
   - `referenceMetrics()` independiente (no usa `LAST_EERR_M` / `calcCfoMetrics`).
   - `refreshAllIndicators()` alinea DOM con la referencia.
   - Wrappers outermost de `render`, `save`, `saveSale`, `confirmCobroVenta`, `commitInlineEdit`, `syncNow`.
   - Re-wrap tardío (hasta 3.5 s) para ganar a los re-wraps de persist/klar.
3. **`save` / honest-save**: llaman siempre `window.render()` + `refreshAllIndicators`.
4. Scripts de prueba E2E con **deltas** (no absolutos sobre seed SAFE_TEST).

---

## 3. Diccionario de indicadores (resumen)

| Nombre | Definición | Fuente / fórmula | Filtro | Horizonte |
|--------|------------|------------------|--------|-----------|
| Cobrado hoy (`cashToday`) | Suma de cobros del día | `payments[].amount` donde `date=hoy`; fallback `paid` si `lastPayDate\|\|date=hoy` | Excl. donaciones, dups SS | Día calendario local |
| Ventas del periodo (`rVentaTot` / `rVentas`) | Ventas devengadas | `Σ sale.total` | `inPeriod(sale.date)` | Periodo UI |
| Cobros del periodo (`rCobroTot`) | Flujo cobrado | `Σ payment.amount` | `inPeriod(payment.date)` | Periodo UI |
| Cobros efectivo / TR reg / TR SS | Desglose de cobros | método + tipo cliente | fecha de pago | Periodo UI |
| Ventas SS / Reg / Pub | Desglose de ventas | tipo cliente | fecha de venta | Periodo UI |
| CxC (`debtTotal` / `rDeben`) | Deuda viva | `Σ max(0,total−paid efectivo)` | Global | Acumulado |
| Bolsas vendidas | Qty vendida | `Σ qty` | fecha venta | Periodo UI |
| Reserva bolsas (KPI) | Teórica UI | `bolsas×1.5` | periodo | Periodo UI |
| Reserva ledger | Elegible cobrada + pack own | `applyReserveForSale` | reglas v82 | Acumulado ledger |
| Stock cubo/cilindro | Inventario físico | `recalcStock` | — | Acumulado |
| Gastos Ef/TR/Klar | Gastos operativos | `expenses` por método | fecha gasto | Periodo UI |
| Resultado preliminar | Ventas − gastos | sin COGS completo | periodo | Periodo UI |
| Klar operativo | Corte + movimientos post-corte | `computeOperativeKlar` | post `bankCut.asOf` | Acumulado operativo |
| Klar corte | Saldos confirmados | `settings.bankCut` | — | Histórico corte |
| Efectivo físico ref | Corte físico | `cashPhysicalCut` | — | Referencia, no saldo vivo |

**Regla:** cambiar el mes del filtro **no** debe alterar stock ni saldos de corte / cobrado hoy.

---

## 4. Matriz operación → indicadores

| Operación | Stock | Ventas | Cobros | Cobrado hoy | CxC | Bolsas | Reserva UI | Klar op. |
|-----------|-------|--------|--------|-------------|-----|--------|------------|----------|
| Venta efectivo | −qty | +total | +paid | +paid si pago hoy | 0 | +qty | +qty×1.5 | — |
| Venta transferencia | −qty | +total | +paid | +paid si pago hoy | 0 | +qty | +qty×1.5 | — |
| Venta crédito | −qty | +total | 0 | 0 | +debt | +qty | +qty×1.5 | — |
| Cobro posterior | 0 | 0 | +monto | +monto si hoy | −monto | 0 | recalc elegible | +SS si aplica |
| Donación | −qty | 0 | 0 | 0 | 0 | 0* | 0 | — |
| Edición qty↑ sin cobro | −Δ | +Δ$ | 0 | 0 | +Δ$ | +Δ | +Δ×1.5 | — |
| Cancelar venta | +qty | −total | −cobros | −si hoy | −debt | −qty | − | revierte |
| Gasto efectivo | 0 | 0 | 0 | 0 | 0 | 0 | 0 | — / fondos |
| Transferencia interna | 0 | 0 | 0 | 0 | 0 | 0 | 0 | redistribuye |
| Producción | +qty | 0 | 0 | 0 | 0 | 0 | 0 | — |

\*Donaciones no cuentan en ventas; inventario sí baja.

---

## 5. Persistencia y sync (revisión)

- Persistencia: IndexedDB + localStorage + cola; toast honestos vía `v83_persist_klar_ops`.
- CAS / `__writeEpoch` / tombstones: `v83_cierre_ae` (id=3 pin, sink id=4).
- `refreshAllIndicators` tras `syncNow` evita KPI stale post-merge remoto.
- **No probado en esta corrida:** 5 dispositivos físicos concurrentes (cubierto en cierre A–E previo; revalidar antes de publish).

---

## 6. Resultados de pruebas (Atlantic/Canary)

| Suite | Resultado | Evidencia |
|-------|-----------|-----------|
| KPI repro (deltas) | **PASS** | `/opt/cursor/artifacts/AUDIT_KPI_REPRO.json` |
| Matriz integral E2E (13/13) | **PASS** | `/opt/cursor/artifacts/AUDIT_INTEGRAL_E2E_MATRIX.json` |
| Delete/sync concurrencia A–F (9/9) | **PASS** | `/opt/cursor/artifacts/AUDIT_DELETE_SYNC_E2E.json` |

Casos A–I KPI: venta efectivo, edición qty, crédito, cobro, transferencia, filtro mes, gasto, desktop, reload.  
Concurrencia: dos sesiones + backend CAS aislado (sync real, no nube bloqueada). Ver `DIAGNOSTICO_RESURRECCION_ELIMINACIONES.md`.

## 7. Limitaciones / NOT TESTED

- Safari iPhone físico real (se usó UA móvil + viewport 390×844 en Chromium).
- Conciliación Excel SS end-to-end en esta rama (preservada; no re-ejecutada completa).
- Export Excel/CSV/JSON byte-a-byte vs dashboard (consistencia lógica vía mismas métricas de referencia).
- 5 dispositivos concurrentes en esta corrida (cubierto en cierre A–E previo).
- Publish / merge / restore — **bloqueados** hasta autorización expresa.

---

## 8. Publicación segura (solo con tu OK)

1. Respaldo actualizado de prod id=3 (lectura → JSON artifact).
2. Verificar que movimientos registrados durante la auditoría estén en el respaldo.
3. Merge PR → publish Pages **solo** con autorización.
4. Smoke en 1 dispositivo: venta efectivo $60 → Cobrado hoy / ventas / cobros +60 sin recargar.
5. Reversión: redeploy HTML previo; **no** restaurar JSON sobre prod (preserva movimientos nuevos). Ver `PROCEDIMIENTO_REVERSION_AUDITORIA.md`.
