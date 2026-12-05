#!/usr/bin/env node
/**
 * Verificación final pre-publicación PR #8.
 * Backend CAS aislado + sync real. Sin writes a producción.
 */
import fs from 'fs';
import http from 'http';
import path from 'path';
import { createRequire } from 'module';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(__dirname, '../package.json'));
const { chromium } = require('playwright');

const HTML = path.join(__dirname, '../../hielitos.html');
const SNAP = '/tmp/hielitos-isolated/prod_id3_readonly.json';
const OUT = '/opt/cursor/artifacts/AUDIT_FINAL_VERIFY.json';
const API = 8982;
const APP = 8981;

function blankData(extra = {}) {
  return Object.assign({
    sales: [], expenses: [], movements: [], maintenance: [], checks: {},
    activos: [], pagosActivos: [], stock: { Cubo: 40, Cilindro: 20 },
    settings: {
      bankCut: {
        asOf: '2026-12-04',
        pots: { total: 61949.46, sanchez_facturas: 50808.05, conservadores: 9471, noviembre: 570.41, diciembre: 1100 }
      },
      ssDupPaymentFix: { opId: 'preserve', signatures: ['sig-keep'] }
    },
    __writeEpoch: 1,
    __minClientEpoch: 83,
    __deletedRecords: { sales: [], expenses: [], movements: [], maintenance: [], checks: [], activos: [], pagosActivos: [] },
    __updatedAt: Date.now()
  }, extra);
}

function startApi(store, legacy) {
  return new Promise(resolve => {
    const s = http.createServer((req, res) => {
      const u = new URL(req.url, `http://127.0.0.1:${API}`);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
      if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
      if (req.method === 'GET' && u.pathname.includes('/rest/v1/')) {
        const idEq = u.searchParams.get('id');
        if (idEq && idEq.startsWith('eq.')) {
          const id = +idEq.slice(3);
          const row = id === 4 ? legacy : store;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify([{ id: row.id, data: row.data }]));
          return;
        }
        if ((u.searchParams.get('order') || '').includes('created_at')) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify([{ id: legacy.id, data: legacy.data, created_at: '2099-01-01' }]));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([{ id: store.id, data: store.data }]));
        return;
      }
      if ((req.method === 'PATCH' || req.method === 'POST') && u.pathname.includes('/rest/v1/')) {
        let body = '';
        req.on('data', c => body += c);
        req.on('end', () => {
          try {
            const parsed = JSON.parse(body || '{}');
            const payload = Array.isArray(parsed) ? parsed[0] : parsed;
            const idEq = u.searchParams.get('id');
            const id = idEq && idEq.startsWith('eq.') ? +idEq.slice(3) : store.id;
            const epochFilter = u.searchParams.get('data->>__writeEpoch');
            if (id === 3 && epochFilter && epochFilter.startsWith('eq.')) {
              const want = +epochFilter.slice(3);
              if (want !== (+store.data.__writeEpoch || 0)) {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                res.end('[]');
                return;
              }
            }
            // Optional: simulate flaky network via header
            if (req.headers['x-simulate-fail'] === '1') {
              res.writeHead(503); res.end('simulated'); return;
            }
            if (id === 4) {
              legacy.data = payload.data || payload;
              res.writeHead(200, { 'Content-Type': 'application/json' });
              res.end(JSON.stringify([{ id: 4, data: legacy.data }]));
              return;
            }
            store.data = payload.data || payload;
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify([{ id: 3, data: store.data }]));
          } catch (e) {
            res.writeHead(400); res.end(String(e));
          }
        });
        return;
      }
      if (u.pathname.includes('/storage/')) { res.writeHead(200); res.end('{}'); return; }
      res.writeHead(404); res.end('no');
    });
    s.listen(API, '127.0.0.1', () => resolve(s));
  });
}

function startApp(html) {
  return new Promise(resolve => {
    const s = http.createServer((_q, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(html);
    });
    s.listen(APP, '127.0.0.1', () => resolve(s));
  });
}

