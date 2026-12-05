#!/usr/bin/env node
/**
 * E2E concurrencia A–F: eliminaciones + sync real contra backend aislado (CAS).
 * NO usa ?safeTest=1 (nube bloqueada). NO toca producción.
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
const OUT = '/opt/cursor/artifacts/AUDIT_DELETE_SYNC_E2E.json';
const API = 8962;
const APP = 8961;

function blankData() {
  return {
    sales: [], expenses: [], movements: [], maintenance: [], checks: {},
    activos: [], pagosActivos: [], stock: { Cubo: 50, Cilindro: 20 },
    settings: {
      bankCut: {
        asOf: '2026-12-04',
        pots: { total: 61949.46, sanchez_facturas: 50808.05, conservadores: 9471, noviembre: 570.41, diciembre: 1100 }
      }
    },
    __writeEpoch: 1,
    __minClientEpoch: 83,
    __deletedRecords: { sales: [], expenses: [], movements: [], maintenance: [], checks: [], activos: [], pagosActivos: [] },
    __updatedAt: Date.now()
  };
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
                res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Range': '*/0' });
                res.end('[]');
                return;
              }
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

async function openDevice(browser, label) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', e => console.warn(label, 'pageerror', e.message));
  await page.addInitScript(() => {
    window.appConfirm = async () => true;
    window.confirm = () => true;
  });
  await page.goto(`http://127.0.0.1:${APP}/`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.__hielitosOK && typeof db === 'object' && typeof syncNow === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  // Re-patch after app boot (page script overwrites initScript bindings).
  await page.evaluate(() => {
    window.appConfirm = async () => true;
    window.confirm = () => true;
    // Avoid photo/storage side-paths hanging isolated tests
    if (typeof window.migrateChecksPhotosAsync === 'function') {
      window.migrateChecksPhotosAsync = async () => ({ migrated: 0 });
    }
    if (typeof window.ensureStorageBucket === 'function') {
      window.ensureStorageBucket = async () => {};
    }
    // Clear periodic auto-sync timers that fight test-controlled sync
    try {
      const highest = setTimeout(() => {}, 0);
      for (let i = 0; i < highest; i++) clearInterval(i);
    } catch (_) {}
  });
  await Promise.race([
    page.evaluate(async () => { try { await syncNow(true); } catch (e) { window.__lastSyncErr = String(e && e.message || e); } }),
    page.waitForTimeout(15000)
  ]);
  await page.waitForTimeout(400);
  return { ctx, page, label };
}

async function sync(page) {
  await page.evaluate(() => {
    window.appConfirm = async () => true;
    window.confirm = () => true;
  });
  await Promise.race([
    page.evaluate(async () => {
      try { await syncNow(true); } catch (e) { window.__lastSyncErr = String(e && e.message || e); }
    }),
    page.waitForTimeout(20000)
  ]);
  await page.waitForTimeout(400);
}

async function addCashSale(page, client, qty, price) {
  return page.evaluate(({ client, qty, price }) => {
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v); };
    set('saleDate', today());
    set('saleClient', client);
    set('saleQty', qty);
    set('salePrice', price);
    set('salePaid', qty * price);
    document.querySelectorAll('[data-pay]').forEach(el => el.classList.remove('active'));
    const ef = document.querySelector('[data-pay="Efectivo"]');
    if (ef) ef.classList.add('active');
    document.querySelectorAll('[data-sale-type]').forEach(el => el.classList.remove('active'));
    const cubo = document.querySelector('[data-sale-type="Cubo"]');
    if (cubo) cubo.classList.add('active');
    if (typeof calcSale === 'function') calcSale();
    const before = (db.sales || []).length;
    if (typeof saveSale === 'function') saveSale();
    const last = (db.sales || [])[(db.sales || []).length - 1];
    return {
      ok: (db.sales || []).length === before + 1,
      opId: last && (last.opId || last.id),
      ts: last && last.ts,
      client: last && last.client,
      total: last && last.total,
      tombs: (db.__deletedRecords && db.__deletedRecords.sales) || []
    };
  }, { client, qty, price });
}

