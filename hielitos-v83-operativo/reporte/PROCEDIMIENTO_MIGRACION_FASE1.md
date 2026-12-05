# Procedimiento de migración (requiere autorización final)

1. Respaldo actualizado de producción (JSON + snapshot Supabase lectura).
2. Exportar/proteger datos locales de los 5 dispositivos.
3. Listar operaciones pendientes de sincronización.
4. Corte controlado de movimientos nuevos.
5. Comparar prod vs simulación r4 + movimientos legítimos posteriores.
6. Tratar «Cliente Prueba Cobro» y registros de prueba (autorizados).
7. Validar CxC / Klar / efectivo / inventario antes.
8. Aplicar paquete histórico idempotente + ops posteriores (no restaurar ciego).
9. Publicar HTML estable en gh-pages.
10. Bloquear clientes con versión antigua.
11. Actualizar dispositivos en secuencia y verificar.
12. Reversión = respaldo versionado + preservar ops posteriores a la migración.

**No autorizado aún.** Solicitar GO cuando: historial OK en iPhone, sync 5 dispositivos validada, respaldos confirmados.
