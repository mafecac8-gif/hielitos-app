#!/usr/bin/env python3
"""Build HIELITOS AHH!! V8.2.1 from V8.2 candidate + stabilization patches."""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import zipfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path("/workspace")
V82_HTML = ROOT / "hielitos-v82-candidato" / "hielitos_V8_2_IDB_CANDIDATO_r1.html"
V82_ENH = ROOT / "hielitos-v82-candidato" / "tools" / "v82_enhancements.js"
V821_DIR = ROOT / "hielitos-v821-candidato"
PILOT = ROOT / "hielitos-v821-piloto"
ART = Path("/opt/cursor/artifacts")
V821_ART = ART / "V8_2_1_FUNCIONAL"
STAB = V821_DIR / "tools" / "v821_stabilization.js"
VENDOR = ROOT / "hielitos-v82-candidato" / "vendor" / "exceljs.min.js"
VERSION = "v8.2.1-idb-candidato-r1"
PQ3 = "bc3205a4272a72d4ed4c48ebc6bf61f67e97b2f1a58edb7178f8281ebb2f0be9"


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    h.update(p.read_bytes())
    return h.hexdigest()


def scrub_pilot(html: str) -> str:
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
                    end = j + 1 + (1 if j + 1 < len(html) and html[j + 1] == ";" else 0)
                    break
            j += 1
        empty = 'const RECOVERY_BACKUP={"debts":[],"sales":[],"expenses":[],"movements":[],"maintenance":[],"checks":{},"activos":[],"pagosActivos":[],"stock":{"Cubo":0,"Cilindro":0},"settings":{},"__updatedAt":0};'
        html = html[:start] + empty + html[end:]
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
                    end = j + 1 + (1 if j + 1 < len(html) and html[j + 1] == ";" else 0)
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
        html = html.replace("const SAFE_TEST_MODE=true;", "const SAFE_TEST_MODE=true;\n  const CLOUD_DISABLED=true;", 1)
    html = html.replace(
        "body:JSON.stringify({id:'fotos-checklist',name:'fotos-checklist',public:true})",
        "body:JSON.stringify({id:'fotos-checklist-disabled',name:'fotos-checklist-disabled',public:false})",
    )
    return html


def patch_enhancements(enh: str) -> str:
    """Ensure V8.2 mount rebinds choices after DOM rewrite (root cause of V82-001/002)."""
    needle = "document.querySelectorAll('#stock [data-mov]').forEach(function(el){\n      el.addEventListener('click', function(){ setTimeout(updateStockFormUI,0); });\n    });\n    updateStockFormUI();"
    # softer: append rebind call near end of mountV82UI renderV82Panels section
    if "v821RebindChoices" not in enh and "rebind after mount" not in enh:
        enh = enh.replace(
            "renderV82Panels();\n    calcSale();\n  }",
            "renderV82Panels();\n    calcSale();\n    /* V8.2.1: rebind choice handlers after innerHTML rewrite */\n    try{ if(typeof choice==='function'){ ['prod','mov','pay','sale-type','buy-pack','buy-pay','adj-sign','pay-method-parcial'].forEach(choice);} }catch(_rb){}\n    try{ if(typeof v821RebindChoices==='function') v821RebindChoices(); }catch(_rb2){}\n  }",
            1,
        )
    # version bump in V82 object when present
    enh = enh.replace("version:'v8.2-idb-candidato-r1'", f"version:'{VERSION}'")
    return enh


def build_candidate(html: str, enh: str, stab: str) -> str:
    html = html.replace("v8.1-idb-candidato-pq3", VERSION)
    html = html.replace("v8.2-idb-candidato-r1", VERSION)
    html = html.replace(f"APP_VERSION='{VERSION}'", f"APP_VERSION='{VERSION}'")
    if f"APP_VERSION='{VERSION}'" not in html:
        html = re.sub(r"APP_VERSION='[^']*'", f"APP_VERSION='{VERSION}'", html, count=1)
    html = html.replace(
        '<script defer src="https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js"></script>',
        '<script defer src="vendor/exceljs.min.js"></script>'
        '<script defer src="https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js"></script>',
    )
    # remove prior injects if rebuilding from already-patched file — start from pristine V82 r1 html
    idx = html.rfind("</script>")
    html = html[:idx] + "\n" + enh + "\n" + stab + "\n" + html[idx:]
    html = re.sub(r"<title>[^<]*</title>", "<title>HIELITOS AHH!! V8.2.1</title>", html, count=1)
    return html


def write_docs(pilot: Path, meta: dict) -> None:
    (pilot / "LEE_PRIMERO_APERTURA.txt").write_text(
        f"""HIELITOS AHH!! V8.2.1 — PILOTO SAFE_TEST
Versión: {VERSION}

COMPUTADORA
1. Descomprime el ZIP
2. Abre index.html en Chrome/Edge/Firefox
3. Debe verse navegación: Inicio · Stock · Ventas · Gastos · Más

IPHONE
- Abrir HTML local desde Archivos NO garantiza IndexedDB.
- Alternativa segura: alojamiento privado autenticado (Cursor private app).
- Requiere autorización expresa antes de habilitar hosting.

RESTRICCIONES
PRODUCCIÓN SIN CAMBIOS · SUPABASE PROD SIN ESCRITURAS · r4 NO IMPORTADA · MIGRACIÓN NO EJECUTADA

HASHES
{json.dumps(meta.get('hashes', {}), indent=2)}
""",
        encoding="utf-8",
    )
    (pilot / "GUIA_VALIDACION_V821.txt").write_text(
        """GUÍA BREVE V8.2.1
1) Ventas: tocar Transferencia / Debe / Parcial (clientes regulares) — deben activarse
2) Súper Sánchez: precio 19, Debe; Efectivo deshabilitado visualmente
3) Stock: tocar Compra de hielo / Merma / Donación / Ajuste — campos dinámicos
4) Editar un gasto: formulario debajo, Cancelar/Guardar
5) Tras guardar: confirmación compacta (no panel verde oscuro)
6) Más: checklist, activos, clientes, datos
""",
        encoding="utf-8",
    )
    (pilot / "PROCEDIMIENTO_ACCESO_IPHONE.txt").write_text(
        """ACCESO IPHONE V8.2.1
Opción A (recomendada): publicar piloto privado Cursor tras autorización expresa.
Opción B: computadora compartida en red local privada (sin túnel público).
No GitHub Pages. No túneles públicos. Solo datos ficticios SAFE_TEST.
""",
        encoding="utf-8",
    )


