/**
 * Validate production HTML: ExcelJS present, history works, Supabase READ works.
 * Uses ?safeTest=1 so local writes stay in SAFE_TEST keys — does NOT push to cloud.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import http from 'http';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const PORT = 8890;
const OUT = '/opt/cursor/artifacts/V8_3_PRODUCCION/VALIDACION_PROD_READ.json';

function startServer() {
  const server = http.createServer((req, res) => {
    let url = decodeURIComponent((req.url || '/').split('?')[0]);
    if (url === '/') url = '/hielitos.html';
    const fp = path.join(ROOT, url.replace(/^\//, ''));
    if (!fp.startsWith(ROOT) || !fs.existsSync(fp) || fs.statSync(fp).isDirectory()) {
      res.writeHead(404); res.end('no'); return;
    }
    const ext = path.extname(fp);
    const types = { '.html': 'text/html', '.js': 'application/javascript', '.json': 'application/json', '.png': 'image/png' };
    res.writeHead(200, { 'Content-Type': types[ext] || 'application/octet-stream' });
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

  // SAFE_TEST query to avoid accidental cloud writes during validation
  await page.goto(`http://127.0.0.1:${PORT}/hielitos.html?safeTest=1`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => typeof APP_VERSION !== 'undefined' && typeof ExcelJS !== 'undefined', null, { timeout: 90000 });
  await page.waitForTimeout(1000);

  const meta = await page.evaluate(() => ({
    version: APP_VERSION,
    safe: SAFE_TEST_MODE,
    cloudDisabled: typeof CLOUD_DISABLED !== 'undefined' ? CLOUD_DISABLED : false,
    exceljs: typeof ExcelJS !== 'undefined',
    inline: !!document.getElementById('v83-exceljs-inline'),
    hasUrl: !!(typeof SUPABASE_URL === 'string' && SUPABASE_URL),
    sec: window.V83_SECURITY || null
  }));
  rows.push({ id: 'VERSION', status: /r2-prod/.test(meta.version || '') ? 'PASS' : 'FAIL', meta });
  rows.push({ id: 'SAFE-TEST-ON-VIA-QUERY', status: meta.safe === true ? 'PASS' : 'FAIL', meta });
  rows.push({ id: 'EXCELJS', status: meta.exceljs && meta.inline ? 'PASS' : 'FAIL', meta });
  rows.push({ id: 'HAS-SUPABASE-URL', status: meta.hasUrl ? 'PASS' : 'FAIL', meta });
  rows.push({ id: 'NO-CLOUD-DISABLED-FLAG', status: meta.cloudDisabled !== true && !(meta.sec && meta.sec.cloudDisabled) ? 'PASS' : 'FAIL', meta });

  // History toggle
  await page.evaluate(() => go('ventas'));
  await page.waitForTimeout(500);
  const hist = await page.evaluate(() => ({
    toggle: !!document.getElementById('v83HistToggle'),
    list: !!document.getElementById('saleList'),
    excelEnabled: window.V83_PHASE2_EXCEL === true
  }));
  rows.push({ id: 'HIST-UI', status: hist.toggle && hist.list ? 'PASS' : 'FAIL', hist });
  rows.push({ id: 'EXCEL-ENABLED', status: hist.excelEnabled ? 'PASS' : 'FAIL', hist });

  // Sale + persist locally (SAFE_TEST)
  await page.evaluate(() => {
    document.getElementById('saleClient').value = 'Cliente Prod Validate';
    document.getElementById('saleQty').value = '1';
    document.getElementById('salePrice').value = '30';
    if (typeof calcSale === 'function') calcSale();
    document.querySelectorAll('[data-pay]').forEach(el => el.classList.toggle('active', el.getAttribute('data-pay') === 'Efectivo'));
  });
  await page.click('button.btn:has-text("Registrar venta")');
  await page.waitForTimeout(700);
  await page.click('#v83HistToggle').catch(() => {});
  await page.waitForTimeout(300);
  const found = await page.evaluate(() => (db.sales || []).some(s => /Cliente Prod Validate/i.test(s.client || '')));
  rows.push({ id: 'LOCAL-SALE', status: found ? 'PASS' : 'FAIL', found });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof db !== 'undefined' && db.sales, null, { timeout: 60000 });
  await page.waitForTimeout(800);
  const persisted = await page.evaluate(() => (db.sales || []).some(s => /Cliente Prod Validate/i.test(s.client || '')));
  rows.push({ id: 'LOCAL-PERSIST', status: persisted ? 'PASS' : 'FAIL', persisted });

  // READ production cloud (without writing)
  const pull = await page.evaluate(async () => {
    try {
      if (!SUPABASE_URL || !SUPABASE_KEY) return { ok: false, reason: 'no_creds' };
      const r = await fetch(SUPABASE_URL.replace(/\/$/, '') + '/rest/v1/' + SUPABASE_TABLE + '?select=id&limit=1', {
        headers: { apikey: SUPABASE_KEY, Authorization: 'Bearer ' + SUPABASE_KEY, Accept: 'application/json' }
      });
      const body = await r.json().catch(() => null);
      return { ok: r.status === 200, status: r.status, n: Array.isArray(body) ? body.length : 0 };
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
  });
  rows.push({ id: 'SUPABASE-READ', status: pull.ok ? 'PASS' : 'FAIL', pull });

  const summary = {
    version: meta.version,
    PASS: rows.filter(r => r.status === 'PASS').length,
    FAIL: rows.filter(r => r.status === 'FAIL').length,
    rows,
    note: 'Validated under ?safeTest=1 (no cloud writes). Full multi-device sync still requires post-migration confirmation.',
    cloud_writes: false
  };
  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  fs.copyFileSync(OUT, '/workspace/hielitos-v83-operativo/PRODUCCION/VALIDACION_PROD_READ.json');
  console.log(JSON.stringify({ PASS: summary.PASS, FAIL: summary.FAIL }, null, 2));
  await browser.close();
  server.close();
  if (summary.FAIL) process.exit(2);
}

main().catch(e => { console.error(e); process.exit(1); });
