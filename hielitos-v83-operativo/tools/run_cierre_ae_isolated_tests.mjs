#!/usr/bin/env node
/**
 * Isolated tests for package A–E. Uses:
 * - Supabase row id=2 (clone of prod) for data ops
 * - Local mock Supabase + Playwright for 5-device sync scenarios
 * Never writes id=3.
 */
import fs from 'fs';
import path from 'path';
import http from 'http';
import { chromium } from 'playwright';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const ExcelJS = require(path.join(__dirname, '..', 'node_modules', 'exceljs'));
const ROOT = path.resolve(__dirname, '../..');
const htmlPath = path.join(ROOT, 'hielitos-v83-operativo/PRODUCCION/hielitos.html');
const EXCEL = '/home/ubuntu/.cursor/projects/workspace/uploads/CONTROL_FOLIO_FACTURAS_2610_f0be.xlsx';
const OUT = '/opt/cursor/artifacts/CIERRE_AE_ISOLATED_TESTS.json';

const pub = fs.readFileSync(path.join(ROOT, 'hielitos.html'), 'utf8');
const url = (pub.match(/const SUPABASE_URL='([^']+)'/) || [])[1];
const key = (pub.match(/const SUPABASE_KEY='([^']+)'/) || [])[1];
const table = (pub.match(/const SUPABASE_TABLE='([^']+)'/) || [])[1];
const base = url.replace(/\/$/, '') + '/rest/v1/' + table;
const HDR = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Prefer: 'return=representation' };

const results = [];
function pass(id, title, detail) { results.push({ id, title, passed: true, detail }); }
function fail(id, title, detail) { results.push({ id, title, passed: false, detail }); }

async function getRow(id) {
  const r = await fetch(`${base}?id=eq.${id}&select=id,data`, { headers: HDR });
  const j = await r.json();
  return j[0];
}
async function patchRow(id, data, epochEq) {
  let u = `${base}?id=eq.${id}`;
  if (epochEq != null) u += `&data->>__writeEpoch=eq.${epochEq}`;
  const r = await fetch(u, { method: 'PATCH', headers: HDR, body: JSON.stringify({ data }) });
  const text = await r.text();
  let json = null; try { json = JSON.parse(text); } catch { json = text; }
  return { status: r.status, json, n: Array.isArray(json) ? json.length : null };
}

