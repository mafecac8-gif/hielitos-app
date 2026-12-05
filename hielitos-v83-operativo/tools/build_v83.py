#!/usr/bin/env python3
"""Build HIELITOS AHH!! V8.3 operativo: published look + proven functional patches (no visual redesign)."""
from __future__ import annotations

import hashlib
import json
import re
import shutil
import zipfile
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
VENDOR = CAND_DIR / "vendor" / "exceljs.min.js"

EXPECTED_PQ3 = "bc3205a4272a72d4ed4c48ebc6bf61f67e97b2f1a58edb7178f8281ebb2f0be9"
VERSION = "v8.3-operativo-r1"
PUBLISHED_URL = "https://mafecac8-gif.github.io/hielitos-app/hielitos.html"


def sha256_bytes(b: bytes) -> str:
    return hashlib.sha256(b).hexdigest()


def sha256(p: Path) -> str:
    return sha256_bytes(p.read_bytes())


def scrub_for_pilot(html: str) -> str:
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
    # Force SAFE_TEST always-on for pilot (ignore URL flag)
    html = re.sub(
        r"const SAFE_TEST_MODE=\(function\(\)\{.*?\}\)\(\);",
        "const SAFE_TEST_MODE=true; /* V8.3 piloto */",
        html,
        count=1,
    )
    if "SAFE_TEST_MODE=true" not in html:
        html = html.replace("const APP_VERSION=", "const SAFE_TEST_MODE=true;\n  const APP_VERSION=", 1)
    html = html.replace("APP_VERSION='v8.1-idb-candidato-pq3'", f"APP_VERSION='{VERSION}'")
    html = html.replace("APP_VERSION='v8.2-idb-candidato-r1'", f"APP_VERSION='{VERSION}'")
    html = html.replace("APP_VERSION='v8.2.1-idb-candidato-r1'", f"APP_VERSION='{VERSION}'")
    # Strip CDN ExcelJS — pilot uses local vendor only
    html = re.sub(
        r'<script[^>]+src="https://cdn[^"]*exceljs[^"]*"[^>]*></script>',
        '<script src="vendor/exceljs.min.js"></script>',
        html,
        flags=re.I,
    )
    # Neuter dormant browser→Supabase credential paths in shipped pilot
    html = re.sub(
        r"\{apikey:SUPABASE_KEY,Authorization:'Bearer '\+SUPABASE_KEY(?:,'Content-Type':[^}]*)?\}",
        "{'X-V83-Blocked':'1'}",
        html,
    )
    html = html.replace(
        "body:JSON.stringify({id:'fotos-checklist',name:'fotos-checklist',public:true})",
        "body:JSON.stringify({blocked:true})",
    )
    # strip any remaining publishable keys / project refs
    if "sb_publishable_" in html or "hdiugadrnvepalrxjljq" in html:
        raise SystemExit("scrub failed: prod credential residue")
    if re.search(r"Authorization:'Bearer '\+SUPABASE_KEY", html):
        raise SystemExit("scrub failed: Authorization+SUPABASE_KEY still present")
    return html


def inject_scripts(html: str, scripts: list[str]) -> str:
    block = "\n".join(f"<script>\n{s}\n</script>" for s in scripts)
    # prefer inject before </body>
    if "</body>" in html:
        return html.replace("</body>", block + "\n</body>", 1)
    return html + "\n" + block


def build() -> dict:
    ART.mkdir(parents=True, exist_ok=True)
    pq3_sha = sha256(BASELINE)
    if pq3_sha != EXPECTED_PQ3:
        raise SystemExit(f"pq3 baseline hash mismatch: {pq3_sha}")

    html = BASELINE.read_text(encoding="utf-8", errors="replace")
    # keep published UI tokens already in pq3; bump version marker
    html = html.replace("APP_VERSION='v8.1-idb-candidato-pq3'", f"APP_VERSION='{VERSION}'")
    # Prefer local ExcelJS over any CDN already in baseline
    html = re.sub(
        r'<script[^>]+src="https://cdn[^"]*exceljs[^"]*"[^>]*></script>',
        '<script src="vendor/exceljs.min.js"></script>',
        html,
        flags=re.I,
    )
    if "vendor/exceljs.min.js" not in html:
        html = html.replace("</head>", '<script src="vendor/exceljs.min.js"></script>\n</head>', 1)

    enh = ENH.read_text(encoding="utf-8")
    ops = OPS.read_text(encoding="utf-8")
    sec = SEC.read_text(encoding="utf-8")
    ssx = SSX.read_text(encoding="utf-8")
    # Order: enhancements → ops → SS excel → security last (overrides cloud)
    html = inject_scripts(html, [enh, ops, ssx, sec])

    cand_path = CAND_DIR / "hielitos_V8_3_OPERATIVO_r1.html"
    cand_path.write_text(html, encoding="utf-8")

    pilot_html = scrub_for_pilot(html)
    # pilot uses relative vendor
    PILOT_DIR.mkdir(parents=True, exist_ok=True)
    (PILOT_DIR / "vendor").mkdir(exist_ok=True)
    shutil.copy2(VENDOR, PILOT_DIR / "vendor" / "exceljs.min.js")
    # copy published icon/manifest if available from main
    for name in ("icon.png", "manifest.webmanifest"):
        src = ROOT / name
        if src.exists():
            shutil.copy2(src, PILOT_DIR / name)
    # ensure PWA basics for iPhone
    if 'rel="manifest"' not in pilot_html and (PILOT_DIR / "manifest.webmanifest").exists():
        pilot_html = pilot_html.replace(
            "</head>",
            '<link rel="manifest" href="manifest.webmanifest">\n<meta name="apple-mobile-web-app-capable" content="yes">\n</head>',
            1,
        )
    (PILOT_DIR / "index.html").write_text(pilot_html, encoding="utf-8")
    (PILOT_DIR / "cursor-app.json").write_text(json.dumps({"name": "hielitos-operativo"}, indent=2), encoding="utf-8")
    (PILOT_DIR / "LEE_PRIMERO.txt").write_text(
        "HIELITOS AHH!! V8.3 OPERATIVO — PILOTO SAFE_TEST\n"
        "Misma apariencia que la app publicada. Mejoras funcionales + IndexedDB.\n"
        "Sin producción / sin Supabase productivo.\n",
        encoding="utf-8",
    )

    meta = {
        "version": VERSION,
        "strategy": "published UI preserved; functional patches from V8.1/V8.2; visual redesign suspended",
        "published_url": PUBLISHED_URL,
        "pq3_sha": pq3_sha,
        "candidate_sha": sha256(cand_path),
        "pilot_index_sha": sha256(PILOT_DIR / "index.html"),
        "enhancements_sha": sha256(ENH),
        "ops_patch_sha": sha256(OPS),
        "security_sha": sha256(SEC),
        "ss_excel_sha": sha256(SSX),
        "built_at": datetime.now(timezone.utc).isoformat(),
        "production_unchanged": True,
        "supabase_prod_writes": False,
        "migration_executed": False,
        "r4_imported": False,
        "visual_redesign": "SUSPENDED",
        "cloud_isolation": True,
    }
    (CAND_DIR / "V83_BUILD_META.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    (ART / "V83_BUILD_META.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    shutil.copy2(cand_path, ART / cand_path.name)
    print(json.dumps(meta, indent=2))
    return meta


if __name__ == "__main__":
    build()
