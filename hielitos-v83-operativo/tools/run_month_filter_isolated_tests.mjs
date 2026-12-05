#!/usr/bin/env node
/**
 * Isolated dashboard month-filter tests (no prod DB writes).
 * Loads R2 PROD HTML in SAFE_TEST with a read-only id=3 snapshot in localStorage,
 * then verifies May–Dec metrics and consecutive month switches (desktop + mobile).
 */
import fs from 'fs';
import http from 'http';
import path from 'path';
import { chromium, devices } from 'playwright';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const SNAP = '/tmp/hielitos-isolated/prod_id3_readonly.json';
const EXPECT = '/tmp/hielitos-isolated/monthly_comparative.json';
const OUT = '/opt/cursor/artifacts/MONTH_FILTER_ISOLATED_TESTS.json';
const SAFE_KEY = 'hielitos_ahh_db_v3_SAFE_TEST';

const results = [];
function pass(id, title, detail) { results.push({ id, title, passed: true, detail }); }
function fail(id, title, detail) { results.push({ id, title, passed: false, detail }); }

function moneyNum(txt) {
  if (txt == null) return NaN;
  const n = String(txt).replace(/[^0-9.,-]/g, '').replace(/,/g, '');
  return Number(n);
}

async function serve(dir) {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    let p = u.pathname === '/' ? '/hielitos.html' : u.pathname;
    const file = path.join(dir, decodeURIComponent(p));
    if (!file.startsWith(dir) || !fs.existsSync(file)) {
      res.writeHead(404); res.end('missing'); return;
    }
    const ext = path.extname(file);
    const type = ext === '.html' ? 'text/html; charset=utf-8'
      : ext === '.js' ? 'text/javascript'
      : ext === '.webmanifest' ? 'application/manifest+json'
      : ext === '.png' ? 'image/png' : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(file));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

