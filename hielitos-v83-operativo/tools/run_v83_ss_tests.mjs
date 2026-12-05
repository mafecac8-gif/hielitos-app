/**
 * Fase 1: Excel auto está deshabilitada. Validamos aislamiento + banner Fase 2.
 * Las pruebas r4 de importación quedan como suite Fase 2 (no bloquean ops).
 */
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import http from 'http';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PILOT = path.resolve(__dirname, '../../hielitos-v83-piloto');
const PORT = 8798;
const OUT = '/opt/cursor/artifacts/V8_3_OPERATIVO/PRUEBAS_V83_SS_EXCEL.json';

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
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const rows = [];

  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => typeof window.V83_SECURITY !== 'undefined', null, { timeout: 30000 });
  await page.waitForTimeout(800);

  const iso = await page.evaluate(async () => {
    const r = await fetch('https://example.supabase.co/rest/v1/x').then(x => x.json()).catch(e => ({ error: String(e) }));
    return { blocked: !!(window.V83_SECURITY && window.V83_SECURITY.cloudDisabled), fetchBody: r, phase2: window.V83_PHASE2_EXCEL === false };
  });
  rows.push({ id: 'ISO-CLOUD', status: iso.blocked && iso.fetchBody && iso.fetchBody.error === 'blocked_by_v83_isolation' ? 'PASS' : 'FAIL', iso });
  rows.push({ id: 'PHASE2-FLAG-OFF', status: iso.phase2 ? 'PASS' : 'FAIL', iso });

  await page.evaluate(() => go('ventas'));
  await page.waitForTimeout(500);
  const card = await page.evaluate(() => {
    const el = document.getElementById('v82SsCard');
    return { text: el && el.textContent, hasFile: !!(el && el.querySelector('#ssExcelInput:not([disabled])')) };
  });
  rows.push({ id: 'SS-PHASE2-BANNER', status: /Fase 2/i.test(card.text || '') ? 'PASS' : 'FAIL', card });
  rows.push({ id: 'SS-NO-ACTIVE-FILE', status: !card.hasFile ? 'PASS' : 'FAIL', card });

  const applyBlocked = await page.evaluate(async () => {
    const msgs = [];
    window.toast = (m) => msgs.push(String(m));
    if (typeof ssApplySelected === 'function') await ssApplySelected();
    if (typeof ssLoadExcel === 'function') await ssLoadExcel({ name: 'x.xlsx' });
    return msgs.some(m => /Fase 2|deshabilit/i.test(m));
  });
  rows.push({ id: 'SS-APPLY-BLOCKED', status: applyBlocked ? 'PASS' : 'FAIL', applyBlocked });

  const summary = {
    version: 'v8.3-operativo-estable',
    phase: 1,
    excel_auto: 'DISABLED_PHASE2',
    PASS: rows.filter(r => r.status === 'PASS').length,
    FAIL: rows.filter(r => r.status === 'FAIL').length,
    rows,
    production_unchanged: true,
    note: 'Importador Excel completo queda para Fase 2; no bloquea operación diaria.'
  };
  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ PASS: summary.PASS, FAIL: summary.FAIL, out: OUT }, null, 2));
  await browser.close();
  server.close();
  if (summary.FAIL) process.exit(2);
}

main().catch(e => { console.error(e); process.exit(1); });
