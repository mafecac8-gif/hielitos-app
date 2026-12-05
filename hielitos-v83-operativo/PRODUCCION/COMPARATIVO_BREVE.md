# Comparativo breve — ANTES (prod actual) vs DESPUÉS (propuesta r4)

Captura producción: **solo lectura** · Escrituras: **ninguna** · Pendiente tu confirmación.

## Cuentas por cobrar

| Concepto | Producción actual | Propuesta r4 (4-dic + donaciones) |
|---|---:|---:|
| Súper Sánchez | $32,143 (78 fact. / 1,687 bolsas) | **$13,015** (35 fact. / 685 bolsas) |
| Regulares | $3,290 | **$930** |
| Público general | $0 | $0 |
| **Total CxC** | **$35,433** | **$13,945** |

### Regulares en propuesta (OK)
Jimmy $30 · Toby $40 · Tío Javier $60 · T Javier $90 · Jasón $60 · Pepé Vidal $30 · César $500 · Chuleta $120.

### Problemas visibles en producción actual (corrige r4)
- «Parroquia (mamá)» aparece con **$2,100** de deuda → deben ser **donaciones**, no CxC.
- «Cliente Prueba Cobro» **$200** sigue presente.
- Clara / Tía Vicky figuran como deudoras menores (donaciones mal clasificadas / residuales).

## Inventario

| | Prod actual (calculado) | Conteo físico de referencia | Propuesta r4 |
|---|---|---|---|
| Cubo / Cilindro | (ver snapshot; suele ir negativo) | 86 / 317 (total 403) | Stock calculado r4 aún negativo; **ajuste físico 403 requiere tu autorización aparte** |

## Klar / efectivo (referencias históricas, no impuestas ciegas)
- Klar 4 apartados 4-dic: $50,808.05 + $9,471 + $570.41 + $1,100 = **$61,949.46**
- Efectivo físico 31-oct: **$35,638** (no es saldo de diciembre)

## Ops posteriores al 4-dic
En el snapshot leído: **0** registros con `date > 2026-12-04`.  
Aun así hay que proteger **ops locales pendientes** en los 5 dispositivos antes de importar.

## Conclusión
Importar la propuesta r4 **corrige CxC** ($35,433 → $13,945) y limpia deudores/donaciones/prueba.  
**No se ha aplicado.** ¿Confirmas publicar el HTML y, en un segundo paso, importar el JSON?
