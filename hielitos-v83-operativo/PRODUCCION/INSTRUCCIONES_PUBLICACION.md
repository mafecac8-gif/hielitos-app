# Publicación y migración coordinada (V8.3 R2 prod)

**Escrituras: aún NO ejecutadas — falta tu confirmación final única.**

## Cuándo suspender capturas

**Suspendan altas/ediciones/cobros en los 5 dispositivos desde el momento en que confirmes el GO final**, hasta que el dispositivo maestro termine importación + sync y los otros 4 hayan recargado el HTML nuevo y sincronizado una vez.

Antes de suspender: en cada dispositivo, si pueden, Datos → Descargar respaldo JSON (protección local).

## Orden tras tu GO

1. Publicar `hielitos.html` en `main` (mismo enlace gh-pages).
2. Esperar deploy Pages (~1–2 min) + recarga forzada en iPhone maestro.
3. Importar JSON de migración (desde entorno seguro / app Datos — **el JSON completo no va a gh-pages**).
4. Sync una vez desde el maestro.
5. Actualizar los otros 4 dispositivos (recarga HTML) → sync.
6. Verificar CxC ≈ $13,945 y ausencia de Cliente Prueba.

## Reversión

- Restaurar `RESPALDO_PRODUCCION_LATEST.json` (artifacts privados del agente) vía importación autorizada.
- O republicar el `hielitos.html` anterior desde git history.

## Seguridad

- HTML de producción **sin** ledgers embebidos (RECOVERY vacío).
- JSON financiero **fuera** del repo público / gh-pages (solo artifacts privados).
- Clave: `sb_publishable_` únicamente.
