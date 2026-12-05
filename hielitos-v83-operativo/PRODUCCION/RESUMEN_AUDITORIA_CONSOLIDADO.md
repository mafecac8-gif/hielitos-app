# Resumen consolidado — Auditoría integral R2 (PR #8)

**Candidato:** rama `cursor/auditoria-integral-r2-4af0` · revisión visible `audit8` / `v8.3-operativo-r2-prod+audit8`  
**Fecha (Atlantic/Canary):** 2026-12-05  
**Producción:** solo lectura (id=3). **Sin** merge / publish / writes.

## 1. CI del PR #8

| Chequeo | Estado |
|---------|--------|
| GitHub Actions workflows en el repo | **NO EXISTEN** (solo `pages-build-deployment`) |
| `gh pr checks 8` | `no checks reported` |
| Check runs en `698ab6c` | 0 |

**Veredicto CI:** no hay pipeline de test/CI configurado en GitHub para este repositorio. La validación del candidato se basa en las suites aisladas ejecutadas en este agente (**PASS** abajo). Esto se reporta como **N/A / NOT CONFIGURED**, no como fallo del candidato.

## 2. Suites re-ejecutadas sobre el candidato final

| Suite | Resultado | Evidencia |
|-------|-----------|-----------|
| KPI repro (deltas) | **PASS** | `AUDIT_KPI_REPRO.json` |
| Integral E2E 13/13 | **PASS** | `AUDIT_INTEGRAL_E2E_MATRIX.json` |
| Delete/sync concurrencia A–F 9/9 | **PASS** | `AUDIT_DELETE_SYNC_E2E.json` |
| Verificación final 7/7 | **PASS** | `AUDIT_FINAL_VERIFY.json` |

## 3–7. Controles solicitados

| # | Control | Resultado |
|---|---------|-----------|
| 3 | Tombstones multi-clave delimitados por entidad (mismo `ts` venta≠gasto) | **PASS** |
| 4 | Delete + tombstone persisten; offline simulado + reintento sync | **PASS** |
| 5 | Eliminar venta revierte cobrado/ventas/bolsas/stock una sola vez | **PASS** |
| 6 | Lectura prod: tombstones históricos / posibles resurrecciones | **REPORTADO** (ver abajo) |
| 7 | Cliente antiguo (`APP_BUILD_EPOCH` < `__minClientEpoch`) + CAS + legacy no resucita | **PASS** |
| 8 | 537 exclusiones SS + corte bancario 2026-12-04 + TORREY Klar | **PASS** (lectura) |

### Hallazgo lectura prod (§6) — sin borrado automático

- Snapshot id=3: `writeEpoch=486`, `__minClientEpoch=83`, **537** exclusiones SS.
- Tombstones: sales 76 (75 ts + 1 opId), expenses 6, movements 10.
- **0** claves compartidas entre entidades.
- **1 candidato de resurrección vivo:** venta `Prueba` / `sale_mxalip1j_9htpr5` / $60 / 2026-12-05 — tiene tombstone **solo opId** pero el registro sigue en `sales[]` (efecto del bug histórico).  
  **Acción post-publish (manual, con tu OK):** eliminar una vez con el HTML nuevo para emitir tombstone multi-clave, o dejar documentado. **No se tocó en prod.**

## 9. Matriz por módulo

| Módulo | PASS | FAIL | NOT TESTED |
|--------|------|------|------------|
| Dashboard KPI (cobrado hoy, ventas/cobros periodo, stock, bolsas, CxC) | PASS (E2E) | — | Safari iPhone físico |
| Ventas alta efectivo/transf/crédito | PASS | — | Todos los combos SS precio excepción admin |
| Ventas edición qty | PASS | — | Edición fecha/cliente exhaustiva en UI |
| Ventas eliminación + sync multi-dispositivo | PASS (A–F) | — | 5 iPhones reales concurrentes |
| Cobros posteriores | PASS (crédito→cobro) | — | Sobre-pago UI todos los edge cases |
| Gastos alta/delete + sync | PASS | — | Todas las categorías/cuentas |
| Inventario producción/compra/merma/ajuste | — | — | **NOT TESTED** E2E dedicado esta corrida (lógica stock vía recalc en ventas PASS) |
| Donaciones | — | — | **NOT TESTED** E2E dedicado |
| Klar operativo / cortes | PASS lectura + código | — | Movimientos post-corte exhaustivos en UI |
| Conciliación Excel SS / 537 exclusiones | PASS lectura snapshot | — | Re-import Excel completo en UI esta corrida |
| Reportes Excel/CSV/JSON vs dashboard | — | — | **NOT TESTED** byte-a-byte |
| Mantenimiento / activos / checklist | — | — | **NOT TESTED** E2E dedicado |
| Persistencia IDB/LS + toast honestos | PASS (código + tests previos) | — | Quota llena en dispositivo real |
| CAS / epoch / fila id=3 / sink id=4 | PASS aislado | — | 5 dispositivos reales |
| GitHub CI Actions | — | — | **N/A** (no hay workflows) |

## 10. Procedimiento de actualización (5 dispositivos)

Ver `PROCEDIMIENTO_ACTUALIZACION_5_DISPOSITIVOS.md`.

## Restricciones respetadas

- Sin merge a `main`
- Sin publish Pages
- Sin writes / deletes en Supabase id=3
- Sin wipe de almacenamiento en teléfonos
- Operación de tu hermana no interrumpida