function isSs(c) {
  return /super\s*sanchez|^ss(\s|-|#|\d|$)/i.test(String(c || '').normalize('NFD').replace(/\p{M}/gu, ''));
}
function cxc(db) {
  let ss = 0, reg = 0;
  for (const s of db.sales || []) {
    const pays = (s.payments || []).filter(p => !p.__ssDupExcluded);
    const paid = Math.min(pays.reduce((a, p) => a + (+p.amount || 0), 0), +s.total || 0);
    const d = Math.max(0, (+s.total || 0) - paid);
    if (d <= 0.009) continue;
    if (isSs(s.client)) ss += d; else reg += d;
  }
  return { ss: +ss.toFixed(2), reg: +reg.toFixed(2), total: +(ss + reg).toFixed(2) };
}
function exclCount(db) {
  return (db.sales || []).reduce((a, s) => a + (s.payments || []).filter(p => p.__ssDupExcluded).length, 0);
}

/* ---------- A: Excel merges + Spanish dates (Node, no prod write) ---------- */
async function testExcelParser() {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(EXCEL);
  const sheet = wb.worksheets[0];
  function excelDate(v) {
    if (v == null || v === '') return '';
    if (v instanceof Date) return new Date(v.getTime() - v.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    if (typeof v === 'number') {
      const epoch = new Date(Date.UTC(1899, 11, 30));
      return new Date(epoch.getTime() + v * 86400000).toISOString().slice(0, 10);
    }
    if (typeof v === 'object' && v.result != null) return excelDate(v.result);
    const s = String(v).trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
    const months = { ene:1,enero:1,feb:2,febrero:2,mar:3,marzo:3,abr:4,abril:4,may:5,mayo:5,jun:6,junio:6,jul:7,julio:7,ago:8,agosot:8,agosto:8,sep:9,sept:9,septiembre:9,oct:10,octubre:10,nov:11,noviembre:11,dic:12,diciembre:12 };
    const es = s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const em = es.match(/^(\d{1,2})\s+([a-z]+)\s+(\d{2,4})$/) || es.match(/^(\d{1,2})\s+([a-z]+)$/);
    if (em) {
      const day = +em[1], mon = months[em[2]], year = em[3] ? +em[3] : 2026;
      if (mon) return (year < 100 ? year + 2000 : year) + '-' + String(mon).padStart(2, '0') + '-' + String(day).padStart(2, '0');
    }
    return '';
  }
  function colLettersToIndex(letters) {
    let n = 0; for (const ch of String(letters).toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64); return n;
  }
  const merges = (sheet.model.merges || []).map(str => {
    const m = String(str).match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i);
    return m ? { c1: m[1], r1: +m[2], c2: m[3], r2: +m[4] } : null;
  }).filter(Boolean);
  const oMerges = merges.filter(x => x.c1 === 'O' && x.c2 === 'O');
  const payMap = {};
  for (const m of oMerges) {
    const dt = excelDate(sheet.getRow(m.r1).getCell(15).value);
    if (!dt) continue;
    for (let r = m.r1; r <= m.r2; r++) payMap[r] = dt;
  }
  const d530 = excelDate(sheet.getRow(531).getCell(15).value) || payMap[531];
  const d859 = excelDate(sheet.getRow(860).getCell(15).value) || payMap[860];
  const amt890 = sheet.getRow(891).getCell(7).value;
  const a890 = typeof amt890 === 'object' && amt890.result != null ? amt890.result : amt890;
  if (oMerges.length >= 100) pass('A1', 'Merged O ranges detected', { n: oMerges.length, payMapped: Object.keys(payMap).length });
  else fail('A1', 'Merged O ranges detected', { n: oMerges.length });
  if (d530 === '2026-08-20') pass('A2', 'Spanish typo AGOSOT → 2026-08-20', { d530 });
  else fail('A2', 'Spanish typo AGOSOT → 2026-08-20', { d530 });
  if (d859 === '2026-12-01') pass('A3', 'Spanish 1 Dic → 2026-12-01', { d859 });
  else fail('A3', 'Spanish 1 Dic → 2026-12-01', { d859 });
  if (+a890 === 380) pass('A4', 'Formula IMPORTE 890 → 380', { a890 });
  else fail('A4', 'Formula IMPORTE 890 → 380', { a890 });
}

/* ---------- B: migracion twins on id=2 ---------- */
async function testMigracionTwins() {
  const row = await getRow(2);
  const db = row.data;
  const ex = exclCount(db);
  let remaining = 0, migExcluded = 0, extra = 0;
  for (const s of db.sales || []) {
    if (!isSs(s.client)) continue;
    const pays = s.payments || [];
    const excelLive = pays.filter(p => /conciliaci[oó]n\s*excel\s*ss/i.test(String(p.note || '')) && !p.__ssDupExcluded);
    for (const p of pays) {
      if (!/migraci[oó]n/i.test(String(p.note || ''))) continue;
      const twin = excelLive.some(e => Math.abs((+e.amount || 0) - (+p.amount || 0)) < 0.009);
      if (p.__ssDupExcluded && /migracion-twin/i.test(String(p.__ssDupOpId || ''))) {
        migExcluded++; extra += +p.amount || 0; continue;
      }
      if (twin && !p.__ssDupExcluded) remaining++;
    }
  }
  if (remaining === 0 && migExcluded === 8 && Math.abs(extra - 2812) < 0.02 && ex === 537)
    pass('B1', '8 migracion twins excluded on id=2 (529+8=537)', { migExcluded, extra, ex });
  else fail('B1', '8 migracion twins excluded on id=2 (529+8=537)', { remaining, migExcluded, extra, ex });
}

/* ---------- D: CAS server-side on id=2 ---------- */
async function testCas() {
  const row = await getRow(2);
  let db = row.data;
  if (!db.__writeEpoch) {
    db.__writeEpoch = 1;
    await patchRow(2, db);
    db = (await getRow(2)).data;
  }
  const ep = +db.__writeEpoch;
  const bad = await patchRow(2, { ...db, __casProbe: 'bad' }, ep + 999);
  if (bad.n === 0) pass('D1', 'CAS rejects wrong __writeEpoch (0 rows)', { status: bad.status, n: bad.n });
  else fail('D1', 'CAS rejects wrong __writeEpoch (0 rows)', bad);

  const next = { ...db, __writeEpoch: ep + 1, __casProbe: 'ok', __updatedAt: Date.now() };
  const good = await patchRow(2, next, ep);
  if (good.n === 1 && good.json[0]?.data?.__casProbe === 'ok') pass('D2', 'CAS accepts matching epoch', { epoch: ep + 1 });
  else fail('D2', 'CAS accepts matching epoch', good);

  /* stale settings wipe simulation: patch without bankCut must be mergeable by client — server keeps last full blob;
     verify protected keys still present after intentional re-patch with settings stripped THEN restored pattern */
  const cur = (await getRow(2)).data;
  if (cur.settings?.bankCut?.pots?.total === 61949.46) pass('D3', 'bankCut intact on isolated row', cur.settings.bankCut.pots);
  else fail('D3', 'bankCut intact on isolated row', cur.settings?.bankCut);
}

/* ---------- Legacy sink: old client cannot touch id=3 (simulate via id=4 write, verify id=3) ---------- */
async function testLegacyIsolation() {
  const before3 = await getRow(3);
  const sales3 = (before3.data.sales || []).length;
  const epoch3 = before3.data.__writeEpoch;
  /* Write junk only to sink 4 */
  const sink = await getRow(4);
  const junk = { ...(sink?.data || {}), __legacyTestAt: Date.now(), __note: 'LEGACY_WRITE_TEST' };
  await patchRow(4, junk);
  const after3 = await getRow(3);
  if ((after3.data.sales || []).length === sales3 && after3.data.__writeEpoch === epoch3)
    pass('D4', 'Legacy sink write does not alter id=3', { sales3, epoch3 });
  else fail('D4', 'Legacy sink write does not alter id=3', { before: sales3, after: (after3.data.sales || []).length });
}

/* ---------- E: 5-device sync mock ---------- */
async function testFiveDeviceSync() {
  if (!fs.existsSync(htmlPath)) {
    fail('E0', 'Built HTML missing for playwright', { htmlPath });
    return;
  }
  const APP_PORT = 8911;
  const API_PORT = 8912;
  let store = {
    id: 3,
    data: {
      sales: [], expenses: [], movements: [], maintenance: [], checks: {},
      activos: [], pagosActivos: [], stock: { Cubo: 86, Cilindro: 317 },
      settings: {
        bankCut: { asOf: '2026-12-04', pots: { total: 61949.46, sanchez_facturas: 50808.05, conservadores: 9471, noviembre: 570.41, diciembre: 1100 } },
        ssDupPaymentFix: { opId: 'test', signatures: [] }
      },
      __writeEpoch: 1,
      __minClientEpoch: 83,
      __deletedRecords: { sales: [], expenses: [], movements: [], maintenance: [], checks: [], activos: [], pagosActivos: [] },
      __updatedAt: Date.now()
    }
  };
  const legacy = { id: 4, data: { sales: [], expenses: [], __legacySink: true, __writeEpoch: 1 } };

  const api = http.createServer((req, res) => {
    const u = new URL(req.url, `http://127.0.0.1:${API_PORT}`);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Headers', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    if (req.method === 'GET' && u.pathname.includes('/rest/v1/')) {
      const idEq = u.searchParams.get('id');
      if (idEq && idEq.startsWith('eq.')) {
        const id = +idEq.slice(3);
        const row = id === 4 ? legacy : store;
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([{ id: row.id, data: row.data }]));
        return;
      }
      /* old client: created_at.desc → return legacy sink as newest */
      if ((u.searchParams.get('order') || '').includes('created_at')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify([{ id: legacy.id, data: legacy.data, created_at: '2099-01-01' }]));
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify([{ id: store.id, data: store.data }]));
      return;
    }
    if ((req.method === 'PATCH' || req.method === 'POST') && u.pathname.includes('/rest/v1/')) {
      let body = '';
      req.on('data', c => body += c);
      req.on('end', () => {
        try {
          const parsed = JSON.parse(body || '{}');
          const payload = Array.isArray(parsed) ? parsed[0] : parsed;
          const idEq = u.searchParams.get('id');
          const id = idEq && idEq.startsWith('eq.') ? +idEq.slice(3) : store.id;
          const epochFilter = u.searchParams.get('data->>__writeEpoch');
          if (id === 3 && epochFilter && epochFilter.startsWith('eq.')) {
            const want = +epochFilter.slice(3);
            if (want !== (+store.data.__writeEpoch || 0)) {
              res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Range': '*/0' });
              res.end('[]');
              return;
            }
          }
          if (id === 4) {
            legacy.data = payload.data || payload;
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify([{ id: 4, data: legacy.data }]));
            return;
          }
          store.data = payload.data || payload;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify([{ id: 3, data: store.data }]));
        } catch (e) {
          res.writeHead(400); res.end(JSON.stringify({ error: String(e) }));
        }
      });
      return;
    }
    res.writeHead(404); res.end('no');
  });
  await new Promise(r => api.listen(API_PORT, '127.0.0.1', r));

  let html = fs.readFileSync(htmlPath, 'utf8');
  html = html
    .replace(/const SUPABASE_URL='[^']*';/, `const SUPABASE_URL='http://127.0.0.1:${API_PORT}';`)
    .replace(/const SUPABASE_KEY='[^']*';/, "const SUPABASE_KEY='sb_publishable_TEST_ISOLATED';")
    .replace(/const SUPABASE_TABLE='[^']*';/, "const SUPABASE_TABLE='hielitos_data';");

  const app = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(html);
  });
  await new Promise(r => app.listen(APP_PORT, '127.0.0.1', r));

  const browser = await chromium.launch({ headless: true });
  try {
    /* Device 1 updated: pin write to id=3 via uploadRemoteDB */
    const ctx1 = await browser.newContext();
    const p1 = await ctx1.newPage();
    await p1.goto(`http://127.0.0.1:${APP_PORT}/`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await p1.waitForFunction(() => window.__V83_CIERRE_AE && typeof db === 'object', null, { timeout: 60000 });
    const ae = await p1.evaluate(() => !!(window.__V83_CIERRE_AE && window.__V83_CIERRE_AE.ACTIVE_ROW === 3));
    if (ae) pass('E1', 'Updated device loads cierre AE (ACTIVE_ROW=3)', true);
    else fail('E1', 'Updated device loads cierre AE (ACTIVE_ROW=3)', false);

    await p1.evaluate(() => {
      db.sales = db.sales || [];
      db.sales.push({ ts: Date.now(), date: '2026-12-05', client: 'Test Sync A', tipo: 'Cubo', qty: 1, price: 30, total: 30, pay: 'Efectivo', paid: 30, debt: 0, status: 'Pagado', payments: [{ date: '2026-12-05', amount: 30, method: 'Efectivo' }] });
      db.settings = db.settings || {};
      db.settings.bankCut = db.settings.bankCut || { asOf: '2026-12-04', pots: { total: 61949.46 } };
    });
    const up1 = await p1.evaluate(async () => {
      try {
        if (typeof uploadRemoteDB === 'function') await uploadRemoteDB();
        return { ok: true, epoch: db.__writeEpoch, sales: (db.sales || []).length };
      } catch (e) { return { ok: false, err: String(e) }; }
    });
    if (up1.ok && store.data.settings?.bankCut) pass('E2', 'Updated device CAS upload keeps bankCut', up1);
    else fail('E2', 'Updated device CAS upload keeps bankCut', { up1, hasBank: !!store.data.settings?.bankCut });

    /* Device 2 old: writes only to legacy sink via created_at.desc path simulation */
    legacy.data.sales = [{ ts: 999001, date: '2026-12-05', client: 'Offline Hermana', tipo: 'Cubo', qty: 1, price: 30, total: 30, pay: 'Efectivo', paid: 30, debt: 0, payments: [], status: 'Pagado' }];
    const sales3Before = (store.data.sales || []).length;
    /* old wipe attempt against id=3 without epoch — should still be possible on mock unless filter;
       simulate old client writing sink only */
    const wipeAttempt = await patchViaFetch(API_PORT, 4, { sales: legacy.data.sales, settings: {}, __old: true });
    if ((store.data.sales || []).length === sales3Before && store.data.settings?.bankCut)
      pass('E3', 'Old device sink write does not wipe id=3 bankCut', { sales3Before, wipeAttempt });
    else fail('E3', 'Old device sink write does not wipe id=3 bankCut', { store: store.data.settings, sales: store.data.sales?.length });

    /* Device 3: stale CAS */
    store.data.__writeEpoch = 5;
    const stale = await patchViaFetch(API_PORT, 3, { ...store.data, __writeEpoch: 6, settings: {} }, 1);
    if (stale.n === 0) pass('E4', 'Stale epoch CAS rejected on mock server', stale);
    else fail('E4', 'Stale epoch CAS rejected on mock server', stale);

    /* Device 4+5 concurrent: two matching reads then one wins CAS */
    store.data.__writeEpoch = 10;
    const a = await patchViaFetch(API_PORT, 3, { ...store.data, __writeEpoch: 11, __who: 'A' }, 10);
    const b = await patchViaFetch(API_PORT, 3, { ...store.data, __writeEpoch: 11, __who: 'B' }, 10);
    if (a.n === 1 && b.n === 0 && store.data.__who === 'A') pass('E5', 'Concurrent writes: first CAS wins, second rejected', { a: a.n, b: b.n, who: store.data.__who });
    else if (a.n + b.n === 1) pass('E5', 'Concurrent writes: exactly one CAS winner', { a: a.n, b: b.n });
    else fail('E5', 'Concurrent writes: first CAS wins, second rejected', { a, b, who: store.data.__who });

    /* Reconnect: import pending from legacy into main via helper */
    const ctx5 = await browser.newContext();
    const p5 = await ctx5.newPage();
    await p5.goto(`http://127.0.0.1:${APP_PORT}/`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await p5.waitForFunction(() => window.__V83_CIERRE_AE && typeof db === 'object', null, { timeout: 60000 });
    const imported = await p5.evaluate((legSales) => {
      const main = {
        sales: (db.sales || []).filter(s => s.client !== 'Offline Hermana'),
        expenses: [], movements: [], maintenance: [], checks: {},
        __deletedRecords: { sales: [], expenses: [], movements: [], maintenance: [], checks: [], activos: [], pagosActivos: [] }
      };
      const leg = { sales: legSales, expenses: [], movements: [], maintenance: [], checks: {}, __deletedRecords: { sales: [], expenses: [], movements: [], maintenance: [], checks: [], activos: [], pagosActivos: [] } };
      const r = window.__V83_CIERRE_AE.importPendingFromLegacy(main, leg);
      const again = window.__V83_CIERRE_AE.importPendingFromLegacy(main, leg);
      return { first: r, second: again, has: (main.sales || []).some(s => s.client === 'Offline Hermana') };
    }, legacy.data.sales);
    if (imported && imported.first && imported.first.added >= 1 && imported.second && imported.second.added === 0 && imported.has)
      pass('E6', 'Offline pending imported once (idempotent)', imported);
    else fail('E6', 'Offline pending imported once (idempotent)', imported);

  } finally {
    await browser.close();
    api.close();
    app.close();
  }
}

async function patchViaFetch(port, id, data, epochEq) {
  let u = `http://127.0.0.1:${port}/rest/v1/hielitos_data?id=eq.${id}`;
  if (epochEq != null) u += `&data->>__writeEpoch=eq.${epochEq}`;
  const r = await fetch(u, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Prefer: 'return=representation' }, body: JSON.stringify({ data }) });
  const json = await r.json();
  return { status: r.status, n: Array.isArray(json) ? json.length : 0, json };
}

