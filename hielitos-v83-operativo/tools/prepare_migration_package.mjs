/**
 * Prepare definitive migration JSON + before/after comparative.
 * READ-ONLY against production Supabase. Does NOT write.
 */
import fs from 'fs';
import path from 'path';
import https from 'https';
import http from 'http';

const ART = '/opt/cursor/artifacts/V8_3_PRODUCCION';
const OUT_DIR = path.join(ART, 'MIGRACION');
const REPO_OUT = '/workspace/hielitos-v83-operativo/PRODUCCION/MIGRACION';
const PUBLISHED = '/workspace/hielitos.html';
const R4 = '/opt/cursor/artifacts/05_hielitos_ahh_conciliado_SIMULACION_2026-12-04_donaciones.json';
const R4_PKG = '/opt/cursor/artifacts/07_paquete_historico_idempotente_2026-12-04_donaciones.json';
const RESPALDO_04 = '/opt/cursor/artifacts/00_respaldo_original_protegido_2026-12-04.json';

function extractCreds(html) {
  const url = (html.match(/const SUPABASE_URL='([^']+)'/) || [])[1];
  const key = (html.match(/const SUPABASE_KEY='([^']+)'/) || [])[1];
  const table = (html.match(/const SUPABASE_TABLE='([^']+)'/) || [])[1] || 'hielitos_data';
  return { url, key, table };
}

function fetchJson(url, headers) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http;
    const req = lib.get(url, { headers, timeout: 60000 }, (res) => {
      let buf = '';
      res.on('data', c => buf += c);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(buf || 'null') }); }
        catch (e) { resolve({ status: res.statusCode, body: buf.slice(0, 800), err: String(e) }); }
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

function cxcBreakdown(sales) {
  let ss = 0, reg = 0, pg = 0, ssBags = 0, ssInvoices = 0;
  const regDetail = {};
  for (const s of sales || []) {
    const d = +s.debt || 0;
    if (d <= 0.009) continue;
    const c = String(s.client || '');
    if (isSS(c)) {
      ss += d; ssBags += (+s.qty || 0); ssInvoices += 1;
    } else if (/publico|público|general/i.test(c)) {
      pg += d;
    } else {
      reg += d;
      regDetail[c] = (regDetail[c] || 0) + d;
    }
  }
  return { ss, reg, pg, total: ss + reg + pg, ssBags, ssInvoices, regDetail };
}

function summarize(data, label) {
  const sales = data?.sales || [];
  const expenses = data?.expenses || [];
  const movements = data?.movements || [];
  const cxc = cxcBreakdown(sales);
  const donations = sales.filter(s => /donaci/i.test(s.pay || '') || /donaci/i.test(s.comment || '') || s.isDonation);
  const donBags = donations.reduce((a, s) => a + (+s.qty || 0), 0);
  return {
    label,
    sales: sales.length,
    expenses: expenses.length,
    movements: movements.length,
    stock: data?.stock || null,
    cxc,
    donationBagsApprox: donBags,
    deleted: data?.__deletedRecords
      ? Object.fromEntries(Object.entries(data.__deletedRecords).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0]))
      : null,
    updatedAt: data?.__updatedAt || null
  };
}