def main() -> None:
    assert V82_HTML.exists(), "missing V8.2 candidate"
    parent_sha = sha256(V82_HTML)
    V821_DIR.mkdir(parents=True, exist_ok=True)
    PILOT.mkdir(parents=True, exist_ok=True)
    V821_ART.mkdir(parents=True, exist_ok=True)

    raw = V82_HTML.read_text(encoding="utf-8", errors="replace")
    # If html already contains V8.2 enhancements, strip them by using baseline rebuild path:
    # Prefer reconstructing from pq3 + enh files if V82 html already patched.
    pq3 = Path("/opt/cursor/artifacts/V8_1_FUNCIONAL/hielitos_V8_1_IDB_CANDIDATO_pq3.html")
    assert sha256(pq3) == PQ3
    base = pq3.read_text(encoding="utf-8", errors="replace")
    enh = patch_enhancements(V82_ENH.read_text(encoding="utf-8"))
    # also patch the on-disk enhancements used by v821 copy
    (V821_DIR / "tools").mkdir(exist_ok=True)
    (V821_DIR / "tools" / "v82_enhancements.js").write_text(enh, encoding="utf-8")
    stab = STAB.read_text(encoding="utf-8")
    cand = build_candidate(base, enh, stab)
    cand_path = V821_DIR / "hielitos_V8_2_1_IDB_CANDIDATO_r1.html"
    cand_path.write_text(cand, encoding="utf-8")

    vendor_dst = V821_DIR / "vendor"
    vendor_dst.mkdir(exist_ok=True)
    if VENDOR.exists() and VENDOR.resolve() != (vendor_dst / "exceljs.min.js").resolve():
        shutil.copy2(VENDOR, vendor_dst / "exceljs.min.js")

    pilot_html = scrub_pilot(cand)
    pilot_html = pilot_html.replace(
        "<title>HIELITOS AHH!! V8.2.1</title>",
        "<title>PILOTO V8.2.1 SAFE_TEST · Hielitos AHH</title>",
    )
    (PILOT / "index.html").write_text(pilot_html, encoding="utf-8")
    (PILOT / "cursor-app.json").write_text('{"name":"hielitos-v821-piloto"}\n', encoding="utf-8")
    (PILOT / "vendor").mkdir(exist_ok=True)
    if VENDOR.exists():
        shutil.copy2(VENDOR, PILOT / "vendor" / "exceljs.min.js")
    icon = ROOT / "hielitos-v81-piloto" / "icon.png"
    if icon.exists():
        shutil.copy2(icon, PILOT / "icon.png")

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
        ws.append(["F-DEMO-1001", "2026-11-02", "2026-11-03", "UUID-1", "Súper Sánchez", "Centro", 380, "ENVIADA", "", "", "ficticio"])
        ws.append(["F-DEMO-1002", "2026-11-05", "2026-11-06", "UUID-2", "Súper Sánchez", "Norte", 570, "PAGADA", "", "2026-11-20", "ficticio"])
        wb.save(PILOT / "PLANTILLA_SS_CONCILIACION_FICTICIA.xlsx")
    except Exception:
        pass

    meta = {
        "version": VERSION,
        "parent_v82_sha": parent_sha,
        "parent_pq3_sha": PQ3,
        "built_at": datetime.now(timezone.utc).isoformat(),
        "hashes": {
            "candidate": sha256(cand_path),
            "pilot_index": sha256(PILOT / "index.html"),
            "stabilization_js": sha256(STAB),
        },
        "root_cause_v82_001_002": "V8.2 mountV82UI replaced .seg innerHTML and wiped choice() onclick bindings; bottom nav also overlapped pay controls on mobile.",
        "production_unchanged": True,
        "supabase_prod_writes": False,
        "r4_imported": False,
        "migration_executed": False,
        "inventory_adjustments_executed": False,
    }
    write_docs(PILOT, meta)
    (PILOT / "VERSION.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    (V821_DIR / "V821_BUILD_META.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    (V821_ART / "V821_BUILD_META.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    shutil.copy2(cand_path, V821_ART / cand_path.name)

    z = ART / "DESCARGAR_HIELITOS_V821_PILOTO.zip"
    with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as zf:
        for name in [
            "index.html",
            "icon.png",
            "cursor-app.json",
            "LEE_PRIMERO_APERTURA.txt",
            "GUIA_VALIDACION_V821.txt",
            "PROCEDIMIENTO_ACCESO_IPHONE.txt",
            "VERSION.json",
            "PLANTILLA_SS_CONCILIACION_FICTICIA.xlsx",
            "vendor/exceljs.min.js",
        ]:
            p = PILOT / name
            if p.exists():
                zf.write(p, name)
        zf.write(PILOT / "index.html", "HIELITOS_V8_2_1_SAFE_TEST_PILOTO.html")
    print(json.dumps(meta, indent=2))
    print("pilot_zip", z, z.stat().st_size)


if __name__ == "__main__":
    main()
