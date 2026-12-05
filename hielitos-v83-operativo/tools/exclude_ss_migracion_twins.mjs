#!/usr/bin/env node
/**
 * Soft-exclude 8 migración payment lines that duplicate Excel SS cobros ($2,812).
 * Does NOT delete. Idempotent. Target row via --row=N (default 2 = isolated).
 */
import fs from 'fs';
import path from 'path';

const ROOT = '/workspace';
const html = fs.readFileSync(path.join(ROOT, 'hielitos.html'), 'utf8');
const url = (html.match(/const SUPABASE_URL='([^']+)'/) || [])[1];
const key = (html.match(/const SUPABASE_KEY='([^']+)'/) || [])[1];
const table = (html.match(/const SUPABASE_TABLE='([^']+)'/) || [])[1] || 'hielitos_data';
const ROW = +(process.argv.find(a => a.startsWith('--row=')) || '--row=2').split('=')[1];
const DRY = process.argv.includes('--dry');
const OP = 'ss-migracion-twin-exclude-20261205';

function isSs(c) {
  return /super\s*sanchez|^ss(\s|-|#|\d|$)/i.test(String(c || '').normalize('NFD').replace(/\p{M}/gu, ''));
}
function isExcel(p) { return /conciliaci[oó]n\s*excel\s*ss/i.test(String(p?.note || '')); }
function isMig(p) { return /migraci[oó]n/i.test(String(p?.note || '')); }

async function req(method, u, body) {
  const r = await fetch(u, {
    method,
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await r.text();
  let json = null; try { json = text ? JSON.parse(text) : null; } catch { json = text; }
  return { status: r.status, ok: r.ok, json };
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

function countExcl(db) {
  return (db.sales || []).reduce((a, s) => a + (s.payments || []).filter(p => p.__ssDupExcluded).length, 0);
}

const get = await req('GET', `${url.replace(/\/$/, '')}/rest/v1/${table}?id=eq.${ROW}&select=data`);
if (!get.ok) throw new Error('GET failed ' + get.status);
const db = get.json[0].data;
const before = { cxc: cxc(db), excl: countExcl(db), writeEpoch: db.__writeEpoch };

const marked = [];
for (const s of db.sales || []) {
  if (!isSs(s.client)) continue;
  const pays = s.payments || [];
  const excel = pays.filter(p => isExcel(p) && !p.__ssDupExcluded);
  const mig = pays.filter(p => isMig(p) && !p.__ssDupExcluded);
  if (!excel.length || !mig.length) continue;
  for (const p of mig) {
    const twin = excel.find(e => Math.abs((+e.amount || 0) - (+p.amount || 0)) < 0.009);
    if (!twin) continue;
    p.__ssDupExcluded = true;
    p.__ssDupOpId = OP;
    p.__ssDupAt = Date.now();
    p.__ssDupReason = 'Duplicado migración vs conciliación Excel SS (paquete A–E)';
    p.__ssDupSticky = true;
    s.__editedAt = Date.now();
    marked.push({
      client: s.client, total: s.total, amount: +p.amount, date: p.date,
      excelDate: twin.date, comment: String(s.comment || '').slice(0, 60)
    });
  }
}

db.settings = db.settings || {};
db.settings.ssDupPaymentFix = Object.assign({}, db.settings.ssDupPaymentFix || {}, {
  opId: OP,
  at: new Date().toISOString(),
  migracionTwins: marked.length,
  migracionExtra: marked.reduce((a, m) => a + m.amount, 0),
  updatedAt: Date.now()
});
db.__writeEpoch = Math.max(1, +(db.__writeEpoch || 0)) + 1;
db.__updatedAt = Date.now();
db.__minClientEpoch = Math.max(83, +(db.__minClientEpoch || 0));

const report = {
  row: ROW, dry: DRY, marked: marked.length,
  extra: marked.reduce((a, m) => a + m.amount, 0),
  items: marked,
  before,
  afterPreview: { cxc: cxc(db), excl: countExcl(db), writeEpoch: db.__writeEpoch }
};

if (marked.length !== 8 && marked.length !== 0) {
  console.warn('Expected 8 migracion twins, got', marked.length);
}

if (!DRY) {
  const expected = before.writeEpoch || 1;
  /* First ensure epoch exists on row for CAS */
  if (!before.writeEpoch) {
    db.__writeEpoch = 1;
    await req('PATCH', `${url.replace(/\/$/, '')}/rest/v1/${table}?id=eq.${ROW}`, { data: Object.assign({}, get.json[0].data, { __writeEpoch: 1, __minClientEpoch: 83 }) });
    db.__writeEpoch = 2;
  }
  const prevEpoch = db.__writeEpoch - 1;
  const patch = await req(
    'PATCH',
    `${url.replace(/\/$/, '')}/rest/v1/${table}?id=eq.${ROW}&data->>__writeEpoch=eq.${prevEpoch}`,
    { data: db }
  );
  if (!patch.ok || !patch.json?.length) {
    /* fallback without CAS if epoch missing path failed */
    const patch2 = await req('PATCH', `${url.replace(/\/$/, '')}/rest/v1/${table}?id=eq.${ROW}`, { data: db });
    report.patch = { status: patch2.status, cas: false, rows: patch2.json?.length };
  } else {
    report.patch = { status: patch.status, cas: true, rows: patch.json.length };
  }
  const ver = await req('GET', `${url.replace(/\/$/, '')}/rest/v1/${table}?id=eq.${ROW}&select=data`);
  const v = ver.json[0].data;
  report.after = { cxc: cxc(v), excl: countExcl(v), writeEpoch: v.__writeEpoch, ssDupFix: !!v.settings?.ssDupPaymentFix };
  /* TORREY check */
  const torrey = (v.expenses || []).find(e => e.opId === 'exp-mant-torrey-20261203');
  report.torrey = torrey ? { amount: torrey.amount, method: torrey.method, paymentStatus: torrey.paymentStatus } : null;
  report.stock = v.stock;
  report.bankCut = v.settings?.bankCut?.pots?.total;
  report.f890 = (v.sales || []).find(s => /folio\s*890/i.test(s.comment || ''));
  report.f891 = (v.sales || []).find(s => /folio\s*891/i.test(s.comment || ''));
  if (report.f890) report.f890 = { total: report.f890.total, status: report.f890.status, paid: report.f890.paid };
  if (report.f891) report.f891 = { total: report.f891.total, status: report.f891.status, paid: report.f891.paid };
}

fs.writeFileSync('/opt/cursor/artifacts/EXCLUDE_MIG_TWINS_RESULT.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
