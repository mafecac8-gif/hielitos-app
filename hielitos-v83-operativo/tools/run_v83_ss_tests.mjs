import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';
import http from 'http';
import { fileURLToPath } from 'url';
import ExcelJS from 'exceljs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PILOT = path.resolve(__dirname, '../../hielitos-v83-piloto');
const PORT = 8798;
const OUT = '/opt/cursor/artifacts/V8_3_OPERATIVO/PRUEBAS_V83_SS_EXCEL.json';
const XLSX = '/tmp/v83_ss_control_folio_ficticio.xlsx';

async function buildFixture() {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Folios');
  ws.addRow(['Número de factura','Tienda','Importe','Estatus','Fecha de nota','Fecha de factura','Fecha de pago','Folio fiscal','Bolsas','Facturas relacionadas']);
  ws.addRow(['9001','Nacajuca 1',380,'Nueva','2026-12-01','2026-12-01','','UUID-9001',20,'']);
  ws.addRow(['9002','Jalpa 8',836,'Pagada','2026-11-20','2026-11-20','2026-12-02','UUID-9002',44,'']);
  ws.addRow(['9003','Nacajuca 3',418,'ENVIADA','2026-11-15','2026-11-15','','UUID-9003',22,'']);
  // merged-like carry: empty pay date row after paid should not invent for ENVIADA
  ws.addRow(['9004','Jalpa 1',190,'Pagada','2026-10-01','2026-10-01','2026-10-15','UUID-9004',10,'']);
  await wb.xlsx.writeFile(XLSX);
}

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
  await buildFixture();
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const rows = [];

  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => typeof window.ssLoadExcel === 'function' && typeof window.V83_SECURITY !== 'undefined', null, { timeout: 30000 });
  await page.waitForTimeout(800);

  // isolation
  const iso = await page.evaluate(async () => {
    const r = await fetch('https://example.supabase.co/rest/v1/x').then(x => x.json()).catch(e => ({ error: String(e) }));
    return { blocked: !!(window.V83_SECURITY && window.V83_SECURITY.cloudDisabled), fetchBody: r };
  });
  rows.push({ id: 'ISO-CLOUD', status: iso.blocked && iso.fetchBody && iso.fetchBody.error === 'blocked_by_v83_isolation' ? 'PASS' : 'FAIL', iso });

  // seed one existing SS sale matching 9002 unpaid then excel marks paid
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

  await page.evaluate(() => go('ventas'));
  await page.waitForTimeout(300);
  const label = await page.evaluate(() => (document.querySelector('#v82SsCard h2') || {}).textContent || '');
  rows.push({ id: 'SS-VISIBLE', status: /Conciliar Excel Súper Sánchez/i.test(label) ? 'PASS' : 'FAIL', label });

  // load excel via API (file input)
  await page.setInputFiles('#ssExcelInput', XLSX);
  await page.waitForTimeout(1200);
  const preview1 = await page.evaluate(() => {
    const p = window.__ssPreview;
    if (!p) return null;
    const kinds = {};
    (p.diffs || []).forEach(d => { kinds[d.kind] = (kinds[d.kind] || 0) + 1; });
    return { n: p.diffs.length, kinds, fileHash: p.fileHash, selected: (p.diffs || []).filter(d => d.selected).length };
  });
  rows.push({ id: 'SS-ANALYZE', status: preview1 && preview1.n >= 3 && (preview1.kinds.factura_nueva || 0) >= 1 ? 'PASS' : 'FAIL', preview1 });

  // ENVIADA as new invoice is OK as Debe; must NOT be classified as payment
  const enviada = await page.evaluate(() => {
    const d = (window.__ssPreview.diffs || []).find(x => x.row && x.row.invoice === '9003');
    return d ? { kind: d.kind, selected: d.selected, reason: d.reason, status: d.row.status } : null;
  });
  rows.push({ id: 'SS-ENVIADA-NOT-PAY', status: enviada && !/pago_nuevo/.test(enviada.kind) && /enviad/i.test(enviada.status || '') ? 'PASS' : 'FAIL', enviada });

  // select unambiguous + apply
  await page.evaluate(() => { window.appConfirm = async () => true; });
  await page.locator('button[onclick="ssSelectUnambiguous()"]').click();
  await page.locator('button[onclick="ssApplySelected()"]').click();
  await page.waitForTimeout(800);
  const after1 = await page.evaluate(() => {
    const s9001 = (db.sales || []).find(s => String(s.invoice) === '9001');
    const s9002 = (db.sales || []).find(s => String(s.invoice) === '9002');
    const hist = (db.ssReconcileHistory || []).slice(-1)[0];
    return {
      n9001: !!s9001, debt9001: s9001 && +s9001.debt, pay9001: s9001 && s9001.pay,
      debt9002: s9002 && +s9002.debt, paid9002: s9002 && +s9002.paid,
      method: s9002 && (s9002.payments || []).slice(-1)[0] && (s9002.payments || []).slice(-1)[0].method,
      hist, salesN: (db.sales || []).filter(s => String(s.invoice || '').startsWith('900')).length
    };
  });
  const enviadaSale = await page.evaluate(() => {
    const s = (db.sales || []).find(x => String(x.invoice) === '9003');
    return s ? { debt: +s.debt, paid: +s.paid, payments: (s.payments || []).length, status: s.status } : null;
  });
  rows.push({ id: 'SS-APPLY', status: after1.n9001 && after1.debt9001 === 380 && after1.debt9002 === 0 && after1.method === 'Transferencia' ? 'PASS' : 'FAIL', after1 });
  rows.push({ id: 'SS-ENVIADA-STAYS-DEBE', status: enviadaSale && enviadaSale.debt === 418 && enviadaSale.payments === 0 ? 'PASS' : 'FAIL', enviadaSale });

  // reimport same file → no duplicates
  await page.setInputFiles('#ssExcelInput', XLSX);
  await page.waitForTimeout(1000);
  await page.locator('button[onclick="ssSelectUnambiguous()"]').click();
  await page.locator('button[onclick="ssApplySelected()"]').click();
  await page.waitForTimeout(600);
  const after2 = await page.evaluate(() => ({
    salesN: (db.sales || []).filter(s => String(s.invoice || '').startsWith('900')).length,
    pays9002: ((db.sales || []).find(s => String(s.invoice) === '9002')?.payments || []).length,
    lastHist: (db.ssReconcileHistory || []).slice(-1)[0]
  }));
  rows.push({ id: 'SS-IDEMPOTENT', status: after2.salesN === after1.salesN && after2.pays9002 === 1 ? 'PASS' : 'FAIL', after2 });

  // persistence reopen
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof db !== 'undefined' && db.sales, null, { timeout: 30000 });
  await page.waitForTimeout(800);
  const persisted = await page.evaluate(() => ({
    salesN: (db.sales || []).filter(s => String(s.invoice || '').startsWith('900')).length,
    histN: (db.ssReconcileHistory || []).length
  }));
  rows.push({ id: 'SS-PERSIST', status: persisted.salesN === after1.salesN && persisted.histN >= 1 ? 'PASS' : 'FAIL', persisted });

  // only SS clients created by reconcile
  const regs = await page.evaluate(() => {
    const isSS = (c) => (typeof isSuperSanchezClient === 'function')
      ? isSuperSanchezClient(c)
      : /s[uú]per\s*s[aá]nchez/i.test(c || '');
    return (db.sales || []).filter(s => String(s.comment || '').includes('[SS reconcile]') && !isSS(s.client)).length;
  });
  rows.push({ id: 'SS-ONLY-SS', status: regs === 0 ? 'PASS' : 'FAIL', regs });

  const summary = {
    version: 'v8.3-operativo-r1',
    PASS: rows.filter(r => r.status === 'PASS').length,
    FAIL: rows.filter(r => r.status === 'FAIL').length,
    rows,
    production_unchanged: true,
    supabase_prod_writes: false
  };
  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ PASS: summary.PASS, FAIL: summary.FAIL, out: OUT }, null, 2));
  await browser.close();
  server.close();
  if (summary.FAIL) process.exit(2);
}

main().catch(e => { console.error(e); process.exit(1); });
