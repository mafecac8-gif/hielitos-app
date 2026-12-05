#!/usr/bin/env python3
"""Build HIELITOS AHH!! V8.2 candidate and SAFE_TEST pilot from frozen V8.1 pq3."""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import zipfile
from pathlib import Path

ROOT = Path("/workspace")
BASELINE = Path("/opt/cursor/artifacts/V8_1_FUNCIONAL/hielitos_V8_1_IDB_CANDIDATO_pq3.html")
CAND_DIR = ROOT / "hielitos-v82-candidato"
PILOT_DIR = ROOT / "hielitos-v82-piloto"
ART = Path("/opt/cursor/artifacts")
V82_ART = ART / "V8_2_FUNCIONAL"
ENH = CAND_DIR / "tools" / "v82_enhancements.js"
VENDOR_XLSX = CAND_DIR / "vendor" / "exceljs.min.js"

EXPECTED_PQ3 = "bc3205a4272a72d4ed4c48ebc6bf61f67e97b2f1a58edb7178f8281ebb2f0be9"
VERSION = "v8.2-idb-candidato-r1"


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    h.update(p.read_bytes())
    return h.hexdigest()


def scrub_for_pilot(html: str) -> str:
    """SAFE_TEST private pilot: no prod credentials / dumps / public storage."""
    # RECOVERY_BACKUP -> empty
    m = re.search(r"const RECOVERY_BACKUP=", html)
    if m:
        start = m.start()
        i = html.find("{", start)
        depth = 0
        j = i
        while j < len(html):
            if html[j] == "{":
                depth += 1
            elif html[j] == "}":
                depth -= 1
                if depth == 0:
                    end = j + 1
                    if end < len(html) and html[end] == ";":
                        end += 1
                    break
            j += 1
        empty = 'const RECOVERY_BACKUP={"debts":[],"sales":[],"expenses":[],"movements":[],"maintenance":[],"checks":{},"activos":[],"pagosActivos":[],"stock":{"Cubo":0,"Cilindro":0},"settings":{},"__updatedAt":0};'
        html = html[:start] + empty + html[end:]

    # ACTIVOS_MASTER empty
    m = re.search(r"const ACTIVOS_MASTER\s*=\s*\[", html)
    if m:
        i = html.find("[", m.start())
        depth = 0
        j = i
        while j < len(html):
            if html[j] == "[":
                depth += 1
            elif html[j] == "]":
                depth -= 1
                if depth == 0:
                    end = j + 1
                    if end < len(html) and html[end] == ";":
                        end += 1
                    break
            j += 1
        html = html[: m.start()] + "const ACTIVOS_MASTER=[];" + html[end:]

    html = re.sub(r"const SUPABASE_URL='[^']*';", "const SUPABASE_URL='';", html, count=1)
    html = re.sub(r"const SUPABASE_KEY='[^']*';", "const SUPABASE_KEY='';", html, count=1)
    html = re.sub(r"const SUPABASE_TABLE='[^']*';", "const SUPABASE_TABLE='';", html, count=1)
    html = re.sub(
        r"const SUPABASE_API=SUPABASE_URL\.replace\(/\\\/\$/,''\)\+'/rest/v1/'\+SUPABASE_TABLE;",
        "const SUPABASE_API='';\n  const CLOUD_DISABLED=true;",
        html,
        count=1,
    )
    html = re.sub(
        r"const SAFE_TEST_MODE=\(function\(\)\{try\{return[^;]+;\}catch\(_\)\{return false;\}\}\)\(\);",
        "const SAFE_TEST_MODE=true;",
        html,
        count=1,
    )
    if "CLOUD_DISABLED" not in html:
        html = html.replace(
            "const SAFE_TEST_MODE=true;",
            "const SAFE_TEST_MODE=true;\n  const CLOUD_DISABLED=true;",
            1,
        )
    # neutralize storage bucket create
    html = html.replace(
        "body:JSON.stringify({id:'fotos-checklist',name:'fotos-checklist',public:true})",
        "body:JSON.stringify({id:'fotos-checklist-disabled',name:'fotos-checklist-disabled',public:false})",
    )
    return html