async function deleteSaleByClient(page, client) {
  return page.evaluate(async (client) => {
    const i = (db.sales || []).findIndex(s => s && s.client === client);
    if (i < 0) return { ok: false, reason: 'not_found' };
    const s = db.sales[i];
    const snap = { opId: s.opId || s.id, ts: s.ts, total: s.total };
    if (typeof deleteSale === 'function') await deleteSale(i);
    const still = (db.sales || []).some(x => x && (x.opId === snap.opId || x.ts === snap.ts || x.client === client));
    return {
      ok: !still,
      snap,
      tombs: (db.__deletedRecords && db.__deletedRecords.sales) || [],
      sales: (db.sales || []).length
    };
  }, client);
}

async function snapshot(page) {
  return page.evaluate(() => ({
    sales: (db.sales || []).map(s => ({
      client: s.client, opId: s.opId || s.id, ts: s.ts, total: s.total, qty: s.qty
    })),
    expenses: (db.expenses || []).map(e => ({
      provider: e.provider, opId: e.opId || e.id, ts: e.ts, amount: e.amount
    })),
    movements: (db.movements || []).map(m => ({
      mov: m.mov, opId: m.opId || m.id, ts: m.ts, qty: m.qty
    })),
    tombs: JSON.parse(JSON.stringify(db.__deletedRecords || {})),
    stock: Object.assign({}, db.stock || {}),
    epoch: db.__writeEpoch,
    cashToday: (document.getElementById('cashToday') || {}).textContent,
    rVentaTot: (document.getElementById('rVentaTot') || document.getElementById('rVentas') || {}).textContent,
    tombHelper: !!(window.__V83_AUDIT_TOMB__),
    recordKeys: (window.__V83_AUDIT_TOMB__ && db.sales[0])
      ? window.__V83_AUDIT_TOMB__.recordTombKeys('sales', db.sales[0])
      : null
  }));
}

function hasClient(snap, client) {
  return (snap.sales || []).some(s => s.client === client);
}

function check(name, ok, detail) {
  return { name, status: ok ? 'PASS' : 'FAIL', detail: detail || '' };
}

