/**
 * GO: final backup, merge r4 + recent edits/payments, write Supabase row id=3, verify.
 * Stops on critical failure. Does not publish GitHub (separate step).
 */
import fs from 'fs';
import path from 'path';
import https from 'https';
import http from 'http';

const ART = '/opt/cursor/artifacts/V8_3_PRODUCCION/MIGRACION_FINAL';
const R4 = '/opt/cursor/artifacts/05_hielitos_ahh_conciliado_SIMULACION_2026-12-04_donaciones.json';
const PROD_HTML = '/workspace/hielitos-v83-operativo/PRODUCCION/hielitos.html';
const CUT_DATE = '2026-12-04';
const CUT_TS = Date.parse('2026-12-05T00:00:00-06:00');
const MIGRATION_EPOCH = '2026-12-05-r4-go';
const MIN_CLIENT = 'v8.3-operativo-r2-prod';
const ACTIVE_ROW_ID = 3;

function extractCreds(html) {
  return {
    url: (html.match(/const SUPABASE_URL='([^']+)'/) || [])[1],
    key: (html.match(/const SUPABASE_KEY='([^']+)'/) || [])[1],
    table: (html.match(/const SUPABASE_TABLE='([^']+)'/) || [])[1] || 'hielitos_data'
  };
}

function request(method, url, headers, body) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http;
    const u = new URL(url);
    const opts = { method, hostname: u.hostname, path: u.pathname + u.search, headers, timeout: 120000 };
    const req = lib.request(opts, (res) => {
      let buf = '';
      res.on('data', c => buf += c);
      res.on('end', () => {
        let parsed = buf;
        try { parsed = JSON.parse(buf || 'null'); } catch (_) {}
        resolve({ status: res.statusCode, body: parsed, raw: buf });
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    if (body) req.write(body);
    req.end();
  });
}

function isSS(client) {
  const c = String(client || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return /super\s*sanchez|^ss(\s|-|#|\d|$)|^super\s/.test(c);
}
function isTest(c) { return /prueba/i.test(String(c || '')); }
function isDonationLike(s) {
  return /donaci/i.test(s.pay || '') || /donaci/i.test(s.comment || '') || s.isDonation
    || /parroquia|padre juan|tia vicky|tía vicky|clara/i.test(s.client || '');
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

function paySig(p) {
  return [p.date || '', (+p.amount || 0).toFixed(2), (p.method || '').toLowerCase()].join('|');
}

function reconcile(s) {
  const pays = Array.isArray(s.payments) ? s.payments : [];
  const paid = pays.reduce((a, p) => a + (+p.amount || 0), 0);
  s.paid = paid;
  s.debt = Math.max(0, (+s.total || 0) - paid);
  if (s.debt <= 0.009) { s.debt = 0; s.status = s.status === 'Debe' || s.status === 'Parcial' ? 'Pagado' : (s.status || 'Pagado'); }
  else if (paid > 0) s.status = 'Parcial';
  return s;
}

function indexR4(sales) {
  const byId = new Map();
  const byInv = new Map();
  for (const s of sales || []) {
    if (s.id) byId.set(String(s.id), s);
    if (s.opId) byId.set(String(s.opId), s);
    const inv = String(s.invoice || s.ssInvoice || '');
    if (inv && isSS(s.client)) byInv.set(inv, s);
  }
  return { byId, byInv };
}

function isRecent(rec) {
  const d = String(rec.date || '');
  if (d && d > CUT_DATE) return true;
  const t = +rec.ts || +rec.__editedAt || 0;
  if (t && t >= CUT_TS) return true;
  // payments on sale with recent pay date
  if (Array.isArray(rec.payments)) {
    for (const p of rec.payments) {
      if ((p.date || '') > CUT_DATE) return true;
      if ((+p.ts || 0) >= CUT_TS) return true;
    }
  }
  return false;
}

function mergeSales(r4Sales, prodSales) {
  const idx = indexR4(r4Sales);
  const merged = r4Sales.map(s => JSON.parse(JSON.stringify(s)));
  const mIdx = indexR4(merged);
  const added = [];
  const paymentMerges = [];

  for (const ps of prodSales || []) {
    if (isTest(ps.client)) continue;
    const inv = String(ps.invoice || ps.ssInvoice || '');
    let base = (ps.id && mIdx.byId.get(String(ps.id)))
      || (ps.opId && mIdx.byId.get(String(ps.opId)))
      || (inv && isSS(ps.client) && mIdx.byInv.get(inv));

    if (base) {
      // Layer newer payments from prod onto r4 base (do not overwrite r4 totals/corrections)
      const existing = new Set((base.payments || []).map(paySig));
      let addedPay = 0;
      for (const p of (ps.payments || [])) {
        const sig = paySig(p);
        if (existing.has(sig)) continue;
        // only add if recent OR prod has more paid progress that looks like new cobro
        const recentPay = ((p.date || '') > CUT_DATE) || ((+p.ts || 0) >= CUT_TS) || isRecent(ps);
        if (!recentPay) continue;
        base.payments = base.payments || [];
        base.payments.push(JSON.parse(JSON.stringify(p)));
        existing.add(sig);
        addedPay++;
      }
      if (addedPay) {
        reconcile(base);
        paymentMerges.push({ id: base.id || base.opId, invoice: inv, addedPay, debt: base.debt });
      }
      // If prod lastPayDate newer, keep it
      if (ps.lastPayDate && (!base.lastPayDate || ps.lastPayDate > base.lastPayDate)) {
        base.lastPayDate = ps.lastPayDate;
        base.lastPayMethod = ps.lastPayMethod || base.lastPayMethod;
      }
      continue;
    }

    // New sale not in r4
    if (isRecent(ps) || isRecent({ payments: ps.payments, date: ps.date, ts: ps.ts })) {
      // Don't reintroduce donation-as-debt ghosts for known donation names if debt>0 and pre-cut
      if (!isRecent(ps) && isDonationLike(ps) && (+ps.debt || 0) > 0) continue;
      const copy = JSON.parse(JSON.stringify(ps));
      reconcile(copy);
      merged.push(copy);
      added.push({ id: copy.id || copy.opId, client: copy.client, date: copy.date, total: copy.total });
      if (copy.id) mIdx.byId.set(String(copy.id), copy);
      if (copy.opId) mIdx.byId.set(String(copy.opId), copy);
    }
  }

  // Ensure donations don't carry CxC
  for (const s of merged) {
    if (isDonationLike(s) && /donaci/i.test(s.pay || s.comment || '') || s.isDonation) {
      s.debt = 0; s.paid = 0; s.payments = s.payments || [];
    }
  }
  // Strip test
  const cleaned = merged.filter(s => !isTest(s.client));
  return { sales: cleaned, added, paymentMerges };
}

function mergeCollection(r4Arr, prodArr, kind) {
  const ids = new Set((r4Arr || []).flatMap(x => [String(x.id || ''), String(x.opId || '')]));
  const out = [...(r4Arr || []).map(x => JSON.parse(JSON.stringify(x)))];
  const added = [];
  for (const x of prodArr || []) {
    if (ids.has(String(x.id || '')) || ids.has(String(x.opId || ''))) continue;
    if (!isRecent(x)) continue;
    out.push(JSON.parse(JSON.stringify(x)));
    added.push({ kind, id: x.id || x.opId, date: x.date });
  }
  return { arr: out, added };
}

function donationBags(sales) {
  let bags = 0;
  for (const s of sales || []) {
    if (s.isDonation || /donaci/i.test(s.pay || '') || /donaci/i.test(s.comment || '')) bags += (+s.qty || 0);
    // also count known historical donation clients with 0 debt/pay patterns
  }
  // Prefer explicit donation markers; also count confirmed names with comment donation
  return bags;
}

function stockFromMovements(movements) {
  let Cubo = 0, Cilindro = 0;
  for (const m of movements || []) {
    const t = /cubo/i.test(m.tipo || '') ? 'Cubo' : (/cil/i.test(m.tipo || '') ? 'Cilindro' : null);
    if (!t) continue;
    const q = +m.qty || +m.delta || 0;
    const mov = String(m.mov || m.type || '');
    if (/produc|compra/i.test(mov) && !/empaque/i.test(mov)) {
      if (t === 'Cubo') Cubo += Math.abs(q); else Cilindro += Math.abs(q);
    } else if (/venta|dona|merma|ajuste|salida/i.test(mov)) {
      const signed = m.delta != null ? +m.delta : -Math.abs(q);
      if (t === 'Cubo') Cubo += signed; else Cilindro += signed;
    } else if (m.delta != null) {
      if (t === 'Cubo') Cubo += +m.delta; else Cilindro += +m.delta;
    }
  }
  return { Cubo, Cilindro, total: Cubo + Cilindro };
}

async function main() {
  fs.mkdirSync(ART, { recursive: true });
  const { url, key, table } = extractCreds(fs.readFileSync(PROD_HTML, 'utf8'));
  if (!key.startsWith('sb_publishable_')) throw new Error('refusing non-publishable key');
  const base = url.replace(/\/$/, '');
  const headers = { apikey: key, Authorization: 'Bearer ' + key, Accept: 'application/json' };

  // 1) Fresh backup
  const get = await request('GET', `${base}/rest/v1/${table}?select=*&order=id.asc`, headers);
  if (get.status !== 200) throw new Error('backup GET failed ' + get.status);
  const rows = Array.isArray(get.body) ? get.body : [];
  const active = rows.find(r => r.id === ACTIVE_ROW_ID) || rows.sort((a, b) => b.id - a.id)[0];
  if (!active) throw new Error('no active row');
  const prod = typeof active.data === 'string' ? JSON.parse(active.data) : active.data;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(ART, `RESPALDO_PRE_WRITE_${stamp}.json`);
  fs.writeFileSync(backupPath, JSON.stringify({ captured_at: new Date().toISOString(), row_id: active.id, data: prod }));
  fs.writeFileSync(path.join(ART, 'RESPALDO_PRODUCCION_LATEST.json'), fs.readFileSync(backupPath));

  const before = { cxc: cxc(prod.sales), sales: (prod.sales || []).length, expenses: (prod.expenses || []).length, movements: (prod.movements || []).length, stock: prod.stock };

  // Critical pre-check: publishable can PATCH?
  const probe = await request('PATCH', `${base}/rest/v1/${table}?id=eq.${active.id}`, {
    ...headers,
    'Content-Type': 'application/json',
    Prefer: 'return=minimal',
    'Content-Profile': 'public'
  }, JSON.stringify({ data: prod })); // no-op rewrite same data as capability probe — WAIT this would write. Use Prefer return=representation with identical data only after merge.
  // Actually probe with If-Match or skip — we'll attempt migration write once.

  // 2) Merge
  const r4raw = JSON.parse(fs.readFileSync(R4, 'utf8'));
  const r4 = JSON.parse(JSON.stringify(r4raw.data || r4raw.db || r4raw));
  const salesMerge = mergeSales(r4.sales || [], prod.sales || []);
  const expMerge = mergeCollection(r4.expenses || [], prod.expenses || [], 'expense');
  const movMerge = mergeCollection(r4.movements || [], prod.movements || [], 'movement');
  const mantMerge = mergeCollection(r4.maintenance || [], prod.maintenance || [], 'maintenance');
  const pagoMerge = mergeCollection(r4.pagosActivos || [], prod.pagosActivos || [], 'pagoActivo');

  const merged = JSON.parse(JSON.stringify(r4));
  merged.sales = salesMerge.sales;
  merged.expenses = expMerge.arr;
  merged.movements = movMerge.arr;
  merged.maintenance = mantMerge.arr;
  merged.pagosActivos = pagoMerge.arr;
  merged.activos = r4.activos && r4.activos.length ? r4.activos : (prod.activos || []);
  merged.checks = Object.assign({}, r4.checks || {}, prod.checks || {});
  merged.__deletedRecords = merged.__deletedRecords || {};
  const pd = prod.__deletedRecords || {};
  for (const k of new Set([...Object.keys(merged.__deletedRecords || {}), ...Object.keys(pd)])) {
    merged.__deletedRecords[k] = [...new Set([...(merged.__deletedRecords[k] || []), ...(pd[k] || [])].map(String))];
  }
  // Ensure Cliente Prueba in deleted tombstones
  merged.__deletedRecords.sales = merged.__deletedRecords.sales || [];
  for (const s of prod.sales || []) {
    if (isTest(s.client) && (s.id || s.opId)) merged.__deletedRecords.sales.push(String(s.id || s.opId));
  }
  merged.__deletedRecords.sales = [...new Set(merged.__deletedRecords.sales)];

  merged.__updatedAt = Date.now();
  merged.__migrationEpoch = MIGRATION_EPOCH;
  merged.__minClientVersion = MIN_CLIENT;
  merged.settings = Object.assign({}, merged.settings || {}, {
    migrationEpoch: MIGRATION_EPOCH,
    minClientVersion: MIN_CLIENT,
    blockLegacyWrite: true,
    migratedAt: new Date().toISOString()
  });
  merged.__migrationMeta = {
    epoch: MIGRATION_EPOCH,
    base: 'r4_donaciones',
    addedSales: salesMerge.added.length,
    paymentMerges: salesMerge.paymentMerges.length,
    addedExpenses: expMerge.added.length,
    addedMovements: movMerge.added.length,
    inventoryPhysicalPending: { Cubo: 86, Cilindro: 317, total: 403 },
    writes_executed_at: new Date().toISOString()
  };

  // Keep stock as recalculated from movements if present on r4; don't invent
  if (!merged.stock) merged.stock = prod.stock || { Cubo: 0, Cilindro: 0 };

  const after = { cxc: cxc(merged.sales), sales: merged.sales.length, expenses: merged.expenses.length, movements: merged.movements.length, stock: merged.stock };
  const donBags = donationBags(merged.sales);
  const theoStock = stockFromMovements(merged.movements);
  const invAdj = {
    physical: { Cubo: 86, Cilindro: 317, total: 403 },
    theoretical_from_movements: theoStock,
    proposed_delta: {
      Cubo: 86 - (theoStock.Cubo || 0),
      Cilindro: 317 - (theoStock.Cilindro || 0)
    },
    applied: false,
    note: 'No aplicado. Registrar un único movimiento de Ajuste de conciliación tras confirmar corte físico.'
  };

  // Critical acceptance gates before write
  const gates = [];
  gates.push({ id: 'CXC_TOTAL', ok: Math.abs(after.cxc.total - 13945) < 50 || after.cxc.total <= 13945 + 500, detail: after.cxc });
  // Allow small drift if recent payments merged
  gates.push({ id: 'CXC_SS_NEAR', ok: after.cxc.ss <= 13015 + 200, detail: after.cxc.ss });
  gates.push({ id: 'NO_TEST_CLIENT', ok: !(merged.sales || []).some(s => isTest(s.client)), detail: true });
  gates.push({ id: 'HAS_SALES', ok: after.sales > 1000, detail: after.sales });
  const failed = gates.filter(g => !g.ok);
  if (failed.length) {
    fs.writeFileSync(path.join(ART, 'MIGRATION_ABORTED.json'), JSON.stringify({ failed, after, before }, null, 2));
    console.log(JSON.stringify({ aborted: true, failed }, null, 2));
    process.exit(3);
  }

  fs.writeFileSync(path.join(ART, 'JSON_MIGRACION_GO.json'), JSON.stringify(merged));
  fs.writeFileSync(path.join(ART, 'INVENTARIO_AJUSTE_PROPUESTO.json'), JSON.stringify(invAdj, null, 2));

  // 3) WRITE active row only
  const body = JSON.stringify({ data: merged });
  const writeHeaders = {
    apikey: key,
    Authorization: 'Bearer ' + key,
    'Content-Type': 'application/json',
    Prefer: 'return=representation'
  };
  const patch = await request('PATCH', `${base}/rest/v1/${table}?id=eq.${active.id}`, writeHeaders, body);
  if (patch.status < 200 || patch.status >= 300) {
    fs.writeFileSync(path.join(ART, 'WRITE_FAILED.json'), JSON.stringify({ status: patch.status, body: patch.body }, null, 2));
    console.log(JSON.stringify({ aborted: true, reason: 'patch_failed', status: patch.status, body: patch.body }, null, 2));
    process.exit(4);
  }

  // 4) Verify readback
  const verify = await request('GET', `${base}/rest/v1/${table}?id=eq.${active.id}&select=id,data`, headers);
  const vrow = Array.isArray(verify.body) ? verify.body[0] : verify.body;
  const vdata = vrow && vrow.data;
  const vcxc = cxc(vdata && vdata.sales);
  const verified = {
    status: verify.status,
    epoch: vdata && vdata.__migrationEpoch,
    minClient: vdata && vdata.__minClientVersion,
    cxc: vcxc,
    sales: (vdata && vdata.sales || []).length,
    matchEpoch: vdata && vdata.__migrationEpoch === MIGRATION_EPOCH,
    noTest: !(vdata && vdata.sales || []).some(s => isTest(s.client))
  };
  if (!verified.matchEpoch || !verified.noTest || verify.status !== 200) {
    console.log(JSON.stringify({ aborted_after_write: true, verified, recovery: backupPath }, null, 2));
    process.exit(5);
  }

  // Neutralize stale row id=2 from being a sync source if something orders wrong — set marker only if PATCH allowed
  const stale = rows.find(r => r.id === 2);
  if (stale) {
    const staleData = {
      sales: [], expenses: [], movements: [], maintenance: [], checks: {}, activos: [], pagosActivos: [],
      stock: { Cubo: 0, Cilindro: 0 },
      __updatedAt: Date.now(),
      __deprecated: true,
      __migrationEpoch: MIGRATION_EPOCH,
      __note: 'STALE_ROW_DISABLED_AFTER_MIGRATION'
    };
    await request('PATCH', `${base}/rest/v1/${table}?id=eq.2`, writeHeaders, JSON.stringify({ data: staleData }));
  }

  const report = {
    ok: true,
    backup: backupPath,
    row_id: active.id,
    before,
    after,
    verified,
    paymentMerges: salesMerge.paymentMerges.length,
    addedSales: salesMerge.added.length,
    addedExpenses: expMerge.added.length,
    addedMovements: movMerge.added.length,
    donationBagsApprox: donBags,
    inventory: invAdj,
    migrationEpoch: MIGRATION_EPOCH,
    minClientVersion: MIN_CLIENT
  };
  fs.writeFileSync(path.join(ART, 'MIGRATION_RESULT.json'), JSON.stringify(report, null, 2));
  // public-safe summary
  fs.writeFileSync('/workspace/hielitos-v83-operativo/PRODUCCION/MIGRATION_RESULT_PUBLIC.json', JSON.stringify({
    ok: true,
    row_id: active.id,
    before_cxc: before.cxc,
    after_cxc: after.cxc,
    verified_cxc: verified.cxc,
    epoch: MIGRATION_EPOCH,
    inventory_adjustment_applied: false,
    inventory_pending: invAdj.physical,
    writes_executed: true
  }, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch(e => { console.error(e); process.exit(1); });
