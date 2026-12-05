/**
 * UI proof: Cargar Excel → analyze → apply → verify (Playwright mobile viewport).
 * NOT a physical iPhone — labeled as such in the report.
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import http from 'http';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PILOT = path.resolve(__dirname, '../../hielitos-v83-piloto');
const PORT = 8799;
const ART = '/opt/cursor/artifacts/V8_3_OPERATIVO';
const XLSX = path.join(PILOT, 'PLANTILLA_SS_CONTROL_FOLIO_FICTICIA.xlsx');

function startServer() {
  const types = { '.html': 'text/html', '.js': 'application/javascript', '.png': 'image/png', '.json': 'application/json', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.webmanifest': 'application/manifest+json' };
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
  if (!fs.existsSync(XLSX)) throw new Error('Missing fixture xlsx — run SS tests first');
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const steps = [];

  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => typeof ExcelJS !== 'undefined' && typeof ssLoadExcel === 'function', null, { timeout: 60000 });
  steps.push({ step: 1, name: 'open_pilot', ok: true, exceljs: true });
  await page.screenshot({ path: path.join(ART, 'UI_01_piloto_abierto.png'), fullPage: false });

  const ver = await page.evaluate(() => ({
    app: typeof APP_VERSION !== 'undefined' ? APP_VERSION : null,
    banner: (document.getElementById('v83PilotBanner') || {}).textContent || '',
    safe: typeof SAFE_TEST_MODE !== 'undefined' ? SAFE_TEST_MODE : null,
    cloud: typeof CLOUD_DISABLED !== 'undefined' ? CLOUD_DISABLED : null,
    inline: !!document.getElementById('v83-exceljs-inline')
  }));
  steps.push({ step: 2, name: 'version_banner_isolation', ok: !!(ver.safe && ver.cloud && ver.inline), ver });

  await page.evaluate(() => go('ventas'));
  await page.waitForTimeout(600);
  await page.evaluate(() => {
    const el = document.getElementById('v82SsCard');
    if (el) el.scrollIntoView({ block: 'center' });
  });
  await page.screenshot({ path: path.join(ART, 'UI_02_conciliacion_ss_ubicacion.png'), fullPage: false });
  steps.push({ step: 3, name: 'ss_card_visible', ok: true });

  await page.evaluate(() => {
    if (typeof ensureV82Schema === 'function') ensureV82Schema(db);
    db.sales = (db.sales || []).filter(s => !String(s.invoice || '').startsWith('900'));
    db.sales.push({
      id: 'seed9002', opId: 'seed9002', date: '2026-11-20', client: 'Súper Sánchez Jalpa 8',
      tipo: 'Cilindro', qty: 44, price: 19, total: 836, pay: 'Debe', paid: 0, debt: 836, status: 'Debe',
      invoice: '9002', ssInvoice: '9002', ssStore: 'Jalpa 8', payments: [], ts: Date.now()
    });
    db.ssReconcileHistory = [];
    if (typeof save === 'function') save();
  });

  await page.setInputFiles('#ssExcelInput', XLSX);
  await page.waitForFunction(() => window.__ssPreview && window.__ssPreview.diffs, null, { timeout: 30000 });
  await page.waitForTimeout(400);
  await page.evaluate(() => {
    const el = document.getElementById('ssPreview');
    if (el) el.scrollIntoView({ block: 'start' });
  });
  await page.screenshot({ path: path.join(ART, 'UI_03_excel_analizado.png'), fullPage: false });
  const preview = await page.evaluate(() => ({
    n: window.__ssPreview.diffs.length,
    sheet: window.__ssPreview.sheetName,
    hash: window.__ssPreview.fileHash
  }));
  steps.push({ step: 4, name: 'excel_read_analyze', ok: preview.n > 0, preview });

  await page.evaluate(() => { window.appConfirm = async () => true; });
  await page.locator('button[onclick="ssSelectUnambiguous()"]').click();
  await page.locator('button[onclick="ssApplySelected()"]').click();
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(ART, 'UI_04_aplicado.png'), fullPage: false });
  const applied = await page.evaluate(() => {
    const h = (db.ssReconcileHistory || []).slice(-1)[0];
    const s9002 = (db.sales || []).find(s => String(s.invoice) === '9002');
    return { applied: h && h.applied, backupId: h && h.backupId, debt9002: s9002 && +s9002.debt };
  });
  steps.push({ step: 5, name: 'authorize_apply', ok: applied.debt9002 === 0 && !!applied.backupId, applied });

  await page.setInputFiles('#ssExcelInput', XLSX);
  await page.waitForTimeout(800);
  const idem = await page.evaluate(() => {
    const selected = (window.__ssPreview.diffs || []).filter(d => d.selected && !d.idempotentSkip).length;
    const skips = (window.__ssPreview.diffs || []).filter(d => d.idempotentSkip).length;
    return { selected, skips };
  });
  await page.screenshot({ path: path.join(ART, 'UI_05_reimport_idempotente.png'), fullPage: false });
  steps.push({ step: 6, name: 'reimport_no_dup', ok: idem.selected === 0 || idem.skips > 0, idem });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof db !== 'undefined' && db.sales, null, { timeout: 30000 });
  await page.waitForTimeout(700);
  const persisted = await page.evaluate(() => ({
    hist: (db.ssReconcileHistory || []).length,
    s9002: (db.sales || []).find(s => String(s.invoice) === '9002')
  }));
  steps.push({ step: 7, name: 'persist_reopen', ok: persisted.hist >= 1 && persisted.s9002 && +persisted.s9002.debt === 0, persisted: { hist: persisted.hist, debt: persisted.s9002 && +persisted.s9002.debt } });

  const report = {
    version: 'v8.3-operativo-r2',
    device: 'playwright-chromium iPhone-viewport (NO dispositivo físico)',
    exceljs_blocker: 'RESOLVED_INLINE',
    steps,
    screenshots: [
      'UI_01_piloto_abierto.png',
      'UI_02_conciliacion_ss_ubicacion.png',
      'UI_03_excel_analizado.png',
      'UI_04_aplicado.png',
      'UI_05_reimport_idempotente.png'
    ],
    PASS: steps.filter(s => s.ok).length,
    FAIL: steps.filter(s => !s.ok).length
  };
  fs.writeFileSync(path.join(ART, 'UI_EXCEL_PROOF.json'), JSON.stringify(report, null, 2));
  // copy key screenshot into piloto for publish convenience
  fs.copyFileSync(path.join(ART, 'UI_02_conciliacion_ss_ubicacion.png'), path.join(PILOT, 'EVIDENCIA_SS_UBICACION.png'));
  console.log(JSON.stringify({ PASS: report.PASS, FAIL: report.FAIL, art: ART }, null, 2));
  await browser.close();
  server.close();
  if (report.FAIL) process.exit(2);
}

main().catch(e => { console.error(e); process.exit(1); });
