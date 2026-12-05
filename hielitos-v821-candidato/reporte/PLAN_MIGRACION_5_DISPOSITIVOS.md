# Procedimiento concreto actualización 5 dispositivos (controlado)
1. Congelar captura 5-10 min en todos los dispositivos.
2. Dispositivo canónico: exportación emergencia + JSON + SHA.
3. Instalar candidato SAFE_TEST en 1 dispositivo piloto (sin prod).
4. Validar A-T piloto y CxC histórica.
5. En cada uno de los 5 dispositivos:
   - Respaldar JSON local + SHA.
   - Abrir nueva versión.
   - Verificar versión y chips Local/Nube/Respaldo.
   - Ejecutar checklist rápido: venta contado, cobro parcial, gasto, export JSON.
6. Reabrir todos y comprobar persistencia local.
7. Sincronización escalonada (1→2→3→4→5), verificando no duplicados.
8. Cierre del día: comparar tablero vs exportaciones (mismos criterios).
9. Si falla: rollback al HTML sellado + restaurar JSON del dispositivo afectado.
