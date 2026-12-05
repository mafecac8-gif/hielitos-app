# Auditoría solo lectura — Cobros SS noviembre 2026

**Fecha:** 2026-12-05 (Atlantic/Canary)  
**Alcance:** lectura Supabase id=3 + conciliación Klar noviembre histórica  
**Sin escritura / sin publicación**

## Hallazgo principal

```
$67,260 (KPI app) = $30,248 (depósitos bancarios reales) + $37,012 (líneas duplicadas)
```

Los depósitos Klar SS de noviembre (`ss_deposit_sum`) = **$30,248** (16 depósitos CORPORACION SANCHEZ).  
Las líneas `payments[]` con nota **"conciliación Excel SS"** suman exactamente **$30,248** y cuadran día a día con el banco.

Los **$37,012** restantes son líneas `payments[]` con:
- `method`: **Apartado Klar Sánchez**
- `note`: vacía
- y que **duplican** un cobro ya registrado con nota Excel (mismo mes u otro mes).

## Desglose de los $37,012

| Tipo | Importe | Qué es |
|------|---------|--------|
| Par duplicado mismo mes (27 ventas) | $11,704 | Misma factura tiene 2 pagos en nov: Apartado Klar (vacío) + Transferencia Excel |
| Solo Apartado Klar en nov, pero ya cobrada antes | $25,308 | 69 ventas: cobro Excel en sep/oct **y** otra línea Apartado Klar fechada en nov |
| **Total inflado** | **$37,012** | No son depósitos nuevos de noviembre |

Ejemplo folio **815** (total $836, paid $836 correcto para CxC):
1. `2026-11-14` · Apartado Klar Sánchez · $836 · note ""
2. `2026-11-13` · Transferencia · $836 · note "conciliación Excel SS"  
`sum(payments)=1672` pero `paid=min(sum,total)=836` → **CxC no se infla**; el KPI de cobros sí.

## CxC / inventario / TORREY (sin cambio)

- Stock: Cubo **86** / Cilindro **317**
- CxC SS **$13,015** (paid sigue topeado al total)
- Folios 890/891 en Debe
- TORREY $2,500 presente
- 528 ventas SS tienen `sum(payments) > total` (síntoma del doble renglón; paid corregido por reconcile)

## Utilidad neta

Usa **ventas del mes** ($41,137) − gastos del periodo, no los cobros inflados.  
Nov: utilidad ≈ $32,131.41 (ventas 41137 − gEf 4210 − gTr 1710.59 − gKlar 3085).

## Klar / corte bancario

Saldos mostrados = corte fijo 2026-12-04 ($50,808.05 / $9,471 / $570.41 / $1,100 / total $61,949.46).  
Independientes del KPI de cobros. `postCutPending` = null (sin proyección 890/891).  
`klarInitial` conservado solo auditoría.

## Otros meses (mismo patrón)

Líneas vacías / Apartado Klar coexisten con notas Excel en may–oct (ratios empty/excel 0.39–1.22).  
Diciembre: excel $1,881 · empty $0 (sin este inflado en el mes actual).

## Conclusión

No faltan ni sobran depósitos bancarios de noviembre: el banco y las notas Excel coinciden en **$30,248**.  
El KPI «Transf. Súper Sánchez» **sobrecuenta** porque suma asignaciones internas «Apartado Klar Sánchez» además del cobro Excel ya conciliado.

## Qué NO se hizo

- No se borró ni editó ningún `payments[]`
- No se publicó corrección
- Esperando autorización para cualquier limpieza de líneas duplicadas o ajuste de KPI
