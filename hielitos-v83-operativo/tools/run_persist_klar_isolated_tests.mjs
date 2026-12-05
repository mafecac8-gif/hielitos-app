#!/usr/bin/env node
/**
 * Isolated tests: persistence return + Klar operative + cobrado hoy + cobro impact.
 * Uses SAFE_TEST + read-only id=3 snapshot. Never writes Supabase.
 */
import fs from 'fs';
import http from 'http';
import path from 'path';
import { chromium } from 'playwright';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../..');
const SNAP = '/tmp/hielitos-isolated/prod_id3_readonly.json';
const OUT = '/opt/cursor/artifacts/PERSIST_KLAR_ISOLATED_TESTS.json';
const SAFE_KEY = 'hielitos_ahh_db_v3_SAFE_TEST';

const results = [];
function pass(id, title, detail) { results.push({ id, title, passed: true, detail }); }
function fail(id, title, detail) { results.push({ id, title, passed: false, detail }); }

async function serve(dir) {
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    let p = u.pathname === '/' ? '/hielitos.html' : u.pathname;
    const file = path.join(dir, decodeURIComponent(p));
    if (!file.startsWith(dir) || !fs.existsSync(file)) { res.writeHead(404); res.end('x'); return; }
    res.writeHead(200, { 'Content-Type': p.endsWith('.html') ? 'text/html; charset=utf-8' : 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(file));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, origin: `http://127.0.0.1:${server.address().port}` };
}

