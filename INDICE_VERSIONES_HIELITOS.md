# HIELITOS AHH!! — Índice de versiones (organización)

**Fecha de corte:** 2026-12-05 · Atlantic/Canary

## Versión vigente (única candidata oficial)

| Campo | Valor |
|---|---|
| **Nombre** | **V8.3 OPERATIVO R2** |
| **Archivo principal** | `hielitos-v83-operativo/hielitos_V8_3_OPERATIVO_r2.html` |
| **Piloto iPhone** | `hielitos-v83-piloto/index.html` (ExcelJS inline) |
| **Rama** | `cursor/v83-operativo-publicado-4af0` |
| **PR activo** | #4 |
| **Producción publicada (NO tocar aún)** | https://mafecac8-gif.github.io/hielitos-app/hielitos.html |

> Un solo enlace de piloto se publica vía Cursor Publish (privado). No usar gh-pages para el candidato.

## Qué es cada carpeta

| Ruta | Rol |
|---|---|
| `hielitos-v83-piloto/` | **Producción del piloto** — único entregable para probar en iPhone |
| `hielitos-v83-operativo/` | Fuente + build del candidato V8.3 |
| `hielitos-v83-operativo/tools/` | Parches, build, pruebas |
| `hielitos-v83-operativo/vendor/` | ExcelJS local |
| `hielitos-v83-operativo/reporte/` | Reportes técnicos |
| `hielitos-v82-candidato/` | **Respaldo histórico** V8.2 (no usar) |
| `hielitos-v821-candidato/` | **Respaldo histórico** V8.2.1 rediseño (suspendido) |
| `conciliation_work/` | Evidencias de conciliación r4 y trabajos previos |
| `hielitos.html` (raíz) | Copia de la app publicada / legado |

## Pull Requests

| PR | Rama | Estatus organizacional |
|---|---|---|
| **#4** | `cursor/v83-operativo-publicado-4af0` | **VIGENTE** — candidato oficial |
| #3 | `cursor/v821-estabilizacion-4af0` | **Obsoleto funcionalmente** (rediseño suspendido; conservar como historial) |
| #2 | `cursor/v82-candidato-4af0` | **Obsoleto funcionalmente** (superseded by V8.3) |
| #1 | `cursor/v81-pg-cas-isolated-4af0` | **Obsoleto funcionalmente** (base técnica absorbida en V8.3) |

No cerrar/fusionar PR sin autorización explícita de publicación.

## Archivos de prueba / evidencias

| Archivo | Uso |
|---|---|
| `hielitos-v83-piloto/PLANTILLA_SS_CONTROL_FOLIO_FICTICIA.xlsx` | Excel ficticio para probar Conciliación SS desde el celular |
| `/opt/cursor/artifacts/V8_3_OPERATIVO/` | Artefactos de build y resultados de prueba |

## Regla operativa

1. Probar solo el piloto V8.3 R2.
2. No abrir HTML sueltos de V8 / V8.1 / V8.2 / V8.2.1 salvo consulta histórica.
3. Producción gh-pages permanece intacta hasta autorización GO de migración.
