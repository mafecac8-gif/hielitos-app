#!/usr/bin/env node
/**
 * Soft-exclude confirmed SS duplicate payment lines (May–Dec 2026).
 * Prefer Excel "conciliación Excel SS" as authorized evidence.
 * Does NOT delete payments. Idempotent via __ssDupExcluded + __ssDupOpId.
 * Does NOT reimport r4 / touch inventory / TORREY / bankCut pots amounts.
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

const OP = 'ss-dup-exclude-20261205';
const DRY = process.argv.includes('--dry');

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
function isDon(s) {
  return !!(s && (s.status === 'Donación' || s.pay === 'Donación' || s.isDonation));
}
function folioOf(s) {
  const m = String(s.comment || '').match(/(?:factura|folio)\s*#?\s*(\d+)/i);
  return m ? m[1] : String(s.invoice || s.ssInvoice || s.factura || '');
}
function month(d) { return String(d || '').slice(0, 7); }
function isExcelPay(p) {
  return /conciliaci[oó]n\s*excel\s*ss/i.test(String(p?.note || ''));
}
function isKlarApartadoPay(p) {
  const m = String(p?.method || '');
  const n = String(p?.note || '').trim();
  if (/apartado\s*klar/i.test(m)) return true;
  // empty-note Klar Sánchez / Apartado Klar variants only — not plain Transferencia
  if (!n && /klar/i.test(m) && /s[aá]nchez|apartado/i.test(m)) return true;
  return false;
}
function isSsClientPayMethod(p) {
  // legitimate SS transfer cobros
  return /transf/i.test(String(p?.method || '')) || isExcelPay(p);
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

function validPayAmount(p) {
  return p && !p.__ssDupExcluded ? (+p.amount || 0) : 0;
}

function cobrosSsByMonth(db, mo) {
  let excel = 0, emptyKlar = 0, other = 0, excluded = 0, valid = 0;
  for (const s of db.sales || []) {
    if (!isSs(s.client) || isDon(s)) continue;
    for (const p of s.payments || []) {
      if (month(p.date) !== mo) continue;
      const a = +p.amount || 0;
      if (p.__ssDupExcluded) { excluded += a; continue; }
      valid += a;
      if (isExcelPay(p)) excel += a;
      else if (isKlarApartadoPay(p)) emptyKlar += a;
      else other += a;
    }
  }
  return {
    valid: +valid.toFixed(2), excel: +excel.toFixed(2), emptyKlar: +emptyKlar.toFixed(2),
    other: +other.toFixed(2), excluded: +excluded.toFixed(2)
  };
}

function markDuplicatesOnSale(s) {
  const pays = Array.isArray(s.payments) ? s.payments : [];
  if (!pays.length) return [];
  const marked = [];
  const excel = pays.filter(isExcelPay);
  const excelSum = excel.reduce((a, p) => a + (+p.amount || 0), 0);
  const total = +s.total || 0;
  const excelCovers = excelSum >= total - 0.02 && total > 0;

  // Authoritative amounts already recorded via Excel notes
  const excelAmountKeys = new Map(); // amount fixed2 -> count
  for (const p of excel) {
    const k = (+p.amount || 0).toFixed(2);
    excelAmountKeys.set(k, (excelAmountKeys.get(k) || 0) + 1);
  }

  // Also treat non-excluded Transferencia with note cobro/migración as evidence of real collection
  const realNonExcel = pays.filter(p =>
    !isExcelPay(p) && !isKlarApartadoPay(p) && !p.__ssDupExcluded &&
    (/transf/i.test(String(p.method || '')) || /cobro|migraci/i.test(String(p.note || '')))
  );
  const realAmounts = new Map();
  for (const p of [...excel, ...realNonExcel]) {
    const k = (+p.amount || 0).toFixed(2);
    realAmounts.set(k, (realAmounts.get(k) || 0) + 1);
  }
  const realSum = [...excel, ...realNonExcel].reduce((a, p) => a + (+p.amount || 0), 0);
  const realCovers = realSum >= total - 0.02 && total > 0;

  for (const p of pays) {
    if (p.__ssDupExcluded && p.__ssDupOpId === OP) continue; // already this op
    if (!isKlarApartadoPay(p)) continue; // never auto-exclude non-Klar-apartado here

    const amt = (+p.amount || 0).toFixed(2);
    let reason = '';
    if (excel.length && excelAmountKeys.has(amt)) {
      reason = 'Mismo importe que cobro conciliación Excel SS en la misma venta';
    } else if (excelCovers) {
      reason = 'Factura ya cubierta por cobro(s) conciliación Excel SS';
    } else if (realAmounts.has(amt) && realNonExcel.length) {
      reason = 'Mismo importe que cobro Transferencia/cobro ya registrado (no Apartado Klar)';
    } else if (realCovers && excel.length === 0 && realNonExcel.length) {
      reason = 'Factura ya cubierta por cobros Transferencia legítimos; Apartado Klar duplica';
    } else {
      continue; // keep — no confirmed duplicate evidence
    }

    // Don't mark if this is the ONLY payment on the sale (would leave unpaid incorrectly in cobros history display — but paid uses min; still if only klar and no excel, KEEP)
    const others = pays.filter(x => x !== p && !x.__ssDupExcluded);
    if (others.length === 0) continue;

    p.__ssDupExcluded = true;
    p.__ssDupOpId = OP;
    p.__ssDupAt = new Date().toISOString();
    p.__ssDupReason = reason;
    p.__ssDupEvidence = {
      folio: folioOf(s),
      saleDate: s.date,
      saleTotal: total,
      payDate: p.date,
      amount: +p.amount || 0,
      method: p.method || '',
      excelPays: excel.map(e => ({ date: e.date, amount: +e.amount || 0, note: e.note })),
      keptPayments: others.filter(x => !x.__ssDupExcluded || x === p).length
    };
    marked.push({
      folio: folioOf(s), client: s.client, saleDate: s.date, payDate: p.date,
      amount: +p.amount || 0, method: p.method, reason
    });
  }

  // Second pass: duplicate Klar-apartado lines identical to each other (same date+amount) keep first
  const seenKlar = new Map();
  for (const p of pays) {
    if (!isKlarApartadoPay(p) || p.__ssDupExcluded) continue;
    const k = [p.date, (+p.amount || 0).toFixed(2)].join('|');
    if (seenKlar.has(k)) {
      p.__ssDupExcluded = true;
      p.__ssDupOpId = OP;
      p.__ssDupAt = new Date().toISOString();
      p.__ssDupReason = 'Línea Apartado Klar duplicada idéntica (misma fecha e importe)';
      marked.push({ folio: folioOf(s), client: s.client, saleDate: s.date, payDate: p.date, amount: +p.amount || 0, method: p.method, reason: p.__ssDupReason });
    } else seenKlar.set(k, p);
  }

  if (marked.length) {
    s.__editedAt = Date.now();
    s.__ssDupFixAt = s.__editedAt;
    s.__ssDupFixOp = OP;
  }
  return marked;
}

const report = { at: new Date().toISOString(), opId: OP, dry: DRY };

const get = await request('GET', `${url}/rest/v1/${table}?id=eq.3&select=data`, {
  apikey: key, Authorization: 'Bearer ' + key, Accept: 'application/json'
});
if (!get.ok || !get.json?.[0]?.data) throw new Error('GET failed ' + get.status);
const db = get.json[0].data;

const backupPath = `/opt/cursor/artifacts/RESPALDO_PRE_SS_DUP_FIX_${Date.now()}.json`;
const raw = JSON.stringify(db);
fs.writeFileSync(backupPath, raw);
report.backup = { path: backupPath, sha256: crypto.createHash('sha256').update(raw).digest('hex'), bytes: raw.length };
report.before = {
  stock: db.stock,
  cxc: cxc(db),
  novSs: cobrosSsByMonth(db, '2026-11'),
  hasAdj: (db.movements || []).some(m => m.opId === 'adj-phys-cubo-20261205'),
  hasTorrey: (db.expenses || []).some(e => e.opId === 'exp-mant-torrey-20261203'),
  bankCut: db.settings?.bankCut?.pots
};

const allMarked = [];
let salesTouched = 0;
for (const s of db.sales || []) {
  if (!isSs(s.client) || isDon(s)) continue;
  const m = markDuplicatesOnSale(s);
  if (m.length) { salesTouched++; allMarked.push(...m); }
}
report.marked = { salesTouched, paymentLines: allMarked.length, sample: allMarked.slice(0, 25) };
report.markedByMonth = {};
for (const m of allMarked) {
  const mo = month(m.payDate);
  report.markedByMonth[mo] = (report.markedByMonth[mo] || 0) + m.amount;
}
for (const k of Object.keys(report.markedByMonth)) {
  report.markedByMonth[k] = +report.markedByMonth[k].toFixed(2);
}

// Recompute paid from non-excluded only (auditable consistency)
for (const s of db.sales || []) {
  if (!isSs(s.client) || isDon(s)) continue;
  if (!s.__ssDupFixOp) continue;
  const pays = s.payments || [];
  const sum = pays.filter(p => !p.__ssDupExcluded).reduce((a, p) => a + (+p.amount || 0), 0);
  s.paid = Math.min(sum, +s.total || 0);
  s.debt = Math.max(0, (+s.total || 0) - s.paid);
  s.status = s.debt > 0.009 ? 'Debe' : 'Pagado';
  if (s.debt > 0.009) s.pay = 'Debe';
  const last = [...pays].reverse().find(p => !p.__ssDupExcluded);
  if (last) { s.lastPayDate = last.date; s.lastPayMethod = last.method; }
}

db.settings = db.settings || {};
db.settings.ssDupPaymentFix = {
  opId: OP,
  at: report.at,
  paymentLinesExcluded: allMarked.length,
  salesTouched,
  rule: 'Exclude Apartado Klar empty-note lines when Excel SS conciliation (or equivalent Transferencia cobro) already covers same sale/amount. Soft flag __ssDupExcluded; no physical delete.'
};
db.__updatedAt = Date.now();
db.__ssDupFixAt = report.at;

report.afterPreview = {
  stock: db.stock,
  cxc: cxc(db),
  novSs: cobrosSsByMonth(db, '2026-11'),
  monthly: {}
};

function monthMetrics(mo) {
  let vSs = 0, vReg = 0, vTot = 0;
  let cEf = 0, cTrReg = 0, cTrSs = 0, cDupEx = 0;
  for (const s of db.sales || []) {
    if (isDon(s)) continue;
    if (month(s.date) === mo) {
      const t = +s.total || 0;
      vTot += t;
      if (isSs(s.client)) vSs += t; else vReg += t;
    }
    for (const p of s.payments || []) {
      if (month(p.date) !== mo) continue;
      const a = +p.amount || 0;
      if (p.__ssDupExcluded) { cDupEx += a; continue; }
      const meth = String(p.method || '');
      if (/efectivo/i.test(meth)) cEf += a;
      else if (isSs(s.client)) cTrSs += a;
      else cTrReg += a;
    }
  }
  let gEf = 0, gTr = 0, gKlar = 0;
  for (const e of db.expenses || []) {
    if (month(e.date) !== mo) continue;
    const a = +e.amount || 0;
    if (e.method === 'Efectivo') gEf += a;
    else if (e.method === 'Transferencia') gTr += a;
    else if (/klar/i.test(String(e.method || ''))) gKlar += a;
  }
  return {
    ventasSs: +vSs.toFixed(2), ventasReg: +vReg.toFixed(2), ventasTot: +vTot.toFixed(2),
    cobrosEf: +cEf.toFixed(2), cobrosTrReg: +cTrReg.toFixed(2), cobrosTrSs: +cTrSs.toFixed(2),
    cobrosTot: +(cEf + cTrReg + cTrSs).toFixed(2),
    dupsExcluded: +cDupEx.toFixed(2),
    gastosEf: +gEf.toFixed(2), gastosTr: +gTr.toFixed(2), gastosKlar: +gKlar.toFixed(2),
    resultadoPreliminar: +(vTot - gEf - gTr - gKlar).toFixed(2)
  };
}
for (const mo of ['2026-05','2026-06','2026-07','2026-08','2026-09','2026-10','2026-11','2026-12']) {
  report.afterPreview.monthly[mo] = monthMetrics(mo);
}

const nov = report.afterPreview.monthly['2026-11'];
report.novCheck = {
  expected: { ventasSs: 28462, ventasReg: 12675, ventasTot: 41137, cobrosEf: 10105, cobrosTrReg: 2040, cobrosTrSs: 30248, cobrosTot: 42393 },
  actual: { ventasSs: nov.ventasSs, ventasReg: nov.ventasReg, ventasTot: nov.ventasTot, cobrosEf: nov.cobrosEf, cobrosTrReg: nov.cobrosTrReg, cobrosTrSs: nov.cobrosTrSs, cobrosTot: nov.cobrosTot },
  ok: nov.ventasTot === 41137 && nov.cobrosTrSs === 30248 && nov.cobrosTot === 42393 && nov.cobrosEf === 10105 && nov.cobrosTrReg === 2040
};

fs.writeFileSync('/opt/cursor/artifacts/SS_DUP_FIX_RESULT.json', JSON.stringify(report, null, 2));
fs.writeFileSync(path.join(ROOT, 'hielitos-v83-operativo/PRODUCCION/SS_DUP_FIX_RESULT.json'), JSON.stringify(report, null, 2));

if (DRY) {
  console.log(JSON.stringify({ dry: true, novCheck: report.novCheck, marked: report.marked, before: report.before, afterNov: report.afterPreview.novSs }, null, 2));
  process.exit(report.novCheck.ok ? 0 : 2);
}

if (!report.novCheck.ok) {
  console.error('Nov check failed — abort PATCH', report.novCheck);
  process.exit(2);
}

const patch = await request('PATCH', `${url}/rest/v1/${table}?id=eq.3`, {
  apikey: key, Authorization: 'Bearer ' + key, Accept: 'application/json',
  'Content-Type': 'application/json', Prefer: 'return=representation'
}, JSON.stringify({ data: db }));
report.patchStatus = patch.status;
if (!patch.ok) {
  fs.writeFileSync('/opt/cursor/artifacts/SS_DUP_FIX_RESULT.json', JSON.stringify(report, null, 2));
  throw new Error('PATCH failed ' + patch.status + ' ' + String(patch.text).slice(0, 400));
}

const ver = await request('GET', `${url}/rest/v1/${table}?id=eq.3&select=data`, {
  apikey: key, Authorization: 'Bearer ' + key, Accept: 'application/json'
});
const v = ver.json?.[0]?.data;
report.verify = {
  stock: v.stock,
  cxc: cxc(v),
  novSs: cobrosSsByMonth(v, '2026-11'),
  excludedCount: (v.sales || []).reduce((a, s) => a + (s.payments || []).filter(p => p.__ssDupExcluded).length, 0),
  bankCut: v.settings?.bankCut?.pots,
  hasAdj: (v.movements || []).some(m => m.opId === 'adj-phys-cubo-20261205'),
  hasTorrey: (v.expenses || []).some(e => e.opId === 'exp-mant-torrey-20261203'),
  f890: (v.sales || []).find(s => folioOf(s) === '890'),
  f891: (v.sales || []).find(s => folioOf(s) === '891')
};
if (report.verify.f890) report.verify.f890 = { paid: report.verify.f890.paid, debt: report.verify.f890.debt, status: report.verify.f890.status };
if (report.verify.f891) report.verify.f891 = { paid: report.verify.f891.paid, debt: report.verify.f891.debt, status: report.verify.f891.status };

fs.writeFileSync('/opt/cursor/artifacts/SS_DUP_FIX_RESULT.json', JSON.stringify(report, null, 2));
fs.writeFileSync(path.join(ROOT, 'hielitos-v83-operativo/PRODUCCION/SS_DUP_FIX_RESULT.json'), JSON.stringify(report, null, 2));
console.log(JSON.stringify({ novCheck: report.novCheck, verify: report.verify, marked: report.marked, markedByMonth: report.markedByMonth, before: report.before }, null, 2));

if (report.verify.stock?.Cubo !== 86 || report.verify.cxc?.total !== 13945 || report.verify.novSs?.valid !== 30248) process.exit(2);
