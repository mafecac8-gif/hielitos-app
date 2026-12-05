#!/usr/bin/env python3
"""Build production hielitos.html from V8.3 R2 lineage (operable).

- Restores existing Supabase publishable credentials (no service_role)
- SAFE_TEST only via ?safeTest=1 (default OFF for production)
- No CLOUD_DISABLED
- No fetch-guard that blocks supabase.co
- ExcelJS inlined (single-file gh-pages)
- Keeps history collapse fix; Excel auto ENABLED for production R2
- Does NOT write to Supabase
"""
from __future__ import annotations

import hashlib
import json
import re
import shutil
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path("/workspace")
CAND_DIR = ROOT / "hielitos-v83-operativo"
ART = Path("/opt/cursor/artifacts") / "V8_3_PRODUCCION"
BASELINE = Path("/opt/cursor/artifacts/V8_1_FUNCIONAL/hielitos_V8_1_IDB_CANDIDATO_pq3.html")
PUBLISHED = ROOT / "hielitos.html"
VENDOR = CAND_DIR / "vendor" / "exceljs.min.js"

ENH = CAND_DIR / "tools" / "v82_enhancements.js"
OPS = CAND_DIR / "tools" / "v83_ops_patch.js"
SSX = CAND_DIR / "tools" / "v83_ss_excel.js"
XLOADER = CAND_DIR / "tools" / "v83_exceljs_loader.js"
# Production layout: history collapse + Excel ENABLED
VLAYOUT_PROD = CAND_DIR / "tools" / "v83_ventas_layout_prod.js"
HOTFIX = CAND_DIR / "tools" / "v83_prod_hotfix.js"
SS_FIX = CAND_DIR / "tools" / "v83_ss_excel_fix_r2.js"
CIERRE_AE = CAND_DIR / "tools" / "v83_cierre_ae.js"
AUDIT_KPI = CAND_DIR / "tools" / "v83_audit_kpi_integrity.js"
AUDIT_TOMB = CAND_DIR / "tools" / "v83_audit_tombstone_sync.js"
PERSIST_KLAR = CAND_DIR / "tools" / "v83_persist_klar_ops.js"

EXPECTED_PQ3 = "bc3205a4272a72d4ed4c48ebc6bf61f67e97b2f1a58edb7178f8281ebb2f0be9"
VERSION = "v8.3-operativo-r2-prod"


