# Procedimiento definitivo — actualización de 5 dispositivos (PR #8)

**Solo ejecutar tras autorización expresa de publicación.**

## Identificación de la revisión

Tras publicar, cada dispositivo debe mostrar / verificar:

| Señal | Valor esperado |
|-------|----------------|
| Banner superior (visible) | `Hielitos · sync protegido (fila 3) · epoch 83 · audit8` |
| `APP_VERSION` (consola / `#appVer`) | `v8.3-operativo-r2-prod+audit8` |
| `window.__V83_CIERRE_AE.AUDIT_REV` | `audit8-20261205` |
| `window.__V83_AUDIT_KPI__.op` | `audit-kpi-integrity-20261205` |
| `window.__V83_AUDIT_TOMB__.op` | `audit-tombstone-sync-20261205` |
| `window.__V83_CIERRE_AE.APP_BUILD_EPOCH` | `83` |
| `window.__V83_CIERRE_AE.ACTIVE_ROW` | `3` |
| Commit publicado | SHA del merge de PR #8 |

## Pasos seguros

1. **Respaldo lectura** de Supabase id=3 (JSON completo + anotar `__writeEpoch`).
2. Confirmar que el respaldo incluye movimientos hechos durante la auditoría.
3. Merge PR #8 → publish GitHub Pages (mismo enlace oficial).
4. En **cada** uno de los 5 dispositivos, en orden:
   1. Cerrar todas las pestañas/PWA de Hielitos.
   2. Abrir el enlace oficial.
   3. Forzar recarga dura (iOS Safari: abrir en pestaña nueva + recargar; idealmente borrar caché del sitio si la versión no aparece).
   4. Verificar señales de la tabla arriba (consola Safari → Develop, o banner visible).
   5. Pulsar sync / esperar sync automático hasta “Nube confirmada”.
5. Smoke en 2 dispositivos:
   - A: venta efectivo $30 → Cobrado hoy / ventas / cobros +30 sin recargar.
   - A: eliminar esa venta → desaparece y **no** reaparece tras 2–3 sync y 2–3 minutos.
   - B: confirma ausencia tras sync.
6. Si la venta histórica `Prueba` ($60, opId `sale_mxalip1j_9htpr5`) sigue visible: eliminarla **una vez** con el HTML nuevo (emite tombstone multi-clave). No borrar otras ventas.
7. Confirmar 537 exclusiones y corte bancario intactos (solo lectura / dashboard).

## Si un dispositivo queda en versión vieja

- No debe poder escribir en id=3 si `__minClientEpoch` lo bloquea (epoch 83).
- Puede caer en sink id=4; el import append-only **respeta tombstones**.
- Actualizar ese dispositivo antes de operar en serio.

## Reversión

Redeploy del HTML previo. **No** restaurar JSON antiguo sobre id=3 (preserva movimientos nuevos). Ver `PROCEDIMIENTO_REVERSION_AUDITORIA.md`.