def patch_candidate(html: str) -> str:
    html = html.replace("v8.1-idb-candidato-pq3", VERSION)
    html = html.replace("APP_VERSION='v8.1-idb-candidato-pq3'", f"APP_VERSION='{VERSION}'")
    # local exceljs first, CDN fallback
    html = html.replace(
        '<script defer src="https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js"></script>',
        '<script defer src="vendor/exceljs.min.js"></script>'
        '<script defer src="https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js"></script>',
    )
    # mobile-first CSS
    css = """
<style id="v82-css">
:root{--v82-azul:#0b6e4f;--v82-ink:#12231c;--v82-bg:#f4faf7;}
body{background:linear-gradient(180deg,#e7f6ef 0%,#f7faf8 40%,#eef3f0 100%);color:var(--v82-ink);}
.nav button{min-height:56px;font-size:11px}
.btn,.choice{min-height:48px;font-size:15px}
.field input,.field textarea,.field select{font-size:16px;padding:12px;border-radius:12px}
.seg{gap:8px}
.seg .choice{flex:1;text-align:center;padding:12px 8px;border-radius:12px}
.seg.four{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.card h2{font-size:18px}
.item{align-items:flex-start}
.actions .mini{min-height:40px;padding:8px 12px}
#v82Banner{position:sticky;top:0;z-index:50}
@media(max-width:520px){
  .row{display:grid!important;grid-template-columns:1fr!important}
  .nav{overflow-x:auto}
}
</style>
"""
    if "v82-css" not in html:
        html = html.replace("</head>", css + "</head>")

    # inject enhancements before last closing script of main app
    enh = ENH.read_text(encoding="utf-8")
    # find the main large script close — inject before final </script> that follows seedSafeTest / boot
    idx = html.rfind("</script>")
    if idx < 0:
        raise SystemExit("no script end")
    html = html[:idx] + "\n" + enh + "\n" + html[idx:]

    # title
    html = re.sub(r"<title>[^<]*</title>", "<title>HIELITOS AHH!! V8.2 · candidato</title>", html, count=1)
    return html


