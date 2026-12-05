# HIELITOS AHH!! V8.3 operativo — resumen concreto

**Versión:** `v8.3-operativo-r1`  
**Base visual:** app publicada https://mafecac8-gif.github.io/hielitos-app/hielitos.html  
**Estrategia:** misma apariencia/navegación/colores; solo mejoras funcionales probadas. Rediseño visual **suspendido**.

## 1. Funcionalidades listas (piloto SAFE_TEST)

| Área | Estado |
|---|---|
| IndexedDB + cola durable (anti “almacenamiento lleno”) | LISTO (desde pq3) |
| Ventas: Efectivo/Transfer auto-cobro, Debe=0, Parcial | LISTO |
| Súper Sánchez: $19 + crédito Debe + cobranza transferencia | LISTO |
| Conciliar Excel Súper Sánchez (análisis + aplicar selectivo) | LISTO en código — pendiente validación usuario |
| Compra de hielo vinculada (inventario + gasto) + origen empaque | LISTO + endurecido vs caída a Producción |
| Donaciones sin ingreso/CxC; sin re-descuento de empaques | LISTO |
| Empaques vacíos + reserva teórica vs dinero apartado | LISTO (conteo inicial pendiente confirmación) |
| Edición desplegable | LISTO |
| Confirmación compacta no bloqueante | LISTO |
| Sync multi-dispositivo E2E contra backend aislado | PENDIENTE (bloqueador) |

## 2. Información a actualizar (preparada — NO ejecutada)

Referencias confirmadas por el usuario (corte):

**CxC**
- SS: 35 facturas · 685 bolsas · $13,015.00
- Regulares: $930.00
- Total: $13,945.00

**Klar (4 dic)**
- SS $50,808.05 · Conservadores $9,471.00 · Nov $570.41 · Dic $1,100.00
- Subtotal reportado: $61,949.46  
- Sin inventar movimientos para cuadrar; pendientes se identifican con fecha de corte.

**Efectivo**
- Físico verificado 31 oct: $35,638.00 (no presentarlo como saldo dic)

**Inventario hielo (conteo físico)**
- Cilindro 317 · Cubo 86 · Total 403  
- Ajuste de conciliación identificable — **no aplicado**; considerar movimientos posteriores.

**Empaques**
- Inicial: pendiente de confirmar (no inventar)

Simulación histórica r4 / Excel SS / confirmaciones anteriores: **conservadas, no importadas a prod**.

## 3. Saldos antes / después

| Concepto | Antes (prod actual) | Después (migración) |
|---|---|---|
| App publicada | `v8` localStorage | *(pendiente autorización)* V8.3 operativo |
| CxC ref. | por validar en vivo | objetivo $13,945 (corte) |
| Klar apartados | por validar en vivo | objetivo corte 4-dic |
| Efectivo físico | conteo 31-oct $35,638 | conservar con fecha |
| Stock físico | 317 / 86 | ajuste conciliado solo con GO |

## 4. Pendientes reales (bloqueadores)

1. Validación iPhone del piloto V8.3 (URL privada).
2. Sync E2E 3 dispositivos (usuario / hermana / cuñado) en backend aislado.
3. Autorización final única para publicar en GitHub Pages + migración de datos.
4. Conteo inicial de empaques (cuando el usuario lo confirme).

## 5. Procedimiento para publicar (cuando autorice)

1. Respaldo de los 3+ dispositivos + colas pendientes.  
2. Publicar `hielitos.html` V8.3 en gh-pages (reemplazo de `v8`).  
3. Migración controlada de datos conciliados + movimientos posteriores.  
4. Verificación de saldos y sync.  
5. Reversión = restaurar HTML `v8` + snapshot de datos.

## 6. GO / NO-GO

**NO-GO producción / migración ahora.**  
**GO para validar piloto V8.3** (misma UI publicada + funciones) en celular.

## Confirmaciones de seguridad

- Producción sin cambios  
- Supabase prod sin escrituras  
- r4 no importada · migración no ejecutada · ajustes reales no ejecutados  
- PR de rediseño V8.2.1 no fusionado  
