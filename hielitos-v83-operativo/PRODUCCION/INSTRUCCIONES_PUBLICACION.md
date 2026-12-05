# Instrucciones exactas — publicar HIELITOS AHH!! (V8.3 R2 prod)

**Estado:** preparado · **escrituras en producción: PENDIENTES DE TU CONFIRMACIÓN**

## Archivos listos

| Archivo | Uso |
|---|---|
| `hielitos-v83-operativo/PRODUCCION/hielitos.html` | HTML de producción (también copiado a `/workspace/hielitos.html`) |
| `MIGRACION/JSON_CONCILIADO_DEFINITIVO_PROPUESTO.json` | Base r4+donaciones propuesta |
| `MIGRACION/COMPARATIVO_ANTES_DESPUES.json` | Comparativo breve |
| `MIGRACION/OPS_POSTERIORES_AL_CORTE.json` | Ops con fecha > 4-dic (si las hay) |
| `/opt/cursor/artifacts/V8_3_PRODUCCION/MIGRACION/RESPALDO_PRODUCCION_READONLY.json` | Copia protegida actual (solo lectura) |

Conservas: mismo repo `mafecac8-gif/hielitos-app`, mismo enlace gh-pages, misma base Supabase.

---

## A) Publicar el HTML en GitHub Pages (manual)

1. Confirma el comparativo (sección abajo / JSON).
2. En GitHub → repo → reemplaza el archivo raíz `hielitos.html` por `PRODUCCION/hielitos.html`.
   - Opción UI: Upload file / editar en `main`.
   - Opción git (cuando autorices merge): merge PR #4 o copia el archivo a `main`.
3. Espera 1–2 min y abre:  
   https://mafecac8-gif.github.io/hielitos-app/hielitos.html  
4. Fuerza recarga en iPhone (cerrar pestaña / sin caché). Debes ver versión `v8.3-operativo-r2-prod`.

**No requiere SQL ni nueva base.** El HTML usa tu proyecto Supabase existente con clave **publishable** (no service_role).

---

## B) Migración de datos (después del HTML, con confirmación)

### ¿Hace falta migración SQL en Supabase?
**No indispensable** si la app sigue usando la misma tabla `hielitos_data` y el mismo esquema JSON.  
La importación puede hacerse **desde la aplicación** (Datos → importar respaldo JSON), o con un UPDATE/upsert controlado en Supabase **solo si lo autorizas**.

### Procedimiento recomendado (app)

1. En **cada dispositivo**, antes: Datos → Descargar respaldo JSON (proteger locales).
2. Un dispositivo “maestro” abre la app ya publicada.
3. Datos → importar `JSON_CONCILIADO_DEFINITIVO_PROPUESTO.json` (o el JSON final que autorices tras incorporar ops posteriores).
4. Verificar CxC ≈ $13,945 · donaciones · sin Cliente Prueba Cobro.
5. Sincronizar (`Sincronizar ahora`) **una vez** desde el maestro.
6. En los otros 4 dispositivos: actualizar HTML (recarga), luego sincronizar / importar según el procedimiento de corte (no mezclar clientes viejos escribiendo encima).

### Reversión

1. No borres los respaldos locales ni `RESPALDO_PRODUCCION_READONLY.json`.
2. Datos → restaurar el respaldo previo a la importación, **o**
3. Re-subir el JSON de producción capturado (READONLY) vía importación / upsert autorizado.
4. Republish del `hielitos.html` anterior si el HTML fallara.

---

## C) Orden seguro

1. Tu confirmación del comparativo.  
2. Publicar HTML.  
3. Validar en 1 iPhone (venta + historial + sync lectura).  
4. Tu confirmación de importar JSON.  
5. Importar + sync maestro.  
6. Resto de dispositivos.

---

## Lo que NO se ha hecho aún

- No se escribió en Supabase.
- No se fusionó a `main` / gh-pages automáticamente.
- No se sustituyó la fila de producción.
- Sync multidispositivo E2E post-migración: pendiente de tu GO.
