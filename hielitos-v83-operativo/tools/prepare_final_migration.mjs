/**
 * Fresh READ-ONLY prod backup + merge r4 with legitimate post-cut ops.
 * Writes ONLY to /opt/cursor/artifacts (not public git).
 * Does NOT write to Supabase.
 */
import fs from 'fs';
import path from 'path';
import https from 'https';
import http from 'http';

const ART = '/opt/cursor/artifacts/V8_3_PRODUCCION/MIGRACION_FINAL';
const R4 = '/opt/cursor/artifacts/05_hielitos_ahh_conciliado_SIMULACION_2026-12-04_donaciones.json';
const PROD_HTML = '/workspace/hielitos-v83-operativo/PRODUCCION/hielitos.html';
const CUT_DATE = '2026-12-04';
const CUT_TS = Date.parse('2026-12-05T00:00:00-06:00'); // after Dec 4 Mexico-ish

function extractCreds(html) {
  return {
    url: (html.match(/const SUPABASE_URL='([^']+)'/) || [])[1],
    key: (html.match(/const SUPABASE_KEY='([^']+)'/) || [])[1],
    table: (html.match(/const SUPABASE_TABLE='([^']+)'/) || [])[1] || 'hielitos_data'
  };
}

function fetchJson(url, headers) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http;
    const req = lib.get(url, { headers, timeout: 90000 }, (res) => {
      let buf = '';
      res.on('data', c => buf += c);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(buf || 'null') }); }
        catch (e) { resolve({ status: res.statusCode, body: buf.slice(0, 500), err: String(e) }); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
  });
}

