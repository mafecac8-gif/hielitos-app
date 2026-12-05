# Reversión que preserva movimientos reales

Si tras publicar la auditoría aparece un problema:

1. **No restaurar** un JSON antiguo sobre id=3 (borraría ventas/cobros/gastos nuevos).
2. Redeploy del `hielitos.html` previo (commit anterior en `main` / Pages).
3. Los datos en Supabase id=3 se conservan; solo cambia el cliente.
4. Si hace falta un hotfix de cálculo, hacerlo en rama nueva sobre el HTML previo + re-auditoría aislada.
5. Documentar el commit de HTML restaurado y el epoch actual de id=3.