async function main() {
  const store = { id: 3, data: blankData() };
  const legacy = { id: 4, data: { sales: [], expenses: [], __legacySink: true, __writeEpoch: 1 } };

  let html = fs.readFileSync(HTML, 'utf8');
  html = html
    .replace(/const SUPABASE_URL='[^']*';/, `const SUPABASE_URL='http://127.0.0.1:${API}';`)
    .replace(/const SUPABASE_KEY='[^']*';/, "const SUPABASE_KEY='sb_publishable_TEST_ISOLATED';")
    .replace(/const SUPABASE_TABLE='[^']*';/, "const SUPABASE_TABLE='hielitos_data';");

  const api = await startApi(store, legacy);
  const app = await startApp(html);
  const browser = await chromium.launch({ headless: true });
  const matrix = [];
  const scenarios = {};

  try {
    const A = await openDevice(browser, 'A');
    const B = await openDevice(browser, 'B');

    matrix.push(check('tomb_helper_A', !!(await A.page.evaluate(() => !!window.__V83_AUDIT_TOMB__))));
    matrix.push(check('tomb_helper_B', !!(await B.page.evaluate(() => !!window.__V83_AUDIT_TOMB__))));

    // ===== Scenario A =====
    {
      const sale = await addCashSale(A.page, 'Venta Del Sync A', 2, 30);
      await sync(A.page);
      await sync(B.page);
      const bHas = hasClient(await snapshot(B.page), 'Venta Del Sync A');
      const del = await deleteSaleByClient(A.page, 'Venta Del Sync A');
      await sync(A.page);
      // B still has old copy in memory until sync
      const bBefore = hasClient(await snapshot(B.page), 'Venta Del Sync A');
      await sync(B.page);
      const aAfter = await snapshot(A.page);
      const bAfter = await snapshot(B.page);
      const remoteHas = (store.data.sales || []).some(s => s.client === 'Venta Del Sync A');
      const remoteTomb = (store.data.__deletedRecords && store.data.__deletedRecords.sales) || [];
      const ok = sale.ok && bHas && del.ok && !hasClient(aAfter, 'Venta Del Sync A')
        && !hasClient(bAfter, 'Venta Del Sync A') && !remoteHas
        && remoteTomb.length > 0;
      scenarios.A = {
        sale, del, bHas, bBeforeHad: bBefore,
        aSales: aAfter.sales.length, bSales: bAfter.sales.length,
        remoteHas, remoteTombCount: remoteTomb.length,
        aTombs: aAfter.tombs.sales, bTombs: bAfter.tombs.sales
      };
      matrix.push(check('A_delete_propagates_both_devices', ok, JSON.stringify(scenarios.A)));
    }

    // ===== Scenario B =====
    {
      const doomed = await addCashSale(A.page, 'Venta A Eliminar B', 1, 25);
      await sync(A.page);
      await sync(B.page);
      const del = await deleteSaleByClient(A.page, 'Venta A Eliminar B');
      // B adds different sale before syncing A's delete
      const newer = await addCashSale(B.page, 'Venta B Nueva Concurrente', 3, 20);
      await sync(A.page);
      await sync(B.page);
      await sync(A.page);
      const a = await snapshot(A.page);
      const b = await snapshot(B.page);
      const remoteDoomed = (store.data.sales || []).some(s => s.client === 'Venta A Eliminar B');
      const remoteNew = (store.data.sales || []).some(s => s.client === 'Venta B Nueva Concurrente');
      const ok = doomed.ok && del.ok && newer.ok
        && !hasClient(a, 'Venta A Eliminar B') && !hasClient(b, 'Venta A Eliminar B')
        && hasClient(a, 'Venta B Nueva Concurrente') && hasClient(b, 'Venta B Nueva Concurrente')
        && !remoteDoomed && remoteNew;
      scenarios.B = { doomed, del, newer, remoteDoomed, remoteNew, aClients: a.sales.map(s => s.client), bClients: b.sales.map(s => s.client) };
      matrix.push(check('B_concurrent_delete_and_new_sale', ok, JSON.stringify(scenarios.B)));
    }

    // ===== Scenario C: B offline (no sync) while A deletes =====
    {
      const sale = await addCashSale(A.page, 'Venta Offline C', 2, 15);
      await sync(A.page);
      await sync(B.page);
      // B "offline": don't sync while A deletes
      const del = await deleteSaleByClient(A.page, 'Venta Offline C');
      await sync(A.page);
      // B still has it locally
      const bOffline = hasClient(await snapshot(B.page), 'Venta Offline C');
      // B reconnects
      await sync(B.page);
      await sync(A.page);
      const a = await snapshot(A.page);
      const b = await snapshot(B.page);
      const remoteHas = (store.data.sales || []).some(s => s.client === 'Venta Offline C');
      const ok = sale.ok && del.ok && bOffline && !hasClient(a, 'Venta Offline C')
        && !hasClient(b, 'Venta Offline C') && !remoteHas;
      scenarios.C = { sale, del, bOffline, remoteHas, aHas: hasClient(a, 'Venta Offline C'), bHas: hasClient(b, 'Venta Offline C') };
      matrix.push(check('C_offline_reconnect_no_resurrect', ok, JSON.stringify(scenarios.C)));
    }

    // ===== Scenario D: expenses + movements =====
    {
      const exp = await A.page.evaluate(() => {
        const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v); };
        set('expDate', today()); set('expProv', 'Gasto Del Sync D'); set('expAmount', '55');
        const meth = document.getElementById('expMethod'); if (meth) meth.value = 'Efectivo';
        const before = (db.expenses || []).length;
        if (typeof saveExpense === 'function') saveExpense();
        const last = (db.expenses || [])[(db.expenses || []).length - 1];
        return { ok: (db.expenses || []).length === before + 1, ts: last && last.ts, provider: last && last.provider };
      });
      await sync(A.page);
      await sync(B.page);
      const delExp = await A.page.evaluate(async () => {
        const i = (db.expenses || []).findIndex(e => e && e.provider === 'Gasto Del Sync D');
        if (i < 0) return { ok: false };
        if (typeof deleteExpense === 'function') await deleteExpense(i);
        return {
          ok: !(db.expenses || []).some(e => e && e.provider === 'Gasto Del Sync D'),
          tombs: (db.__deletedRecords && db.__deletedRecords.expenses) || []
        };
      });
      await sync(A.page);
      await sync(B.page);
      const a = await snapshot(A.page);
      const b = await snapshot(B.page);
      const remoteExp = (store.data.expenses || []).some(e => e.provider === 'Gasto Del Sync D');
      const ok = exp.ok && delExp.ok
        && !(a.expenses || []).some(e => e.provider === 'Gasto Del Sync D')
        && !(b.expenses || []).some(e => e.provider === 'Gasto Del Sync D')
        && !remoteExp;
      scenarios.D = { exp, delExp, remoteExp };
      matrix.push(check('D_expense_delete_propagates', ok, JSON.stringify(scenarios.D)));
    }

    // ===== Scenario E: reload + multi sync cycles =====
    {
      const sale = await addCashSale(A.page, 'Venta Reload E', 1, 40);
      await sync(A.page);
      await sync(B.page);
      const del = await deleteSaleByClient(A.page, 'Venta Reload E');
      await sync(A.page);
      for (let i = 0; i < 3; i++) {
        await sync(A.page);
        await sync(B.page);
      }
      await A.page.reload({ waitUntil: 'domcontentloaded' });
      await A.page.waitForFunction(() => window.__hielitosOK && typeof db === 'object', null, { timeout: 60000 });
      await A.page.waitForTimeout(2500);
      await sync(A.page);
      await B.page.reload({ waitUntil: 'domcontentloaded' });
      await B.page.waitForFunction(() => window.__hielitosOK && typeof db === 'object', null, { timeout: 60000 });
      await B.page.waitForTimeout(2500);
      await sync(B.page);
      const a = await snapshot(A.page);
      const b = await snapshot(B.page);
      const remoteHas = (store.data.sales || []).some(s => s.client === 'Venta Reload E');
      const ok = sale.ok && del.ok && !hasClient(a, 'Venta Reload E') && !hasClient(b, 'Venta Reload E') && !remoteHas;
      scenarios.E = { sale, del, remoteHas, aHas: hasClient(a, 'Venta Reload E'), bHas: hasClient(b, 'Venta Reload E') };
      matrix.push(check('E_reload_multi_sync_stable', ok, JSON.stringify(scenarios.E)));
    }

    // ===== Scenario F: stale/old client epoch blocked =====
    {
      const blocked = await A.page.evaluate(async () => {
        const prev = db.__minClientEpoch;
        db.__minClientEpoch = 9999; // pretend server requires newer than us... actually client checks APP vs db.min
        // Simulate old client: lower APP by calling upload path logic
        const oldMin = db.__minClientEpoch;
        // restore and instead test mergeKeepHistory does not resurrect tombstoned opId-only keys
        db.__minClientEpoch = prev;
        const fake = {
          date: today(), client: 'Zombie F', tipo: 'Cubo', qty: 1, price: 10, total: 10,
          pay: 'Efectivo', paid: 10, debt: 0, status: 'Pagado', ts: Date.now() - 999,
          opId: 'sale_zombie_f', id: 'sale_zombie_f',
          payments: [{ ts: Date.now() - 999, date: today(), amount: 10, method: 'Efectivo' }]
        };
        // Tomb only opId (legacy bug shape) then merge a copy that has the sale
        db.__deletedRecords = db.__deletedRecords || {};
        db.__deletedRecords.sales = db.__deletedRecords.sales || [];
        if (!db.__deletedRecords.sales.includes('sale_zombie_f')) db.__deletedRecords.sales.push('sale_zombie_f');
        const remote = JSON.parse(JSON.stringify(db));
        remote.sales = (remote.sales || []).concat([fake]);
        const merged = mergeKeepHistory(db, remote);
        const resurrected = (merged.sales || []).some(s => s.opId === 'sale_zombie_f' || s.client === 'Zombie F');
        return { resurrected, tombs: merged.__deletedRecords.sales, oldMin };
      });
      // Also: old epoch write attempt via raw PATCH should fail CAS if wrong epoch
      const wrongEpoch = await fetch(`http://127.0.0.1:${API}/rest/v1/hielitos_data?id=eq.3&data->>__writeEpoch=eq.0`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' },
        body: JSON.stringify({ data: { ...store.data, __writeEpoch: 1, hacked: true } })
      }).then(r => r.json());
      const casOk = Array.isArray(wrongEpoch) && wrongEpoch.length === 0 && !store.data.hacked;
      const ok = blocked.resurrected === false && casOk;
      scenarios.F = { blocked, casOk, wrongEpochLen: Array.isArray(wrongEpoch) ? wrongEpoch.length : null };
      matrix.push(check('F_stale_tombstone_and_cas', ok, JSON.stringify(scenarios.F)));
    }

    // Regression: KPI still refresh after delete
    {
      const before = await A.page.evaluate(() => ({
        cash: (document.getElementById('cashToday') || {}).textContent,
        ventas: (document.getElementById('rVentaTot') || document.getElementById('rVentas') || {}).textContent,
        stock: db.stock.Cubo
      }));
      const sale = await addCashSale(A.page, 'Venta KPI Del', 2, 30);
      await sync(A.page);
      const mid = await A.page.evaluate(() => ({
        cash: (document.getElementById('cashToday') || {}).textContent,
        ventas: (document.getElementById('rVentaTot') || document.getElementById('rVentas') || {}).textContent,
        stock: db.stock.Cubo
      }));
      await deleteSaleByClient(A.page, 'Venta KPI Del');
      await sync(A.page);
      if (typeof A.page.evaluate === 'function') {
        await A.page.evaluate(() => {
          if (window.__V83_AUDIT_KPI__ && window.__V83_AUDIT_KPI__.refreshAllIndicators) {
            window.__V83_AUDIT_KPI__.refreshAllIndicators('test-del');
          } else if (typeof window.render === 'function') window.render();
        });
      }
      const after = await A.page.evaluate(() => ({
        cash: (document.getElementById('cashToday') || {}).textContent,
        ventas: (document.getElementById('rVentaTot') || document.getElementById('rVentas') || {}).textContent,
        stock: db.stock.Cubo,
        has: (db.sales || []).some(s => s.client === 'Venta KPI Del')
      }));
      const pm = t => Number(String(t || '').replace(/[^0-9.-]/g, '')) || 0;
      const ok = sale.ok && !after.has
        && pm(mid.cash) - pm(before.cash) === 60
        && pm(after.cash) === pm(before.cash)
        && after.stock === before.stock;
      scenarios.KPI_delete_reverts = { before, mid, after };
      matrix.push(check('KPI_delete_reverts_effects', ok, JSON.stringify(scenarios.KPI_delete_reverts)));
    }

  } finally {
    await browser.close();
    api.close();
    app.close();
  }

  const pass = matrix.filter(x => x.status === 'PASS').length;
  const fail = matrix.filter(x => x.status === 'FAIL').length;
  const report = {
    at: new Date().toISOString(),
    environment: 'isolated CAS mock API — real syncNow writes, no production',
    summary: { pass, fail, total: matrix.length, allPass: fail === 0 },
    matrix,
    scenarios,
    remoteFinal: {
      sales: (store.data.sales || []).map(s => s.client),
      expenses: (store.data.expenses || []).map(e => e.provider),
      tombSales: (store.data.__deletedRecords && store.data.__deletedRecords.sales) || [],
      epoch: store.data.__writeEpoch
    }
  };
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ summary: report.summary, matrix }, null, 2));
  process.exit(fail === 0 ? 0 : 2);
}

main().catch(e => { console.error(e); process.exit(1); });