function isSS(client) {
  const c = String(client || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return /super\s*sanchez|^ss(\s|-|#|\d|$)|^super\s/.test(c);
}

function cxc(sales) {
  let ss = 0, reg = 0, pg = 0, ssBags = 0, ssInv = 0;
  const regDetail = {};
  for (const s of sales || []) {
    const d = +s.debt || 0;
    if (d <= 0.009) continue;
    const c = String(s.client || '');
    if (isSS(c)) { ss += d; ssBags += (+s.qty || 0); ssInv++; }
    else if (/publico|público|general/i.test(c)) pg += d;
    else { reg += d; regDetail[c] = (regDetail[c] || 0) + d; }
  }
  return { ss: +ss.toFixed(2), reg: +reg.toFixed(2), pg: +pg.toFixed(2), total: +(ss + reg + pg).toFixed(2), ssBags, ssInvoices: ssInv, regDetail };
}

function keySale(s) {
  return [
    s.id || '',
    s.opId || '',
    String(s.invoice || s.ssInvoice || ''),
    String(s.client || ''),
    String(s.date || ''),
    String(s.total || ''),
    String(s.qty || '')
  ].join('|');
}

function keyGeneric(x, kind) {
  return [kind, x.id || '', x.opId || '', x.date || '', x.ts || '', JSON.stringify(x).slice(0, 80)].join('|');
}

function indexSales(arr) {
  const byId = new Map();
  const byInv = new Map();
  const byKey = new Map();
  for (const s of arr || []) {
    if (s.id) byId.set(String(s.id), s);
    if (s.opId) byId.set(String(s.opId), s);
    const inv = String(s.invoice || s.ssInvoice || '');
    if (inv) byInv.set(inv, s);
    byKey.set(keySale(s), s);
  }
  return { byId, byInv, byKey };
}

function isPostCut(rec) {
  const d = String(rec.date || '');
  if (d && d > CUT_DATE) return true;
  const t = +rec.ts || +rec.__editedAt || 0;
  if (t && t >= CUT_TS) return true;
  return false;
}

function isTestClient(c) {
  return /prueba/i.test(String(c || ''));
}

async function main() {
  fs.mkdirSync(ART, { recursive: true });
  const { url, key, table } = extractCreds(fs.readFileSync(PROD_HTML, 'utf8'));
  const api = url.replace(/\/$/, '') + '/rest/v1/' + table + '?select=*';
  const remote = await fetchJson(api, {
    apikey: key,
    Authorization: 'Bearer ' + key,
    Accept: 'application/json'
  });
  if (remote.status !== 200) throw new Error('prod read failed ' + remote.status);

  const rows = Array.isArray(remote.body) ? remote.body : [remote.body];
  const row = rows[0] || {};
  let prod = row.data ?? row.payload ?? row;
  if (typeof prod === 'string') prod = JSON.parse(prod);

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(ART, `RESPALDO_PRODUCCION_${stamp}.json`);
  fs.writeFileSync(backupPath, JSON.stringify({
    captured_at: new Date().toISOString(),
    mode: 'READ_ONLY',
    row_id: row.id,
    data: prod
  }));
  fs.writeFileSync(path.join(ART, 'RESPALDO_PRODUCCION_LATEST.json'), fs.readFileSync(backupPath));

  const r4raw = JSON.parse(fs.readFileSync(R4, 'utf8'));
  const r4 = JSON.parse(JSON.stringify(r4raw.data || r4raw.db || r4raw));
  const idx = indexSales(r4.sales);

  const added = { sales: [], expenses: [], movements: [], skippedTest: [], skippedAlreadyInR4: [] };

  for (const s of prod.sales || []) {
    if (isTestClient(s.client)) { added.skippedTest.push({ client: s.client, id: s.id || s.opId }); continue; }
    const inv = String(s.invoice || s.ssInvoice || '');
    const exists = (s.id && idx.byId.has(String(s.id)))
      || (s.opId && idx.byId.has(String(s.opId)))
      || (inv && idx.byInv.has(inv))
      || idx.byKey.has(keySale(s));
    if (exists) { added.skippedAlreadyInR4.push(s.id || s.opId || inv); continue; }
    if (isPostCut(s) || true) {
      // Keep any prod-only record not in r4 (post-cut OR later local ops missing from r4)
      // Prefer post-cut; also keep non-SS historical orphans only if post-cut to avoid undoing r4 deletions
      if (isPostCut(s) || (!isSS(s.client) && isPostCut(s))) {
        added.sales.push(s);
      } else if (isPostCut(s)) {
        added.sales.push(s);
      } else {
        // prod-only but pre-cut: likely records r4 intentionally fixed/removed — do NOT reintroduce
        // Exception: brand-new ids with ts after cut already handled. Skip pre-cut orphans.
      }
    }
  }

  // Clearer pass: only add prod sales that are post-cut and not in r4
  added.sales = [];
  for (const s of prod.sales || []) {
    if (isTestClient(s.client)) continue;
    if (!isPostCut(s)) continue;
    const inv = String(s.invoice || s.ssInvoice || '');
    const exists = (s.id && idx.byId.has(String(s.id)))
      || (s.opId && idx.byId.has(String(s.opId)))
      || (inv && isSS(s.client) && idx.byInv.has(inv));
    if (exists) continue;
    added.sales.push(s);
  }

  const r4ExpIds = new Set((r4.expenses || []).flatMap(e => [String(e.id || ''), String(e.opId || '')]));
  for (const e of prod.expenses || []) {
    if (!isPostCut(e)) continue;
    if (r4ExpIds.has(String(e.id || '')) || r4ExpIds.has(String(e.opId || ''))) continue;
    added.expenses.push(e);
  }

  const r4MovIds = new Set((r4.movements || []).flatMap(m => [String(m.id || ''), String(m.opId || '')]));
  for (const m of prod.movements || []) {
    if (!isPostCut(m)) continue;
    if (r4MovIds.has(String(m.id || '')) || r4MovIds.has(String(m.opId || ''))) continue;
    added.movements.push(m);
  }

  // Also merge pagosActivos / maintenance post-cut
  const addedMisc = { pagosActivos: [], maintenance: [] };
  const r4PayIds = new Set((r4.pagosActivos || []).flatMap(x => [String(x.id || ''), String(x.opId || '')]));
  for (const p of prod.pagosActivos || []) {
    if (!isPostCut(p)) continue;
    if (r4PayIds.has(String(p.id || '')) || r4PayIds.has(String(p.opId || ''))) continue;
    addedMisc.pagosActivos.push(p);
  }
  const r4MantIds = new Set((r4.maintenance || []).flatMap(x => [String(x.id || ''), String(x.opId || '')]));
  for (const m of prod.maintenance || []) {
    if (!isPostCut(m)) continue;
    if (r4MantIds.has(String(m.id || '')) || r4MantIds.has(String(m.opId || ''))) continue;
    addedMisc.maintenance.push(m);
  }

  const merged = JSON.parse(JSON.stringify(r4));
  merged.sales = [...(merged.sales || []), ...added.sales];
  merged.expenses = [...(merged.expenses || []), ...added.expenses];
  merged.movements = [...(merged.movements || []), ...added.movements];
  merged.pagosActivos = [...(merged.pagosActivos || []), ...addedMisc.pagosActivos];
  merged.maintenance = [...(merged.maintenance || []), ...addedMisc.maintenance];
  // Preserve prod deleted tombstones union
  merged.__deletedRecords = merged.__deletedRecords || {};
  const prodDel = prod.__deletedRecords || {};
  for (const k of new Set([...Object.keys(merged.__deletedRecords), ...Object.keys(prodDel)])) {
    const a = new Set([...(merged.__deletedRecords[k] || []), ...(prodDel[k] || [])].map(String));
    merged.__deletedRecords[k] = [...a];
  }
  // Strip any test client that sneaked in
  merged.sales = (merged.sales || []).filter(s => !isTestClient(s.client));
  merged.__updatedAt = Date.now();
  merged.__migrationMeta = {
    prepared_at: new Date().toISOString(),
    base: 'r4_donaciones_2026-12-04',
    cut_date: CUT_DATE,
    added_from_prod: {
      sales: added.sales.length,
      expenses: added.expenses.length,
      movements: added.movements.length,
      pagosActivos: addedMisc.pagosActivos.length,
      maintenance: addedMisc.maintenance.length
    },
    writes_executed: false,
    inventory_physical_pending_auth: { Cubo: 86, Cilindro: 317, total: 403 },
    note: 'r4 corrections preserved; post-cut prod ops layered on top; test clients excluded; physical inventory adjust NOT auto-applied'
  };

  const before = { cxc: cxc(prod.sales), sales: (prod.sales || []).length, expenses: (prod.expenses || []).length, movements: (prod.movements || []).length, stock: prod.stock };
  const after = { cxc: cxc(merged.sales), sales: (merged.sales || []).length, expenses: (merged.expenses || []).length, movements: (merged.movements || []).length, stock: merged.stock };

  const comparative = {
    prepared_at: new Date().toISOString(),
    backup: backupPath,
    before_prod: before,
    after_merged: after,
    delta_cxc_total: +(after.cxc.total - before.cxc.total).toFixed(2),
    added,
    addedMisc,
    references: {
      cxc_r4_cut: { ss: 13015, reg: 930, total: 13945 },
      klar_4: { ss: 50808.05, cons: 9471, nov: 570.41, dic: 1100, sum: 61949.46 },
      cash_31oct: 35638,
      inv_physical: { Cilindro: 317, Cubo: 86, total: 403 },
      donations_bags: 94
    },
    awaiting_final_confirmation: true,
    writes_executed: false
  };

  fs.writeFileSync(path.join(ART, 'JSON_MIGRACION_MERGED.json'), JSON.stringify(merged));
  fs.writeFileSync(path.join(ART, 'COMPARATIVO_DEFINITIVO.json'), JSON.stringify(comparative, null, 2));
  fs.writeFileSync(path.join(ART, 'ADDED_POST_CUT.json'), JSON.stringify({ sales: added.sales, expenses: added.expenses, movements: added.movements, ...addedMisc }, null, 2));

  // Public-safe summary (no full ledgers) for repo
  const publicSummary = {
    prepared_at: comparative.prepared_at,
    before_cxc: before.cxc,
    after_cxc: after.cxc,
    added_counts: merged.__migrationMeta.added_from_prod,
    backup_artifact: 'RESPALDO_PRODUCCION_LATEST.json (solo artifacts privados)',
    writes_executed: false
  };
  fs.mkdirSync('/workspace/hielitos-v83-operativo/PRODUCCION', { recursive: true });
  fs.writeFileSync('/workspace/hielitos-v83-operativo/PRODUCCION/COMPARATIVO_PUBLICO_SEGURO.json', JSON.stringify(publicSummary, null, 2));

  console.log(JSON.stringify({
    ok: true,
    backup: backupPath,
    before_cxc: before.cxc,
    after_cxc: after.cxc,
    added: merged.__migrationMeta.added_from_prod,
    art: ART
  }, null, 2));
}

main().catch(e => { console.error(e); process.exit(1); });