def write_docs(pilot: Path, meta: dict) -> None:
    (pilot / "LEE_PRIMERO_APERTURA.txt").write_text(
        f"""HIELITOS AHH!! V8.2 — PILOTO SAFE_TEST
Versión: {VERSION}
Generado: {meta.get('built_at')}

APERTURA EN COMPUTADORA
1. Descomprime DESCARGAR_HIELITOS_V82_PILOTO.zip
2. Abre index.html en Chrome/Edge/Firefox (doble clic o arrastrar al navegador).
3. Debe verse el banner verde V8.2 SAFE_TEST con datos ficticios.
4. Trabaja offline; no escribe a Supabase de producción.

APERTURA EN IPHONE (Safari)
- Abrir un .html desde Archivos en iOS NO garantiza IndexedDB ni persistencia correcta.
- Alternativa segura: alojamiento privado autenticado (Cursor private app) con este mismo paquete.
- No usar túneles públicos ni GitHub Pages.
- Pedir autorización expresa antes de cualquier publicación privada.

RESTRICCIONES
- PRODUCCIÓN SIN CAMBIOS
- SUPABASE PRODUCCIÓN SIN ESCRITURAS
- NO importar r4
- NO ajustes reales de inventario / migración

HASHES
{json.dumps(meta.get('hashes', {}), indent=2)}
""",
        encoding="utf-8",
    )
    (pilot / "GUIA_PRUEBAS_USUARIO_V82.txt").write_text(
        """GUÍA DE PRUEBAS USUARIO — V8.2

A. Ventas
1) Efectivo sin capturar monto → Pagado, cobrado=total, debe=0
2) Transferencia sin capturar monto → igual
3) Debe → cobrado=0, pendiente=total
4) Parcial → captura monto + método, sin sobrepago
5) Cliente Súper Sánchez → precio 19, inicia Debe
6) Cobro Sánchez → Transferencia, no nueva venta ni nuevo descuento stock

B. Inventario
1) Producción → +hielo, −empaques (si hay conteo)
2) Compra hielo proveedor empaque → +hielo, gasto vinculado, empaques propios 0
3) Compra hielo empaque propio → +hielo, −empaques, costo empaque no es 2º pago
4) Donación → −stock, ingreso 0, CxC 0, reserva 0
5) Merma / ajuste con signo en formulario (sin prompt nativo)

C. Empaques y reserva
1) Sin conteo inicial muestra Pendiente
2) Compra empaques vacíos no sube hielo
3) Reserva teórica solo tras cobro elegible; transferida aparte

D. Conciliación Excel SS
1) Cargar plantilla ficticia
2) Revisar clasificación; autorizar cambios
3) Re-cargar mismo archivo → 0 cambios nuevos

E. Persistencia local
1) Registrar venta offline
2) Cerrar pestaña y reabrir (piloto SAFE_TEST)
3) Verificar que el registro sigue
""",
        encoding="utf-8",
    )
    (pilot / "PROCEDIMIENTO_RESPALDO_RECUPERACION.txt").write_text(
        """RESPALDO Y RECUPERACIÓN (piloto V8.2)
1. Datos → Descargar respaldo JSON / Exportación emergencia
2. Antes de conciliar Excel SS se intenta respaldo versionado automático
3. Importar respaldo JSON desde Datos
4. No restaurar bases antiguas eliminando movimientos posteriores sin revisión
5. Estado de chips: Local Guardado ≠ Nube Confirmada
""",
        encoding="utf-8",
    )
    (pilot / "RESTRICCIONES_Y_CONECTIVIDAD.txt").write_text(
        """Estado real del piloto:
- SAFE_TEST_MODE=true
- CLOUD_DISABLED / SUPABASE vacío
- Sincronización multi-dispositivo: NO VALIDADA end-to-end en este piloto
- CAS/RPC aislado existe en harness V8.1; E2E 5 dispositivos: pendiente entorno autorizado
- Datos: ficticios de demostración
""",
        encoding="utf-8",
    )
    # fictional SS excel via ExcelJS-less CSV + xlsx built with openpyxl if available else CSV only
    try:
        from openpyxl import Workbook

        wb = Workbook()
        ws = wb.active
        ws.title = "SS"
        ws.append(
            [
                "Número de factura",
                "Fecha de nota",
                "Fecha de factura",
                "Folio fiscal",
                "Cliente",
                "Tienda",
                "Importe",
                "Estatus administrativo",
                "Facturas relacionadas",
                "Fecha de pago",
                "Observaciones",
            ]
        )
        ws.append(
            [
                "F-DEMO-1001",
                "2026-11-02",
                "2026-11-03",
                "UUID-DEMO-1",
                "Súper Sánchez",
                "Centro",
                380,
                "ENVIADA",
                "",
                "",
                "piloto ficticio",
            ]
        )
        ws.append(
            [
                "F-DEMO-1002",
                "2026-11-05",
                "2026-11-06",
                "UUID-DEMO-2",
                "Súper Sánchez",
                "Norte",
                570,
                "PAGADA",
                "",
                "2026-11-20",
                "piloto ficticio",
            ]
        )
        wb.save(pilot / "PLANTILLA_SS_CONCILIACION_FICTICIA.xlsx")
    except Exception:
        (pilot / "PLANTILLA_SS_CONCILIACION_FICTICIA.csv").write_text(
            "Número de factura,Fecha de nota,Fecha de factura,Folio fiscal,Cliente,Tienda,Importe,Estatus administrativo,Facturas relacionadas,Fecha de pago,Observaciones\n"
            "F-DEMO-1001,2026-11-02,2026-11-03,UUID-DEMO-1,Súper Sánchez,Centro,380,ENVIADA,,,\n"
            "F-DEMO-1002,2026-11-05,2026-11-06,UUID-DEMO-2,Súper Sánchez,Norte,570,PAGADA,,2026-11-20,piloto\n",
            encoding="utf-8",
        )


def zip_dir(src: Path, dest: Path, files: list[str] | None = None) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(dest, "w", zipfile.ZIP_DEFLATED) as z:
        if files:
            for name in files:
                p = src / name
                if p.exists():
                    z.write(p, name)
        else:
            for p in src.rglob("*"):
                if p.is_file():
                    z.write(p, p.relative_to(src).as_posix())