function deepClone(o) { return JSON.parse(JSON.stringify(o)); }

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(REPO_OUT, { recursive: true });

  const pubHtml = fs.readFileSync(PUBLISHED, 'utf8');
  // Prefer credentials from freshly built prod file if present
  const prodPath = '/workspace/hielitos-v83-operativo/PRODUCCION/hielitos.html';
  const credHtml = fs.existsSync(prodPath) ? fs.readFileSync(prodPath, 'utf8') : pubHtml;
  const { url, key, table } = extractCreds(credHtml);

  const r4raw = JSON.parse(fs.readFileSync(R4, 'utf8'));
  const r4 = r4raw.data || r4raw.db || r4raw;
  let pkg = null;
  if (fs.existsSync(R4_PKG)) {
    try { pkg = JSON.parse(fs.readFileSync(R4_PKG, 'utf8')); } catch (_) {}
  }

  // READ-ONLY prod snapshot
  const api = url.replace(/\/$/, '') + '/rest/v1/' + table + '?select=*&limit=20';
  const remote = await fetchJson(api, {
    apikey: key,
    Authorization: 'Bearer ' + key,
    Accept: 'application/json'
  });

  let prodData = null;
  if (remote.status === 200) {
    const rows = Array.isArray(remote.body) ? remote.body : [remote.body];
    const row = rows[0] || {};
    let payload = row.data ?? row.payload ?? row;
    if (typeof payload === 'string') payload = JSON.parse(payload);
    prodData = payload;
    // Protected copy (full) — artifacts only
    fs.writeFileSync(path.join(OUT_DIR, 'RESPALDO_PRODUCCION_READONLY.json'), JSON.stringify({
      captured_at: new Date().toISOString(),
      mode: 'READ_ONLY',
      row_meta: { id: row.id, name: row.name, updated_at: row.updated_at || row.__updatedAt },
      data: prodData
    }));
  }

  const before = prodData ? summarize(prodData, 'PRODUCCION_ACTUAL') : { label: 'PRODUCCION_ACTUAL', error: 'no_read', status: remote.status };
  const afterR4 = summarize(r4, 'R4_SIMULACION_4DIC_DONACIONES');

  // Proposed migration payload = r4 simulation as base (full conciliado)
  // Note: legitimate post-cut movements must be merged with owner confirmation.
  const proposed = deepClone(r4);
  proposed.__migrationMeta = {
    source: '05_hielitos_ahh_conciliado_SIMULACION_2026-12-04_donaciones.json',
    package: pkg ? '07_paquete_historico_idempotente_2026-12-04_donaciones.json' : null,
    prepared_at: new Date().toISOString(),
    writes_executed: false,
    note: 'Base conciliada r4+donaciones. Incorporar movimientos legítimos posteriores al corte antes de importar a prod.',
    reference_cxc: { ss: 13015, reg: 930, total: 13945, ssInvoices: 35, ssBags: 685 },
    reference_klar_apartados: { ss: 50808.05, conservadores: 9471, noviembre: 570.41, diciembre: 1100, suma4: 61949.46 },
    reference_cash_31oct: 35638,
    reference_inventory_physical: { Cilindro: 317, Cubo: 86, total: 403 },
    reference_donations_bags: 94
  };

  const after = summarize(proposed, 'PROPUESTA_MIGRACION_R4');

  // Diff highlights
  const suspicious = [];
  if (prodData?.sales) {
    for (const s of prodData.sales) {
      if (/prueba/i.test(s.client || '')) suspicious.push({ type: 'test_client', client: s.client, id: s.id || s.opId });
    }
  }

  // Post-cut candidates: sales in prod with date > 2026-12-04 or ts after cut
  const cutDate = '2026-12-04';
  const postCut = [];
  if (prodData?.sales) {
    for (const s of prodData.sales) {
      if ((s.date || '') > cutDate) postCut.push({ kind: 'sale', id: s.id || s.opId, date: s.date, client: s.client, total: s.total, debt: s.debt });
    }
  }
  if (prodData?.expenses) {
    for (const e of prodData.expenses) {
      if ((e.date || '') > cutDate) postCut.push({ kind: 'expense', id: e.id || e.opId, date: e.date, amount: e.amount, prov: e.prov || e.provider });
    }
  }
  if (prodData?.movements) {
    for (const m of prodData.movements) {
      if ((m.date || '') > cutDate) postCut.push({ kind: 'movement', id: m.id || m.opId, date: m.date, mov: m.mov, qty: m.qty });
    }
  }

  const comparative = {
    prepared_at: new Date().toISOString(),
    writes_executed: false,
    migration_executed: false,
    before,
    after_r4_base: afterR4,
    after_proposed: after,
    deltas: prodData ? {
      sales: after.sales - before.sales,
      expenses: after.expenses - before.expenses,
      movements: after.movements - before.movements,
      cxc_total: +(after.cxc.total - before.cxc.total).toFixed(2),
      cxc_ss: +(after.cxc.ss - before.cxc.ss).toFixed(2),
      cxc_reg: +(after.cxc.reg - before.cxc.reg).toFixed(2)
    } : null,
    post_cut_ops_in_prod_count: postCut.length,
    post_cut_ops_sample: postCut.slice(0, 40),
    suspicious,
    references: proposed.__migrationMeta,
    recommendation: postCut.length
      ? 'Hay operaciones posteriores al 4-dic en producción. Deben incorporarse al JSON definitivo ANTES de importar, o se perderían.'
      : 'No se detectaron ops con fecha > 2026-12-04 en el snapshot leído; confirmar dispositivos locales pendientes.',
    awaiting_owner_confirmation: true
  };

  fs.writeFileSync(path.join(OUT_DIR, 'JSON_CONCILIADO_DEFINITIVO_PROPUESTO.json'), JSON.stringify(proposed));
  fs.writeFileSync(path.join(OUT_DIR, 'COMPARATIVO_ANTES_DESPUES.json'), JSON.stringify(comparative, null, 2));
  fs.writeFileSync(path.join(OUT_DIR, 'OPS_POSTERIORES_AL_CORTE.json'), JSON.stringify({ cut: cutDate, n: postCut.length, items: postCut }, null, 2));

  // Copy into repo (proposed JSON may be large)
  fs.copyFileSync(path.join(OUT_DIR, 'COMPARATIVO_ANTES_DESPUES.json'), path.join(REPO_OUT, 'COMPARATIVO_ANTES_DESPUES.json'));
  fs.copyFileSync(path.join(OUT_DIR, 'OPS_POSTERIORES_AL_CORTE.json'), path.join(REPO_OUT, 'OPS_POSTERIORES_AL_CORTE.json'));
  fs.copyFileSync(path.join(OUT_DIR, 'JSON_CONCILIADO_DEFINITIVO_PROPUESTO.json'), path.join(REPO_OUT, 'JSON_CONCILIADO_DEFINITIVO_PROPUESTO.json'));
  if (fs.existsSync(RESPALDO_04)) {
    fs.copyFileSync(RESPALDO_04, path.join(OUT_DIR, 'RESPALDO_ORIGINAL_2026-12-04.json'));
  }

  console.log(JSON.stringify({
    ok: true,
    prod_read: remote.status,
    before_cxc: before.cxc,
    after_cxc: after.cxc,
    post_cut: postCut.length,
    out: OUT_DIR,
    awaiting_confirmation: true
  }, null, 2));
}

main().catch(e => { console.error(e); process.exit(1); });