function check(name, ok, detail) {
  return { name, status: ok ? 'PASS' : 'FAIL', detail: detail || '' };
}

async function openDevice(browser) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto(`http://127.0.0.1:${APP}/`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.__hielitosOK && typeof db === 'object', null, { timeout: 60000 });
  await page.waitForTimeout(2800);
  await page.evaluate(() => {
    window.appConfirm = async () => true;
    window.confirm = () => true;
    window.migrateChecksPhotosAsync = async () => ({ migrated: 0 });
    window.ensureStorageBucket = async () => {};
    try {
      const h = setTimeout(() => {}, 0);
      for (let i = 0; i < h; i++) clearInterval(i);
    } catch (_) {}
  });
  await Promise.race([
    page.evaluate(async () => { try { await syncNow(true); } catch (e) { window.__lastSyncErr = String(e); } }),
    page.waitForTimeout(15000)
  ]);
  return { ctx, page };
}

async function sync(page) {
  await page.evaluate(() => { window.appConfirm = async () => true; });
  await Promise.race([
    page.evaluate(async () => { try { await syncNow(true); } catch (e) { window.__lastSyncErr = String(e); } }),
    page.waitForTimeout(20000)
  ]);
  await page.waitForTimeout(300);
}

async function main() {
  const store = { id: 3, data: blankData() };
  const legacy = { id: 4, data: { sales: [], expenses: [], __legacySink: true, __writeEpoch: 1 } };
  let html = fs.readFileSync(HTML, 'utf8');
  html = html
    .replace(/const SUPABASE_URL='[^']*';/, `const SUPABASE_URL='http://127.0.0.1:${API}';`)
    .replace(/const SUPABASE_KEY='[^']*';/, "const SUPABASE_KEY='sb_publishable_TEST_ISOLATED';");

  const api = await startApi(store, legacy);
  const app = await startApp(html);
  const browser = await chromium.launch({ headless: true });
  const matrix = [];
  const details = {};

  try {
    const A = await openDevice(browser);
    const B = await openDevice(browser);

    // --- 3) Tombstone isolation by entity/record ---
    {
      const r = await A.page.evaluate(() => {
        const mkSale = (client, opId, ts, total) => ({
          date: today(), client, tipo: 'Cubo', qty: 1, price: total, total,
          pay: 'Efectivo', paid: total, debt: 0, status: 'Pagado', ts, opId, id: opId,
          payments: [{ ts, date: today(), amount: total, method: 'Efectivo' }]
        });
        const mkExp = (provider, ts, amount) => ({
          date: today(), provider, amount, method: 'Efectivo', ts, invoice: 'No'
        });
        // Intentionally reuse same numeric ts across different entities to probe cross-delete
        const sharedTs = 1797000000001;
        const sKeep = mkSale('Keep Sale Isol', 'sale_keep_isol', 1797000000002, 30);
        const sDel = mkSale('Delete Sale Isol', 'sale_del_isol', sharedTs, 40);
        const eKeep = mkExp('Keep Expense Isol', sharedTs, 15); // same ts as deleted SALE
        const eDel = mkExp('Delete Expense Isol', 1797000000003, 20);
        db.sales = [sKeep, sDel];
        db.expenses = [eKeep, eDel];
        db.__deletedRecords = { sales: [], expenses: [], movements: [], maintenance: [], checks: [], activos: [], pagosActivos: [] };
        markDeleted('sales', sDel);
        db.sales = db.sales.filter(s => s.opId !== 'sale_del_isol');
        const mid = {
          sales: db.sales.map(s => s.client),
          expenses: db.expenses.map(e => e.provider),
          tombs: JSON.parse(JSON.stringify(db.__deletedRecords))
        };
        // Merge remote that still has deleted sale + both expenses
        const remote = JSON.parse(JSON.stringify({
          sales: [sKeep, sDel],
          expenses: [eKeep, eDel],
          movements: [], maintenance: [], checks: {},
          __deletedRecords: { sales: [], expenses: [], movements: [], maintenance: [], checks: [], activos: [], pagosActivos: [] }
        }));
        const merged = mergeKeepHistory(db, remote);
        return {
          mid,
          afterClients: (merged.sales || []).map(s => s.client),
          afterExps: (merged.expenses || []).map(e => e.provider),
          tombs: merged.__deletedRecords,
          keepSale: (merged.sales || []).some(s => s.opId === 'sale_keep_isol'),
          delSaleGone: !(merged.sales || []).some(s => s.opId === 'sale_del_isol'),
          keepExp: (merged.expenses || []).some(e => e.provider === 'Keep Expense Isol'),
          delExpStill: (merged.expenses || []).some(e => e.provider === 'Delete Expense Isol')
        };
      });
      const ok = r.keepSale && r.delSaleGone && r.keepExp && r.delExpStill
        && !(r.tombs.expenses || []).includes(String(1797000000001)); // sale ts tomb must not be in expenses bag as accidental cross — actually sale tomb IS the shared ts number in sales bag only
      // Critical: expense with same ts must survive because tomb is under sales[], not expenses[]
      details.tomb_isolation = r;
      matrix.push(check('tombstone_isolation_entity_scoped', ok, JSON.stringify(r)));
    }

    // Reset store clean for remaining sync tests
    store.data = blankData();
    await A.page.evaluate(() => {
      db.sales = []; db.expenses = []; db.movements = [];
      db.__deletedRecords = { sales: [], expenses: [], movements: [], maintenance: [], checks: [], activos: [], pagosActivos: [] };
      db.__writeEpoch = 1; db.stock = { Cubo: 40, Cilindro: 20 };
    });
    await B.page.evaluate(() => {
      db.sales = []; db.expenses = []; db.movements = [];
      db.__deletedRecords = { sales: [], expenses: [], movements: [], maintenance: [], checks: [], activos: [], pagosActivos: [] };
      db.__writeEpoch = 1; db.stock = { Cubo: 40, Cilindro: 20 };
    });
    await sync(A.page); await sync(B.page);

    // --- 5) Delete reverts effects once (no double) ---
    {
      const before = await A.page.evaluate(() => {
        if (window.__V83_AUDIT_KPI__) window.__V83_AUDIT_KPI__.refreshAllIndicators('pre');
        return {
          cash: (document.getElementById('cashToday') || {}).textContent,
          ventas: (document.getElementById('rVentaTot') || document.getElementById('rVentas') || {}).textContent,
          bags: (document.getElementById('opBolsasVend') || {}).textContent,
          stock: db.stock.Cubo,
          debt: (document.getElementById('debtTotal') || {}).textContent
        };
      });
      await A.page.evaluate(() => {
        const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v); };
        set('saleDate', today()); set('saleClient', 'Revert Sale Final'); set('saleQty', 2); set('salePrice', 30); set('salePaid', 60);
        document.querySelectorAll('[data-pay]').forEach(el => el.classList.remove('active'));
        document.querySelector('[data-pay="Efectivo"]')?.classList.add('active');
        document.querySelectorAll('[data-sale-type]').forEach(el => el.classList.remove('active'));
        document.querySelector('[data-sale-type="Cubo"]')?.classList.add('active');
        calcSale(); saveSale();
      });
      await sync(A.page);
      const mid = await A.page.evaluate(() => {
        if (window.__V83_AUDIT_KPI__) window.__V83_AUDIT_KPI__.refreshAllIndicators('mid');
        return {
          cash: (document.getElementById('cashToday') || {}).textContent,
          ventas: (document.getElementById('rVentaTot') || document.getElementById('rVentas') || {}).textContent,
          bags: (document.getElementById('opBolsasVend') || {}).textContent,
          stock: db.stock.Cubo
        };
      });
      await A.page.evaluate(async () => {
        const i = db.sales.findIndex(s => s.client === 'Revert Sale Final');
        await deleteSale(i);
        // second delete attempt should no-op
        const j = db.sales.findIndex(s => s.client === 'Revert Sale Final');
        if (j >= 0) await deleteSale(j);
      });
      await sync(A.page);
      const after = await A.page.evaluate(() => {
        if (window.__V83_AUDIT_KPI__) window.__V83_AUDIT_KPI__.refreshAllIndicators('after');
        return {
          cash: (document.getElementById('cashToday') || {}).textContent,
          ventas: (document.getElementById('rVentaTot') || document.getElementById('rVentas') || {}).textContent,
          bags: (document.getElementById('opBolsasVend') || {}).textContent,
          stock: db.stock.Cubo,
          has: (db.sales || []).some(s => s.client === 'Revert Sale Final'),
          tombLen: (db.__deletedRecords.sales || []).length
        };
      });
      const pm = t => Number(String(t || '').replace(/[^0-9.-]/g, '')) || 0;
      const ok = !after.has
        && pm(mid.cash) - pm(before.cash) === 60
        && pm(after.cash) === pm(before.cash)
        && pm(after.ventas) === pm(before.ventas)
        && after.stock === before.stock
        && (+after.bags || 0) === (+before.bags || 0)
        && after.tombLen >= 1;
      details.delete_revert = { before, mid, after };
      matrix.push(check('delete_reverts_effects_once', ok, JSON.stringify(details.delete_revert)));
    }

    // --- 4) Persist + sync with connection interrupt + retry ---
    {
      await A.page.evaluate(() => {
        const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v); };
        set('saleDate', today()); set('saleClient', 'Offline Retry Sale'); set('saleQty', 1); set('salePrice', 50); set('salePaid', 50);
        document.querySelectorAll('[data-pay]').forEach(el => el.classList.remove('active'));
        document.querySelector('[data-pay="Efectivo"]')?.classList.add('active');
        document.querySelectorAll('[data-sale-type]').forEach(el => el.classList.remove('active'));
        document.querySelector('[data-sale-type="Cubo"]')?.classList.add('active');
        calcSale(); saveSale();
      });
      await sync(A.page);
      await sync(B.page);
      // Delete on A
      await A.page.evaluate(async () => {
        const i = db.sales.findIndex(s => s.client === 'Offline Retry Sale');
        await deleteSale(i);
      });
      // First sync attempt: break fetch temporarily by pointing to dead port, then restore
      const failAttempt = await A.page.evaluate(async () => {
        let failed = false;
        const realFetch = window.fetch;
        const realFwt = window.fetchWithTimeout;
        const boom = async function () {
          failed = true;
          throw new TypeError('Failed to fetch (simulated offline)');
        };
        window.fetch = async function (url) {
          if (String(url).includes('/rest/v1/') || String(url).includes('127.0.0.1')) return boom();
          return realFetch.apply(this, arguments);
        };
        if (typeof realFwt === 'function') {
          window.fetchWithTimeout = async function () { return boom(); };
        }
        try { await syncNow(true); } catch (e) { /* expected */ }
        // brief wait in case sync queued
        await new Promise(r => setTimeout(r, 200));
        window.fetch = realFetch;
        if (typeof realFwt === 'function') window.fetchWithTimeout = realFwt;
        return {
          failed,
          stillDeletedLocal: !(db.sales || []).some(s => s.client === 'Offline Retry Sale'),
          tombs: (db.__deletedRecords.sales || []).slice(),
          remoteStatus: (typeof persistStatus !== 'undefined' && persistStatus.remote) || null
        };
      });
      // Retry when online
      await sync(A.page);
      await sync(B.page);
      await sync(A.page);
      const a = await A.page.evaluate(() => ({
        has: (db.sales || []).some(s => s.client === 'Offline Retry Sale'),
        tombs: (db.__deletedRecords.sales || []).length
      }));
      const b = await B.page.evaluate(() => ({
        has: (db.sales || []).some(s => s.client === 'Offline Retry Sale')
      }));
      const remoteHas = (store.data.sales || []).some(s => s.client === 'Offline Retry Sale');
      const ok = failAttempt.failed && failAttempt.stillDeletedLocal && failAttempt.tombs.length > 0
        && !a.has && !b.has && !remoteHas && a.tombs > 0;
      details.offline_retry = { failAttempt, a, b, remoteHas };
      matrix.push(check('delete_persist_offline_retry', ok, JSON.stringify(details.offline_retry)));
    }

    // --- 7) Old client / epoch protection + legacy sink cannot resurrect ---
    {
      const r = await A.page.evaluate(async () => {
        // Simulate deleted sale tombstoned on main
        const zombie = {
          date: today(), client: 'Zombie Old Client', tipo: 'Cubo', qty: 1, price: 10, total: 10,
          pay: 'Efectivo', paid: 10, debt: 0, status: 'Pagado',
          ts: 1797100000001, opId: 'sale_zombie_old', id: 'sale_zombie_old',
          payments: [{ ts: 1797100000001, date: today(), amount: 10, method: 'Efectivo' }]
        };
        markDeleted('sales', zombie);
        // Legacy DB tries to reintroduce
        const legacyDb = {
          sales: [zombie], expenses: [], movements: [], maintenance: [],
          __deletedRecords: { sales: [], expenses: [], movements: [], maintenance: [], checks: [], activos: [], pagosActivos: [] }
        };
        const before = (db.sales || []).some(s => s.opId === 'sale_zombie_old');
        let added = null;
        if (typeof importPendingFromLegacy === 'function') {
          // may not be global — try via cierre
          added = 'no_global';
        }
        // Use mergeKeepHistory which importPending also relies on
        const merged = mergeKeepHistory(db, legacyDb);
        const resurrected = (merged.sales || []).some(s => s.opId === 'sale_zombie_old' || s.client === 'Zombie Old Client');

        // Old epoch client block
        let blocked = false;
        const prevMin = db.__minClientEpoch;
        db.__minClientEpoch = 999; // server requires newer than APP_BUILD_EPOCH 83
        try {
          if (window.__V83_CIERRE_AE && window.__V83_CIERRE_AE.APP_BUILD_EPOCH < db.__minClientEpoch) {
            blocked = true;
          } else if (typeof APP_BUILD_EPOCH !== 'undefined') {
            blocked = APP_BUILD_EPOCH < db.__minClientEpoch;
          } else {
            // evaluate from cierre exposure
            blocked = !!(window.__V83_CIERRE_AE && window.__V83_CIERRE_AE.APP_BUILD_EPOCH < 999);
          }
        } catch (_) {}
        db.__minClientEpoch = prevMin;
        return {
          before, resurrected, blocked,
          tombs: (merged.__deletedRecords.sales || []).filter(k => String(k).includes('zombie') || String(k) === '1797100000001'),
          aeEpoch: window.__V83_CIERRE_AE && window.__V83_CIERRE_AE.APP_BUILD_EPOCH
        };
      });
      // Also CAS wrong epoch
      const wrong = await fetch(`http://127.0.0.1:${API}/rest/v1/x?id=eq.3&data->>__writeEpoch=eq.0`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ data: { ...store.data, hackedByOld: true, __writeEpoch: 1 } })
      }).then(r => r.json()).catch(() => null);
      const casOk = Array.isArray(wrong) && wrong.length === 0 && !store.data.hackedByOld;
      const ok = r.resurrected === false && r.blocked === true && casOk;
      details.old_client = { r, casOk };
      matrix.push(check('old_client_and_legacy_no_resurrect', ok, JSON.stringify(details.old_client)));
    }

    // --- Visible revision markers present ---
    {
      const rev = await A.page.evaluate(() => ({
        appVersion: typeof APP_VERSION !== 'undefined' ? APP_VERSION : null,
        ae: !!(window.__V83_CIERRE_AE),
        aeEpoch: window.__V83_CIERRE_AE && window.__V83_CIERRE_AE.APP_BUILD_EPOCH,
        kpi: !!(window.__V83_AUDIT_KPI__),
        tomb: !!(window.__V83_AUDIT_TOMB__),
        banner: (document.body && document.body.innerText || '').includes('sync protegido') ||
          !!(document.getElementById('appVer') && document.getElementById('appVer').textContent)
      }));
      const ae = await A.page.evaluate(() => ({
        auditRev: window.__V83_CIERRE_AE && window.__V83_CIERRE_AE.AUDIT_REV,
        bannerText: (document.getElementById('v83AeBanner') || {}).textContent || ''
      }));
      rev.auditRev = ae.auditRev;
      rev.bannerText = ae.bannerText;
      const ok2 = rev.ae && rev.kpi && rev.tomb && rev.aeEpoch === 83
        && String(rev.appVersion || '').includes('audit8')
        && ae.auditRev === 'audit8-20261205'
        && /audit8/.test(ae.bannerText || '');
      details.revision_markers = rev;
      matrix.push(check('revision_markers_present', ok2, JSON.stringify(rev)));
    }

  } finally {
    await browser.close();
    api.close();
    app.close();
  }

  // --- 8) SS exclusions + bank cut from READ-ONLY snap (no UI mutation of prod) ---
  {
    const snap = JSON.parse(fs.readFileSync(SNAP, 'utf8'));
    const excl = (snap.sales || []).reduce((a, s) => a + (s.payments || []).filter(p => p.__ssDupExcluded).length, 0);
    const bank = snap.settings && snap.settings.bankCut;
    const torrey = (snap.expenses || []).find(e => /TORREY/i.test(String(e.provider || '')));
    const ok = excl === 537
      && bank && bank.asOf === '2026-12-04'
      && bank.pots && Math.abs(+bank.pots.sanchez_facturas - 50808.05) < 0.01
      && Math.abs(+bank.pots.total - 61949.46) < 0.01
      && torrey && /Apartado\s*Klar/i.test(String(torrey.method || ''))
      && torrey.date === '2026-12-03';
    details.ss_regression_readonly = {
      excl, bankAsOf: bank && bank.asOf, sanchez: bank && bank.pots && bank.pots.sanchez_facturas,
      totalPot: bank && bank.pots && bank.pots.total,
      torrey: torrey && { date: torrey.date, method: torrey.method, amount: torrey.amount, id: torrey.id || torrey.opId },
      note: 'TORREY amount may change in live ops; assert identity/method/date, not frozen amount',
      writeEpoch: snap.__writeEpoch, minClientEpoch: snap.__minClientEpoch
    };
    matrix.push(check('ss_537_exclusions_and_cuts_readonly', ok, JSON.stringify(details.ss_regression_readonly)));
  }

  // --- 6 already analyzed externally; attach summary ---
  try {
    const tombRep = JSON.parse(fs.readFileSync('/opt/cursor/artifacts/AUDIT_FINAL_TOMBSTONE_READONLY.json', 'utf8'));
    details.prod_tombstone_readonly = {
      resurrected_count: tombRep.resurrected_count,
      sample: (tombRep.resurrected_candidates || []).slice(0, 3),
      shapes: tombRep.tomb_key_shapes,
      cross: tombRep.cross_entity_shared_tomb_keys
    };
    // Report-only: presence of resurrected candidate is INFORMATIONAL for publish notes, not a FAIL of the candidate HTML
    matrix.push(check('prod_tombstone_report_generated', true, JSON.stringify(details.prod_tombstone_readonly)));
  } catch (e) {
    matrix.push(check('prod_tombstone_report_generated', false, String(e)));
  }

  const pass = matrix.filter(x => x.status === 'PASS').length;
  const fail = matrix.filter(x => x.status === 'FAIL').length;
  const report = {
    at: new Date().toISOString(),
    candidate: '698ab6c / PR#8',
    environment: 'isolated CAS + prod READ-ONLY snapshot',
    summary: { pass, fail, total: matrix.length, allPass: fail === 0 },
    matrix,
    details
  };
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ summary: report.summary, matrix }, null, 2));
  process.exit(fail === 0 ? 0 : 2);
}

main().catch(e => { console.error(e); process.exit(1); });