def sha256(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def extract_published_creds(html: str) -> tuple[str, str, str]:
    url = re.search(r"const SUPABASE_URL='([^']*)'", html)
    key = re.search(r"const SUPABASE_KEY='([^']*)'", html)
    table = re.search(r"const SUPABASE_TABLE='([^']*)'", html)
    if not url or not key or not url.group(1) or not key.group(1):
        raise SystemExit("published HTML missing SUPABASE credentials")
    if key.group(1).startswith("eyJ") or "service_role" in key.group(1).lower():
        raise SystemExit("refusing to embed service_role / JWT secret in HTML")
    if not key.group(1).startswith("sb_publishable_"):
        raise SystemExit(f"unexpected key type (want sb_publishable_): {key.group(1)[:16]}…")
    return url.group(1), key.group(1), (table.group(1) if table else "hielitos_data")


def inject_scripts(html: str, scripts: list[str]) -> str:
    block = "\n".join(f"<script>\n{s}\n</script>" for s in scripts)
    if "</body>" in html:
        return html.replace("</body>", block + "\n</body>", 1)
    return html + "\n" + block


def inline_exceljs(html: str, vendor: Path) -> str:
    js = vendor.read_text(encoding="utf-8", errors="replace")
    html = re.sub(
        r'<script[^>]+src=["\'][^"\']*exceljs[^"\']*["\'][^>]*></script>\s*',
        "",
        html,
        flags=re.I,
    )
    return html.replace("</head>", f'<script id="v83-exceljs-inline">\n{js}\n</script>\n</head>', 1)


def scrub_embedded_business_data(html: str) -> str:
    """Do not ship real ledgers inside gh-pages HTML; data comes from Supabase + import."""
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
    return html


def wire_production(html: str, url: str, key: str, table: str) -> str:
    html = scrub_embedded_business_data(html)
    # Force SAFE_TEST off by default; keep optional ?safeTest=1 for emergency local sandbox
    html = re.sub(
        r"const SAFE_TEST_MODE=\(function\(\)\{.*?\}\)\(\);",
        "const SAFE_TEST_MODE=(function(){try{return /(?:\\?|&)safeTest=1(?:&|$)/.test(String(location.search||''));}catch(_){return false;}})();",
        html,
        count=1,
    )
    html = re.sub(
        r"const SAFE_TEST_MODE=true; /\* V8\.3[^*]*\*/",
        "const SAFE_TEST_MODE=(function(){try{return /(?:\\?|&)safeTest=1(?:&|$)/.test(String(location.search||''));}catch(_){return false;}})();",
        html,
    )
    # Ensure not stuck true
    if re.search(r"const SAFE_TEST_MODE=true\b", html):
        html = re.sub(
            r"const SAFE_TEST_MODE=true\b[^;]*;",
            "const SAFE_TEST_MODE=(function(){try{return /(?:\\?|&)safeTest=1(?:&|$)/.test(String(location.search||''));}catch(_){return false;}})();",
            html,
            count=1,
        )

    html = re.sub(r"const SUPABASE_URL='[^']*';", f"const SUPABASE_URL='{url}';", html, count=1)
    html = re.sub(r"const SUPABASE_KEY='[^']*';", f"const SUPABASE_KEY='{key}';", html, count=1)
    html = re.sub(r"const SUPABASE_TABLE='[^']*';", f"const SUPABASE_TABLE='{table}';", html, count=1)

    # Restore API if scrubbed
    if "const SUPABASE_API='';" in html or "CLOUD_DISABLED=true" in html:
        html = html.replace(
            "const SUPABASE_API='';\n  const CLOUD_DISABLED=true;",
            "const SUPABASE_API=SUPABASE_URL.replace(/\\/$/,'')+'/rest/v1/'+SUPABASE_TABLE;",
        )
        html = html.replace("const CLOUD_DISABLED=true;", "")

    # Restore Authorization headers if neutered
    html = html.replace("{'X-V83-Blocked':'1'}", "{apikey:SUPABASE_KEY,Authorization:'Bearer '+SUPABASE_KEY,'Content-Type':'application/json'}")

    for old in (
        "APP_VERSION='v8.1-idb-candidato-pq3'",
        "APP_VERSION='v8.3-operativo-r1'",
        "APP_VERSION='v8.3-operativo-r2'",
        "APP_VERSION='v8.3-operativo-estable'",
    ):
        html = html.replace(old, f"APP_VERSION='{VERSION}'")

    # Remove pilot banner if any
    html = re.sub(r'<div id="v83PilotBanner"[^>]*>.*?</div>\s*', "", html, flags=re.S)

    # Ensure no service_role leaked
    if "service_role" in html.lower():
        raise SystemExit("service_role residue in production HTML")
    return html


PROD_SECURITY = r"""
/* V8.3 production security — NO cloud block; XSS harden only */
(function v83ProdSecurity(){
  function escHtml(s){
    return String(s==null?'':s).replace(/[&<>"']/g, function(c){
      return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]);
    });
  }
  window.escHtmlV83=escHtml;
  try{ if(typeof escHtmlV82!=='function') window.escHtmlV82=escHtml; }catch(_){}
  try{
    if(typeof item==='function'){
      var _item=item;
      window.item=function(a,b,c,actions){
        return _item(escHtml(a), b==null?'':String(b).replace(/<(?!\/?(br|small|b|i)\b)[^>]*>/gi,''), escHtml(c||''), actions||'');
      };
    }
  }catch(_){}
  window.V83_SECURITY={isolated:false, cloudDisabled:false, version:'v8.3-operativo-r2-prod', production:true};
})();
"""


def ensure_prod_layout() -> None:
    """Excel ENABLED + history collapse (fix from R2 regression)."""
    src = (CAND_DIR / "tools" / "v83_ventas_layout.js").read_text(encoding="utf-8")
    # Flip phase2 flag to enable Excel for production R2
    src = src.replace("var PHASE2_EXCEL = false;", "var PHASE2_EXCEL = true;")
    src = src.replace(
        "/* Fase 1: no aplicar cambios SS a datos operativos */",
        "/* Producción R2: Excel auto habilitado */",
    )
    # Prefer visible file input (Safari-safe, no await-before-click)
    # Already in PHASE2_EXCEL true branch of layout
    VLAYOUT_PROD.write_text(src, encoding="utf-8")


def build() -> dict:
    ART.mkdir(parents=True, exist_ok=True)
    if sha256(BASELINE) != EXPECTED_PQ3:
        raise SystemExit("pq3 baseline hash mismatch")
    if not VENDOR.exists():
        raise SystemExit("vendor exceljs missing")
    if not PUBLISHED.exists():
        raise SystemExit("published hielitos.html missing for credentials")

    url, key, table = extract_published_creds(PUBLISHED.read_text(encoding="utf-8", errors="replace"))
    ensure_prod_layout()

    html = BASELINE.read_text(encoding="utf-8", errors="replace")
    html = html.replace("APP_VERSION='v8.1-idb-candidato-pq3'", f"APP_VERSION='{VERSION}'")
    html = re.sub(r"<title>[^<]*</title>", "<title>Hielitos AHH!!</title>", html, count=1)
    # strip CDN exceljs — will inline
    html = re.sub(
        r'<script[^>]+src="https://cdn[^"]*exceljs[^"]*"[^>]*></script>',
        "",
        html,
        flags=re.I,
    )

    enh = ENH.read_text(encoding="utf-8")
    # Neutralize obsolete V8.2 candidate banner before runtime hotfix
    enh = enh.replace(
        "b.textContent='HIELITOS AHH!! V8.2 · candidato aislado · '+V82.version+(typeof SAFE_TEST_MODE!=='undefined'&&SAFE_TEST_MODE?' · SAFE_TEST':'');",
        "b.textContent='HIELITOS AHH!! · '+((typeof APP_VERSION!=='undefined'&&APP_VERSION)?APP_VERSION:(V82&&V82.version?V82.version:''));",
    )
    enh = enh.replace("version:'v8.2-idb-candidato-r1'", f"version:'{VERSION}'")
    ops = OPS.read_text(encoding="utf-8").replace(
        "version:'v8.3-operativo-r1'", f"version:'{VERSION}'"
    )

    scripts = [
        XLOADER.read_text(encoding="utf-8"),
        enh,
        ops,
        SSX.read_text(encoding="utf-8"),
        VLAYOUT_PROD.read_text(encoding="utf-8"),
        # NOTE: no historico_loader in production (migration is separate JSON import)
        # NOTE: no cloud-blocking isolation
        PROD_SECURITY,
        HOTFIX.read_text(encoding="utf-8"),  # labels + iOS client picker + Klar cut + mant↔gasto
        SS_FIX.read_text(encoding="utf-8"),  # Excel SS categories / no mass auto-select
        CIERRE_AE.read_text(encoding="utf-8"),  # CAS + pin id=3 + settings sticky + legacy sink
        PERSIST_KLAR.read_text(encoding="utf-8"),  # honest persist + Klar operativo dinámico
        AUDIT_KPI.read_text(encoding="utf-8"),  # refresh KPI canónico (outermost) post-mutación/sync
        AUDIT_TOMB.read_text(encoding="utf-8"),  # tombstones anti-resurrección + sync lost-check
    ]
    html = inject_scripts(html, scripts)
    html = wire_production(html, url, key, table)
    html = inline_exceljs(html, VENDOR)

    # Final guards
    if "CLOUD_DISABLED=true" in html:
        raise SystemExit("CLOUD_DISABLED still present")
    if "blocked_by_v83_isolation" in html:
        raise SystemExit("isolation fetch guard still present")
    if "SAFE_TEST_MODE=true" in html and "safeTest=1" not in html:
        # allow only the URL-based function form
        if re.search(r"const SAFE_TEST_MODE=true\b", html):
            raise SystemExit("SAFE_TEST forced true")
    if key not in html or url not in html:
        raise SystemExit("credentials not wired")

    out_repo = ROOT / "hielitos.html"
    out_art = ART / "hielitos.html"
    out_named = ART / "hielitos_V8_3_OPERATIVO_R2_PRODUCCION.html"
    out_repo.write_text(html, encoding="utf-8")
    out_art.write_text(html, encoding="utf-8")
    out_named.write_text(html, encoding="utf-8")
    # Also keep under operativo folder for PR clarity (production artifact)
    (CAND_DIR / "PRODUCCION").mkdir(exist_ok=True)
    (CAND_DIR / "PRODUCCION" / "hielitos.html").write_text(html, encoding="utf-8")
    (CAND_DIR / "PRODUCCION" / "LEE_PRIMERO_PRODUCCION.txt").write_text(
        f"HIELITOS AHH!! {VERSION}\n"
        "Archivo de producción para GitHub Pages (reemplaza hielitos.html).\n"
        "Usa la misma base Supabase existente (publishable key only).\n"
        "NO escribe automáticamente: la migración de datos requiere confirmación.\n",
        encoding="utf-8",
    )

    meta = {
        "version": VERSION,
        "base": "V8.3 R2 + hotfix historial + Excel habilitado",
        "file": "hielitos.html",
        "sha256": sha256(out_repo),
        "supabase_url_host": url.split("//")[1].split("/")[0],
        "supabase_table": table,
        "key_kind": "sb_publishable",
        "safe_test_default": False,
        "cloud_disabled": False,
        "exceljs": "inline",
        "service_role_embedded": False,
        "writes_executed": False,
        "migration_executed": False,
        "built_at": datetime.now(timezone.utc).isoformat(),
    }
    (ART / "BUILD_PROD_META.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    (CAND_DIR / "PRODUCCION" / "BUILD_PROD_META.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(json.dumps(meta, indent=2))
    return meta


if __name__ == "__main__":
    build()