async function main() {
  const snap = JSON.parse(fs.readFileSync(SNAP, 'utf8'));
  const html = fs.readFileSync(path.join(ROOT, 'hielitos.html'), 'utf8');
  if (html.includes('devolver el resultado real') && html.includes('computeOperativeKlar')) {
    pass('src', 'persist return fix + Klar ops present', {});
  } else fail('src', 'persist return fix + Klar ops present', {});

  // Folios 863-866 on snapshot
  const folios = ['863', '864', '865', '866'];
  let sum = 0;
  for (const s of snap.sales || []) {
    for (const f of folios) {
      if (String(s.comment || '').includes('FOLIO ' + f)) {
        const p = (s.payments || []).find(x => !x.__ssDupExcluded && String(x.date).startsWith('2026-12-05'));
        if (p) sum += +p.amount || 0;
      }
    }
  }
  if (Math.abs(sum - 1520) < 0.01) pass('srv-1520', '$1520 folios 863-866 on id=3 snapshot', { sum });
  else fail('srv-1520', '$1520 folios 863-866 on id=3 snapshot', { sum });

  const excl = (snap.sales || []).reduce((a, s) => a + (s.payments || []).filter(p => p.__ssDupExcluded).length, 0);
  if (excl === 537) pass('excl', '537 exclusions intact', { excl });
  else fail('excl', '537 exclusions intact', { excl });

  const torrey = (snap.expenses || []).find(e => /TORREY/i.test(String(e.provider || '')) && +e.amount === 2500);
  if (torrey && /Apartado\s*Klar/i.test(torrey.method) && torrey.date === '2026-12-03') pass('torrey', 'TORREY preserved', torrey);
  else fail('torrey', 'TORREY preserved', torrey);

  const { server, origin } = await serve(ROOT);
  const browser = await chromium.launch({ headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await context.addInitScript(({ key, snap }) => {
      try { localStorage.clear(); localStorage.setItem(key, JSON.stringify(snap)); } catch (_) {}
    }, { key: SAFE_KEY, snap });
    const page = await context.newPage();
    await page.goto(`${origin}/hielitos.html?safeTest=1`, { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof render === 'function' && typeof db !== 'undefined' && db.sales && db.sales.length > 100 && window.__V83_PERSIST_KLAR__, null, { timeout: 45000 });

    // Persist return
    const persist = await page.evaluate(() => {
      const r = persistLocal();
      return { r, local: persistStatus.local, hasRet: !!(persistLocal && persistLocal.__v83Ret) };
    });
    if (persist.r && persist.r.ok && persist.local === 'ok') pass('persist-return', 'persistLocal returns ok', persist);
    else fail('persist-return', 'persistLocal returns ok', persist);

    // Klar operative
    const klar = await page.evaluate(() => {
      const info = window.__V83_PERSIST_KLAR__.computeOperativeKlar(db);
      if (typeof window.applyOperativeKlarDisplay === 'function') window.applyOperativeKlarDisplay();
      else if (typeof window.applyKlarBankCutDisplay === 'function') window.applyKlarBankCutDisplay();
      if (typeof render === 'function') render();
      const txt = (id) => (document.getElementById(id) || {}).textContent || '';
      return {
        info,
        uiSanchez: txt('rKlarPotSanchez'),
        uiTotal: txt('rKlarPotTotal'),
        note: (document.getElementById('v83BankCutNote') || {}).innerText || ''
      };
    });
    const expectSanchez = 50808.05 + 1520;
    const expectTotal = 61949.46 + 1520;
    if (Math.abs(klar.info.operative.sanchez_facturas - expectSanchez) < 0.02 && Math.abs(klar.info.operative.total - expectTotal) < 0.02) {
      pass('klar-ops', 'Klar operativo corte+$1520', { op: klar.info.operative, expectSanchez, expectTotal });
    } else fail('klar-ops', 'Klar operativo corte+$1520', klar);

    if (/operativo|posteriores/i.test(klar.note) && /2026-12-04/.test(klar.note)) pass('klar-note', 'UI distinguishes cut vs operativo', { note: klar.note.slice(0, 200) });
    else fail('klar-note', 'UI distinguishes cut vs operativo', klar.note);

    // Cobrado hoy by payment date (2026-12-05 payments)
    const cash = await page.evaluate(() => {
      const day = '2026-12-05';
      // temporarily pretend today
      const n = window.__V83_PERSIST_KLAR__.cobradoOnDate(day);
      return { n, todayFn: typeof today === 'function' ? today() : null };
    });
    if (cash.n >= 1520) pass('cobrado-dia', 'cobradoOnDate includes $1520 on 2026-12-05', cash);
    else fail('cobrado-dia', 'cobradoOnDate includes $1520 on 2026-12-05', cash);

    // Month filter regression (PR #6)
    const month = await page.evaluate(async () => {
      const mode = document.getElementById('reportMode');
      const monthEl = document.getElementById('reportMonth');
      if (mode) mode.value = 'month';
      if (typeof toggleReportControls === 'function') toggleReportControls();
      async function read(ym) {
        monthEl.value = ym;
        monthEl.dispatchEvent(new Event('change', { bubbles: true }));
        await new Promise(r => setTimeout(r, 100));
        const t = id => (document.getElementById(id) || {}).textContent || '';
        const num = s => Number(String(s).replace(/[^0-9.-]/g, '')) || 0;
        return { ym, ventas: num(t('rVentaTot')), cobros: num(t('rCobroTot')), util: num(t('rUtil')) };
      }
      const dic = await read('2026-12');
      const nov = await read('2026-11');
      return { dic, nov };
    });
    if (Math.abs(month.nov.ventas - 41137) < 1 && Math.abs(month.nov.cobros - 42393) < 1 && Math.abs(month.dic.ventas - 3516) < 1) {
      pass('month-filter', 'PR #6 month filter intact', month);
    } else fail('month-filter', 'PR #6 month filter intact', month);

    // Simulated cobro regular (SAFE_TEST local only) — pick a debe sale non-SS
    const cobro = await page.evaluate(async () => {
      const idx = (db.sales || []).findIndex(s => +s.debt > 10 && !/super\s*sanchez|^ss/i.test(String(s.client || '')) && s.status !== 'Donación');
      if (idx < 0) return { skipped: true };
      const s = db.sales[idx];
      const beforeDebt = +s.debt;
      const beforePaid = +s.paid;
      const payDate = (typeof today === 'function' ? today() : '2026-12-05');
      const amt = Math.min(10, beforeDebt);
      s.payments = Array.isArray(s.payments) ? s.payments : [];
      // unique note to avoid dup guard
      const note = 'cobro-test-' + Date.now();
      s.payments.push({ ts: Date.now(), date: payDate, amount: amt, method: 'Efectivo', note });
      if (typeof reconcileSalePayments === 'function') reconcileSalePayments(s);
      s.lastPayDate = payDate; s.lastPayMethod = 'Efectivo'; s.__editedAt = Date.now();
      const r = typeof save === 'function' ? save() : null;
      return {
        client: s.client,
        beforeDebt,
        afterDebt: +s.debt,
        beforePaid,
        afterPaid: +s.paid,
        amt,
        saveOk: !!(r && r.ok),
        local: persistStatus.local,
        // ensure no new sale created
        salesCount: db.sales.length
      };
    });
    if (cobro.skipped) pass('cobro-reg', 'no regular debt sale to test (skipped)', cobro);
    else if (cobro.afterDebt < cobro.beforeDebt && cobro.afterPaid > cobro.beforePaid && cobro.saveOk) {
      pass('cobro-reg', 'regular cash cobro updates debt/paid + save ok', cobro);
    } else fail('cobro-reg', 'regular cash cobro updates debt/paid + save ok', cobro);

    // Transfer + partial cobro (SAFE_TEST local only)
    const cobro2 = await page.evaluate(() => {
      const idx = (db.sales || []).findIndex(s => +s.debt > 25 && !/super\s*sanchez|^ss/i.test(String(s.client || '')) && s.status !== 'Donación');
      if (idx < 0) return { skipped: true };
      const s = db.sales[idx];
      const beforeDebt = +s.debt;
      const salesBefore = db.sales.length;
      const payDate = (typeof today === 'function' ? today() : '2026-12-05');
      const amt = Math.min(15, Math.floor(beforeDebt / 2));
      s.payments = Array.isArray(s.payments) ? s.payments : [];
      s.payments.push({ ts: Date.now(), date: payDate, amount: amt, method: 'Transferencia', note: 'cobro-xfer-' + Date.now() });
      if (typeof reconcileSalePayments === 'function') reconcileSalePayments(s);
      s.lastPayDate = payDate; s.lastPayMethod = 'Transferencia'; s.__editedAt = Date.now();
      const r = typeof save === 'function' ? save() : null;
      const klar = window.__V83_PERSIST_KLAR__.computeOperativeKlar(db);
      const cobrado = window.__V83_PERSIST_KLAR__.cobradoOnDate(payDate);
      return {
        client: s.client,
        beforeDebt,
        afterDebt: +s.debt,
        amt,
        stillPartial: +s.debt > 0,
        salesUnchanged: db.sales.length === salesBefore,
        saveOk: !!(r && r.ok),
        cobrado,
        sanchez: klar.operative.sanchez_facturas
      };
    });
    if (cobro2.skipped) pass('cobro-xfer-partial', 'no suitable sale (skipped)', cobro2);
    else if (cobro2.afterDebt === cobro2.beforeDebt - cobro2.amt && cobro2.stillPartial && cobro2.salesUnchanged && cobro2.saveOk) {
      pass('cobro-xfer-partial', 'partial transfer cobro updates debt without new sale', cobro2);
    } else fail('cobro-xfer-partial', 'partial transfer cobro updates debt without new sale', cobro2);

    // Reload keeps snapshot (SAFE_TEST LS)
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => typeof db !== 'undefined' && db.sales && db.sales.length > 100, null, { timeout: 45000 });
    const afterReload = await page.evaluate(() => {
      const f864 = (db.sales || []).find(s => /FOLIO\s*864/i.test(String(s.comment || '')));
      const info = window.__V83_PERSIST_KLAR__ && window.__V83_PERSIST_KLAR__.computeOperativeKlar(db);
      return {
        sales: db.sales.length,
        f864: f864 ? { paid: f864.paid, debt: f864.debt, lastPayDate: f864.lastPayDate } : null,
        sanchez: info && info.operative.sanchez_facturas
      };
    });
    if (afterReload.f864 && +afterReload.f864.paid === 190 && +afterReload.f864.debt === 0 && Math.abs(afterReload.sanchez - expectSanchez) < 0.02) {
      pass('reload', 'folios persist after reload + Klar operativo', afterReload);
    } else fail('reload', 'folios persist after reload + Klar operativo', afterReload);

    await context.close();
  } finally {
    await browser.close();
    server.close();
  }

  const summary = { at: new Date().toISOString(), passed: results.filter(r => r.passed).length, failed: results.filter(r => !r.passed).length, results, note: 'No Supabase writes' };
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify({ passed: summary.passed, failed: summary.failed, out: OUT }, null, 2));
  if (summary.failed) {
    console.error(results.filter(r => !r.passed));
    process.exit(1);
  }
}

main().catch(e => { console.error(e); process.exit(2); });
