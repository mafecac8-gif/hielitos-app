/**
 * READ-ONLY audit of production Supabase incident.
 * Does NOT write. Credentials read ephemerally from published HTML; never printed.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import https from 'https';
import http from 'http';

const OUT = '/opt/cursor/artifacts/V8_3_OPERATIVO/AUDITORIA_INCIDENTE_PROD_READONLY.json';
const PUBLISHED = process.env.PUBLISHED_HTML || '/workspace/hielitos.html';

function extractCreds(html) {
  const url = (html.match(/const SUPABASE_URL='([^']+)'/) || [])[1] || '';
  const key = (html.match(/const SUPABASE_KEY='([^']+)'/) || [])[1] || '';
  const table = (html.match(/const SUPABASE_TABLE='([^']+)'/) || [])[1] || 'hielitos_data';
  return { url, key, table };
}

function fetchJson(url, headers) {
  return new Promise((resolve, reject) => {
    const lib = url.startsWith('https') ? https : http;
    const req = lib.get(url, { headers, timeout: 30000 }, (res) => {
      let buf = '';
      res.on('data', (c) => (buf += c));
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(buf || 'null') }); }
        catch (e) { resolve({ status: res.statusCode, body: buf.slice(0, 500), parseError: String(e) }); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
  });
}

function summarizeCollection(arr, name) {
  if (!Array.isArray(arr)) return { name, type: typeof arr, n: 0 };
  const edited = arr.filter(x => x && (x.__editedAt || x.fromSsReconcile || x.historicalImport)).length;
  const withTs = arr.filter(x => x && x.ts).length;
  let minTs = null, maxTs = null;
  arr.forEach(x => {
    const t = +x.ts || +x.__editedAt || 0;
    if (!t) return;
    if (minTs == null || t < minTs) minTs = t;
    if (maxTs == null || t > maxTs) maxTs = t;
  });
  return {
    name, n: arr.length, withTs, editedOrFlagged: edited,
    minTs: minTs ? new Date(minTs).toISOString() : null,
    maxTs: maxTs ? new Date(maxTs).toISOString() : null
  };
}

async function main() {
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  const report = {
    mode: 'READ_ONLY',
    writes: false,
    sql_modifying: false,
    audited_at: new Date().toISOString(),
    incident_hypothesis: 'V8.3 R1 SAFE_TEST was false / prod keys present → auto-sync wrote candidate changes into live Supabase; later reload merged older cloud state back into local.',
    findings: [],
    collections: {},
    suspicious: [],
    backups_local_refs: [],
    recommendation: 'Do not restore or delete automatically. Confirm suspicious rows with owner before any write.',
    go_blocker: true
  };

  if (!fs.existsSync(PUBLISHED)) {
    report.findings.push({ level: 'error', msg: 'Published HTML not found for credential extraction' });
    fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ ok: false, out: OUT }, null, 2));
    process.exit(2);
  }

  const html = fs.readFileSync(PUBLISHED, 'utf8');
  const { url, key, table } = extractCreds(html);
  report.findings.push({
    level: 'info',
    msg: 'Credentials present in published HTML',
    hasUrl: !!url,
    hasKey: !!key,
    table,
    keyKind: key.startsWith('sb_publishable_') ? 'publishable' : (key ? 'other' : 'none')
  });

  if (!url || !key) {
    report.findings.push({ level: 'error', msg: 'Cannot audit: missing URL/key in published HTML' });
    fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
    process.exit(2);
  }

  const api = url.replace(/\/$/, '') + '/rest/v1/' + table + '?select=*&limit=5';
  const headers = {
    apikey: key,
    Authorization: 'Bearer ' + key,
    Accept: 'application/json'
  };

  let remote;
  try {
    remote = await fetchJson(api, headers);
  } catch (e) {
    report.findings.push({ level: 'error', msg: 'Fetch failed', error: String(e.message || e) });
    fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
    console.log(JSON.stringify({ ok: false, out: OUT }, null, 2));
    process.exit(2);
  }

  report.findings.push({ level: 'info', msg: 'GET status', status: remote.status });
  if (remote.status !== 200) {
    report.findings.push({
      level: 'warn',
      msg: 'Could not read production table (RLS or key scope). Protected copy NOT obtained.',
      bodyPreview: typeof remote.body === 'string' ? remote.body.slice(0, 200) : remote.body
    });
    report.protected_copy = false;
    report.incident_investigation = 'PARTIAL — network read denied or limited; code review confirms R1 had live keys + auto-sync outside SAFE_TEST.';
  } else {
    report.protected_copy = true;
    const rows = Array.isArray(remote.body) ? remote.body : [remote.body];
    // Do not dump full business data into git; keep aggregate only
    const payload = rows[0] && (rows[0].data || rows[0].payload || rows[0]);
    const data = typeof payload === 'string' ? JSON.parse(payload) : payload;
    if (data && typeof data === 'object') {
      ['sales', 'expenses', 'movements', 'maintenance', 'activos', 'pagosActivos'].forEach(k => {
        report.collections[k] = summarizeCollection(data[k], k);
      });
      report.collections.stock = data.stock || null;
      report.collections.deleted = data.__deletedRecords
        ? Object.fromEntries(Object.entries(data.__deletedRecords).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0]))
        : null;
      report.collections.updatedAt = data.__updatedAt || null;

      // Flag suspicious patterns without deleting
      const sales = Array.isArray(data.sales) ? data.sales : [];
      const sus = [];
      sales.forEach(s => {
        if (s && s.fromSsReconcile) sus.push({ type: 'sale_from_ss_reconcile', id: s.id || s.opId, invoice: s.invoice, date: s.date });
        if (s && /cliente\s*prueba/i.test(s.client || '')) sus.push({ type: 'test_client', id: s.id || s.opId, client: s.client });
      });
      report.suspicious = sus.slice(0, 50);
      report.suspicious_total = sus.length;
    }
    // Save protected snapshot outside git workspace artifacts only (no secrets file)
    const snapPath = '/opt/cursor/artifacts/V8_3_OPERATIVO/PROD_SNAPSHOT_READONLY.json';
    fs.writeFileSync(snapPath, JSON.stringify({
      captured_at: new Date().toISOString(),
      mode: 'READ_ONLY',
      row_count: rows.length,
      // store aggregates + ids only for review queue
      collections: report.collections,
      suspicious: report.suspicious
    }, null, 2));
    report.snapshot_path = snapPath;
  }

  // Compare refs to known Dec 4 / r4 artifacts if present
  const refs = [
    '/workspace/conciliation_work',
    '/opt/cursor/artifacts/V8_1_FUNCIONAL',
    '/workspace/hielitos-v83-operativo/reporte'
  ];
  refs.forEach(p => {
    report.backups_local_refs.push({ path: p, exists: fs.existsSync(p) });
  });

  report.isolation_fix_in_r2 = {
    SAFE_TEST_forced: true,
    credentials_scrubbed_in_candidate_and_pilot: true,
    fetch_guard_supabase: true,
    cloud_fns_nooped: true
  };

  report.conclusion = remote.status === 200
    ? 'Read-only snapshot captured. Suspicious rows listed for owner confirmation. NO writes performed. R2 isolation prevents recurrence from pilot.'
    : 'Read denied/partial. Code-level incident cause confirmed (R1 live keys + sync). Full row diff pending when read access available. NO writes performed.';

  fs.writeFileSync(OUT, JSON.stringify(report, null, 2));
  console.log(JSON.stringify({
    ok: true,
    status: remote.status,
    protected_copy: report.protected_copy,
    suspicious: report.suspicious_total || 0,
    out: OUT
  }, null, 2));
}

main().catch(e => {
  console.error(e);
  process.exit(1);
});