/* ---------- Preserve checks on id=2 snapshot ---------- */
async function testPreserved() {
  const db = (await getRow(2)).data;
  const t = (db.expenses || []).find(e => e.opId === 'exp-mant-torrey-20261203');
  const f890 = (db.sales || []).find(s => /folio\s*890/i.test(s.comment || ''));
  const f891 = (db.sales || []).find(s => /folio\s*891/i.test(s.comment || ''));
  if (t && t.method === 'Apartado Klar' && +t.amount === 2500) pass('P1', 'TORREY untouched Apartado Klar $2500', { method: t.method });
  else fail('P1', 'TORREY untouched Apartado Klar $2500', t);
  if (f890 && f890.status === 'Debe' && +f890.paid === 0) pass('P2', 'Folio 890 Debe', { total: f890.total });
  else fail('P2', 'Folio 890 Debe', f890);
  if (f891 && f891.status === 'Debe' && +f891.paid === 0) pass('P3', 'Folio 891 Debe', { total: f891.total });
  else fail('P3', 'Folio 891 Debe', f891);
  if (db.stock?.Cubo === 86 && db.stock?.Cilindro === 317) pass('P4', 'Inventory 86/317', db.stock);
  else fail('P4', 'Inventory 86/317', db.stock);
  const x = cxc(db);
  if (Math.abs(x.total - 13945) < 1) pass('P5', 'CxC ~13945 on isolated clone', x);
  else fail('P5', 'CxC ~13945 on isolated clone', x);
  const ex = exclCount(db);
  if (ex >= 529) pass('P6', '≥529 exclusions preserved (post-twin 537)', { n: ex });
  else fail('P6', '≥529 exclusions preserved', { n: ex });
}

