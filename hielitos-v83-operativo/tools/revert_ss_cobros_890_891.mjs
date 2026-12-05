#!/usr/bin/env node
/**
 * Authorized: revert incorrect SS collections on Folio 890 ($380) and 891 ($247).
 * Keep sales qty/price/date/inventory. Leave as Debe.
 * Remove bankCut postCutPending $627 projection.
 * Does NOT reimport r4 or touch inventory adjustments / TORREY.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const ROOT = '/workspace';
const html = fs.readFileSync(path.join(ROOT, 'hielitos.html'), 'utf8');
const url = (html.match(/const SUPABASE_URL='([^']+)'/) || [])[1];
const key = (html.match(/const SUPABASE_KEY='([^']+)'/) || [])[1];
const table = (html.match(/const SUPABASE_TABLE='([^']+)'/) || [])[1] || 'hielitos_data';
if (!url || !key?.startsWith('sb_publishable_')) throw new Error('bad credentials');

const TARGETS = {
  '890': { amount: 380, clientHint: /nacajuca\s*1/i },
  '891': { amount: 247, clientHint: /nacajuca\s*3/i }
};

const BANK = {
  asOf: '2026-12-04',
  pots: {
    sanchez_facturas: 50808.05,
    conservadores: 9471.0,
    noviembre: 570.41,
    diciembre: 1100.0,
    total: 61949.46
  },
  postCutPending: null,
  note: 'Corte bancario confirmado. Folios 890/891 NO pagados — sin proyección.'
};
const CASH = {
  asOf: '2026-10-31',
  amount: 35638,
  note: 'Efectivo físico de referencia al 31-oct-2026; no es efectivo actual de diciembre'
};

async function request(method, u, headers, body) {
  const r = await fetch(u, { method, headers, body });
  const text = await r.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (_) { json = text; }
  return { status: r.status, ok: r.ok, json, text };
}

function isSs(c) {
  return /super\s*sanchez|^ss(\s|-|#|\d|$)/i.test(String(c || '').normalize('NFD').replace(/\p{M}/gu, ''));
}
function isPub(c) {
  return /p[uú]blico|mostrador|general|walk.?in/i.test(String(c || ''));
}
function folioOf(s) {
  const m = String(s.comment || '').match(/(?:factura|folio)\s*#?\s*(\d+)/i);
  return m ? m[1] : String(s.invoice || s.ssInvoice || s.factura || '');
}
function cxc(db) {
  let ss = 0, reg = 0, pub = 0;
  for (const s of db.sales || []) {
    const d = Math.max(0, (+s.total || 0) - (+s.paid || 0));
    if (d <= 0.009) continue;
    if (isSs(s.client)) ss += d;
    else if (isPub(s.client)) pub += d;
    else reg += d;
  }
  return { ss: +ss.toFixed(2), reg: +reg.toFixed(2), pub: +pub.toFixed(2), total: +(ss + reg + pub).toFixed(2) };
}

const report = { at: new Date().toISOString(), action: 'revert_ss_cobros_890_891' };

const get = await request('GET', `${url}/rest/v1/${table}?id=eq.3&select=data`, {
  apikey: key, Authorization: 'Bearer ' + key, Accept: 'application/json'
});
if (!get.ok || !get.json?.[0]?.data) throw new Error('GET failed ' + get.status);
const db = get.json[0].data;

const backupPath = `/opt/cursor/artifacts/RESPALDO_PRE_REVERT_890_891_${Date.now()}.json`;
const raw = JSON.stringify(db);
fs.writeFileSync(backupPath, raw);
report.backup = { path: backupPath, sha256: crypto.createHash('sha256').update(raw).digest('hex'), bytes: raw.length };
report.before = {
  stock: db.stock,
  cxc: cxc(db),
  hasAdj: (db.movements || []).some(m => m.opId === 'adj-phys-cubo-20261205'),
  hasTorrey: (db.expenses || []).some(e => e.opId === 'exp-mant-torrey-20261203')
};

report.reverted = [];
for (const [folio, spec] of Object.entries(TARGETS)) {
  const hits = (db.sales || []).filter(s => folioOf(s) === folio);
  if (!hits.length) {
    report.reverted.push({ folio, ok: false, reason: 'not_found' });
    continue;
  }
  for (const s of hits) {
    const before = {
      paid: s.paid, debt: s.debt, status: s.status, pay: s.pay,
      lastPayDate: s.lastPayDate, payments: structuredClone(s.payments || []),
      total: s.total, qty: s.qty, price: s.price, date: s.date, client: s.client
    };
    // Only revert if this looks like the incorrect Dec 5 collection
    const payAmt = +(s.paid || 0);
    const hasDec5 = (s.payments || []).some(p => String(p.date) === '2026-12-05' && Math.abs((+p.amount || 0) - spec.amount) < 0.01)
      || String(s.lastPayDate) === '2026-12-05'
      || /\[cobro 2026-12-05\]/i.test(String(s.comment || ''));
    if (!hasDec5 && Math.abs(payAmt - spec.amount) > 0.01) {
      report.reverted.push({ folio, ok: false, reason: 'no_dec5_cobro_match', before });
      continue;
    }
    s.payments = [];
    s.paid = 0;
    s.debt = +s.total || spec.amount;
    s.status = 'Debe';
    s.pay = 'Debe';
    s.lastPayDate = '';
    s.lastPayMethod = '';
    delete s.__paidAt;
    s.__editedAt = Date.now();
    s.__editNote = 'Reversión cobro incorrecto folio ' + folio + ' (autorizado 2026-12-05): no estaba pagado';
    s.comment = String(s.comment || '')
      .replace(/\s*\[cobro 2026-12-05\]/gi, '')
      .replace(/\s+$/,'');
    if (!/folio\s*890|folio\s*891/i.test(s.comment)) {
      s.comment = (s.comment ? s.comment + ' · ' : '') + 'Folio ' + folio;
    }
    report.reverted.push({ folio, ok: true, before, after: { paid: s.paid, debt: s.debt, status: s.status, pay: s.pay, comment: s.comment, total: s.total, qty: s.qty, date: s.date } });
  }
}

if (!report.reverted.every(x => x.ok)) {
  fs.writeFileSync('/opt/cursor/artifacts/REVERT_890_891_RESULT.json', JSON.stringify(report, null, 2));
  throw new Error('Abort: could not cleanly identify both cobros');
}

db.settings = db.settings || {};
const klarInitialPreserved = db.settings.klarInitial;
db.settings.bankCut = BANK;
db.settings.cashPhysicalCut = CASH;
db.settings.klarDisplayMode = 'bank_cut_dated';
if (klarInitialPreserved != null) db.settings.klarInitial = klarInitialPreserved;
db.__updatedAt = Date.now();
db.__revert890891At = report.at;

const patch = await request('PATCH', `${url}/rest/v1/${table}?id=eq.3`, {
  apikey: key,
  Authorization: 'Bearer ' + key,
  Accept: 'application/json',
  'Content-Type': 'application/json',
  Prefer: 'return=representation'
}, JSON.stringify({ data: db }));
report.patchStatus = patch.status;
if (!patch.ok) {
  fs.writeFileSync('/opt/cursor/artifacts/REVERT_890_891_RESULT.json', JSON.stringify(report, null, 2));
  throw new Error('PATCH failed ' + patch.status + ' ' + String(patch.text).slice(0, 400));
}

const ver = await request('GET', `${url}/rest/v1/${table}?id=eq.3&select=data`, {
  apikey: key, Authorization: 'Bearer ' + key, Accept: 'application/json'
});
const v = ver.json?.[0]?.data;
const f890 = (v.sales || []).find(s => folioOf(s) === '890');
const f891 = (v.sales || []).find(s => folioOf(s) === '891');
report.verify = {
  stock: v.stock,
  cxc: cxc(v),
  folio890: f890 && { paid: f890.paid, debt: f890.debt, status: f890.status, pay: f890.pay, total: f890.total, qty: f890.qty, date: f890.date },
  folio891: f891 && { paid: f891.paid, debt: f891.debt, status: f891.status, pay: f891.pay, total: f891.total, qty: f891.qty, date: f891.date },
  bankCut: v.settings?.bankCut?.pots,
  postCutPending: v.settings?.bankCut?.postCutPending,
  klarInitial: v.settings?.klarInitial,
  hasAdj: (v.movements || []).some(m => m.opId === 'adj-phys-cubo-20261205'),
  hasTorrey: (v.expenses || []).some(e => e.opId === 'exp-mant-torrey-20261203')
};

fs.writeFileSync('/opt/cursor/artifacts/REVERT_890_891_RESULT.json', JSON.stringify(report, null, 2));
fs.writeFileSync(path.join(ROOT, 'hielitos-v83-operativo/PRODUCCION/REVERT_890_891_RESULT.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));

const okCxc = report.verify.cxc.ss === 13015 && report.verify.cxc.reg === 930 && report.verify.cxc.total === 13945;
const okDebt = report.verify.folio890?.debt === 380 && report.verify.folio891?.debt === 247
  && report.verify.folio890?.paid === 0 && report.verify.folio891?.paid === 0;
const okStock = report.verify.stock?.Cubo === 86 && report.verify.stock?.Cilindro === 317;
if (!okCxc || !okDebt || !okStock) process.exit(2);
