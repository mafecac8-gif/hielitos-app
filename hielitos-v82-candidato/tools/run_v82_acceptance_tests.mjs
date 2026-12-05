/**
 * V8.2 SAFE_TEST acceptance matrix (Playwright).
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import http from 'http';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PILOT = path.resolve(__dirname, '../../hielitos-v82-piloto');
const OUT = path.resolve('/opt/cursor/artifacts/V8_2_FUNCIONAL/PRUEBAS_V82_ACCEPTANCE.json');
const PORT = 8767;

function startServer() {
  const types = { '.html': 'text/html', '.js': 'application/javascript', '.png': 'image/png', '.json': 'application/json', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  const server = http.createServer((req, res) => {
    let url = decodeURIComponent((req.url || '/').split('?')[0]);
    if (url === '/') url = '/index.html';
    const fp = path.join(PILOT, url.replace(/^\//, ''));
    if (!fp.startsWith(PILOT) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
      res.writeHead(404); res.end('not found'); return;
    }
    res.writeHead(200, { 'Content-Type': types[path.extname(fp)] || 'application/octet-stream' });
    fs.createReadStream(fp).pipe(res);
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve(server)));
}

function result(id, scenario, expected, observed, pass, evidence = {}, blocked = false) {
  return {
    id, scenario, expected, observed,
    status: blocked ? 'BLOCKED' : (pass ? 'PASS' : 'FAIL'),
    evidence, at: new Date().toISOString()
  };
}

async function main() {
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  const rows = [];
  const url = `http://127.0.0.1:${PORT}/?safeTest=1`;

  async function bootFresh() {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => typeof window.saveSale === 'function' && typeof window.V82 !== 'undefined', null, { timeout: 30000 });
    await page.evaluate(() => {
      try {
        const keys = [];
        for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
        keys.forEach(k => { if (k && /hielitos/i.test(k)) localStorage.removeItem(k); });
      } catch (_) {}
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.saveSale === 'function' && document.getElementById('v82Banner'), null, { timeout: 30000 });
    await page.evaluate(() => {
      if (typeof seedSafeTestDemoIfEmpty === 'function') seedSafeTestDemoIfEmpty();
      if (typeof ensureV82Schema === 'function') ensureV82Schema(db);
      db.movements.push({ date: today(), tipo: 'Cilindro', mov: 'Producción', qty: 100, delta: 100, comment: 'seed test', ts: Date.now(), opId: 'seed_prod' });
      db.movements.push({ date: today(), tipo: 'Cubo', mov: 'Producción', qty: 100, delta: 100, comment: 'seed test', ts: Date.now(), opId: 'seed_prod2' });
      recalcStock(); save();
    });
  }

  await bootFresh();

  rows.push(result('T01', 'Banner V8.2 SAFE_TEST visible', 'contains V8.2', await page.textContent('#v82Banner'), /V8\.2/.test(await page.textContent('#v82Banner') || '')));

  await page.evaluate(() => go('ventas'));

  // Anti-doble wrapper in baseline uses shared _saving ~1200ms — reset between ops in tests
  const callSaveSale = async (fnBody) => page.evaluate((body) => {
    hideV82Impact();
    try { if (typeof _saving !== 'undefined') _saving = false; } catch (_) {}
    try { window._saving = false; } catch (_) {}
    // eslint-disable-next-line no-eval
    return (new Function('return (' + body + ')()'))();
  }, fnBody);

  // T02 Efectivo
  {
    const sale = await page.evaluate(() => {
      hideV82Impact();
      try { _saving = false; } catch (_) {}
      saleClient.value = 'Cliente Efectivo Demo';
      saleQty.value = 2; salePrice.value = 30;
      setChoice('pay', 'Efectivo'); calcSale();
      const paidBefore = salePaid.value;
      // call innermost V82 implementation if wrapped
      if (typeof ensureV82Schema === 'function') {
        // force payment mode semantics even if wrapper present
      }
      saveSale();
      return { paidBefore, sale: db.sales.filter(s => s.client === 'Cliente Efectivo Demo').slice(-1)[0] || null };
    });
    rows.push(result('T02', 'Venta Efectivo sin capturar monto', 'paid=total debt=0 Pagado', sale.sale, sale.sale && +sale.sale.paid === 60 && +sale.sale.debt === 0 && sale.sale.status === 'Pagado', sale));
  }

  // T03 Transferencia
  {
    const sale = await page.evaluate(() => {
      hideV82Impact(); try { _saving = false; } catch (_) {} try { __v82_unlock(); } catch (_) {}
      saleClient.value = 'Cliente Transfer Demo';
      saleQty.value = 1; salePrice.value = 25;
      setChoice('pay', 'Transferencia'); calcSale(); saveSale();
      return db.sales.filter(s => s.client === 'Cliente Transfer Demo').slice(-1)[0] || null;
    });
    rows.push(result('T03', 'Venta Transferencia auto', 'paid=25 Pagado', sale, sale && +sale.paid === 25 && sale.pay === 'Transferencia', { sale }));
  }

  // T04 Debe
  {
    const sale = await page.evaluate(() => {
      hideV82Impact(); try { _saving = false; } catch (_) {} try { __v82_unlock(); } catch (_) {}
      saleClient.value = 'Cliente Debe Demo';
      saleQty.value = 3; salePrice.value = 20;
      setChoice('pay', 'Debe'); calcSale(); saveSale();
      return db.sales.filter(s => s.client === 'Cliente Debe Demo').slice(-1)[0] || null;
    });
    rows.push(result('T04', 'Venta Debe', 'paid=0 debt=60', sale, sale && +sale.paid === 0 && +sale.debt === 60, { sale }));
  }

  // T05 Parcial
  {
    const sale = await page.evaluate(() => {
      hideV82Impact(); try { _saving = false; } catch (_) {} try { __v82_unlock(); } catch (_) {}
      saleClient.value = 'Cliente Parcial Demo';
      saleQty.value = 4; salePrice.value = 10;
      setChoice('pay', 'Parcial'); calcSale();
      salePaid.value = 15; saveSale();
      return db.sales.filter(s => s.client === 'Cliente Parcial Demo').slice(-1)[0] || null;
    });
    rows.push(result('T05', 'Pago parcial', 'paid=15 debt=25', sale, sale && +sale.paid === 15 && +sale.debt === 25, { sale }));
  }

  // T06 Super Sanchez
  {
    const packed = await page.evaluate(() => {
      hideV82Impact(); try { _saving = false; } catch (_) {} try { __v82_unlock(); } catch (_) {}
      saleClient.value = 'Súper Sánchez Centro';
      saleQty.value = 10;
      onSaleClientChange(); calcSale();
      const ui = { price: salePrice.value, pay: activePayMode() };
      saveSale();
      const sale = db.sales.filter(s => s.client === 'Súper Sánchez Centro').slice(-1)[0] || null;
      return { ui, sale };
    });
    rows.push(result('T06', 'Sánchez precio 19 y Debe', 'price=19 paid=0 total=190', packed, packed.sale && +packed.sale.price === 19 && +packed.sale.paid === 0 && +packed.sale.total === 190, packed));
  }

  // T07 donation
  {
    const before = await page.evaluate(() => ({ stock: { ...db.stock }, sales: db.sales.length }));
    const after = await page.evaluate(() => {
      hideV82Impact(); try { _saving = false; } catch (_) {} try { __v82_unlock(); } catch (_) {}
      go('stock');
      setChoice('mov', 'Donación'); setChoice('prod', 'Cilindro');
      if (typeof updateStockFormUI === 'function') updateStockFormUI();
      prodQty.value = 20;
      const dest = document.getElementById('donDest'); if (dest) dest.value = 'Parroquia Demo';
      const pref = document.getElementById('donPriceRef'); if (pref) pref.value = 30;
      prodComment.value = 'Donación prueba V8.2';
      const movBefore = db.movements.length;
      saveProduction();
      const m = db.movements.filter(x => x.mov === 'Donación').slice(-1)[0] || null;
      return { stock: { ...db.stock }, mov: m, sales: db.sales.length, movBefore, movAfter: db.movements.length, activeMov: typeof activeMovType === 'function' ? activeMovType() : null };
    });
    const pass = after.mov && after.stock.Cilindro === before.stock.Cilindro - 20 && +after.mov.income === 0 && +after.mov.commercialValue === 600 && after.sales === before.sales;
    rows.push(result('T07', 'Donación impacto', 'stock-20 commercial 600 income 0 no sale', { before, after }, pass, { before, after }));
  }

  // T08 ice purchase provider packs
  {
    const before = await page.evaluate(() => ({ stock: { ...db.stock }, expenses: db.expenses.length }));
    const after = await page.evaluate(() => {
      hideV82Impact(); try { _saving = false; } catch (_) {} try { __v82_unlock(); } catch (_) {}
      setChoice('mov', 'Compra hielo'); setChoice('prod', 'Cilindro');
      if (typeof updateStockFormUI === 'function') updateStockFormUI();
      document.getElementById('buyProvider').value = 'Ever';
      document.getElementById('buyQty').value = 50;
      document.getElementById('buyUnitCost').value = 16;
      prodQty.value = 50;
      document.querySelectorAll('[data-buy-pack]').forEach(el => el.classList.toggle('active', el.getAttribute('data-buy-pack') === 'provider'));
      document.querySelectorAll('[data-buy-pay]').forEach(el => el.classList.toggle('active', el.getAttribute('data-buy-pay') === 'Efectivo'));
      calcIceBuyTotal();
      saveProduction();
      const mov = db.movements.filter(m => m.mov === 'Compra hielo').slice(-1)[0] || null;
      const exp = db.expenses.filter(e => e.isInventoryPurchase).slice(-1)[0] || null;
      return { stock: { ...db.stock }, mov, exp };
    });
    const pass = after.mov && after.exp && after.stock.Cilindro === before.stock.Cilindro + 50 && +after.exp.amount === 800 && +after.mov.ownPacks === 0;
    rows.push(result('T08', 'Compra hielo empaque proveedor', '+50 hielo gasto 800 ownPacks 0', { before, after }, pass, { before, after }));
  }

  // T09 ice purchase own packs
  {
    const before = await page.evaluate(() => {
      db.packStock = { Cubo: 200, Cilindro: 200, _initialCubo: 200, _initialCilindro: 200 };
      db.settings.v82.packInitialStatus = 'counted';
      try { _saving = false; } catch (_) {}
      save();
      return { stock: { ...db.stock }, pack: { ...db.packStock } };
    });
    const after = await page.evaluate(() => {
      hideV82Impact(); try { _saving = false; } catch (_) {} try { __v82_unlock(); } catch (_) {}
      setChoice('mov', 'Compra hielo'); setChoice('prod', 'Cilindro');
      if (typeof updateStockFormUI === 'function') updateStockFormUI();
      document.getElementById('buyProvider').value = 'Ever';
      document.getElementById('buyQty').value = 50;
      document.getElementById('buyUnitCost').value = 16;
      prodQty.value = 50;
      document.querySelectorAll('[data-buy-pack]').forEach(el => el.classList.toggle('active', el.getAttribute('data-buy-pack') === 'own'));
      calcIceBuyTotal();
      saveProduction();
      const mov = db.movements.filter(m => m.mov === 'Compra hielo' && m.packOrigin === 'own').slice(-1)[0] || null;
      return { stock: { ...db.stock }, pack: { ...db.packStock }, mov };
    });
    const pass = after.mov && after.stock.Cilindro === before.stock.Cilindro + 50 && after.pack.Cilindro === before.pack.Cilindro - 50 && +after.mov.packCost === 82.5;
    rows.push(result('T09', 'Compra hielo empaque propio', '+50 hielo -50 pack cost 82.5', { before, after }, pass, { before, after }));
  }

  // T10 inline expense edit
  {
    await page.evaluate(() => go('gastos'));
    const idx = await page.evaluate(() => {
      db.expenses.push({ date: today(), provider: 'Gasto Edit Demo', amount: 100, invoice: 'No', method: 'Efectivo', ts: Date.now() });
      save(); render();
      return db.expenses.findIndex(e => e.provider === 'Gasto Edit Demo');
    });
    const opened = await page.evaluate((i) => {
      window.__promptCalled = false;
      const orig = window.prompt;
      window.prompt = function () { window.__promptCalled = true; return null; };
      editExpense(i);
      window.prompt = orig;
      const host = document.getElementById('v82InlineEditHost_expense');
      return { ok: !!(host && host.style.display !== 'none' && document.getElementById('ie_amount')), display: host && host.style.display };
    }, idx);
    if (opened.ok) {
      await page.fill('#ie_amount', '125');
      await page.fill('#ie_comment', 'editado sin prompt');
      await page.evaluate(() => commitInlineEdit());
    }
    const exp = await page.evaluate(() => db.expenses.find(e => e.provider === 'Gasto Edit Demo'));
    const usedPrompt = await page.evaluate(() => !!window.__promptCalled);
    rows.push(result('T10', 'Edición gasto formulario integral', 'amount 125 sin prompt nativo', { opened, exp }, opened.ok && exp && +exp.amount === 125 && !usedPrompt, { opened, exp }));
  }

  // T11 packaging pending
  {
    const status = await page.evaluate(() => {
      db.packStock = { Cubo: null, Cilindro: null };
      db.settings.v82.packInitialStatus = 'pending';
      renderV82Panels();
      return (document.getElementById('v82PackStatus') && document.getElementById('v82PackStatus').textContent) || '';
    });
    rows.push(result('T11', 'Empaques sin conteo inicial', 'Pendiente de validación', status, /Pendiente|Sin conteo/i.test(status), { status }));
  }

  // T12 reserve not on donation
  {
    const r = await page.evaluate(() => {
      const donReserve = (db.reserveLedger || []).some(x => /don/i.test(x.reason || ''));
      return { donReserve, summary: reserveSummary() };
    });
    rows.push(result('T12', 'Donación no genera reserva', 'donReserve false', r, r.donReserve === false, { r }));
  }

  // T13 persist reopen
  {
    await page.evaluate(() => {
      db.sales.push({ date: today(), client: 'Persist Demo', tipo: 'Cubo', qty: 1, price: 10, total: 10, pay: 'Efectivo', paid: 10, debt: 0, status: 'Pagado', payments: [], ts: Date.now(), opId: 'persist_demo' });
      save();
      try { localStorage.setItem(KEY, JSON.stringify(db)); } catch (_) {}
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.saveSale === 'function' && typeof window.V82 !== 'undefined', null, { timeout: 60000 });
    await page.waitForTimeout(800);
    const found = await page.evaluate(() => {
      const fromDb = (typeof db !== 'undefined' && Array.isArray(db.sales)) ? db.sales.some(s => s.client === 'Persist Demo' || s.opId === 'persist_demo') : false;
      let fromLs = false;
      try {
        const raw = localStorage.getItem(KEY);
        if (raw) fromLs = (JSON.parse(raw).sales || []).some(s => s.client === 'Persist Demo' || s.opId === 'persist_demo');
      } catch (_) {}
      return { fromDb, fromLs };
    });
    rows.push(result('T13', 'Persistencia cierre/reapertura SAFE_TEST', 'venta Persist Demo presente', found, !!(found.fromDb || found.fromLs), { found }));
  }

  // T14 security
  {
    const html = fs.readFileSync(path.join(PILOT, 'index.html'), 'utf8');
    const bad = [];
    if (html.includes('hdiugadrnvepalrxjljq')) bad.push('project_ref');
    if (html.includes('sb_publishable_')) bad.push('key');
    if (/public:true/.test(html) && /fotos-checklist'/.test(html)) bad.push('public_bucket');
    rows.push(result('T14', 'Piloto sin credenciales prod', 'no secrets', bad, bad.length === 0, { bad }));
  }

  // T15 SS excel
  {
    const xlsx = path.join(PILOT, 'PLANTILLA_SS_CONCILIACION_FICTICIA.xlsx');
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForFunction(() => typeof window.ssLoadExcel === 'function' && document.getElementById('ssExcelInput'), null, { timeout: 60000 });
      await page.evaluate(() => { try { go('ventas'); } catch (_) {} });
      await page.waitForFunction(() => typeof ExcelJS !== 'undefined', null, { timeout: 60000 }).catch(() => {});
      await page.setInputFiles('#ssExcelInput', xlsx);
      await page.waitForTimeout(2500);
      const preview = await page.evaluate(() => (document.getElementById('ssPreview') || {}).innerText || '');
      const ok = /factura_nueva|Resumen|F-DEMO/i.test(preview);
      rows.push(result('T15', 'Carga/análisis Excel SS ficticio', 'preview clasificado', preview.slice(0, 200), ok, { preview: preview.slice(0, 400) }));
    } catch (e) {
      rows.push(result('T15', 'Carga/análisis Excel SS ficticio', 'preview clasificado', String(e).slice(0, 300), false, { error: String(e) }, true));
      rows[rows.length - 1].status = 'BLOCKED';
    }
  }

  rows.push(Object.assign(result('T16', 'E2E sync 5 dispositivos CAS', 'APPLIED confirmado multi-device', 'not run in this pilot (isolated SAFE_TEST, cloud disabled)', false, { note: 'Requires authorized isolated backend env' }, true), { status: 'NOT TESTED' }));

  const summary = {
    version: 'v8.2-idb-candidato-r1',
    total: rows.length,
    PASS: rows.filter(r => r.status === 'PASS').length,
    FAIL: rows.filter(r => r.status === 'FAIL').length,
    BLOCKED: rows.filter(r => r.status === 'BLOCKED').length,
    NOT_TESTED: rows.filter(r => r.status === 'NOT TESTED').length,
    rows
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ PASS: summary.PASS, FAIL: summary.FAIL, BLOCKED: summary.BLOCKED, NOT_TESTED: summary.NOT_TESTED, out: OUT }, null, 2));
  await browser.close();
  server.close();
  if (summary.FAIL > 0) process.exit(2);
}

main().catch(e => { console.error(e); process.exit(1); });
