#!/usr/bin/env python3
"""Build HIELITOS AHH!! V8.3 operativo: published look + proven functional patches (no visual redesign)."""
from __future__ import annotations

import hashlib
import json
import re
import shutil
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path("/workspace")
BASELINE = Path("/opt/cursor/artifacts/V8_1_FUNCIONAL/hielitos_V8_1_IDB_CANDIDATO_pq3.html")
CAND_DIR = ROOT / "hielitos-v83-operativo"
PILOT_DIR = ROOT / "hielitos-v83-piloto"
ART = Path("/opt/cursor/artifacts") / "V8_3_OPERATIVO"
ENH = CAND_DIR / "tools" / "v82_enhancements.js"
OPS = CAND_DIR / "tools" / "v83_ops_patch.js"
SEC = CAND_DIR / "tools" / "v83_security_isolation.js"
SSX = CAND_DIR / "tools" / "v83_ss_excel.js"
XLOADER = CAND_DIR / "tools" / "v83_exceljs_loader.js"
VLAYOUT = CAND_DIR / "tools" / "v83_ventas_layout.js"
HIST = CAND_DIR / "tools" / "v83_historico_loader.js"
VENDOR = CAND_DIR / "vendor" / "exceljs.min.js"
HIST_SRC = Path("/opt/cursor/artifacts/05_hielitos_ahh_conciliado_SIMULACION_2026-12-04_donaciones.json")

EXPECTED_PQ3 = "bc3205a4272a72d4ed4c48ebc6bf61f67e97b2f1a58edb7178f8281ebb2f0be9"
VERSION = "v8.3-operativo-estable"
PUBLISHED_URL = "https://mafecac8-gif.github.io/hielitos-app/hielitos.html"


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def sha256(p: Path) -> str:
    return sha256_bytes(p.read_bytes())


def force_isolation(html: str, *, scrub_recovery: bool) -> str:
    """Block all prod cloud access. Optionally wipe RECOVERY_BACKUP for public pilot."""
    if scrub_recovery:
        m = re.search(r"const RECOVERY_BACKUP=", html)
        if m:
            start = m.start()
            i = html.find("{", start)
            depth = 0
            j = i
            end = len(html)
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

        m = re.search(r"const ACTIVOS_MASTER\s*=\s*\[", html)
        if m:
            i = html.find("[", m.start())
            depth = 0
            j = i
            end = len(html)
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
        r"const SAFE_TEST_MODE=\(function\(\)\{.*?\}\)\(\);",
        "const SAFE_TEST_MODE=true; /* V8.3 aislado por defecto */",
        html,
        count=1,
    )
    if "SAFE_TEST_MODE=true" not in html:
        html = html.replace("const APP_VERSION=", "const SAFE_TEST_MODE=true;\n  const APP_VERSION=", 1)
    for old in (
        "APP_VERSION='v8.1-idb-candidato-pq3'",
        "APP_VERSION='v8.2-idb-candidato-r1'",
        "APP_VERSION='v8.2.1-idb-candidato-r1'",
        "APP_VERSION='v8.3-operativo-r1'",
        "APP_VERSION='v8.3-operativo-r2'",
    ):
        html = html.replace(old, f"APP_VERSION='{VERSION}'")
    html = re.sub(
        r'<script[^>]+src="https://cdn[^"]*exceljs[^"]*"[^>]*></script>',
        '<script src="vendor/exceljs.min.js"></script>',
        html,
        flags=re.I,
    )
    html = re.sub(
        r"\{apikey:SUPABASE_KEY,Authorization:'Bearer '\+SUPABASE_KEY(?:,'Content-Type':[^}]*)?\}",
        "{'X-V83-Blocked':'1'}",
        html,
    )
    html = html.replace(
        "body:JSON.stringify({id:'fotos-checklist',name:'fotos-checklist',public:true})",
        "body:JSON.stringify({blocked:true})",
    )
    if "sb_publishable_" in html or "hdiugadrnvepalrxjljq" in html:
        raise SystemExit("scrub failed: prod credential residue")
    if re.search(r"Authorization:'Bearer '\+SUPABASE_KEY", html):
        raise SystemExit("scrub failed: Authorization+SUPABASE_KEY still present")
    return html


