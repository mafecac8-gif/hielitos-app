# Respuesta concreta — cierre Fase 1

## 1. Qué ocasionó las regresiones
- **Historial “desaparecido”:** el layout R2 hacía `display:none` sobre el card completo del historial (incluido el botón para abrirlo).
- **Excel no seleccionable:** el botón hacía `await ensureExcelJS()` antes de `input.click()`, rompiendo el gesto en Safari iPhone.
- **Sin CxC / sin conciliados en piloto:** el piloto vacía RECOVERY_BACKUP a propósito (aislamiento); R2 no ofrecía cargar la simulación r4.

## 2. Funcionalidades recuperadas
Historial contraíble con búsqueda/filtro; venta→aparece en historial; cobranza efectivo; carga histórico r4 en SAFE_TEST; módulos previos intactos; Excel auto **deshabilitado (Fase 2)**.

## 3. Dónde está el histórico conciliado
`hielitos-v83-piloto/datos/HISTORICO_R4_SIMULACION.json` + artifacts `/opt/cursor/artifacts/05_*` y `00_respaldo_original_protegido_2026-12-04.json`. En UI: **Datos → Cargar histórico r4**.

## 4. Saldos propuestos migración
Ver `SALDOS_PROPUESTA_MIGRACION.md` (CxC $13,945; Klar 4 apartados $61,949.46; efectivo 31-oct $35,638; inventario físico 403).

## 5. Pruebas operativas
Ops Fase1 **12/12 PASS** · SS/aislamiento Fase2-off **5/5** · Smoke **8/8** (Playwright; no iPhone físico).

## 6. Bloqueadores críticos restantes
- Confirmación en **iPhone físico**
- **Sincronización 5 dispositivos** (NOT TESTED)
- Autorización de ajuste de inventario y de migración

## 7. Enlace único candidata
Piloto Cursor `hielitos-operativo` (republicar/confirmar Private). Producción gh-pages no tocada.

## 8. Qué falta para publicar
1) OK iPhone historial+venta+cobro 2) Sync E2E 3) Tu autorización final de migración/publicación.

## 9. Procedimiento migración
`PROCEDIMIENTO_MIGRACION_FASE1.md`

**GO/NO-GO:** NO-GO producción. Fase 1 candidata lista para validación iPhone.