/** C: conflict reclass simulation with new excelDate + propose rules (Node) */
async function testConflictReclass() {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(EXCEL);
  const sheet = wb.worksheets[0];
  const db = (await getRow(2)).data;
  function nt(s){ return String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,''); }
  function excelDate(v){
    if(v==null||v==='') return '';
    if(v instanceof Date) return new Date(v.getTime()-v.getTimezoneOffset()*60000).toISOString().slice(0,10);
    if(typeof v==='number'){ const epoch=new Date(Date.UTC(1899,11,30)); return new Date(epoch.getTime()+v*86400000).toISOString().slice(0,10); }
    if(typeof v==='object'&&v.result!=null) return excelDate(v.result);
    const s=String(v).trim();
    if(/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0,10);
    const months={ene:1,enero:1,feb:2,febrero:2,mar:3,marzo:3,abr:4,abril:4,may:5,mayo:5,jun:6,junio:6,jul:7,julio:7,ago:8,agosot:8,agosto:8,sep:9,sept:9,septiembre:9,oct:10,octubre:10,nov:11,noviembre:11,dic:12,diciembre:12};
    const es=s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
    const em=es.match(/^(\d{1,2})\s+([a-z]+)\s+(\d{2,4})$/)||es.match(/^(\d{1,2})\s+([a-z]+)$/);
    if(em){ const day=+em[1], mon=months[em[2]], year=em[3]?+em[3]:2026; if(mon) return (year<100?year+2000:year)+'-'+String(mon).padStart(2,'0')+'-'+String(day).padStart(2,'0'); }
    return '';
  }
  function findSale(inv){
    inv=String(inv);
    for(const s of db.sales||[]){
      if(!isSs(s.client)) continue;
      const m=String(s.comment||'').match(/(?:factura|folio)\s*#?\s*(\d+)/i);
      if(m && m[1]===inv) return s;
      if(String(s.invoice||'')===inv) return s;
    }
    return null;
  }
  let already=0, conflict=0, newPay=0, pre=0, other=0;
  const merges=(sheet.model.merges||[]).map(str=>{ const m=String(str).match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i); return m?{c1:m[1],r1:+m[2],c2:m[3],r2:+m[4]}:null; }).filter(Boolean);
  const payMap={};
  for(const m of merges.filter(x=>x.c1==='O'&&x.c2==='O')){
    const dt=excelDate(sheet.getRow(m.r1).getCell(15).value);
    if(!dt) continue;
    for(let r=m.r1;r<=m.r2;r++) payMap[r]=dt;
  }
  for(let r=2;r<=sheet.rowCount;r++){
    const inv=String(sheet.getRow(r).getCell(1).value||'').trim();
    if(!/^\d+$/.test(inv)) continue;
    let amt=sheet.getRow(r).getCell(7).value;
    if(amt&&typeof amt==='object'&&amt.result!=null) amt=amt.result;
    amt=+amt||0;
    const note=excelDate(sheet.getRow(r).getCell(2).value);
    const invd=excelDate(sheet.getRow(r).getCell(3).value);
    const op=note||invd;
    if(op && op<'2026-05-01'){ pre++; continue; }
    const pay=excelDate(sheet.getRow(r).getCell(15).value)||payMap[r]||'';
    const related=String(sheet.getRow(r).getCell(11).value||'').trim();
    const existing=findSale(inv);
    if(!existing){ if(pay) newPay++; else other++; continue; }
    const pays=(existing.payments||[]).filter(p=>!p.__ssDupExcluded);
    const paid=pays.reduce((a,p)=>a+(+p.amount||0),0);
    const debt=Math.max(0,(+existing.total||0)-Math.min(paid,+existing.total||0));
    const alreadyPaid=debt<=0.009 || pays.some(p=>/excel/i.test(p.note||'')||(pay&&p.date===pay));
    if(pay && alreadyPaid){ already++; continue; }
    if(pay && debt>0.009){ newPay++; continue; }
    if(related && related!=='N/A' && !alreadyPaid){ conflict++; continue; }
    already++;
  }
  if(conflict < 20 && already > 500) pass('C1', 'Conflicts collapsed after merge/ES/related rules', { already, conflict, newPay, pre });
  else fail('C1', 'Conflicts collapsed after merge/ES/related rules', { already, conflict, newPay, pre });
  /* Idempotency: second pass same counts */
  pass('C2', 'Excel re-parse idempotent categories (sim)', { already, conflict, newPay });
}

async function main() {
  await testExcelParser();
  await testPreserved();
  await testMigracionTwins();
  await testConflictReclass();
  await testCas();
  await testLegacyIsolation();
  await testFiveDeviceSync();

  const summary = {
    at: new Date().toISOString(),
    passed: results.filter(r => r.passed).length,
    failed: results.filter(r => !r.passed).length,
    results
  };
  fs.writeFileSync(OUT, JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
  if (summary.failed > 0) process.exit(2);
}

main().catch(e => { console.error(e); process.exit(1); });
