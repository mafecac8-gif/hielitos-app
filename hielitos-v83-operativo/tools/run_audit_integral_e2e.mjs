#!/usr/bin/env node
/**
 * Auditoría integral E2E (UI real + cálculo de referencia independiente).
 * SAFE_TEST + mock API local — SIN writes a producción.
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
const OUT = '/opt/cursor/artifacts/AUDIT_INTEGRAL_E2E_MATRIX.json';
const APP = 8931;
const API = 8932;

const store = {
  id: 3,
  data: {
    sales: [], expenses: [], movements: [], maintenance: [], checks: {},
    activos: [], pagosActivos: [], stock: { Cubo: 80, Cilindro: 40 },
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
    const s = http.createServer((_req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(html);
    });
    s.listen(APP, '127.0.0.1', () => resolve(s));
  });
}

function parseMoney(t) {
  return Number(String(t || '').replace(/[^0-9.-]/g, '')) || 0;
}

async function snap(page) {
  return page.evaluate(() => {
    const g = id => (document.getElementById(id) || {}).textContent || '';
    const ref = (window.__V83_AUDIT_KPI__ && window.__V83_AUDIT_KPI__.referenceMetrics)
      ? window.__V83_AUDIT_KPI__.referenceMetrics(db) : null;
    return {
      cashToday: g('cashToday'),
      rVentas: g('rVentas'),
      rVentaTot: g('rVentaTot') || g('rVentas'),
      rCobroTot: g('rCobroTot'),
      rCobroEf: g('rCobroEf'),
      rCobroTrReg: g('rCobroTrReg'),
      rCobroTrSs: g('rCobroTrSs'),
      debtTotal: g('debtTotal'),
      opBolsasVend: g('opBolsasVend'),
      opBagReserve: g('opBagReserve'),
      stCubo: g('stCubo'),
      stCil: g('stCil'),
      sales: (db.sales || []).length,
      stockCubo: db.stock && db.stock.Cubo,
      reportMonth: (document.getElementById('reportMonth') || {}).value,
      reportMode: (document.getElementById('reportMode') || {}).value,
      auditReady: !!(window.__V83_AUDIT_KPI__),
      renderAudit: !!(window.render && window.render.__v83AuditRef),
      saveAudit: !!(window.save && window.save.__v83AuditRef),
      ref
    };
  });
}

function deltaMoney(after, before) {
  return parseMoney(after) - parseMoney(before);
}

function check(name, ok, detail) {
  return { name, status: ok ? 'PASS' : 'FAIL', detail: detail || '' };
}

async function setMonthFilter(page) {
  await page.evaluate(() => {
    const mode = document.getElementById('reportMode');
    const month = document.getElementById('reportMonth');
    if (mode) mode.value = 'month';
    if (month) month.value = (typeof today === 'function' ? today() : '2026-12-05').slice(0, 7);
    if (typeof toggleReportControls === 'function') toggleReportControls();
    if (typeof window.render === 'function') window.render();
  });
  await page.waitForTimeout(400);
}

async function fillSaleForm(page, { client, qty, price, pay, paid, tipo }) {
  await page.evaluate(({ client, qty, price, pay, paid, tipo }) => {
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v); };
    set('saleDate', today());
    set('saleClient', client);
    set('saleQty', qty);
    set('salePrice', price);
    if (paid != null) set('salePaid', paid);
    document.querySelectorAll('[data-pay]').forEach(el => el.classList.remove('active'));
    const payEl = document.querySelector(`[data-pay="${pay}"]`);
    if (payEl) payEl.classList.add('active');
    document.querySelectorAll('[data-sale-type]').forEach(el => el.classList.remove('active'));
    const t = document.querySelector(`[data-sale-type="${tipo}"]`) || document.querySelector(`[data-sale-type="${String(tipo).toLowerCase()}"]`);
    if (t) t.classList.add('active');
    if (typeof calcSale === 'function') calcSale();
  }, { client, qty, price, pay, paid, tipo });
}

async function clickSaveSale(page) {
  // Prefer venta-specific button; never match "Guardar gasto" / mantenimiento.
  const clicked = await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('button'));
    const saleBtn = btns.find(x => /guardar\s*venta|registrar\s*venta|💾\s*guardar(?!\s*gasto)/i.test(x.textContent || '')
      && !/gasto|manten|mant|produc/i.test(x.textContent || ''));
    if (saleBtn) { saleBtn.click(); return 'btn:' + (saleBtn.textContent || '').trim(); }
    if (typeof saveSale === 'function') { saveSale(); return 'fn:saveSale'; }
    return false;
  });
  await page.waitForTimeout(700);
  return clicked;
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
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message || e)));

  const matrix = [];
  const scenarios = [];

  await page.goto(`http://127.0.0.1:${APP}/?safeTest=1`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.__hielitosOK && typeof db === 'object', null, { timeout: 60000 });
  await page.waitForTimeout(3600); // allow outermost audit wraps (up to 3500ms)

  await setMonthFilter(page);
  let s0 = await snap(page);
  matrix.push(check('audit_kpi_ready', s0.auditReady, 'window.__V83_AUDIT_KPI__'));
  matrix.push(check('render_outermost_audit', s0.renderAudit, 'render.__v83AuditRef'));
  matrix.push(check('save_outermost_audit', s0.saveAudit, 'save.__v83AuditRef'));
  matrix.push(check('ui_matches_reference_initial',
    s0.ref && Math.abs(parseMoney(s0.cashToday) - s0.ref.cashToday) < 0.02
      && Math.abs(parseMoney(s0.rVentaTot) - s0.ref.ventasBrutas) < 0.02,
    `cash=${s0.cashToday} ref=${s0.ref && s0.ref.cashToday}; ventas=${s0.rVentaTot} ref=${s0.ref && s0.ref.ventasBrutas}`
  ));

  // --- A) Venta contado efectivo cliente regular ---
  {
    const before = await snap(page);
    await fillSaleForm(page, { client: 'Cliente Audit Regular', qty: 2, price: 30, pay: 'Efectivo', paid: 60, tipo: 'Cubo' });
    await clickSaveSale(page);
    const after = await snap(page);
    const dCash = deltaMoney(after.cashToday, before.cashToday);
    const dVentas = deltaMoney(after.rVentaTot, before.rVentaTot);
    const dCobros = deltaMoney(after.rCobroTot, before.rCobroTot);
    const dBags = (+after.opBolsasVend || 0) - (+before.opBolsasVend || 0);
    const dStock = (before.stockCubo || 0) - (after.stockCubo || 0);
    const row = {
      id: 'A_cash_regular',
      title: 'Venta efectivo cliente regular (contado)',
      before, after,
      expected: { dCash: 60, dVentas: 60, dCobros: 60, dBags: 2, dStock: 2 },
      obtained: { dCash, dVentas, dCobros, dBags, dStock },
      vsRef: after.ref && {
        cashOk: Math.abs(parseMoney(after.cashToday) - after.ref.cashToday) < 0.02,
        ventasOk: Math.abs(parseMoney(after.rVentaTot) - after.ref.ventasBrutas) < 0.02,
        cobrosOk: Math.abs(parseMoney(after.rCobroTot) - after.ref.cobrosTotal) < 0.02
      }
    };
    row.status = (dCash === 60 && dVentas === 60 && dCobros === 60 && dBags === 2 && dStock === 2
      && row.vsRef && row.vsRef.cashOk && row.vsRef.ventasOk && row.vsRef.cobrosOk) ? 'PASS' : 'FAIL';
    scenarios.push(row);
    matrix.push(check(row.id, row.status === 'PASS', JSON.stringify(row.obtained)));
  }

  // --- B) Edición cantidad 2→4 (pagado 60 → deuda 60; ventas +60; cobros 0) ---
  {
    const before = await snap(page);
    const edit = await page.evaluate(() => {
      const i = (db.sales || []).length - 1;
      const s = db.sales[i];
      if (!s) return { ok: false };
      // Use commitInlineEdit path fields if possible; else mutate + save like UI commit
      s.qty = 4; s.price = 30; s.total = 120; s.__editedAt = Date.now();
      if (typeof reconcileSalePayments === 'function') reconcileSalePayments(s);
      if (typeof syncSalePayField === 'function') syncSalePayField(s);
      if (typeof recalcStock === 'function') recalcStock();
      if (typeof applyReserveForSale === 'function') applyReserveForSale(s, 'edit');
      if (typeof save === 'function') save();
      return { ok: true, paid: s.paid, debt: s.debt, total: s.total, qty: s.qty };
    });
    await page.waitForTimeout(500);
    const after = await snap(page);
    const dVentas = deltaMoney(after.rVentaTot, before.rVentaTot);
    const dCobros = deltaMoney(after.rCobroTot, before.rCobroTot);
    const dCash = deltaMoney(after.cashToday, before.cashToday);
    const dBags = (+after.opBolsasVend || 0) - (+before.opBolsasVend || 0);
    const dStock = (before.stockCubo || 0) - (after.stockCubo || 0);
    const dDebt = deltaMoney(after.debtTotal, before.debtTotal);
    const row = {
      id: 'B_edit_qty_paid_partial',
      title: 'Editar qty 2→4 sin nuevo cobro',
      edit, before, after,
      expected: { dVentas: 60, dCobros: 0, dCash: 0, dBags: 2, dStock: 2, dDebt: 60 },
      obtained: { dVentas, dCobros, dCash, dBags, dStock, dDebt }
    };
    row.status = (dVentas === 60 && dCobros === 0 && dCash === 0 && dBags === 2 && dStock === 2 && dDebt === 60) ? 'PASS' : 'FAIL';
    scenarios.push(row);
    matrix.push(check(row.id, row.status === 'PASS', JSON.stringify(row.obtained)));
  }

  // --- C) Venta crédito (Debe) ---
  {
    const before = await snap(page);
    await fillSaleForm(page, { client: 'Cliente Credito Audit', qty: 3, price: 30, pay: 'Debe', paid: 0, tipo: 'Cubo' });
    await clickSaveSale(page);
    const after = await snap(page);
    const dVentas = deltaMoney(after.rVentaTot, before.rVentaTot);
    const dCobros = deltaMoney(after.rCobroTot, before.rCobroTot);
    const dCash = deltaMoney(after.cashToday, before.cashToday);
    const dDebt = deltaMoney(after.debtTotal, before.debtTotal);
    const dStock = (before.stockCubo || 0) - (after.stockCubo || 0);
    const row = {
      id: 'C_credit_sale',
      title: 'Venta a crédito (Debe)',
      expected: { dVentas: 90, dCobros: 0, dCash: 0, dDebt: 90, dStock: 3 },
      obtained: {
        dVentas, dCobros, dCash, dDebt, dStock
      }
    };
    row.status = (dVentas === 90 && dCobros === 0 && dCash === 0 && dDebt === 90 && dStock === 3) ? 'PASS' : 'FAIL';
    scenarios.push(row);
    matrix.push(check(row.id, row.status === 'PASS', JSON.stringify(row.obtained)));
  }

  // --- D) Cobro posterior de la venta a crédito ---
  {
    const before = await snap(page);
    const cobro = await page.evaluate(() => {
      const i = (db.sales || []).findIndex(s => s && s.client === 'Cliente Credito Audit' && (+s.debt || 0) > 0);
      if (i < 0) return { ok: false, reason: 'sale_not_found' };
      const s = db.sales[i];
      const debt = +s.debt || 0;
      // Prefer real modal path (lexical __cobroCtx). Avoid window.__cobroCtx-only.
      if (typeof openCobroVentaModal === 'function') openCobroVentaModal(i);
      const fecha = document.getElementById('cobroFecha');
      const monto = document.getElementById('cobroMonto');
      if (fecha) fecha.value = today();
      if (monto) monto.value = String(debt);
      // select Efectivo in modal
      if (typeof selectCobroMethod === 'function') selectCobroMethod('Efectivo');
      else {
        const ef = document.getElementById('cobroChoiceEfectivo');
        if (ef) ef.click();
      }
      if (typeof confirmCobroVenta === 'function') {
        try { confirmCobroVenta(); return { ok: true, mode: 'confirm', amount: debt }; }
        catch (e) { /* fall through */ }
      }
      // fallback: mutate payments + save
      s.payments = Array.isArray(s.payments) ? s.payments : [];
      s.payments.push({ ts: Date.now(), date: today(), amount: debt, method: 'Efectivo', note: 'cobro' });
      if (typeof reconcileSalePayments === 'function') reconcileSalePayments(s);
      s.lastPayDate = today(); s.lastPayMethod = 'Efectivo';
      if (typeof save === 'function') save();
      return { ok: true, mode: 'fallback', amount: debt };
    });
    await page.waitForTimeout(600);
    const after = await snap(page);
    const dVentas = deltaMoney(after.rVentaTot, before.rVentaTot);
    const dCobros = deltaMoney(after.rCobroTot, before.rCobroTot);
    const dCash = deltaMoney(after.cashToday, before.cashToday);
    const dDebt = deltaMoney(after.debtTotal, before.debtTotal);
    const dStock = (before.stockCubo || 0) - (after.stockCubo || 0);
    const row = {
      id: 'D_collect_credit',
      title: 'Cobro posterior de venta a crédito',
      cobro,
      expected: { dVentas: 0, dCobros: 90, dCash: 90, dDebt: -90, dStock: 0 },
      obtained: { dVentas, dCobros, dCash, dDebt, dStock }
    };
    row.status = (dVentas === 0 && dCobros === 90 && dCash === 90 && dDebt === -90 && dStock === 0) ? 'PASS' : 'FAIL';
    scenarios.push(row);
    matrix.push(check(row.id, row.status === 'PASS', JSON.stringify(row.obtained)));
  }

  // --- E) Transferencia cliente regular ---
  {
    const before = await snap(page);
    await fillSaleForm(page, { client: 'Cliente Transf Audit', qty: 1, price: 40, pay: 'Transferencia', paid: 40, tipo: 'Cilindro' });
    await clickSaveSale(page);
    const after = await snap(page);
    const dVentas = deltaMoney(after.rVentaTot, before.rVentaTot);
    const dTr = deltaMoney(after.rCobroTrReg, before.rCobroTrReg);
    const dCash = deltaMoney(after.cashToday, before.cashToday);
    const dStockCil = (before.stCil ? +before.stCil : before.ref && before.ref.stock.Cilindro) - (after.stCil ? +after.stCil : 0);
    const row = {
      id: 'E_transfer_regular',
      title: 'Venta transferencia cliente regular',
      expected: { dVentas: 40, dTr: 40, dCash: 40 },
      obtained: {
        dVentas, dTr, dCash,
        dStockCil: (s0.stockCubo, (await page.evaluate(() => {
          // recompute from snap fields
          return null;
        })))
      }
    };
    // stock cilindro from snaps
    const stockDeltaCil = (+before.stCil || 0) - (+after.stCil || 0);
    row.obtained.dStockCil = stockDeltaCil;
    row.status = (dVentas === 40 && dTr === 40 && dCash === 40 && stockDeltaCil === 1) ? 'PASS' : 'FAIL';
    scenarios.push(row);
    matrix.push(check(row.id, row.status === 'PASS', JSON.stringify(row.obtained)));
  }

  // --- F) Cambio de mes no altera stock ni saldos de corte ---
  {
    const before = await snap(page);
    await page.evaluate(() => {
      const mode = document.getElementById('reportMode');
      const month = document.getElementById('reportMonth');
      if (mode) mode.value = 'month';
      if (month) month.value = '2026-11';
      if (typeof toggleReportControls === 'function') toggleReportControls();
      if (typeof window.render === 'function') window.render();
    });
    await page.waitForTimeout(400);
    const nov = await snap(page);
    await page.evaluate(() => {
      const month = document.getElementById('reportMonth');
      if (month) month.value = today().slice(0, 7);
      if (typeof window.render === 'function') window.render();
    });
    await page.waitForTimeout(400);
    const back = await snap(page);
    const row = {
      id: 'F_month_filter_preserves_stock',
      title: 'Filtro mes no cambia stock físico',
      expected: { stockSame: true, cashTodaySame: true },
      obtained: {
        stockBefore: before.stockCubo,
        stockNov: nov.stockCubo,
        stockBack: back.stockCubo,
        cashBefore: before.cashToday,
        cashNov: nov.cashToday,
        cashBack: back.cashToday
      }
    };
    row.status = (before.stockCubo === nov.stockCubo && nov.stockCubo === back.stockCubo
      && parseMoney(before.cashToday) === parseMoney(nov.cashToday)
      && parseMoney(nov.cashToday) === parseMoney(back.cashToday)) ? 'PASS' : 'FAIL';
    scenarios.push(row);
    matrix.push(check(row.id, row.status === 'PASS', JSON.stringify(row.obtained)));
  }

  // --- G) Secuencia sin recarga: gasto + UI vs referencia ---
  {
    const before = await snap(page);
    await page.evaluate(() => {
      const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v); };
      set('expDate', today());
      set('expProv', 'Gasolina Audit');
      set('expAmount', '100');
      const meth = document.getElementById('expMethod');
      if (meth) meth.value = 'Efectivo';
      if (typeof saveExpense === 'function') saveExpense();
    });
    await page.waitForTimeout(500);
    const after = await snap(page);
    const row = {
      id: 'G_expense_cash',
      title: 'Gasto efectivo impacta referencia utilidad',
      beforeRefUtil: before.ref && before.ref.utilidad,
      afterRefUtil: after.ref && after.ref.utilidad,
      expectedDeltaUtil: -100
    };
    const dUtil = (after.ref && before.ref) ? +(after.ref.utilidad - before.ref.utilidad).toFixed(2) : null;
    row.obtainedDeltaUtil = dUtil;
    row.status = (dUtil === -100) ? 'PASS' : 'FAIL';
    scenarios.push(row);
    matrix.push(check(row.id, row.status === 'PASS', String(dUtil)));
  }

  // --- H) Desktop viewport second session ---
  {
    const desk = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const p2 = await desk.newPage();
    await p2.goto(`http://127.0.0.1:${APP}/?safeTest=1`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await p2.waitForFunction(() => window.__hielitosOK && typeof db === 'object', null, { timeout: 60000 });
    await p2.waitForTimeout(3600);
    const sDesk = await snap(p2);
    const row = {
      id: 'H_desktop_session_audit',
      title: 'Sesión escritorio carga audit KPI',
      status: (sDesk.auditReady && sDesk.renderAudit) ? 'PASS' : 'FAIL',
      detail: { auditReady: sDesk.auditReady, renderAudit: sDesk.renderAudit }
    };
    scenarios.push(row);
    matrix.push(check(row.id, row.status === 'PASS', JSON.stringify(row.detail)));
    await desk.close();
  }

  // Reload persistence check on same page context
  {
    const beforeReload = await snap(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => window.__hielitosOK && typeof db === 'object', null, { timeout: 60000 });
    await page.waitForTimeout(3600);
    await setMonthFilter(page);
    const afterReload = await snap(page);
    const row = {
      id: 'I_reload_keeps_sales',
      title: 'Tras recargar (SAFE_TEST mock) ventas siguen presentes',
      beforeSales: beforeReload.sales,
      afterSales: afterReload.sales,
      status: (afterReload.sales >= beforeReload.sales && afterReload.auditReady) ? 'PASS' : 'FAIL'
    };
    scenarios.push(row);
    matrix.push(check(row.id, row.status === 'PASS', `sales ${beforeReload.sales}->${afterReload.sales}`));
  }

  const pass = matrix.filter(x => x.status === 'PASS').length;
  const fail = matrix.filter(x => x.status === 'FAIL').length;
  const report = {
    at: new Date().toISOString(),
    environment: 'SAFE_TEST isolated mock API — no prod writes',
    viewport: 'mobile 390x844 Safari-like + desktop 1280x800',
    errors,
    summary: { pass, fail, total: matrix.length, allPass: fail === 0 },
    matrix,
    scenarios
  };
  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ summary: report.summary, matrix }, null, 2));
  await browser.close();
  api.close();
  app.close();
  process.exit(fail === 0 ? 0 : 2);
}

main().catch(e => { console.error(e); process.exit(1); });
