import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import http from 'http';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PILOT = path.resolve(__dirname, '../../hielitos-v83-piloto');
const PORT = 8797;
const OUT = '/opt/cursor/artifacts/V8_3_OPERATIVO/PRUEBAS_V83_SMOKE.json';

function startServer() {
  const types = { '.html': 'text/html', '.js': 'application/javascript', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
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
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const rows = [];
  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => typeof window.V83 !== 'undefined', null, { timeout: 30000 });
  await page.waitForTimeout(1000);

  // UI preserved: 9 nav tabs
  const tabs = await page.evaluate(() => [...document.querySelectorAll('nav.nav button')].map(b => b.id));
  rows.push({ id: 'UI-NAV', status: tabs.length >= 9 && tabs.includes('tab-mant') ? 'PASS' : 'FAIL', tabs });

  // colors preserved
  const azul = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--azul').trim());
  rows.push({ id: 'UI-COLOR', status: azul === '#003882' ? 'PASS' : 'FAIL', azul });

  // ventas selectors
  await page.evaluate(() => go('ventas'));
  await page.waitForTimeout(300);
  await page.locator('#ventas [data-pay="Transferencia"]').click();
  let pay = await page.evaluate(() => [...document.querySelectorAll('#ventas [data-pay].active')].map(e => e.getAttribute('data-pay')));
  rows.push({ id: 'PAY-TR', status: pay.includes('Transferencia') ? 'PASS' : 'FAIL', pay });
  await page.locator('#ventas [data-pay="Debe"]').click();
  pay = await page.evaluate(() => [...document.querySelectorAll('#ventas [data-pay].active')].map(e => e.getAttribute('data-pay')));
  rows.push({ id: 'PAY-DEBE', status: pay.includes('Debe') ? 'PASS' : 'FAIL', pay });
  await page.locator('#ventas [data-pay="Parcial"]').click();
  pay = await page.evaluate(() => [...document.querySelectorAll('#ventas [data-pay].active')].map(e => e.getAttribute('data-pay')));
  rows.push({ id: 'PAY-PARCIAL', status: pay.includes('Parcial') ? 'PASS' : 'FAIL', pay });

  // stock compra hielo
  await page.evaluate(() => { if (typeof ensureV82Schema === 'function') ensureV82Schema(db); });
  await page.evaluate(() => go('stock'));
  await page.waitForTimeout(300);
  await page.locator('#stock [data-mov="Compra hielo"]').click();
  await page.waitForTimeout(200);
  const buy = await page.evaluate(() => ({
    active: [...document.querySelectorAll('#stock [data-mov].active')].map(e => e.getAttribute('data-mov')),
    panel: document.getElementById('v82BuyPanel')?.style.display
  }));
  rows.push({ id: 'STOCK-COMPRA', status: buy.active.includes('Compra hielo') && buy.panel === 'block' ? 'PASS' : 'FAIL', buy });

  await page.fill('#buyProvider', 'Ever');
  await page.fill('#buyQty', '10');
  await page.fill('#buyUnitCost', '16');
  await page.evaluate(() => { prodQty.value = 10; calcIceBuyTotal(); try { __v82_unlock(); } catch (_) {} });
  await page.locator('button[onclick="saveProduction()"]').click();
  await page.waitForTimeout(500);
  const mov = await page.evaluate(() => {
    const m = (db.movements || []).filter(x => x.mov === 'Compra hielo').slice(-1)[0];
    const bad = (db.movements || []).filter(x => x.comment && /Ever/i.test(x.comment) && x.mov === 'Producción').slice(-1)[0];
    return { compra: m || null, asProd: bad || null };
  });
  rows.push({ id: 'COMPRA-NOT-PROD', status: !!(mov.compra && !mov.asProd && mov.compra.mov === 'Compra hielo') ? 'PASS' : 'FAIL', mov });

  // scrub
  const html = fs.readFileSync(path.join(PILOT, 'index.html'), 'utf8');
  rows.push({ id: 'SCRUB', status: !html.includes('sb_publishable_') && !html.includes('hdiugadrnvepalrxjljq') ? 'PASS' : 'FAIL' });

  const summary = {
    version: 'v8.3-operativo-r1',
    PASS: rows.filter(r => r.status === 'PASS').length,
    FAIL: rows.filter(r => r.status === 'FAIL').length,
    rows
  };
  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  await browser.close();
  server.close();
  if (summary.FAIL) process.exit(2);
}

main().catch(e => { console.error(e); process.exit(1); });
