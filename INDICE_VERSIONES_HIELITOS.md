# HIELITOS AHH!! — Índice (una sola candidata)

## Versión vigente

| Campo | Valor |
|---|---|
| **Nombre** | **V8.3 OPERATIVO ESTABLE** (Fase 1) |
| **Archivo principal** | `hielitos-v83-operativo/hielitos_V8_3_OPERATIVO_ESTABLE.html` |
| **Piloto** | `hielitos-v83-piloto/index.html` |
| **Rama / PR** | `cursor/v83-operativo-publicado-4af0` · PR #4 |
| **Producción LIVE** | https://mafecac8-gif.github.io/hielitos-app/hielitos.html (**sin cambios**) |

## Qué hay en el piloto

1. Ventas: formulario → Conciliación SS (**Fase 2 deshabilitada**) → Historial **contraíble** (no eliminado).
2. Datos → **Cargar histórico r4 (SAFE_TEST)** para ver CxC conciliados ($13,945).
3. Aislado de producción (SAFE_TEST + sin claves).

## Históricos (no usar para operar)

| Ruta | Nota |
|---|---|
| PR #1–#3 / ramas V8.1–V8.2.1 | Obsoletos funcionalmente |
| `hielitos-v83-piloto/datos/HISTORICO_R4_SIMULACION.json` | Simulación r4 del 4-dic |
| `/opt/cursor/artifacts/` (respaldos Klar, deudores, etc.) | Evidencias de conciliación |

## Fases

- **Fase 1 (esta entrega):** operación diaria + histórico r4 + historial/cobranza.
- **Fase 2:** importador Excel automático (deshabilitado hasta que no introduzca regresiones).