async function selectMonth(page, month) {
  return page.evaluate(async (month) => {
    const mode = document.getElementById('reportMode');
    const monthEl = document.getElementById('reportMonth');
    if (mode) mode.value = 'month';
    if (monthEl) {
      monthEl.value = month;
      monthEl.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (typeof render === 'function') {
      render();
    }
    // change listener calls render; give wrappers a tick
    await new Promise(r => setTimeout(r, 80));
    const txt = id => (document.getElementById(id) || {}).textContent || '';
    const money = (t) => Number(String(t || '').replace(/[^0-9.,-]/g, '').replace(/,/g, '')) || 0;
    const gEf = money(txt('rGEfectivo'));
    const gTr = money(txt('rGTransferencia'));
    const gKlar = money(txt('rKlar'));
    const excl = (db.sales || []).reduce((a, s) => a + (s.payments || []).filter(p => p.__ssDupExcluded).length, 0);
    const torrey = (db.expenses || []).find(e => /TORREY/i.test(String(e.provider || '') + String(e.comment || '')));
    return {
      monthValue: monthEl ? monthEl.value : null,
      ventas: txt('rVentaTot'),
      cobros: txt('rCobroTot'),
      vSs: txt('rVentaSs'),
      vReg: txt('rVentaReg'),
      cEf: txt('rCobroEf'),
      cTrReg: txt('rCobroTrReg'),
      cTrSs: txt('rCobroTrSs'),
      gastosEf: txt('rGEfectivo'),
      gastosTr: txt('rGTransferencia'),
      gastosKlar: txt('rKlar'),
      gastosSum: gEf + gTr + gKlar,
      util: txt('rUtil'),
      excl,
      torrey: torrey ? { date: torrey.date, amount: +torrey.amount, method: torrey.method, id: torrey.id } : null,
      salesCount: (db.sales || []).length,
      panel: (document.getElementById('v83EerrSplit') || {}).innerText || ''
    };
  }, month);
}

async function runUiSuite(label, contextFactory) {
  const snapshot = JSON.parse(fs.readFileSync(SNAP, 'utf8'));
  const expected = JSON.parse(fs.readFileSync(EXPECT, 'utf8'));
  const byYm = Object.fromEntries(expected.map(r => [r.ym, r]));
  const { server, origin } = await serve(ROOT);
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await contextFactory(browser);
    await context.addInitScript(({ key, snap }) => {
      try {
        localStorage.clear();
        localStorage.setItem(key, JSON.stringify(snap));
      } catch (_) {}
    }, { key: SAFE_KEY, snap: snapshot });

    const page = await context.newPage();
    page.setDefaultTimeout(60000);
    await page.goto(`${origin}/hielitos.html?safeTest=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof render === 'function' && typeof inPeriod === 'function' && typeof db !== 'undefined' && Array.isArray(db.sales) && db.sales.length > 100, null, { timeout: 45000 });

    const boot = await page.evaluate(() => ({
      sales: (db.sales || []).length,
      excl: (db.sales || []).reduce((a, s) => a + (s.payments || []).filter(p => p.__ssDupExcluded).length, 0),
      safe: !!(window.SAFE_TEST_MODE || /safeTest=1/.test(location.search))
    }));
    if (boot.sales >= 1400 && boot.excl === 537 && boot.safe) pass(`${label}-boot`, 'SAFE_TEST seeded snapshot', boot);
    else fail(`${label}-boot`, 'SAFE_TEST seeded snapshot', boot);

    const sequence = ['2026-12', '2026-11', '2026-10', '2026-05', '2026-12'];
    const seen = [];
    for (const ym of sequence) {
      const ui = await selectMonth(page, ym);
      const exp = byYm[ym];
      seen.push({
        ym,
        ventas: moneyNum(ui.ventas),
        cobros: moneyNum(ui.cobros),
        gastos: ui.gastosSum,
        util: moneyNum(ui.util),
        monthValue: ui.monthValue
      });
      const okV = Math.abs(moneyNum(ui.ventas) - exp.ventas) < 0.05;
      const okC = Math.abs(moneyNum(ui.cobros) - exp.cobros) < 0.05;
      const okU = Math.abs(moneyNum(ui.util) - exp.util) < 0.05;
      const okG = Math.abs(ui.gastosSum - exp.gastos) < 0.05;
      const okM = ui.monthValue === ym;
      if (okV && okC && okU && okG && okM) pass(`${label}-${ym}`, `sequence ${ym}`, { got: seen[seen.length - 1], exp });
      else fail(`${label}-${ym}`, `sequence ${ym}`, { ui, exp, okV, okC, okU, okG, okM });
    }

    for (const ym of Object.keys(byYm).sort()) {
      const ui = await selectMonth(page, ym);
      const exp = byYm[ym];
      const ok = Math.abs(moneyNum(ui.ventas) - exp.ventas) < 0.05
        && Math.abs(moneyNum(ui.cobros) - exp.cobros) < 0.05
        && Math.abs(ui.gastosSum - exp.gastos) < 0.05;
      if (ok) pass(`${label}-all-${ym}`, `May–Dec ${ym}`, { ventas: moneyNum(ui.ventas), cobros: moneyNum(ui.cobros), gastos: ui.gastosSum });
      else fail(`${label}-all-${ym}`, `May–Dec ${ym}`, { ui, exp });
    }

    // Dec→Nov must not keep Dec ventas/cobros
    const dic = await selectMonth(page, '2026-12');
    const nov = await selectMonth(page, '2026-11');
    const switched = moneyNum(nov.ventas) === byYm['2026-11'].ventas
      && moneyNum(nov.cobros) === byYm['2026-11'].cobros
      && moneyNum(dic.ventas) === byYm['2026-12'].ventas
      && moneyNum(nov.ventas) !== moneyNum(dic.ventas);
    if (switched) pass(`${label}-switch`, 'December→November updates ventas/cobros', { dic: moneyNum(dic.ventas), nov: moneyNum(nov.ventas) });
    else fail(`${label}-switch`, 'December→November updates ventas/cobros', { dic, nov });

    // Protections
    const prot = await selectMonth(page, '2026-12');
    if (prot.excl === 537) pass(`${label}-excl`, '537 exclusions intact', { excl: prot.excl });
    else fail(`${label}-excl`, '537 exclusions intact', { excl: prot.excl });
    if (prot.torrey && prot.torrey.amount === 2500 && /Apartado\s*Klar/i.test(prot.torrey.method) && prot.torrey.date === '2026-12-03') {
      pass(`${label}-torrey`, 'TORREY preserved', prot.torrey);
    } else fail(`${label}-torrey`, 'TORREY preserved', prot.torrey);

    // Reload + reopen path
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof render === 'function' && typeof db !== 'undefined' && db.sales && db.sales.length > 100, null, { timeout: 45000 });
    const after = await selectMonth(page, '2026-11');
    if (Math.abs(moneyNum(after.ventas) - byYm['2026-11'].ventas) < 0.05 && Math.abs(moneyNum(after.cobros) - byYm['2026-11'].cobros) < 0.05) {
      pass(`${label}-reload`, 'November correct after reload', { ventas: moneyNum(after.ventas), cobros: moneyNum(after.cobros) });
    } else fail(`${label}-reload`, 'November correct after reload', after);

    await context.close();
    return seen;
  } finally {
    await browser.close();
    server.close();
  }
}

async function main() {
  if (!fs.existsSync(SNAP) || !fs.existsSync(EXPECT)) {
    throw new Error('Missing isolated snapshot/expected files under /tmp/hielitos-isolated');
  }

  const hf = fs.readFileSync(path.join(ROOT, 'hielitos-v83-operativo/tools/v83_prod_hotfix.js'), 'utf8');
  if (hf.includes('m.__periodKey!==key') && hf.includes('function currentPeriodKey') && hf.includes('rebindPeriodControls')) {
    pass('src-period-key', 'hotfix period-key + rebind + calcCfo paint', {});
  } else fail('src-period-key', 'hotfix period-key + rebind + calcCfo paint', {});
  if (/if\(!period \|\| !period\.length\)/.test(hf)) {
    fail('src-empty-fallback', 'removed empty-array refill fallback', {});
  } else pass('src-empty-fallback', 'removed empty-array refill fallback', {});
  if (hf.includes('applyEerrVentasCobrosDisplay(m)') && hf.includes('listeners change del periodo')) {
    pass('src-paint-on-metrics', 'EERR panel paints from wrapped calcCfoMetrics', {});
  } else fail('src-paint-on-metrics', 'EERR panel paints from wrapped calcCfoMetrics', {});

  const html = fs.readFileSync(path.join(ROOT, 'hielitos.html'), 'utf8');
  if (html.includes('function currentPeriodKey') && html.includes('rebindPeriodControls') && html.includes('listeners change del periodo')) {
    pass('src-html', 'published HTML includes month-filter fix', {});
  } else fail('src-html', 'published HTML includes month-filter fix', {});

  const desktop = await runUiSuite('desk', (b) => b.newContext({ viewport: { width: 1280, height: 900 } }));
  const mobile = await runUiSuite('mobile', (b) => b.newContext({ ...devices['iPhone 13'] }));

  const summary = {
    at: new Date().toISOString(),
    passed: results.filter(r => r.passed).length,
    failed: results.filter(r => !r.passed).length,
    results,
    desktopSequence: desktop,
    mobileSequence: mobile,
    expectedNov: byYmSafe(),
    note: 'Read-only snapshot of Supabase id=3; SAFE_TEST blocks cloud writes'
  };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ passed: summary.passed, failed: summary.failed, out: OUT }, null, 2));
  if (summary.failed) {
    console.error(results.filter(r => !r.passed));
    process.exit(1);
  }
}

function byYmSafe() {
  const expected = JSON.parse(fs.readFileSync(EXPECT, 'utf8'));
  return {
    nov: expected.find(r => r.ym === '2026-11'),
    dic: expected.find(r => r.ym === '2026-12')
  };
}

main().catch(e => { console.error(e); process.exit(2); });
