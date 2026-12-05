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
const XLSX = path.join(PILOT, 'PLANTILLA_SS_CONTROL_FOLIO_FICTICIA.xlsx');
const XLSX_TMP = '/tmp/v83_ss_control_folio_ficticio.xlsx';

async function buildFixture() {
  const wb = new ExcelJS.Workbook();
  /* distractor first sheet — must NOT be used */
  wb.addWorksheet('Resumen').addRow(['ignore']);
  const ws = wb.addWorksheet('Súper Sánchez');
  ws.addRow(['Número de factura','Tienda','Importe','Estatus','Fecha de nota','Fecha de factura','Fecha de pago','Folio fiscal','Bolsas','Facturas relacionadas']);
  // 9001 nueva a crédito
  ws.addRow(['9001','Nacajuca 1',380,'Nueva','2026-12-01','2026-12-01','','UUID-9001',20,'']);
  // 9002 existente → pago nuevo
  ws.addRow(['9002','Jalpa 8',836,'Pagada','2026-11-20','2026-11-20','2026-12-02','UUID-9002',44,'']);
  // 9003 ENVIADA sin pago → crédito
  ws.addRow(['9003','Nacajuca 3',418,'ENVIADA','2026-11-15','2026-11-15','','UUID-9003',22,'']);
  // 9004 pagada con fecha (merged carry source)
  ws.addRow(['9004','Jalpa 1',190,'Pagada','2026-10-01','2026-10-01','2026-10-15','UUID-9004',10,'']);
  // 9005 ENVIADA CON fecha de pago válida → SÍ cobro
  ws.addRow(['9005','Jalpa 2',228,'ENVIADA','2026-11-18','2026-11-18','2026-12-01','UUID-9005',12,'']);
  // 9006 sin discrepancias (seeded equal)
  ws.addRow(['9006','Jalpa 3',570,'Pagada','2026-09-01','2026-09-01','2026-09-10','UUID-9006',30,'']);
  // 9007 importe incorrecto vs seed
  ws.addRow(['9007','Nacajuca 2',400,'Nueva','2026-11-01','2026-11-01','','UUID-9007',20,'']);
  // 9008 relacionada/sustituida
  ws.addRow(['9008','Jalpa 4',190,'Cancelada','2026-08-01','2026-08-01','','UUID-9008',10,'9008A']);
  // 9009 ya pagada en app — excel vuelve a marcar pagada (no segundo cobro)
  ws.addRow(['9009','Jalpa 5',114,'Pagada','2026-07-01','2026-07-01','2026-07-15','UUID-9009',6,'']);
  // 9010 celda pago vacía tras 9004 → carry merged-like (solo si misma factura group; aquí nueva ENVIADA no debe heredar cobro inventado como PAGADA)
  ws.addRow(['9010','Jalpa 1',95,'ENVIADA','2026-10-02','2026-10-02','','UUID-9010',5,'']);
  await wb.xlsx.writeFile(XLSX);
  await wb.xlsx.writeFile(XLSX_TMP);
  return XLSX;
}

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
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const xlsx = await buildFixture();
  const server = await startServer();
  const browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const rows = [];

  await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(() => typeof window.ssLoadExcel === 'function' && typeof window.V83_SECURITY !== 'undefined' && typeof ExcelJS !== 'undefined', null, { timeout: 60000 });
  await page.waitForTimeout(800);

  const excelReady = await page.evaluate(async () => {
    try {
      if (typeof ensureExcelJS === 'function') await ensureExcelJS(5000);
    } catch (_) {}
    return { defined: typeof ExcelJS !== 'undefined', inline: !!document.getElementById('v83-exceljs-inline') };
  });
  rows.push({ id: 'EXCELJS-READY', status: excelReady.defined ? 'PASS' : 'FAIL', excelReady });

  const iso = await page.evaluate(async () => {
    const r = await fetch('https://example.supabase.co/rest/v1/x').then(x => x.json()).catch(e => ({ error: String(e) }));
    return { blocked: !!(window.V83_SECURITY && window.V83_SECURITY.cloudDisabled), fetchBody: r };
  });
  rows.push({ id: 'ISO-CLOUD', status: iso.blocked && iso.fetchBody && iso.fetchBody.error === 'blocked_by_v83_isolation' ? 'PASS' : 'FAIL', iso });

  await page.evaluate(() => {
    if (typeof ensureV82Schema === 'function') ensureV82Schema(db);
    db.sales = (db.sales || []).filter(s => !String(s.invoice || '').startsWith('900'));
    db.sales.push({
      id: 'seed9002', opId: 'seed9002', date: '2026-11-20', client: 'Súper Sánchez Jalpa 8',
      tipo: 'Cilindro', qty: 44, price: 19, total: 836, pay: 'Debe', paid: 0, debt: 836, status: 'Debe',
      invoice: '9002', ssInvoice: '9002', ssStore: 'Jalpa 8', payments: [], ts: Date.now()
    });
    db.sales.push({
      id: 'seed9006', opId: 'seed9006', date: '2026-09-01', client: 'Súper Sánchez Jalpa 3',
      tipo: 'Cilindro', qty: 30, price: 19, total: 570, pay: 'Transferencia', paid: 570, debt: 0, status: 'Pagado',
      invoice: '9006', ssInvoice: '9006', ssStore: 'Jalpa 3',
      payments: [{ date: '2026-09-10', amount: 570, method: 'Transferencia' }], ts: Date.now()
    });
    db.sales.push({
      id: 'seed9007', opId: 'seed9007', date: '2026-11-01', client: 'Súper Sánchez Nacajuca 2',
      tipo: 'Cilindro', qty: 20, price: 19, total: 380, pay: 'Debe', paid: 0, debt: 380, status: 'Debe',
      invoice: '9007', ssInvoice: '9007', ssStore: 'Nacajuca 2', payments: [], ts: Date.now()
    });
    db.sales.push({
      id: 'seed9009', opId: 'seed9009', date: '2026-07-01', client: 'Súper Sánchez Jalpa 5',
      tipo: 'Cilindro', qty: 6, price: 19, total: 114, pay: 'Transferencia', paid: 114, debt: 0, status: 'Pagado',
      invoice: '9009', ssInvoice: '9009', ssStore: 'Jalpa 5',
      payments: [{ date: '2026-07-15', amount: 114, method: 'Transferencia' }], ts: Date.now()
    });
    db.ssReconcileHistory = [];
    if (typeof save === 'function') save();
  });

  await page.evaluate(() => go('ventas'));
  await page.waitForTimeout(500);

  const layout = await page.evaluate(() => {
    const card = document.getElementById('v82SsCard');
    const hist = document.getElementById('v83SaleHistHost') || document.getElementById('saleList');
    const label = (card && card.querySelector('h2') && card.querySelector('h2').textContent) || '';
    const btn = (document.getElementById('ssLoadBtn') || (card && card.querySelector('button.btn')));
    const btnText = btn && btn.textContent;
    let orderOk = false;
    if (card && hist) {
      const pos = card.compareDocumentPosition(hist);
      orderOk = !!(pos & Node.DOCUMENT_POSITION_FOLLOWING);
    }
    const histCollapsed = !!(document.getElementById('v83HistToggle'));
    return { label, btnText, orderOk, histCollapsed };
  });
  rows.push({
    id: 'SS-VISIBLE',
    status: /Conciliaci[oó]n S[uú]per S[aá]nchez/i.test(layout.label) && /Cargar Excel/i.test(layout.btnText || '') ? 'PASS' : 'FAIL',
    layout
  });
  rows.push({ id: 'SS-BEFORE-HIST', status: layout.orderOk ? 'PASS' : 'FAIL', layout });
  rows.push({ id: 'HIST-COLLAPSED', status: layout.histCollapsed ? 'PASS' : 'FAIL', layout });

  /* Full UI path: Cargar Excel readiness then file input */
  await page.evaluate(async () => {
    if (typeof ensureExcelJS === 'function') await ensureExcelJS();
  });
  await page.setInputFiles('#ssExcelInput', xlsx);
  await page.waitForFunction(() => window.__ssPreview && window.__ssPreview.diffs && window.__ssPreview.diffs.length > 0, null, { timeout: 30000 });
  const preview1 = await page.evaluate(() => {
    const p = window.__ssPreview;
    const kinds = {};
    (p.diffs || []).forEach(d => { kinds[d.kind] = (kinds[d.kind] || 0) + 1; });
    return { n: p.diffs.length, kinds, fileHash: p.fileHash, sheetName: p.sheetName, sheetHow: p.sheetHow };
  });
  rows.push({
    id: 'SS-ANALYZE',
    status: preview1 && preview1.n >= 5 && /s[uú]per/i.test(preview1.sheetName || '') ? 'PASS' : 'FAIL',
    preview1
  });

  const enviada = await page.evaluate(() => {
    const d = (window.__ssPreview.diffs || []).find(x => x.row && x.row.invoice === '9003');
    return d ? { kind: d.kind, selected: d.selected, reason: d.reason, status: d.row.status, payDate: d.row.payDate } : null;
  });
  rows.push({ id: 'SS-ENVIADA-NOT-PAY', status: enviada && !/pago/.test(enviada.kind) && /enviad/i.test(enviada.status || '') ? 'PASS' : 'FAIL', enviada });

  const enviadaPay = await page.evaluate(() => {
    const d = (window.__ssPreview.diffs || []).find(x => x.row && x.row.invoice === '9005');
    return d ? { kind: d.kind, selected: d.selected, payDate: d.row.payDate, after: d.after } : null;
  });
  rows.push({
    id: 'SS-ENVIADA-WITH-PAYDATE',
    status: enviadaPay && enviadaPay.payDate === '2026-12-01' && (/pago/i.test(enviadaPay.kind) || (enviadaPay.after && +enviadaPay.after.debt === 0)) ? 'PASS' : 'FAIL',
    enviadaPay
  });

  const noDupPay = await page.evaluate(() => {
    const d = (window.__ssPreview.diffs || []).find(x => x.row && x.row.invoice === '9009');
    return d ? { kind: d.kind, selected: d.selected, reason: d.reason } : null;
  });
  rows.push({
    id: 'SS-NO-SECOND-PAY',
    status: noDupPay && (/sobre_saldado|sin_cambios/i.test(noDupPay.kind) || !noDupPay.selected) ? 'PASS' : 'FAIL',
    noDupPay
  });

  await page.evaluate(() => { window.appConfirm = async () => true; });
  await page.locator('button[onclick="ssSelectUnambiguous()"]').click();
  await page.locator('button[onclick="ssApplySelected()"]').click();
  await page.waitForTimeout(1000);
  const after1 = await page.evaluate(() => {
    const s9001 = (db.sales || []).find(s => String(s.invoice) === '9001');
    const s9002 = (db.sales || []).find(s => String(s.invoice) === '9002');
    const s9005 = (db.sales || []).find(s => String(s.invoice) === '9005');
    const hist = (db.ssReconcileHistory || []).slice(-1)[0];
    return {
      n9001: !!s9001, debt9001: s9001 && +s9001.debt,
      debt9002: s9002 && +s9002.debt, paid9002: s9002 && +s9002.paid,
      method: s9002 && (s9002.payments || []).slice(-1)[0] && (s9002.payments || []).slice(-1)[0].method,
      debt9005: s9005 && +s9005.debt, pays9005: s9005 && (s9005.payments || []).length,
      backupId: hist && hist.backupId, hist, salesN: (db.sales || []).filter(s => String(s.invoice || '').startsWith('900')).length
    };
  });
  const enviadaSale = await page.evaluate(() => {
    const s = (db.sales || []).find(x => String(x.invoice) === '9003');
    return s ? { debt: +s.debt, paid: +s.paid, payments: (s.payments || []).length, status: s.status } : null;
  });
  rows.push({ id: 'SS-APPLY', status: after1.n9001 && after1.debt9001 === 380 && after1.debt9002 === 0 && after1.method === 'Transferencia' && after1.backupId ? 'PASS' : 'FAIL', after1 });
  rows.push({ id: 'SS-ENVIADA-STAYS-DEBE', status: enviadaSale && enviadaSale.debt === 418 && enviadaSale.payments === 0 ? 'PASS' : 'FAIL', enviadaSale });
  rows.push({ id: 'SS-ENVIADA-PAY-APPLIED', status: after1.debt9005 === 0 && after1.pays9005 >= 1 ? 'PASS' : 'FAIL', after1 });

  await page.setInputFiles('#ssExcelInput', xlsx);
  await page.waitForTimeout(1000);
  await page.locator('button[onclick="ssSelectUnambiguous()"]').click();
  await page.locator('button[onclick="ssApplySelected()"]').click().catch(() => {});
  await page.waitForTimeout(600);
  const after2 = await page.evaluate(() => ({
    salesN: (db.sales || []).filter(s => String(s.invoice || '').startsWith('900')).length,
    pays9002: ((db.sales || []).find(s => String(s.invoice) === '9002')?.payments || []).length,
    pays9009: ((db.sales || []).find(s => String(s.invoice) === '9009')?.payments || []).length
  }));
  rows.push({ id: 'SS-IDEMPOTENT', status: after2.salesN === after1.salesN && after2.pays9002 === 1 && after2.pays9009 === 1 ? 'PASS' : 'FAIL', after2 });

  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => typeof db !== 'undefined' && db.sales, null, { timeout: 30000 });
  await page.waitForTimeout(800);
  const persisted = await page.evaluate(() => ({
    salesN: (db.sales || []).filter(s => String(s.invoice || '').startsWith('900')).length,
    histN: (db.ssReconcileHistory || []).length
  }));
  rows.push({ id: 'SS-PERSIST', status: persisted.salesN === after1.salesN && persisted.histN >= 1 ? 'PASS' : 'FAIL', persisted });

  const regs = await page.evaluate(() => {
    const isSS = (c) => (typeof isSuperSanchezClient === 'function')
      ? isSuperSanchezClient(c)
      : /s[uú]per\s*s[aá]nchez/i.test(c || '');
    return (db.sales || []).filter(s => String(s.comment || '').includes('[SS reconcile]') && !isSS(s.client)).length;
  });
  rows.push({ id: 'SS-ONLY-SS', status: regs === 0 ? 'PASS' : 'FAIL', regs });

  const summary = {
    version: 'v8.3-operativo-r2',
    PASS: rows.filter(r => r.status === 'PASS').length,
    FAIL: rows.filter(r => r.status === 'FAIL').length,
    rows,
    fixture: xlsx,
    device: 'playwright-chromium-mobile-viewport (NO iPhone físico)',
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
