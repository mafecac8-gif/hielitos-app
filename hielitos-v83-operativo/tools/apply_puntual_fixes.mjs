#!/usr/bin/env node
/**
 * Apply authorized puntual production data fixes (single PATCH to id=3).
 * - Physical inventory adjust +131 Cubo / +702 Cilindro (once)
 * - Link TORREY mant 2026-12-03 $2500 → expense (no invented payment method)
 * - Bank cut Klar 2026-12-04 (preserve klarInitial for audit)
 * Does NOT touch SS Excel mass apply, r4 reimport, or CxC force.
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

async function request(method, u, headers, body) {
  const r = await fetch(u, { method, headers, body });
  const text = await r.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (_) { json = text; }
  return { status: r.status, ok: r.ok, json, text };
}

function sha(buf) { return crypto.createHash('sha256').update(buf).digest('hex'); }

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

function recalcStock(db) {
  let Cubo = 0, Cilindro = 0;
  for (const m of db.movements || []) {
    const t = m.tipo;
    const d = +m.delta || 0;
    if (t === 'Cubo') Cubo += d;
    if (t === 'Cilindro') Cilindro += d;
  }
  // sales may reduce stock depending on app logic — prefer app's recalc if present via stored stock + adjust deltas only
  return { Cubo, Cilindro };
}

const PHYS = { Cubo: 86, Cilindro: 317, total: 403 };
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

const DRY = process.argv.includes('--dry-run');

const get = await request('GET', `${url}/rest/v1/${table}?select=*&order=id.asc`, {
  apikey: key, Authorization: 'Bearer ' + key, Accept: 'application/json'
});
if (!get.ok) throw new Error('GET failed ' + get.status + ' ' + get.text);
const row = get.json.find(r => r.id === 3);
if (!row) throw new Error('row id=3 missing');
const db = row.data;

const prePath = `/opt/cursor/artifacts/V8_3_PRODUCCION/MIGRACION_FINAL/RESPALDO_PRE_APPLY_PUNTUAL_${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
const preRaw = Buffer.from(JSON.stringify({ meta: { label: 'pre-apply-puntual', row_id: 3 }, data: db }, null, 0));
fs.writeFileSync(prePath, preRaw);
console.log('backup', prePath, sha(preRaw));

const before = {
  stock: { ...db.stock },
  cxc: cxc(db),
  movements: (db.movements || []).length,
  expenses: (db.expenses || []).length
};

// Idempotency: skip inventory if already applied
const alreadyInv = (db.movements || []).some(m =>
  m && (m.opId === 'adj-phys-cubo-20261205' || m.opId === 'adj-phys-cil-20261205' ||
    /ajuste conciliación inventario físico/i.test(m.comment || ''))
);

const report = { dry: DRY, before, alreadyInv, applied: {} };

if (!alreadyInv) {
  const curC = +db.stock.Cubo, curL = +db.stock.Cilindro;
  const dC = PHYS.Cubo - curC;
  const dL = PHYS.Cilindro - curL;
  if (dC !== 131 || dL !== 702) {
    console.warn('NOTE: deltas differ from +131/+702 — using live recalc', { dC, dL, curC, curL });
  }
  const tsBase = Date.now();
  const moves = [
    {
      ts: tsBase,
      opId: 'adj-phys-cubo-20261205',
      id: 'adj-phys-cubo-20261205',
      date: '2026-12-05',
      mov: 'Ajuste',
      tipo: 'Cubo',
      qty: Math.abs(dC),
      delta: dC,
      comment: 'Ajuste conciliación inventario físico (corte confirmado Cubo 86) · id adj-phys-cubo-20261205',
      fromPhysicalCut: true,
      physicalCut: PHYS
    },
    {
      ts: tsBase + 1,
      opId: 'adj-phys-cil-20261205',
      id: 'adj-phys-cil-20261205',
      date: '2026-12-05',
      mov: 'Ajuste',
      tipo: 'Cilindro',
      qty: Math.abs(dL),
      delta: dL,
      comment: 'Ajuste conciliación inventario físico (corte confirmado Cilindro 317) · id adj-phys-cil-20261205',
      fromPhysicalCut: true,
      physicalCut: PHYS
    }
  ];
  db.movements = Array.isArray(db.movements) ? db.movements : [];
  db.movements.push(...moves);
  db.stock = { Cubo: PHYS.Cubo, Cilindro: PHYS.Cilindro };
  db.settings = db.settings || {};
  db.settings.physicalInventoryCut = {
    asOf: '2026-12-05',
    Cubo: 86,
    Cilindro: 317,
    total: 403,
    appliedOpIds: ['adj-phys-cubo-20261205', 'adj-phys-cil-20261205'],
    deltas: { Cubo: dC, Cilindro: dL }
  };
  report.applied.inventory = { deltas: { Cubo: dC, Cilindro: dL }, stock: db.stock, moves: moves.map(m => m.opId) };
} else {
  report.applied.inventory = { skipped: true, reason: 'already applied' };
  // ensure stock matches physical if markers exist
  if (db.settings?.physicalInventoryCut) {
    db.stock = { Cubo: 86, Cilindro: 317 };
  }
}

// TORREY expense link
const mant = (db.maintenance || []).find(m =>
  m && m.date === '2026-12-03' && /torrey/i.test(String(m.detalle || '') + String(m.desc || '')) && +m.cost === 2500
);
report.mantFound = mant ? { ts: mant.ts, cost: mant.cost, desc: mant.desc } : null;

const existingExp = (db.expenses || []).find(e =>
  e && (
    e.linkedMantTs === (mant && mant.ts) ||
    e.opId === 'exp-mant-torrey-20261203' ||
    (e.date === '2026-12-03' && Math.abs(+e.amount - 2500) < 0.01 && /torrey|mantenimiento preventivo/i.test(String(e.provider || '') + String(e.comment || '')))
  )
);

if (mant && !existingExp) {
  const exp = {
    ts: Date.now(),
    opId: 'exp-mant-torrey-20261203',
    id: 'exp-mant-torrey-20261203',
    date: '2026-12-03',
    provider: 'Mantenimiento preventivo maquinaria TORREY (Isaac)',
    amount: 2500,
    invoice: 'No',
    method: 'Pendiente confirmar',
    paymentStatus: 'pendiente_confirmacion',
    account: null,
    category: 'Mantenimiento preventivo maquinaria',
    period: '2026-12',
    comment: 'Vinculado a mantenimiento TORREY 2026-12-03 · sin descuento de cuenta hasta confirmar método/origen',
    linkedMantTs: mant.ts,
    fromMantLink: true,
    doesNotAffectCashUntilPaid: true
  };
  db.expenses = db.expenses || [];
  db.expenses.push(exp);
  mant.linkedExpenseOpId = exp.opId;
  mant.linkedExpenseTs = exp.ts;
  db.linkedOps = Array.isArray(db.linkedOps) ? db.linkedOps : [];
  db.linkedOps.push({
    id: 'link-mant-torrey-20261203',
    kind: 'maintenance_expense',
    mantTs: mant.ts,
    expenseId: exp.opId,
    ts: Date.now()
  });
  report.applied.torreyExpense = { created: true, opId: exp.opId };
} else if (existingExp) {
  if (mant) {
    mant.linkedExpenseOpId = existingExp.opId || existingExp.id;
    mant.linkedExpenseTs = existingExp.ts;
  }
  report.applied.torreyExpense = { created: false, linkedExisting: true, opId: existingExp.opId || existingExp.ts };
} else {
  report.applied.torreyExpense = { created: false, reason: 'mant not found' };
}

// Bank cut (preserve klarInitial)
db.settings = db.settings || {};
const klarInitialPreserved = db.settings.klarInitial;
db.settings.bankCut = BANK;
db.settings.cashPhysicalCut = {
  asOf: '2026-10-31',
  amount: 35638,
  note: 'Efectivo físico de referencia al 31-oct-2026; no es efectivo actual de diciembre'
};
if (klarInitialPreserved != null) db.settings.klarInitial = klarInitialPreserved;
db.settings.klarDisplayMode = 'bank_cut_dated';
report.applied.bankCut = BANK;
report.klarInitialPreserved = klarInitialPreserved;

db.__updatedAt = Date.now();
db.__puntualFixes = {
  at: new Date().toISOString(),
  inventory: report.applied.inventory,
  torrey: report.applied.torreyExpense,
  bankCutAsOf: BANK.asOf
};

report.after = {
  stock: db.stock,
  cxc: cxc(db),
  movements: (db.movements || []).length,
  expenses: (db.expenses || []).length
};

const outMeta = path.join(ROOT, 'hielitos-v83-operativo/PRODUCCION/PUNTUAL_APPLY_RESULT.json');
fs.writeFileSync(outMeta, JSON.stringify(report, null, 2));
fs.writeFileSync('/opt/cursor/artifacts/PUNTUAL_APPLY_RESULT.json', JSON.stringify(report, null, 2));

if (DRY) {
  console.log('DRY RUN — no PATCH');
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

const body = JSON.stringify({ data: db });
const patch = await request('PATCH', `${url}/rest/v1/${table}?id=eq.3`, {
  apikey: key,
  Authorization: 'Bearer ' + key,
  Accept: 'application/json',
  'Content-Type': 'application/json',
  Prefer: 'return=representation'
}, body);
report.patchStatus = patch.status;
if (!patch.ok) {
  fs.writeFileSync(outMeta, JSON.stringify(report, null, 2));
  throw new Error('PATCH failed ' + patch.status + ' ' + String(patch.text).slice(0, 500));
}

// Verify
const ver = await request('GET', `${url}/rest/v1/${table}?id=eq.3&select=data`, {
  apikey: key, Authorization: 'Bearer ' + key, Accept: 'application/json'
});
const v = ver.json?.[0]?.data;
report.verify = {
  stock: v?.stock,
  hasAdj: (v?.movements || []).some(m => m.opId === 'adj-phys-cubo-20261205'),
  hasTorreyExp: (v?.expenses || []).some(e => e.opId === 'exp-mant-torrey-20261203'),
  bankCut: v?.settings?.bankCut?.pots,
  cxc: cxc(v || {}),
  klarInitial: v?.settings?.klarInitial
};
fs.writeFileSync(outMeta, JSON.stringify(report, null, 2));
fs.writeFileSync('/opt/cursor/artifacts/PUNTUAL_APPLY_RESULT.json', JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (report.verify.stock?.Cubo !== 86 || report.verify.stock?.Cilindro !== 317) {
  process.exit(2);
}
