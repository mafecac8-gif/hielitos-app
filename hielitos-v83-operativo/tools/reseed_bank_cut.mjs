#!/usr/bin/env node
/**
 * Re-seed settings.bankCut / cashPhysicalCut on Supabase id=3 without
 * touching stock, movements, sales, expenses, or klarInitial.
 * Safe to re-run (idempotent overwrite of those settings keys only).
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

const BANK = {
  asOf: '2026-12-04',
  pots: {
    sanchez_facturas: 50808.05,
    conservadores: 9471.0,
    noviembre: 570.41,
    diciembre: 1100.0,
    total: 61949.46
  },
  postCutPending: {
    date: '2026-12-05',
    items: [
      { folio: 890, client: 'SS Nacajuca 1', amount: 380, method: 'Transferencia' },
      { folio: 891, client: 'SS Nacajuca 3', amount: 247, method: 'Transferencia' }
    ],
    total: 627,
    status: 'identified_not_bank_verified',
    projected_if_credited: {
      sanchez_facturas: 51435.05,
      conservadores: 9471.0,
      noviembre: 570.41,
      diciembre: 1100.0,
      total: 62576.46
    }
  }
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
function cxc(db) {
  let ss = 0, reg = 0;
  for (const s of db.sales || []) {
    const d = Math.max(0, (+s.total || 0) - (+s.paid || 0));
    if (d <= 0.009) continue;
    if (isSs(s.client)) ss += d; else reg += d;
  }
  return { ss: +ss.toFixed(2), reg: +reg.toFixed(2), total: +(ss + reg).toFixed(2) };
}

const report = { at: new Date().toISOString(), action: 'reseed_bank_cut' };

const get = await request('GET', `${url}/rest/v1/${table}?id=eq.3&select=data`, {
  apikey: key, Authorization: 'Bearer ' + key, Accept: 'application/json'
});
if (!get.ok || !get.json?.[0]?.data) throw new Error('GET failed ' + get.status);
const db = get.json[0].data;

const backupPath = `/opt/cursor/artifacts/RESPALDO_PRE_BANKCUT_RESEED_${Date.now()}.json`;
fs.writeFileSync(backupPath, JSON.stringify(db));
report.backup = { path: backupPath, sha256: crypto.createHash('sha256').update(JSON.stringify(db)).digest('hex'), bytes: JSON.stringify(db).length };
report.before = {
  stock: db.stock,
  cxc: cxc(db),
  settingsKeys: Object.keys(db.settings || {}),
  hadBankCut: !!(db.settings && db.settings.bankCut),
  klarInitial: db.settings?.klarInitial,
  hasAdj: (db.movements || []).some(m => m.opId === 'adj-phys-cubo-20261205'),
  hasTorrey: (db.expenses || []).some(e => e.opId === 'exp-mant-torrey-20261203')
};

db.settings = db.settings || {};
const klarInitialPreserved = db.settings.klarInitial;
db.settings.bankCut = BANK;
db.settings.cashPhysicalCut = CASH;
db.settings.klarDisplayMode = 'bank_cut_dated';
if (klarInitialPreserved != null) db.settings.klarInitial = klarInitialPreserved;
db.__updatedAt = Date.now();
db.__bankCutReseedAt = report.at;

const patch = await request('PATCH', `${url}/rest/v1/${table}?id=eq.3`, {
  apikey: key,
  Authorization: 'Bearer ' + key,
  Accept: 'application/json',
  'Content-Type': 'application/json',
  Prefer: 'return=representation'
}, JSON.stringify({ data: db }));
report.patchStatus = patch.status;
if (!patch.ok) {
  fs.writeFileSync('/opt/cursor/artifacts/BANKCUT_RESEED_RESULT.json', JSON.stringify(report, null, 2));
  throw new Error('PATCH failed ' + patch.status + ' ' + String(patch.text).slice(0, 400));
}

const ver = await request('GET', `${url}/rest/v1/${table}?id=eq.3&select=data`, {
  apikey: key, Authorization: 'Bearer ' + key, Accept: 'application/json'
});
const v = ver.json?.[0]?.data;
report.verify = {
  stock: v?.stock,
  cxc: cxc(v || {}),
  bankCut: v?.settings?.bankCut?.pots,
  bankCutAsOf: v?.settings?.bankCut?.asOf,
  cashPhysical: v?.settings?.cashPhysicalCut,
  klarInitial: v?.settings?.klarInitial,
  settingsKeys: Object.keys(v?.settings || {}),
  hasAdj: (v?.movements || []).some(m => m.opId === 'adj-phys-cubo-20261205'),
  hasTorrey: (v?.expenses || []).some(e => e.opId === 'exp-mant-torrey-20261203')
};
fs.writeFileSync('/opt/cursor/artifacts/BANKCUT_RESEED_RESULT.json', JSON.stringify(report, null, 2));
fs.writeFileSync(path.join(ROOT, 'hielitos-v83-operativo/PRODUCCION/BANKCUT_RESEED_RESULT.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (!report.verify.bankCut || report.verify.stock?.Cubo !== 86 || report.verify.stock?.Cilindro !== 317) process.exit(2);