def main() -> None:
    assert BASELINE.exists(), "missing pq3 baseline"
    base_hash = sha256(BASELINE)
    assert base_hash == EXPECTED_PQ3, f"baseline hash mismatch {base_hash}"

    CAND_DIR.mkdir(parents=True, exist_ok=True)
    PILOT_DIR.mkdir(parents=True, exist_ok=True)
    V82_ART.mkdir(parents=True, exist_ok=True)

    raw = BASELINE.read_text(encoding="utf-8", errors="replace")
    cand_html = patch_candidate(raw)
    cand_path = CAND_DIR / "hielitos_V8_2_IDB_CANDIDATO_r1.html"
    cand_path.write_text(cand_html, encoding="utf-8")

    # copy vendor next to candidate for relative path when opened from folder
    vendor_dst = CAND_DIR / "vendor"
    vendor_dst.mkdir(exist_ok=True)
    if VENDOR_XLSX.exists() and VENDOR_XLSX.resolve() != (vendor_dst / "exceljs.min.js").resolve():
        shutil.copy2(VENDOR_XLSX, vendor_dst / "exceljs.min.js")

    pilot_html = scrub_for_pilot(cand_html)
    pilot_html = pilot_html.replace(
        "<title>HIELITOS AHH!! V8.2 · candidato</title>",
        "<title>PILOTO V8.2 SAFE_TEST · Hielitos AHH</title>",
    )
    (PILOT_DIR / "index.html").write_text(pilot_html, encoding="utf-8")
    (PILOT_DIR / "cursor-app.json").write_text('{"name":"hielitos-v82-piloto"}\n', encoding="utf-8")
    if VENDOR_XLSX.exists():
        (PILOT_DIR / "vendor").mkdir(exist_ok=True)
        shutil.copy2(VENDOR_XLSX, PILOT_DIR / "vendor" / "exceljs.min.js")
    # favicon from logo if present in html — skip heavy; copy v81 icon if exists
    icon_src = ROOT / "hielitos-v81-piloto" / "icon.png"
    if icon_src.exists():
        shutil.copy2(icon_src, PILOT_DIR / "icon.png")

    meta = {
        "version": VERSION,
        "parent_baseline": "pq3",
        "parent_sha256": base_hash,
        "built_at": __import__("datetime").datetime.utcnow().isoformat() + "Z",
        "hashes": {
            "candidate": sha256(cand_path),
            "pilot_index": sha256(PILOT_DIR / "index.html"),
            "enhancements_js": sha256(ENH),
        },
        "production_unchanged": True,
        "supabase_prod_writes": False,
        "r4_imported": False,
        "inventory_adjustments_executed": False,
        "migration_executed": False,
    }
    write_docs(PILOT_DIR, meta)
    (CAND_DIR / "V82_BUILD_META.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    (PILOT_DIR / "VERSION.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    (V82_ART / "V82_BUILD_META.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    shutil.copy2(cand_path, V82_ART / cand_path.name)

    # ZIPs
    pilot_zip = ART / "DESCARGAR_HIELITOS_V82_PILOTO.zip"
    zip_dir(
        PILOT_DIR,
        pilot_zip,
        [
            "index.html",
            "icon.png",
            "cursor-app.json",
            "LEE_PRIMERO_APERTURA.txt",
            "GUIA_PRUEBAS_USUARIO_V82.txt",
            "PROCEDIMIENTO_RESPALDO_RECUPERACION.txt",
            "RESTRICCIONES_Y_CONECTIVIDAD.txt",
            "VERSION.json",
            "PLANTILLA_SS_CONCILIACION_FICTICIA.xlsx",
            "PLANTILLA_SS_CONCILIACION_FICTICIA.csv",
            "vendor/exceljs.min.js",
        ],
    )
    # also put html alias inside zip
    with zipfile.ZipFile(pilot_zip, "a", zipfile.ZIP_DEFLATED) as z:
        z.write(PILOT_DIR / "index.html", "HIELITOS_V8_2_SAFE_TEST_PILOTO.html")

    print(json.dumps(meta, indent=2))
    print("pilot_zip", pilot_zip, pilot_zip.stat().st_size)
    print("candidate", cand_path, cand_path.stat().st_size)


if __name__ == "__main__":
    main()
