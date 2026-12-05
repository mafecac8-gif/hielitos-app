/**
 * V8.2.1 acceptance — real UI clicks (not only direct JS calls).
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import http from 'http';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PILOT = path.resolve(__dirname, '../../hielitos-v821-piloto');
const OUT = '/opt/cursor/artifacts/V8_2_1_FUNCIONAL/PRUEBAS_V821_ACCEPTANCE.json';
const SHOTS = '/opt/cursor/artifacts/V8_2_1_FUNCIONAL/screenshots';
const PORT = 8795;

function startServer() {
  const types = { '.html': 'text/html', '.js': 'application/javascript', '.png': 'image/png', '.json': 'application/json', '.xlsx': 'application/octet-stream' };
  const server = http.createServer((req, res) => {
    let url = decodeURIComponent((req.url || '/').split('?')[0]);
    if (url === '/') url = '/index.html';
    const fp = path.join(PILOT, url.replace(/^\//, ''));
    if (!fp.startsWith(PILOT) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) { res.writeHead(404); res.end('no'); return; }
    res.writeHead(200, { 'Content-Type': types[path.extname(fp)] || 'application/octet-stream' });
    fs.createReadStream(fp).pipe(res);
  });
  return new Promise(r => server.listen(PORT, '127.0.0.1', () => r(server)));
}

function result(id, scenario, expected, observed, pass, evidence = {}, blocked = false) {
  return { id, scenario, expected, observed, status: blocked ? 'BLOCKED' : (pass ? 'PASS' : 'FAIL'), evidence, at: new Date().toISOString() };
}

async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  const rows = [];
  const url = `http://127.0.0.1:${PORT}/?safeTest=1`;

  async function fresh(viewport) {
    const page = await browser.newPage({ viewport });
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(() => typeof window.V821 !== 'undefined' && typeof window.v821RebindChoices === 'function', null, { timeout: 30000 });
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      try {
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const k = localStorage.key(i);
          if (k && /hielitos/i.test(k)) localStorage.removeItem(k);
        }
      } catch (_) {}
    });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof window.V821 !== 'undefined', null, { timeout: 30000 });
    await page.waitForTimeout(1000);
    await page.evaluate(() => {
      if (typeof ensureV82Schema === 'function') ensureV82Schema(db);
      db.movements.push({ date: today(), tipo: 'Cilindro', mov: 'Producción', qty: 100, delta: 100, comment: 'seed', ts: Date.now(), opId: 'seed1' });
      db.movements.push({ date: today(), tipo: 'Cubo', mov: 'Producción', qty: 100, delta: 100, comment: 'seed', ts: Date.now(), opId: 'seed2' });
      if (typeof recalcStock === 'function') recalcStock();
      if (typeof save === 'function') save();
      if (typeof v821RebindChoices === 'function') v821RebindChoices();
    });
    return page;
  }

  // V82-001 / V82-002 mobile UI clicks
  {
    const page = await fresh({ width: 390, height: 844 });
    await page.evaluate(() => goV821('ventas'));
    await page.waitForTimeout(400);
    // scroll pay into view above nav
    await page.evaluate(() => {
      const el = document.querySelector('#ventas [data-pay="Transferencia"]');
      if (el) el.scrollIntoView({ block: 'center' });
    });
    await page.waitForTimeout(200);
    await page.locator('#ventas [data-pay="Transferencia"]').click({ force: false });
    await page.waitForTimeout(150);
    let active = await page.evaluate(() => [...document.querySelectorAll('#ventas [data-pay].active')].map(e => e.getAttribute('data-pay')));
    rows.push(result('V82-002a', 'UI click Transferencia (móvil)', 'active=Transferencia', active, active.includes('Transferencia'), { active }));

    await page.locator('#ventas [data-pay="Debe"]').scrollIntoViewIfNeeded();
    await page.locator('#ventas [data-pay="Debe"]').click();
    active = await page.evaluate(() => [...document.querySelectorAll('#ventas [data-pay].active')].map(e => e.getAttribute('data-pay')));
    rows.push(result('V82-002b', 'UI click Debe (móvil)', 'active=Debe', active, active.includes('Debe'), { active }));

    await page.locator('#ventas [data-pay="Parcial"]').scrollIntoViewIfNeeded();
    await page.locator('#ventas [data-pay="Parcial"]').click();
    active = await page.evaluate(() => [...document.querySelectorAll('#ventas [data-pay].active')].map(e => e.getAttribute('data-pay')));
    rows.push(result('V82-002c', 'UI click Parcial (móvil)', 'active=Parcial', active, active.includes('Parcial'), { active }));

    await page.evaluate(() => goV821('stock'));
    await page.waitForTimeout(400);
    for (const mov of ['Compra hielo', 'Merma', 'Donación', 'Ajuste inventario']) {
      await page.locator(`#stock [data-mov="${mov}"]`).scrollIntoViewIfNeeded();
      await page.locator(`#stock [data-mov="${mov}"]`).click();
      await page.waitForTimeout(150);
      const got = await page.evaluate(() => [...document.querySelectorAll('#stock [data-mov].active')].map(e => e.getAttribute('data-mov')));
      const panel = await page.evaluate((m) => {
        if (m === 'Compra hielo') return document.getElementById('v82BuyPanel')?.style.display;
        if (m === 'Donación') return document.getElementById('v82DonPanel')?.style.display;
        if (m === 'Ajuste inventario') return document.getElementById('v82AdjPanel')?.style.display;
        return 'n/a';
      }, mov);
      rows.push(result('V82-001-' + mov.slice(0, 6), `UI click Stock ${mov}`, `active=${mov}`, { got, panel }, got.includes(mov), { got, panel }));
    }
    await page.screenshot({ path: path.join(SHOTS, 'mobile_stock_donacion.png'), fullPage: true });
    await page.evaluate(() => goV821('ventas'));
    await page.locator('#ventas [data-pay="Debe"]').click();
    await page.screenshot({ path: path.join(SHOTS, 'mobile_ventas_debe.png'), fullPage: true });
    await page.close();
  }

  // Desktop layout + sale flow
  {
    const page = await fresh({ width: 1280, height: 800 });
    await page.evaluate(() => goV821('inicio'));
    await page.screenshot({ path: path.join(SHOTS, 'desktop_inicio.png'), fullPage: true });
    await page.evaluate(() => goV821('ventas'));
    await page.locator('#ventas [data-pay="Transferencia"]').click();
    await page.fill('#saleClient', 'Cliente Regular Demo');
    await page.fill('#saleQty', '2');
    await page.fill('#salePrice', '30');
    await page.evaluate(() => { try { __v82_unlock(); } catch (_) {} if (typeof calcSale === 'function') calcSale(); });
    await page.locator('button[onclick="saveSale()"]').click();
    await page.waitForTimeout(400);
    const sale = await page.evaluate(() => (db.sales || []).filter(s => s.client === 'Cliente Regular Demo').slice(-1)[0] || null);
    const toast = await page.evaluate(() => ({ shown: document.getElementById('v821Toast')?.style.display, title: document.getElementById('v821ToastTitle')?.textContent }));
    rows.push(result('V82-003', 'Venta Transferencia UI + confirmación compacta', 'sale paid=60, toast visible', { sale, toast }, !!(sale && +sale.paid === 60 && toast.shown === 'block'), { sale, toast }));
    await page.screenshot({ path: path.join(SHOTS, 'desktop_venta_toast.png'), fullPage: true });

    // SS rules
    await page.fill('#saleClient', 'Súper Sánchez Nacajuca 1');
    await page.fill('#saleQty', '25');
    await page.evaluate(() => { onSaleClientChange(); });
    await page.waitForTimeout(100);
    const ss = await page.evaluate(() => ({
      price: salePrice.value,
      pay: [...document.querySelectorAll('#ventas [data-pay].active')].map(e => e.getAttribute('data-pay')),
      efectivoPE: getComputedStyle(document.querySelector('#ventas [data-pay="Efectivo"]')).pointerEvents
    }));
    rows.push(result('V82-004', 'Sánchez UI precio 19 y Debe', 'price 19 Debe, Efectivo blocked', ss, ss.price === '19' && ss.pay.includes('Debe') && ss.efectivoPE === 'none', ss));
    await page.screenshot({ path: path.join(SHOTS, 'desktop_ss_venta.png'), fullPage: true });

    // nav Más
    await page.click('#tab-mas');
    await page.waitForTimeout(200);
    const mas = await page.evaluate(() => document.getElementById('mas')?.style.display);
    rows.push(result('V82-005', 'Navegación Más', 'sección Más visible', mas, mas === 'block', { mas }));
    await page.screenshot({ path: path.join(SHOTS, 'desktop_mas.png'), fullPage: true });

    // inline expense edit
    await page.evaluate(() => {
      goV821('gastos');
      db.expenses.push({ date: today(), provider: 'Mantenimiento TORREY', amount: 3000, invoice: 'Sí', method: 'Apartado Klar', ts: Date.now() });
      save(); render();
    });
    const idx = await page.evaluate(() => db.expenses.findIndex(e => e.provider === 'Mantenimiento TORREY'));
    await page.evaluate(i => { try { _saving = false; } catch (_) {} editExpense(i); }, idx);
    await page.waitForTimeout(200);
    const form = await page.evaluate(() => ({
      host: document.getElementById('v82InlineEditHost_expense')?.style.display,
      hasCancel: !!document.querySelector('#v82InlineEditHost_expense button[onclick="cancelInlineEdit()"]'),
      hasSave: !!document.querySelector('#v82InlineEditHost_expense button[onclick="commitInlineEdit()"]')
    }));
    rows.push(result('V82-006', 'Edición gasto desplegable', 'host visible con Cancelar/Guardar', form, form.host === 'block' && form.hasCancel && form.hasSave, form));
    await page.screenshot({ path: path.join(SHOTS, 'desktop_edit_gasto.png'), fullPage: true });

    // donation end-to-end via UI
    await page.evaluate(() => goV821('stock'));
    await page.locator('#stock [data-mov="Donación"]').click();
    await page.fill('#prodQty', '20');
    await page.fill('#donDest', 'Parroquia Demo');
    await page.fill('#donPriceRef', '30');
    await page.fill('#prodComment', 'Donación prueba');
    await page.evaluate(() => { try { __v82_unlock(); } catch (_) {} });
    await page.locator('button[onclick="saveProduction()"]').click();
    await page.waitForTimeout(400);
    const don = await page.evaluate(() => {
      const m = (db.movements || []).filter(x => x.mov === 'Donación').slice(-1)[0];
      return m ? { income: m.income, commercialValue: m.commercialValue, qty: m.qty } : null;
    });
    rows.push(result('V82-007', 'Donación UI sin ingreso', 'income 0 commercial 600', don, !!(don && +don.income === 0 && +don.commercialValue === 600), { don }));

    // ice purchase
    await page.locator('#stock [data-mov="Compra hielo"]').click();
    await page.fill('#buyProvider', 'Ever');
    await page.fill('#buyQty', '50');
    await page.fill('#buyUnitCost', '16');
    await page.evaluate(() => {
      document.querySelectorAll('[data-buy-pack]').forEach(el => el.classList.toggle('active', el.getAttribute('data-buy-pack') === 'own'));
      if (typeof v821RebindChoices === 'function') v821RebindChoices();
      document.querySelectorAll('[data-buy-pack]').forEach(el => el.classList.toggle('active', el.getAttribute('data-buy-pack') === 'own'));
      calcIceBuyTotal();
      try { __v82_unlock(); } catch (_) {}
    });
    // click own pack tile
    await page.locator('#stock [data-buy-pack="own"]').click();
    await page.locator('button[onclick="saveProduction()"]').click();
    await page.waitForTimeout(400);
    const buy = await page.evaluate(() => {
      const m = (db.movements || []).filter(x => x.mov === 'Compra hielo').slice(-1)[0];
      const e = (db.expenses || []).filter(x => x.isInventoryPurchase).slice(-1)[0];
      return { mov: m || null, exp: e || null };
    });
    rows.push(result('V82-008', 'Compra hielo UI vinculada', 'mov+exp 800 own packs', buy, !!(buy.mov && buy.exp && +buy.exp.amount === 800), buy));
    await page.screenshot({ path: path.join(SHOTS, 'desktop_compra_hielo.png'), fullPage: true });

    // security
    const html = fs.readFileSync(path.join(PILOT, 'index.html'), 'utf8');
    const bad = [];
    if (html.includes('hdiugadrnvepalrxjljq')) bad.push('project_ref');
    if (html.includes('sb_publishable_')) bad.push('key');
    rows.push(result('V82-009', 'Sin credenciales prod en piloto', 'clean', bad, bad.length === 0, { bad }));

    // e2e sync still not tested
    rows.push(Object.assign(result('V82-010', 'E2E sync 5 dispositivos', 'CAS multi-device', 'NOT TESTED — requiere hosting/API aislada autorizada', false, {}, true), { status: 'NOT TESTED' }));

    await page.close();
  }

  // mobile home screenshot after design
  {
    const page = await fresh({ width: 390, height: 844 });
    await page.evaluate(() => goV821('inicio'));
    await page.screenshot({ path: path.join(SHOTS, 'mobile_inicio.png'), fullPage: true });
    await page.evaluate(() => goV821('mas'));
    await page.screenshot({ path: path.join(SHOTS, 'mobile_mas.png'), fullPage: true });
    await page.close();
  }

  const summary = {
    version: 'v8.2.1-idb-candidato-r1',
    total: rows.length,
    PASS: rows.filter(r => r.status === 'PASS').length,
    FAIL: rows.filter(r => r.status === 'FAIL').length,
    BLOCKED: rows.filter(r => r.status === 'BLOCKED').length,
    NOT_TESTED: rows.filter(r => r.status === 'NOT TESTED').length,
    root_cause: 'V8.2 mountV82UI replaced choice segment innerHTML and wiped choice() onclick bindings; mobile nav overlapped pay controls.',
    rows
  };
  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ PASS: summary.PASS, FAIL: summary.FAIL, NOT_TESTED: summary.NOT_TESTED, out: OUT }, null, 2));
  await browser.close();
  server.close();
  if (summary.FAIL > 0) process.exit(2);
}

main().catch(e => { console.error(e); process.exit(1); });