def scrub_for_pilot(html: str) -> str:
    return force_isolation(html, scrub_recovery=True)


def scrub_for_candidate(html: str) -> str:
    """Candidate also isolated by default — no prod writes without final auth."""
    return force_isolation(html, scrub_recovery=False)


def inject_scripts(html: str, scripts: list[str]) -> str:
    block = "\n".join(f"<script>\n{s}\n</script>" for s in scripts)
    if "</body>" in html:
        return html.replace("</body>", block + "\n</body>", 1)
    return html + "\n" + block


def inline_exceljs_for_pilot(html: str, vendor: Path) -> str:
    """Embed ExcelJS so Safari iPhone never depends on a missing vendor path."""
    js = vendor.read_text(encoding="utf-8", errors="replace")
    # Remove external tag; inject inline immediately before </head>
    html = re.sub(
        r'<script[^>]+src=["\'](?:\./)?vendor/exceljs\.min\.js["\'][^>]*></script>\s*',
        "",
        html,
        flags=re.I,
    )
    marker = f'<script id="v83-exceljs-inline">\n{js}\n</script>\n</head>'
    if "</head>" not in html:
        raise SystemExit("pilot html missing </head>")
    html = html.replace("</head>", marker, 1)
    return html


def build() -> dict:
    ART.mkdir(parents=True, exist_ok=True)
    pq3_sha = sha256(BASELINE)
    if pq3_sha != EXPECTED_PQ3:
        raise SystemExit(f"pq3 baseline hash mismatch: {pq3_sha}")
    if not VENDOR.exists() or VENDOR.stat().st_size < 100_000:
        raise SystemExit(f"vendor ExcelJS missing/too small: {VENDOR}")

    html = BASELINE.read_text(encoding="utf-8", errors="replace")
    html = html.replace("APP_VERSION='v8.1-idb-candidato-pq3'", f"APP_VERSION='{VERSION}'")
    html = re.sub(
        r'<script[^>]+src="https://cdn[^"]*exceljs[^"]*"[^>]*></script>',
        '<script src="vendor/exceljs.min.js"></script>',
        html,
        flags=re.I,
    )
    if "vendor/exceljs.min.js" not in html:
        html = html.replace("</head>", '<script src="vendor/exceljs.min.js"></script>\n</head>', 1)

    scripts = [
        XLOADER.read_text(encoding="utf-8"),
        ENH.read_text(encoding="utf-8"),
        OPS.read_text(encoding="utf-8"),
        SSX.read_text(encoding="utf-8"),
        VLAYOUT.read_text(encoding="utf-8"),
        HIST.read_text(encoding="utf-8"),
        SEC.read_text(encoding="utf-8"),
    ]
    html = inject_scripts(html, scripts)
    # Candidate isolated by default (keeps RECOVERY_BACKUP for migration prep; no prod keys)
    html = scrub_for_candidate(html)

    cand_path = CAND_DIR / "hielitos_V8_3_OPERATIVO_ESTABLE.html"
    cand_path.write_text(html, encoding="utf-8")
    # Pointers históricos (mismo contenido estable; no son candidatos distintos)
    (CAND_DIR / "hielitos_V8_3_OPERATIVO_r2.html").write_text(html, encoding="utf-8")
    (CAND_DIR / "hielitos_V8_3_OPERATIVO_r1.html").write_text(html, encoding="utf-8")

    pilot_html = scrub_for_pilot(html)
    # CRITICAL: inline ExcelJS so hosted pilot never 404s vendor on iPhone
    pilot_html = inline_exceljs_for_pilot(pilot_html, VENDOR)

    PILOT_DIR.mkdir(parents=True, exist_ok=True)
    (PILOT_DIR / "vendor").mkdir(exist_ok=True)
    shutil.copy2(VENDOR, PILOT_DIR / "vendor" / "exceljs.min.js")
    for name in ("icon.png", "manifest.webmanifest"):
        src = ROOT / name
        if src.exists():
            shutil.copy2(src, PILOT_DIR / name)
    if 'rel="manifest"' not in pilot_html and (PILOT_DIR / "manifest.webmanifest").exists():
        pilot_html = pilot_html.replace(
            "</head>",
            '<link rel="manifest" href="manifest.webmanifest">\n<meta name="apple-mobile-web-app-capable" content="yes">\n</head>',
            1,
        )
    # version banner
    banner = (
        f'<div id="v83PilotBanner" style="position:sticky;top:0;z-index:9999;background:#0b3d5c;color:#fff;'
        f'padding:8px 12px;font:600 13px/1.3 system-ui,sans-serif">'
        f'HIELITOS AHH!! · {VERSION} · PILOTO AISLADO (no producción)</div>'
    )
    if 'id="v83PilotBanner"' not in pilot_html:
        pilot_html = pilot_html.replace("<body>", "<body>\n" + banner, 1)
        if banner not in pilot_html:
            pilot_html = pilot_html.replace("<body ", "<body data-v83=1 ", 1)
            pilot_html = re.sub(r"<body([^>]*)>", r"<body\1>\n" + banner, pilot_html, count=1)

    (PILOT_DIR / "index.html").write_text(pilot_html, encoding="utf-8")
    # Histórico r4 para carga SAFE_TEST (no prod)
    datos_dir = PILOT_DIR / "datos"
    datos_dir.mkdir(exist_ok=True)
    if HIST_SRC.exists():
        shutil.copy2(HIST_SRC, datos_dir / "HISTORICO_R4_SIMULACION.json")
    (PILOT_DIR / "cursor-app.json").write_text(json.dumps({"name": "hielitos-operativo"}, indent=2), encoding="utf-8")
    (PILOT_DIR / "LEE_PRIMERO.txt").write_text(
        f"HIELITOS AHH!! {VERSION} — PILOTO SAFE_TEST / FASE 1 OPERATIVA\n"
        "Historial de ventas restaurado (contraído, no eliminado).\n"
        "Conciliación Excel automática = FASE 2 deshabilitada.\n"
        "Datos → Cargar histórico r4 (SAFE_TEST) para ver CxC conciliados.\n"
        "Sin producción / sin Supabase productivo.\n",
        encoding="utf-8",
    )
    (PILOT_DIR / "VERSION.json").write_text(
        json.dumps(
            {
                "version": VERSION,
                "phase1": True,
                "phase2_excel_auto": False,
                "historico_r4": "datos/HISTORICO_R4_SIMULACION.json",
                "isolation": "SAFE_TEST forced + CLOUD_DISABLED",
                "built_at": datetime.now(timezone.utc).isoformat(),
            },
            indent=2,
        ),
        encoding="utf-8",
    )

    meta = {
        "version": VERSION,
        "strategy": "Phase1 ops: restore sales history; Excel auto deferred; r4 load in SAFE_TEST",
        "published_url": PUBLISHED_URL,
        "main_file": "hielitos-v83-operativo/hielitos_V8_3_OPERATIVO_ESTABLE.html",
        "pilot_entry": "hielitos-v83-piloto/index.html",
        "pq3_sha": pq3_sha,
        "candidate_sha": sha256(cand_path),
        "pilot_index_sha": sha256(PILOT_DIR / "index.html"),
        "exceljs_vendor_sha": sha256(VENDOR),
        "exceljs_inline": True,
        "phase2_excel_disabled": True,
        "historico_r4_bundled": (datos_dir / "HISTORICO_R4_SIMULACION.json").exists(),
        "enhancements_sha": sha256(ENH),
        "ops_patch_sha": sha256(OPS),
        "security_sha": sha256(SEC),
        "ss_excel_sha": sha256(SSX),
        "exceljs_loader_sha": sha256(XLOADER),
        "ventas_layout_sha": sha256(VLAYOUT),
        "historico_loader_sha": sha256(HIST),
        "built_at": datetime.now(timezone.utc).isoformat(),
        "production_unchanged": True,
        "supabase_prod_writes": False,
        "migration_executed": False,
        "r4_imported": False,
        "visual_redesign": "SUSPENDED",
        "cloud_isolation": True,
        "regression_fix": "hist_hidden_by_display_none + excel_await_broke_ios_picker",
    }
    (CAND_DIR / "V83_BUILD_META.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    (ART / "V83_BUILD_META.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    shutil.copy2(cand_path, ART / cand_path.name)
    print(json.dumps(meta, indent=2))
    return meta


if __name__ == "__main__":
    build()
