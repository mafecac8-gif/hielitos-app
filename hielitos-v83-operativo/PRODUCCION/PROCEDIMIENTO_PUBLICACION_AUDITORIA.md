# Procedimiento seguro de publicación (auditoría integral)

**NO ejecutar hasta autorización expresa del propietario.**

1. Tomar respaldo de solo lectura de Supabase `hielitos_data` **id=3** (JSON completo + meta `__writeEpoch`).
2. Confirmar que el respaldo incluye todos los movimientos registrados durante la auditoría.
3. Diff del PR `cursor/auditoria-integral-r2-4af0` vs `main` — revisar solo HTML/herramientas de auditoría.
4. Merge a `main` **solo con OK explícito**.
5. Publicar GitHub Pages desde el `hielitos.html` del merge (mismo enlace oficial).
6. Smoke en un dispositivo real:
   - Venta efectivo $60 cliente regular → Cobrado hoy / ventas / cobros +60 **sin recargar**.
   - Editar qty → ventas e inventario se mueven; cobros no si no hay pago nuevo.
7. Verificar banner de persistencia: no debe decir éxito de nube sin confirmación.
8. Mantener id=3; no promover datos de SAFE_TEST ni del clon de auditoría.
