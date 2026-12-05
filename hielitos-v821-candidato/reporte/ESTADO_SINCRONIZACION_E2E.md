# Estado sincronización end-to-end

| Escenario | Estado |
|---|---|
| IndexedDB local (SAFE_TEST) | PASS |
| Cola durable local | PASS (código heredado V8.1/V8.2; no dual-write) |
| API autenticada + CAS aislada | NOT TESTED |
| Confirmación multi-dispositivo | NOT TESTED |
| 5 clientes concurrentes | NOT TESTED |
| Offline → reopen → sync | NOT TESTED en este ciclo |
| Conflictos / pérdida de respuesta | NOT TESTED |

**Motivo:** el piloto se entrega en modo `SAFE_TEST` / nube deshabilitada. El acceso iPhone vía hosting privado requiere **autorización expresa** del usuario (sin túneles públicos ni credenciales productivas).

**No se considera aprobada la sincronización** solo porque la app funciona localmente.
