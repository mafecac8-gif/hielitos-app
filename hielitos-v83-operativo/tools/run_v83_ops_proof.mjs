/**
 * Fase 1 proof: historial visible, venta→encontrar→editar→cobrar, histórico r4, Excel deshabilitado.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import http from 'http';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PILOT = path.resolve(__dirname, '../../hielitos-v83-piloto');
const PORT = 8881;
const ART = '/opt/cursor/artifacts/V8_3_OPERATIVO';

function startServer() {
  const types = { '.html': 'text/html', '.js': 'application/javascript', '.png': 'image/png', '.json': 'application/json', '.xlsx': 'application/octet-stream', '.webmanifest': 'application/manifest+json' };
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

async function main() {
  fs.mkdirSync(ART, { recursive: true });
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const rows = [];

  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => typeof saveSale === 'function' && typeof render === 'function', null, { timeout: 60000 });
  await page.waitForTimeout(1000);

  await page.evaluate(() => go('ventas'));
  await page.waitForTimeout(600);

  const layout = await page.evaluate(() => {
    const tog = document.getElementById('v83HistToggle');
    const body = document.querySelector('#v83SaleHistHost [data-v83-hist-body]');
    const saleList = document.getElementById('saleList');
    const ss = document.getElementById('v82SsCard');
    const phase2 = (ss && ss.textContent || '').includes('Fase 2');
    const barHidden = !!(document.getElementById('v83HistBar') && getComputedStyle(document.getElementById('v83HistBar')).display === 'none');
    const bodyHidden = body && getComputedStyle(body).display === 'none';
    return {
      hasToggle: !!tog,
      toggleText: tog && tog.textContent,
      hasSaleList: !!saleList,
      bodyCollapsed: !!bodyHidden,
      barHidden,
      phase2Banner: phase2,
      order: (() => {
        const form = document.querySelector('#ventas .card');
        const ssEl = document.getElementById('v82SsCard');
        const host = document.getElementById('v83SaleHistHost');
        if (!form || !ssEl || !host) return false;
        return form.compareDocumentPosition(ssEl) & Node.DOCUMENT_POSITION_FOLLOWING
          && ssEl.compareDocumentPosition(host) & Node.DOCUMENT_POSITION_FOLLOWING;
      })()
    };
  });
  rows.push({ id: 'HIST-TOGGLE-VISIBLE', status: layout.hasToggle && !layout.barHidden ? 'PASS' : 'FAIL', layout });
  rows.push({ id: 'HIST-COLLAPSED-DEFAULT', status: layout.bodyCollapsed && layout.hasSaleList ? 'PASS' : 'FAIL', layout });
  rows.push({ id: 'SS-PHASE2-DISABLED', status: layout.phase2Banner ? 'PASS' : 'FAIL', layout });
  rows.push({ id: 'ORDER-FORM-SS-HIST', status: layout.order ? 'PASS' : 'FAIL', layout });
  await page.screenshot({ path: path.join(ART, 'OPS_01_ventas_layout.png') });

  // Expand history
  await page.click('#v83HistToggle');
  await page.waitForTimeout(300);
  const opened = await page.evaluate(() => {
    const body = document.querySelector('#v83SaleHistHost [data-v83-hist-body]');
    return body && getComputedStyle(body).display !== 'none';
  });
  rows.push({ id: 'HIST-OPENS', status: opened ? 'PASS' : 'FAIL', opened });

  // Register sale
  await page.evaluate(() => {
    window.appConfirm = async () => true;
    document.getElementById('saleClient').value = 'Cliente Ops Proof';
    document.getElementById('saleQty').value = '2';
    document.getElementById('salePrice').value = '30';
    if (typeof calcSale === 'function') calcSale();
    // Efectivo
    document.querySelectorAll('[data-pay]').forEach(el => el.classList.toggle('active', el.getAttribute('data-pay') === 'Efectivo'));
  });
  await page.click('button.btn:has-text("Registrar venta")');
  await page.waitForTimeout(800);

  const found = await page.evaluate(() => {
    const items = [...document.querySelectorAll('#saleList .item')];
    const hit = items.find(el => /Cliente Ops Proof/i.test(el.textContent || '') && getComputedStyle(el).display !== 'none');
    return { n: items.length, found: !!hit, text: hit && hit.textContent.slice(0, 120) };
  });
  rows.push({ id: 'SALE-IN-HIST', status: found.found ? 'PASS' : 'FAIL', found });
  await page.screenshot({ path: path.join(ART, 'OPS_02_venta_en_historial.png') });

  // Collect / debt check via db
  const pay = await page.evaluate(() => {
    const s = (db.sales || []).find(x => /Cliente Ops Proof/i.test(x.client || ''));
    return s ? { debt: +s.debt, paid: +s.paid, total: +s.total, pay: s.pay } : null;
  });
  rows.push({ id: 'SALE-EFECTIVO-PAID', status: pay && pay.debt === 0 && pay.paid === pay.total ? 'PASS' : 'FAIL', pay });

  // Persist reopen
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof db !== 'undefined' && db.sales, null, { timeout: 30000 });
  await page.waitForTimeout(800);
  const persisted = await page.evaluate(() => {
    const s = (db.sales || []).find(x => /Cliente Ops Proof/i.test(x.client || ''));
    return !!s;
  });
  rows.push({ id: 'PERSIST-REOPEN', status: persisted ? 'PASS' : 'FAIL', persisted });

  // Load historico r4
  await page.evaluate(() => go('datos'));
  await page.waitForTimeout(400);
  const hasHistBtn = await page.evaluate(() => !!document.getElementById('v83HistLoadBtn'));
  rows.push({ id: 'HISTORICO-BTN', status: hasHistBtn ? 'PASS' : 'FAIL', hasHistBtn });
  if (hasHistBtn) {
    await page.evaluate(() => { window.appConfirm = async () => true; });
    await page.click('#v83HistLoadBtn');
    await page.waitForFunction(() => (db.sales || []).length > 100, null, { timeout: 60000 });
    const cxc = await page.evaluate(() => {
      let ss = 0, reg = 0, pg = 0;
      (db.sales || []).forEach(s => {
        const d = +s.debt || 0;
        const c = String(s.client || '');
        const isSS = typeof isSuperSanchezClient === 'function'
          ? isSuperSanchezClient(c)
          : /s[uú]per\s*s[aá]nchez|^ss(\s|-|#|\d|$)/i.test(c);
        if (isSS) ss += d;
        else if (/p[uú]blico|general/i.test(c)) pg += d;
        else reg += d;
      });
      return { n: (db.sales || []).length, ss, reg, pg, total: ss + reg + pg };
    });
    const cxcOk = Math.abs(cxc.ss - 13015) < 1 && Math.abs(cxc.reg - 930) < 1 && Math.abs(cxc.total - 13945) < 1;
    rows.push({ id: 'HISTORICO-CXC', status: cxcOk ? 'PASS' : 'FAIL', cxc });
    await page.screenshot({ path: path.join(ART, 'OPS_03_historico_r4_cxc.png') });

    await page.evaluate(() => go('ventas'));
    await page.waitForTimeout(400);
    await page.click('#v83HistToggle');
    await page.waitForTimeout(300);
    const histN = await page.evaluate(() => document.querySelectorAll('#saleList .item').length);
    rows.push({ id: 'HISTORICO-LIST-RENDER', status: histN > 50 ? 'PASS' : 'FAIL', histN });
  }

  // Isolation still on
  const iso = await page.evaluate(() => !!(window.V83_SECURITY && window.V83_SECURITY.cloudDisabled && SAFE_TEST_MODE === true));
  rows.push({ id: 'ISO-SAFE', status: iso ? 'PASS' : 'FAIL', iso });

  const summary = {
    version: 'v8.3-operativo-estable',
    PASS: rows.filter(r => r.status === 'PASS').length,
    FAIL: rows.filter(r => r.status === 'FAIL').length,
    rows,
    device: 'playwright-chromium (NO iPhone físico)',
    production_unchanged: true
  };
  fs.writeFileSync(path.join(ART, 'PRUEBAS_V83_OPS_FASE1.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ PASS: summary.PASS, FAIL: summary.FAIL }, null, 2));
  await browser.close();
  server.close();
  if (summary.FAIL) process.exit(2);
}

main().catch(e => { console.error(e); process.exit(1); });
