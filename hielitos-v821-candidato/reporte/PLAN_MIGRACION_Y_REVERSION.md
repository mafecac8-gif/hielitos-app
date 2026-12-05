# Plan de migración y reversión (preparado — NO ejecutado)

## Principios

- No importar un respaldo antiguo sobre información más reciente.
- No ejecutar sobre producción sin autorización expresa.
- Conservar r4, confirmaciones A–J, baselines pq3 y V8.2 r1.

## Secuencia propuesta (cuando se autorice)

1. Respaldo de los cinco dispositivos (export IndexedDB + cola pendiente).
2. Recuperar operaciones pendientes / reintentos antes del corte.
3. Conciliación Súper Sánchez (Excel oficial reciente).
4. Conciliación Klar y efectivo vs corte autorizado.
5. Inventario físico (hielo) + conteo empaques si existe autorización.
6. Validar colecciones (sales, expenses, movements, packStock, reserve, assets).
7. Migración controlada a entorno aislado primero; luego producción solo con GO.
8. Verificación cruzada dashboard / historial / CSV / Excel.

## Reversión

1. Conservar snapshot pre-migración (hash + ZIP fechado).
2. Si falla integridad: restaurar snapshot, reabrir cola pendiente, no re-aplicar CAS.
3. Documentar op_ids aplicados vs revertidos.
4. No usar saldos de simulaciones como saldos actuales.

## Estado actual

**Migración no ejecutada. Ajustes reales no ejecutados. r4 no importada.**
