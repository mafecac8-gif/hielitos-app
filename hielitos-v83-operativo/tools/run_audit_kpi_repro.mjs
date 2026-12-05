#!/usr/bin/env node
/**
 * Reproduce reported KPI bug in isolated SAFE_TEST UI (no prod writes).
 * Assertions use DELTAS (seed SAFE_TEST may already contain sales).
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
const OUT = '/opt/cursor/artifacts/AUDIT_KPI_REPRO.json';
const APP = 8921;
const API = 8922;

const store = {
  id: 3,
  data: {
    sales: [], expenses: [], movements: [], maintenance: [], checks: {},
    activos: [], pagosActivos: [], stock: { Cubo: 100, Cilindro: 100 },
    settings: {
      bankCut: { asOf: '2026-12-04', pots: { total: 61949.46, sanchez_facturas: 50808.05, conservadores: 9471, noviembre: 570.41, diciembre: 1100 } }
    },
    __writeEpoch: 1, __minClientEpoch: 83,
    __deletedRecords: { sales: [], expenses: [], movements: [], maintenance: [], checks: [], activos: [], pagosActivos: [] },
    __updatedAt: Date.now()
  }
};

function startApi() {
  return new Promise(resolve => {
    const s = http.createServer((req, res) => {
      const u = new URL(req.url, `http://127.0.0.1:${API}`);
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,OPTIONS');
      if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
      if (req.method === 'GET' && u.pathname.includes('/rest/v1/')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([{ id: 3, data: store.data }]));
        return;
      }
      if ((req.method === 'PATCH' || req.method === 'POST') && u.pathname.includes('/rest/v1/')) {
        let body = '';
        req.on('data', c => body += c);
        req.on('end', () => {
          try {
            const p = JSON.parse(body || '{}');
            const data = (Array.isArray(p) ? p[0] : p).data || p;
            store.data = data;
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify([{ id: 3, data: store.data }]));
          } catch (e) { res.writeHead(400); res.end(String(e)); }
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
    const s = http.createServer((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(html);
    });
    s.listen(APP, '127.0.0.1', () => resolve(s));
  });
}

function parseMoney(t) {
  return Number(String(t || '').replace(/[^0-9.-]/g, '')) || 0;
}

async function main() {
  let html = fs.readFileSync(HTML, 'utf8');
  html = html
    .replace(/const SUPABASE_URL='[^']*';/, `const SUPABASE_URL='http://127.0.0.1:${API}';`)
    .replace(/const SUPABASE_KEY='[^']*';/, "const SUPABASE_KEY='sb_publishable_TEST';")
    .replace(/const SUPABASE_TABLE='[^']*';/, "const SUPABASE_TABLE='hielitos_data';");

  const api = await startApi();
  const app = await startApp(html);
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));

  await page.goto(`http://127.0.0.1:${APP}/?safeTest=1`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.__hielitosOK && typeof db === 'object', null, { timeout: 60000 });
  await page.waitForTimeout(3600);

  await page.evaluate(() => {
    const mode = document.getElementById('reportMode');
    const month = document.getElementById('reportMonth');
    if (mode) mode.value = 'month';
    if (month) month.value = (typeof today === 'function' ? today() : '2026-12-05').slice(0, 7);
    if (typeof toggleReportControls === 'function') toggleReportControls();
    if (typeof window.render === 'function') window.render();
  });
  await page.waitForTimeout(300);

  const saleResult = await page.evaluate(() => {
    const g = id => (document.getElementById(id) || {}).textContent || '';
    const before = {
      stock: db.stock.Cubo,
      sales: (db.sales || []).length,
      cash: g('cashToday'),
      ventas: g('rVentaTot') || g('rVentas'),
      cobros: g('rCobroTot'),
      cobroEf: g('rCobroEf'),
      bags: g('opBolsasVend'),
      audit: !!(window.__V83_AUDIT_KPI__),
      renderAudit: !!(window.render && window.render.__v83AuditRef)
    };
    const client = document.getElementById('saleClient');
    const qty = document.getElementById('saleQty');
    const price = document.getElementById('salePrice');
    const paid = document.getElementById('salePaid');
    const date = document.getElementById('saleDate');
    if (date) date.value = today();
    if (client) client.value = 'Cliente Audit KPI';
    if (qty) qty.value = '2';
    if (price) price.value = '30';
    if (paid) paid.value = '60';
    document.querySelectorAll('[data-pay]').forEach(el => el.classList.remove('active'));
    const ef = document.querySelector('[data-pay="Efectivo"]');
    if (ef) ef.classList.add('active');
    document.querySelectorAll('[data-sale-type]').forEach(el => el.classList.remove('active'));
    const cubo = document.querySelector('[data-sale-type="Cubo"]') || document.querySelector('[data-sale-type="cubo"]');
    if (cubo) cubo.classList.add('active');
    if (typeof calcSale === 'function') calcSale();
    if (typeof saveSale === 'function') saveSale();
    const after = {
      stock: db.stock.Cubo,
      sales: (db.sales || []).length,
      cash: g('cashToday'),
      ventas: g('rVentaTot') || g('rVentas'),
      cobros: g('rCobroTot'),
      cobroEf: g('rCobroEf'),
      bags: g('opBolsasVend'),
      lastSale: (db.sales || [])[(db.sales || []).length - 1],
      ref: window.__V83_AUDIT_KPI__ ? window.__V83_AUDIT_KPI__.referenceMetrics(db) : null
    };
    const pm = t => Number(String(t || '').replace(/[^0-9.-]/g, '')) || 0;
    return {
      before, after,
      deltas: {
        stock: before.stock - after.stock,
        cash: pm(after.cash) - pm(before.cash),
        ventas: pm(after.ventas) - pm(before.ventas),
        cobros: pm(after.cobros) - pm(before.cobros),
        bags: (+after.bags || 0) - (+before.bags || 0)
      }
    };
  });

  const editResult = await page.evaluate(() => {
    const g = id => (document.getElementById(id) || {}).textContent || '';
    const pm = t => Number(String(t || '').replace(/[^0-9.-]/g, '')) || 0;
    const i = (db.sales || []).length - 1;
    const s = db.sales[i];
    const before = {
      cash: g('cashToday'), ventas: g('rVentaTot') || g('rVentas'), cobroEf: g('rCobroEf'),
      bags: g('opBolsasVend'), stock: db.stock.Cubo, total: s.total, qty: s.qty, paid: s.paid
    };
    s.qty = 4; s.price = 30; s.total = 120;
    if (typeof reconcileSalePayments === 'function') reconcileSalePayments(s);
    s.__editedAt = Date.now();
    if (typeof recalcStock === 'function') recalcStock();
    if (typeof save === 'function') save();
    const after = {
      cash: g('cashToday'), ventas: g('rVentaTot') || g('rVentas'), cobroEf: g('rCobroEf'),
      bags: g('opBolsasVend'), stock: db.stock.Cubo, total: s.total, qty: s.qty, paid: s.paid, debt: s.debt
    };
    return {
      before, after,
      deltas: {
        ventas: pm(after.ventas) - pm(before.ventas),
        cobroEf: pm(after.cobroEf) - pm(before.cobroEf),
        cash: pm(after.cash) - pm(before.cash),
        bags: (+after.bags || 0) - (+before.bags || 0),
        stock: before.stock - after.stock,
        debt: (+after.debt || 0) - Math.max(0, (+before.total || 0) - (+before.paid || 0))
      }
    };
  });

  const checks = {
    stockDecreased: saleResult.deltas.stock === 2,
    bagsUpdated: saleResult.deltas.bags === 2,
    cashTodayUpdated: saleResult.deltas.cash === 60,
    ventasUpdated: saleResult.deltas.ventas === 60,
    cobrosUpdated: saleResult.deltas.cobros === 60,
    editBagsUpdated: editResult.deltas.bags === 2,
    editVentasUpdated: editResult.deltas.ventas === 60,
    editCobrosUnchanged: editResult.deltas.cobroEf === 0 && editResult.deltas.cash === 0,
    auditReady: !!(saleResult.before.audit && saleResult.before.renderAudit)
  };
  checks.allPass = Object.values(checks).every(Boolean);

  const report = { at: new Date().toISOString(), errors, saleResult, editResult, checks };
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ checks, saleDeltas: saleResult.deltas, editDeltas: editResult.deltas }, null, 2));
  await browser.close();
  api.close();
  app.close();
  process.exit(checks.allPass ? 0 : 2);
}

main().catch(e => { console.error(e); process.exit(1); });
