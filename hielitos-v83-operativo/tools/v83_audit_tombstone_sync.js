/* ===== V8.3 Auditoría — tombstones / anti-resurrección =====
 * Causa raíz:
 * - v82DeleteSaleImpl guardaba opId/id en __deletedRecords.
 * - mergeKeepHistory / applyDeletedFilter filtraban con itemSig (ts).
 * - Las claves no coincidían → el merge reintroducía la venta desde el otro dispositivo.
 * - deleteExpense/deleteMove v82 no llamaban markDeleted.
 * - syncNow trataba un ts ausente por tombstone como “pérdida” y abortaba el upload.
 * Sin rediseño. Sin writes a producción desde este archivo.
 */
(function v83AuditTombstoneSync(){
  var OP = 'audit-tombstone-sync-20261205';

  function asArr(x){ return Array.isArray(x) ? x : []; }
  /** `db` es let léxico global — NO está en window.db. */
  function liveDb(){
    try{ if(typeof db !== 'undefined' && db) return db; }catch(_){}
    try{ if(window.db) return window.db; }catch(_){}
    return null;
  }
  function ensureTomb(d){
    d = d || liveDb() || {};
    d.__deletedRecords = d.__deletedRecords || {};
    ['sales','expenses','movements','maintenance','checks','activos','pagosActivos'].forEach(function(k){
      d.__deletedRecords[k] = asArr(d.__deletedRecords[k]).map(String);
    });
    return d.__deletedRecords;
  }

  function itemSigSafe(x){
    try{
      if(typeof itemSig === 'function') return String(itemSig(x) || '');
    }catch(_){}
    if(!x) return '';
    if(x.ts != null && x.ts !== '') return String(x.ts);
    return [x.date,x.client,x.tipo,x.qty,x.total,x.provider,x.amount,x.equipo,x.desc,x.mov]
      .map(function(v){ return String(v == null ? '' : v); }).join('|');
  }
  function pagoSigSafe(x){
    try{ if(typeof pagoSig === 'function') return String(pagoSig(x) || ''); }catch(_){}
    return [x && x.ts, x && x.activoId, x && x.monto, x && x.fecha].map(function(v){ return String(v == null ? '' : v); }).join('|');
  }

  /** Todas las claves con las que un registro puede aparecer en tombstones. */
  function recordTombKeys(kind, recordOrKey){
    var keys = [];
    if(recordOrKey == null || recordOrKey === '') return keys;
    if(kind === 'checks'){
      keys.push(String(recordOrKey));
      return keys;
    }
    if(kind === 'activos'){
      if(typeof recordOrKey === 'object') keys.push(String(recordOrKey.id || ''));
      else keys.push(String(recordOrKey));
      return keys.filter(Boolean);
    }
    if(kind === 'pagosActivos'){
      keys.push(pagoSigSafe(recordOrKey));
      return keys.filter(Boolean);
    }
    if(typeof recordOrKey === 'object'){
      if(recordOrKey.opId != null && recordOrKey.opId !== '') keys.push(String(recordOrKey.opId));
      if(recordOrKey.id != null && recordOrKey.id !== '' && String(recordOrKey.id) !== String(recordOrKey.opId || '')){
        keys.push(String(recordOrKey.id));
      }
      var sig = itemSigSafe(recordOrKey);
      if(sig) keys.push(sig);
      if(recordOrKey.ts != null && recordOrKey.ts !== '') keys.push(String(recordOrKey.ts));
    } else {
      keys.push(String(recordOrKey));
    }
    var out = [], seen = {};
    keys.forEach(function(k){
      k = String(k || '');
      if(!k || seen[k]) return;
      seen[k] = 1; out.push(k);
    });
    return out;
  }

  function tombSet(tomb, kind){
    var s = new Set();
    asArr(tomb && tomb[kind]).forEach(function(k){ s.add(String(k)); });
    return s;
  }

  function isTombstoned(kind, record, tomb){
    var set = tombSet(tomb, kind);
    if(!set.size) return false;
    return recordTombKeys(kind, record).some(function(k){ return set.has(k); });
  }

  function pushTombKeys(kind, recordOrKey){
    var dr = ensureTomb(window.db);
    if(!dr[kind]) dr[kind] = [];
    recordTombKeys(kind, recordOrKey).forEach(function(k){
      if(dr[kind].indexOf(k) < 0) dr[kind].push(k);
    });
    return dr[kind];
  }

  function patchMarkDeleted(){
    window.markDeleted = function(kind, recordOrKey){
      pushTombKeys(kind, recordOrKey);
    };
    window.markDeleted.__v83Tomb = true;
  }

  function patchApplyDeletedFilter(){
    window.applyDeletedFilter = function(d, tomb){
      d = (typeof normalize === 'function') ? normalize(d || {}) : (d || {});
      tomb = tomb || (typeof mergeDeletedTombstones === 'function'
        ? mergeDeletedTombstones(d, {})
        : ensureTomb(d));
      d.__deletedRecords = tomb;
      ['sales','movements','expenses','maintenance'].forEach(function(k){
        d[k] = asArr(d[k]).filter(function(x){ return !isTombstoned(k, x, tomb); });
      });
      var checks = {};
      Object.keys(d.checks || {}).forEach(function(ck){
        if(!isTombstoned('checks', ck, tomb)) checks[ck] = d.checks[ck];
      });
      d.checks = checks;
      d.activos = asArr(d.activos).filter(function(x){ return !isTombstoned('activos', x, tomb); });
      d.pagosActivos = asArr(d.pagosActivos).filter(function(x){ return !isTombstoned('pagosActivos', x, tomb); });
      return d;
    };
    window.applyDeletedFilter.__v83Tomb = true;
  }

  function patchMergeKeepHistory(){
    if(typeof window.mergeKeepHistory !== 'function') return;
    if(window.mergeKeepHistory.__v83TombOuter) return;
    var _mk = window.mergeKeepHistory;
    window.mergeKeepHistory = function(a, b){
      var out = _mk.apply(this, arguments);
      try{
        var tomb = (typeof mergeDeletedTombstones === 'function')
          ? mergeDeletedTombstones(a || {}, b || {})
          : ensureTomb(out);
        /* Unión explícita por si wrappers intermedios truncaron tombstones */
        var t2 = ensureTomb(out);
        ['sales','expenses','movements','maintenance','checks','activos','pagosActivos'].forEach(function(k){
          var set = new Set(asArr(t2[k]).concat(asArr(tomb[k])).map(String));
          t2[k] = Array.from(set);
        });
        out.__deletedRecords = t2;
        if(typeof applyDeletedFilter === 'function') out = applyDeletedFilter(out, t2);
        /* Segunda pasada por opId/id por si quedaron huérfanos */
        ['sales','expenses','movements','maintenance'].forEach(function(k){
          out[k] = asArr(out[k]).filter(function(x){ return !isTombstoned(k, x, t2); });
        });
      }catch(e){ console.warn('merge tombstone reinforce', e); }
      return out;
    };
    window.mergeKeepHistory.__v83TombOuter = true;
  }

  function wrapDeletes(){
    function wrapOne(name, kind, beforeFn){
      var fn = window[name];
      if(typeof fn !== 'function' || fn.__v83Tomb) return;
      window[name] = async function(i){
        try{
          var d = liveDb() || {};
          var arr = asArr(d[kind]);
          var rec = arr[i];
          if(rec) pushTombKeys(kind, rec);
          if(typeof beforeFn === 'function') beforeFn(rec, i);
        }catch(_){}
        return await fn.apply(this, arguments);
      };
      window[name].__v83Tomb = true;
    }
    wrapOne('deleteSale', 'sales', function(s){
      if(!s) return;
      try{
        var d = liveDb();
        if(!d) return;
        d.reserveLedger = asArr(d.reserveLedger).filter(function(r){
          return r.saleOpId !== (s.opId || s.id);
        });
      }catch(_){}
    });
    wrapOne('deleteExpense', 'expenses', function(e){
      if(!e) return;
      var d = liveDb(); if(!d) return;
      if(e.opId){
        asArr(d.movements).forEach(function(m){
          if(m && m.opId === e.opId) pushTombKeys('movements', m);
        });
      }
    });
    wrapOne('deleteMove', 'movements', function(m){
      if(!m) return;
      var d = liveDb(); if(!d) return;
      if(m.opId){
        asArr(d.expenses).forEach(function(e){
          if(e && e.opId === m.opId) pushTombKeys('expenses', e);
        });
      }
    });
    wrapOne('deleteMant', 'maintenance');

    /* v82 impls assigned to window.delete* — also patch the impls if still reachable */
    ['v82DeleteSaleImpl','v82DeleteExpenseImpl','v82DeleteMoveImpl'].forEach(function(n){
      if(typeof window[n] === 'function' && !window[n].__v83Tomb){
        /* already covered via window.delete* wrap when aliased */
      }
    });
  }

  /** Tras sync: reaplicar filtro de tombstones (anti-resurrección) y refrescar KPI. */
  function wrapSyncReinforce(){
    if(typeof window.syncNow !== 'function' || window.syncNow.__v83TombRein) return;
    var _sy = window.syncNow;
    window.syncNow = async function(silent, ctx){
      var out = await _sy.apply(this, arguments);
      try{
        var d = liveDb();
        if(d && typeof applyDeletedFilter === 'function'){
          var filtered = applyDeletedFilter(d, ensureTomb(d));
          try{ db = filtered; }catch(_){}
          try{ if(window.db) window.db = filtered; }catch(_){}
        }
        if(window.__V83_AUDIT_KPI__ && typeof window.__V83_AUDIT_KPI__.refreshAllIndicators === 'function'){
          window.__V83_AUDIT_KPI__.refreshAllIndicators('sync-tomb');
        }
      }catch(_){}
      return out;
    };
    window.syncNow.__v83TombRein = true;
  }

  function boot(){
    patchMarkDeleted();
    patchApplyDeletedFilter();
    patchMergeKeepHistory();
    wrapDeletes();
    wrapSyncReinforce();
    setTimeout(function(){ patchMarkDeleted(); patchApplyDeletedFilter(); patchMergeKeepHistory(); wrapDeletes(); wrapSyncReinforce(); }, 400);
    setTimeout(function(){ patchMarkDeleted(); patchApplyDeletedFilter(); patchMergeKeepHistory(); wrapDeletes(); wrapSyncReinforce(); }, 1200);
    setTimeout(function(){ patchMergeKeepHistory(); wrapDeletes(); wrapSyncReinforce(); }, 3000);
    window.__V83_AUDIT_TOMB__ = {
      op: OP,
      recordTombKeys: recordTombKeys,
      isTombstoned: isTombstoned,
      pushTombKeys: pushTombKeys
    };
  }

  if(document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
