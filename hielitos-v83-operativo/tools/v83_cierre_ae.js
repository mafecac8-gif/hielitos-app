/* ===== V8.3 R2 cierre A–E: sync fortress + pin fila activa + CAS servidor =====
 * - Clientes nuevos: SOLO id=ACTIVE_ROW (3). CAS con data->>__writeEpoch.
 * - Clientes viejos (created_at.desc): caen en LEGACY_SINK_ROW (4) y NO tocan id=3.
 * - Al sincronizar: importar append-only ventas/gastos/mant nuevos desde sink legacy.
 * - Settings protegidos: merge sticky; nunca borrar bankCut / ssDupPaymentFix / cortes.
 */
(function v83CierreAE(){
  var ACTIVE_ROW = 3;
  var LEGACY_SINK_ROW = 4;
  var APP_BUILD_EPOCH = 83;
  var OP_ID = 'cierre-ae-20261205';

  var PROTECTED_SETTINGS = [
    'bankCut', 'cashPhysicalCut', 'ssDupPaymentFix', 'physicalInventoryCut',
    'klarDisplayMode', 'klarInitial', 'conciliationEpoch', 'minWriteEpoch', 'v82'
  ];

  function deepClone(o){ try{ return JSON.parse(JSON.stringify(o)); }catch(_){ return o; } }

  function mergeProtectedSettings(dst, src){
    dst = dst || {}; src = src || {};
    var out = Object.assign({}, src, dst);
    PROTECTED_SETTINGS.forEach(function(k){
      var a = dst[k], b = src[k];
      if(a==null && b!=null) out[k]=b;
      else if(b==null && a!=null) out[k]=a;
      else if(a!=null && b!=null){
        /* Prefer side with newer updatedAt / asOf / opAt when present */
        var ta = +(a && (a.updatedAt || a.at || a.__at)) || 0;
        var tb = +(b && (b.updatedAt || b.at || b.__at)) || 0;
        if(k==='bankCut' || k==='cashPhysicalCut' || k==='physicalInventoryCut'){
          out[k] = (a && a.pots || a.amount!=null) ? a : b;
          if(ta || tb) out[k] = tb>ta ? b : a;
          /* never drop pots */
          if(k==='bankCut' && out[k] && !out[k].pots && (a.pots||b.pots))
            out[k].pots = (a.pots||b.pots);
        } else if(k==='ssDupPaymentFix'){
          out[k] = Object.assign({}, b||{}, a||{});
          if((b && b.signatures && b.signatures.length) && !(a && a.signatures && a.signatures.length))
            out[k].signatures = b.signatures;
          if((a && a.signatures && a.signatures.length) >= (b && b.signatures && b.signatures.length || 0))
            out[k].signatures = a.signatures;
        } else {
          out[k] = tb>ta ? b : a;
        }
      }
    });
    return out;
  }

  function ensureEpochs(d){
    if(!d) return d;
    d.__writeEpoch = Math.max(1, +d.__writeEpoch || 1);
    d.__minClientEpoch = Math.max(APP_BUILD_EPOCH, +d.__minClientEpoch || APP_BUILD_EPOCH);
    d.settings = d.settings || {};
    d.settings.conciliationEpoch = d.settings.conciliationEpoch || {
      version: d.__writeEpoch, at: new Date().toISOString(), opId: OP_ID
    };
    d.settings.minWriteEpoch = Math.max(APP_BUILD_EPOCH, +d.settings.minWriteEpoch || APP_BUILD_EPOCH);
    d.__activeRowId = ACTIVE_ROW;
    return d;
  }

  /** Sticky: once __ssDupExcluded, never clear on merge. */
  function preferDupFlagsInDb(dbObj){
    (dbObj.sales||[]).forEach(function(s){
      (s.payments||[]).forEach(function(p){
        if(p && p.__ssDupExcluded){
          p.__ssDupExcluded = true;
          p.__ssDupSticky = true;
        }
      });
    });
    return dbObj;
  }

  function wrapMergeKeepHistoryAE(){
    if(typeof mergeKeepHistory!=='function') return;
    if(mergeKeepHistory.__v83AE) return;
    var _mk = mergeKeepHistory;
    window.mergeKeepHistory = function(a,b){
      var out = _mk.apply(this, arguments);
      try{
        out.settings = mergeProtectedSettings((a&&a.settings)||{}, (b&&b.settings)||{});
        /* also keep hotfix bankCut constants if still missing */
        if(!out.settings.bankCut && typeof BANK_CUT_R2!=='undefined') out.settings.bankCut = BANK_CUT_R2;
        if(!out.settings.cashPhysicalCut && typeof CASH_PHYS_R2!=='undefined') out.settings.cashPhysicalCut = CASH_PHYS_R2;
        out.__writeEpoch = Math.max(+((a&&a.__writeEpoch)||0), +((b&&b.__writeEpoch)||0), 1);
        out.__minClientEpoch = Math.max(+((a&&a.__minClientEpoch)||0), +((b&&b.__minClientEpoch)||0), APP_BUILD_EPOCH);
        preferDupFlagsInDb(out);
      }catch(_){}
      return out;
    };
    window.mergeKeepHistory.__v83AE = true;
  }

  async function fetchRowById(id){
    var r = await fetchWithTimeout(
      SUPABASE_API+'?id=eq.'+encodeURIComponent(id)+'&select=id,data',
      { headers:{apikey:SUPABASE_KEY,Authorization:'Bearer '+SUPABASE_KEY}, cache:'no-store' },
      15000
    );
    if(!r.ok) throw new Error('GET row '+id+' '+r.status);
    var rows = await r.json();
    if(!rows || !rows.length) return null;
    return { id: rows[0].id, data: normalize(rows[0].data||{}) };
  }

  /** Append-only import of legitimate ops from legacy sink (old HTML devices). */
  function importPendingFromLegacy(mainDb, legacyDb){
    if(!legacyDb) return { added:0 };
    var added = 0;
    var tomb = mergeDeletedTombstones(mainDb, legacyDb);
    function ingest(kind){
      var map = new Map();
      (mainDb[kind]||[]).forEach(function(x){ map.set(itemSig(x), x); });
      (legacyDb[kind]||[]).forEach(function(x){
        var s = itemSig(x);
        if(typeof isTombstonedRecord==='function' ? isTombstonedRecord(kind,x,tomb) : (tomb[kind]||[]).includes(s)) return;
        if(!map.has(s)){
          map.set(s, x);
          added++;
        } else if(kind==='sales'){
          map.set(s, mergeTwoSales(map.get(s), x));
        }
      });
      mainDb[kind] = Array.from(map.values());
    }
    ['sales','expenses','movements','maintenance'].forEach(ingest);
    mainDb.__deletedRecords = tomb;
    if(typeof applyDeletedFilter==='function') applyDeletedFilter(mainDb, tomb);
    reconcileAllSales(mainDb);
    return { added: added };
  }

  function wrapFetchRemoteAE(){
    if(typeof fetchRemoteDB!=='function' || fetchRemoteDB.__v83AE) return;
    window.fetchRemoteDB = async function(){
      var row = await fetchRowById(ACTIVE_ROW);
      if(!row){ cloudRowId = null; return null; }
      cloudRowId = ACTIVE_ROW;
      var data = ensureEpochs(row.data);
      /* Pull legitimate pending ops from legacy sink without letting it replace ledger */
      try{
        var leg = await fetchRowById(LEGACY_SINK_ROW);
        if(leg && leg.data && !leg.data.__deprecatedHard){
          importPendingFromLegacy(data, leg.data);
        }
      }catch(_){}
      return data;
    };
    window.fetchRemoteDB.__v83AE = true;
  }

  function wrapUploadRemoteAE(){
    if(typeof uploadRemoteDB!=='function' || uploadRemoteDB.__v83AE) return;
    window.uploadRemoteDB = async function(){
      if(typeof SAFE_TEST_MODE!=='undefined' && SAFE_TEST_MODE){
        console.warn('SAFE_TEST_MODE: escritura bloqueada');
        return;
      }
      ensureEpochs(db);
      if(APP_BUILD_EPOCH < (+db.__minClientEpoch||0)){
        if(typeof toast==='function') toast('⛔ Actualiza la app para sincronizar (versión antigua bloqueada)');
        throw new Error('client_epoch_blocked');
      }
      /* Merge fresh remote under CAS */
      var remoteRow = await fetchRowById(ACTIVE_ROW);
      if(remoteRow && remoteRow.data){
        var expected = +remoteRow.data.__writeEpoch || 1;
        if((+db.__minClientEpoch||0) < (+remoteRow.data.__minClientEpoch||0)){
          db.__minClientEpoch = remoteRow.data.__minClientEpoch;
        }
        db = normalize(mergeKeepHistory(db, remoteRow.data));
        dedupeInventoryBeforeRecalc();
        persistLocal();
        db = ensureEpochs(db);
        var nextEpoch = expected + 1;
        db.__writeEpoch = nextEpoch;
        db.__updatedAt = Date.now();
        db.settings = db.settings || {};
        db.settings.conciliationEpoch = {
          version: nextEpoch, at: new Date().toISOString(), opId: OP_ID
        };
        var body = JSON.stringify({ data: db });
        var headers = {
          apikey: SUPABASE_KEY,
          Authorization: 'Bearer '+SUPABASE_KEY,
          'Content-Type': 'application/json',
          Prefer: 'return=representation,count=exact'
        };
        var url = SUPABASE_API+'?id=eq.'+ACTIVE_ROW+'&data->>__writeEpoch=eq.'+expected;
        var r = await fetchWithTimeout(url, { method:'PATCH', headers: headers, body: body }, 20000);
        if(!r.ok) throw new Error('CAS/PATCH failed '+r.status);
        var rows = await r.json().catch(function(){ return []; });
        if(!rows || !rows.length){
          /* conflict — retry once */
          remoteRow = await fetchRowById(ACTIVE_ROW);
          if(!remoteRow) throw new Error('CAS empty and no remote');
          expected = +remoteRow.data.__writeEpoch || 1;
          db = normalize(mergeKeepHistory(db, remoteRow.data));
          ensureEpochs(db);
          db.__writeEpoch = expected + 1;
          db.__updatedAt = Date.now();
          body = JSON.stringify({ data: db });
          url = SUPABASE_API+'?id=eq.'+ACTIVE_ROW+'&data->>__writeEpoch=eq.'+expected;
          r = await fetchWithTimeout(url, { method:'PATCH', headers: headers, body: body }, 20000);
          rows = await r.json().catch(function(){ return []; });
          if(!rows || !rows.length) throw new Error('CAS conflict — reintenta sync');
        }
        cloudRowId = ACTIVE_ROW;
        /* Refresh legacy sink as frozen mirror marker (does not grant old clients id=3) */
        try{
          var sink = deepClone(db);
          sink.__legacySink = true;
          sink.__mirrorOf = ACTIVE_ROW;
          sink.__note = 'LEGACY_SINK — old HTML may write here; authoritative ledger is id='+ACTIVE_ROW;
          await fetchWithTimeout(
            SUPABASE_API+'?id=eq.'+LEGACY_SINK_ROW,
            { method:'PATCH', headers: {
              apikey:SUPABASE_KEY, Authorization:'Bearer '+SUPABASE_KEY,
              'Content-Type':'application/json', Prefer:'return=minimal'
            }, body: JSON.stringify({ data: sink }) },
            20000
          );
        }catch(_){}
        return;
      }
      /* No remote row — create not allowed to drift; force pin */
      cloudRowId = ACTIVE_ROW;
      throw new Error('Fila activa id='+ACTIVE_ROW+' no legible');
    };
    window.uploadRemoteDB.__v83AE = true;
  }

  function bannerIfLegacy(){
    try{
      if(!document.getElementById('v83AeBanner')){
        var b=document.createElement('div');
        b.id='v83AeBanner';
        b.style.cssText='display:none;position:sticky;top:0;z-index:9999;background:#0f3d2e;color:#e8fff4;padding:8px 12px;font-size:13px;text-align:center';
        b.textContent='Hielitos · sync protegido (fila '+ACTIVE_ROW+') · epoch '+APP_BUILD_EPOCH;
        document.body.insertBefore(b, document.body.firstChild);
      }
    }catch(_){}
  }

  function boot(){
    wrapMergeKeepHistoryAE();
    wrapFetchRemoteAE();
    wrapUploadRemoteAE();
    bannerIfLegacy();
    try{
      if(window.db) ensureEpochs(db);
    }catch(_){}
    window.__V83_CIERRE_AE = {
      ACTIVE_ROW: ACTIVE_ROW,
      LEGACY_SINK_ROW: LEGACY_SINK_ROW,
      APP_BUILD_EPOCH: APP_BUILD_EPOCH,
      mergeProtectedSettings: mergeProtectedSettings,
      importPendingFromLegacy: importPendingFromLegacy
    };
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
