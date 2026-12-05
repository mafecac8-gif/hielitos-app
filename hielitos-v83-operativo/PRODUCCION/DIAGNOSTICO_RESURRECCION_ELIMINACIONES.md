# Diagnóstico — resurrección de registros eliminados

**Fecha (Atlantic/Canary):** 2026-12-05  
**PR:** #8 · rama `cursor/auditoria-integral-r2-4af0`  
**Prod:** solo lectura; la venta de prueba en id=3 **no** se borró en Supabase.

## Causa raíz (comprobada)

1. **Claves de tombstone inconsistentes**  
   - `v82DeleteSaleImpl` guardaba solo `opId`/`id` en `__deletedRecords.sales`.  
   - `mergeKeepHistory` / `applyDeletedFilter` filtraban con `itemSig` (= `ts`).  
   - Tras sync, el otro dispositivo reintroducía la venta porque el tombstone **no coincidía**.

2. **Gastos / movimientos v82**  
   - `v82DeleteExpenseImpl` / `v82DeleteMoveImpl` **no** llamaban `markDeleted` → eliminación solo local, resurrección garantizada al sincronizar.

3. **False positive “merge perdería N registro(s)”**  
   - Tras un tombstone correcto, el dispositivo que aún tenía la venta veía desaparecer su `ts` en el merge y **abortaba el sync**, dejando la copia local lista para resucitar en el siguiente ciclo.

4. **(Parche auditor)** un helper intermedio escribía tombstones en un objeto huérfano si usaba `window.db` (el `db` real es `let` léxico). Corregido con `liveDb()`.

## Correcciones

- `recordTombKeys` / `isTombstonedRecord`: opId + id + itemSig/ts.  
- `markDeleted`, `applyDeletedFilter`, `mergeKeepHistory` unificados.  
- Deletes v82 de ventas/gastos/movimientos llaman `markDeleted` (y vinculados).  
- `syncNow` ignora ts ausentes si están en tombstones.  
- `importPendingFromLegacy` respeta tombstones multi-clave.  
- Script `v83_audit_tombstone_sync.js` (refuerzo outermost).

## Pruebas (backend aislado + sync real, sin SAFE_TEST bloqueado)

Archivo: `/opt/cursor/artifacts/AUDIT_DELETE_SYNC_E2E.json` — **9/9 PASS**

| Escenario | Resultado |
|-----------|-----------|
| A — A crea, B ve, A borra, B sync | PASS (no resurge) |
| B — delete + venta nueva concurrente | PASS |
| C — B offline, A borra, B reconecta | PASS |
| D — gasto eliminar + sync | PASS |
| E — reload + multi-sync | PASS |
| F — tombstone opId-only + CAS epoch | PASS |
| KPI — delete revierte cobrado/ventas/stock | PASS |

## Qué NO se hizo en producción

- No se eliminó la venta de prueba en Supabase id=3.  
- No merge / no publish / no restore / no wipe de dispositivos.

## Publicación

Solo con autorización expresa. Tras publicar, pedir a ambos dispositivos forzar sync; la venta de prueba ya eliminada en un teléfono debería quedar excluida cuando el tombstone multi-clave llegue a la nube (o re-eliminar una vez con el HTML nuevo).
