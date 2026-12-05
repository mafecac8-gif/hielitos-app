/* ===== V8.3 Auditoría — integridad KPI / refresco único =====
 * Causa raíz observada:
 * - cashToday en render() base usa fecha de VENTA, no de PAGO.
 * - Múltiples wrappers de render/save (hotfix, hist, persist/klar) pueden
 *   dejar KPIs financieros desfasados respecto a stock/bolsas si un eslabón
 *   no corre o sync re-pinta sin invalidar caché EERR.
 * Solución: refreshAllIndicators() canónico, invocado al final de toda mutación
 * y tras sync, independiente del orden de wrappers.
 * Sin rediseño. Sin writes a prod desde este archivo.
 */
(function v83AuditKpiIntegrity(){
  var REFRESH_OP = 'audit-kpi-integrity-20261205';

  function moneyX(n){
    try{
      if(typeof moneyLocal==='function') return moneyLocal(n);
      if(typeof money==='function') return money(n);
    }catch(_){}
    return '$'+Number(n||0).toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2});
  }
  function isDon(s){
    try{ return typeof isDonationSale==='function'?isDonationSale(s):!!(s&&(s.status==='Donación'||s.pay==='Donación')); }
    catch(_){ return false; }
  }
  function isDup(p){ return !!(p && p.__ssDupExcluded); }
  function isSs(c){
    try{ return typeof isSuperSanchezClient==='function'?isSuperSanchezClient(c):/super\s*sanchez|^ss(\s|-|#|\d|$)/i.test(String(c||'')); }
    catch(_){ return /super\s*sanchez|^ss/i.test(String(c||'')); }
  }
  function isPub(c){ return /p[uú]blico|mostrador|general|walk.?in/i.test(String(c||'')); }
  function dayToday(){
    try{ return typeof today==='function'?today():''; }catch(_){ return ''; }
  }
  function inPer(d){
    try{ return typeof inPeriod==='function'?inPeriod(d):true; }catch(_){ return true; }
  }

  /** Calculadora de referencia (no depende de calcCfoMetrics / LAST_EERR_M). */
  function referenceMetrics(dbRef){
    dbRef=dbRef||window.db||{};
    var day=dayToday();
    var cashToday=0, ventas=0, vSs=0, vReg=0, vPub=0;
    var cEf=0, cTrReg=0, cTrSs=0, bags=0, cxc=0;
    (dbRef.sales||[]).forEach(function(s){
      if(isDon(s)) return;
      var tot=+s.total||0;
      var qty=+s.qty||0;
      if(inPer(s.date)){
        ventas+=tot; bags+=qty;
        if(isSs(s.client)) vSs+=tot;
        else if(isPub(s.client)) vPub+=tot;
        else vReg+=tot;
      }
      var pays=Array.isArray(s.payments)&&s.payments.length?s.payments:null;
      if(pays){
        var paidSum=0;
        pays.forEach(function(p){
          if(isDup(p)) return;
          var a=+p.amount||0;
          paidSum+=a;
          if(String(p.date||'')===day) cashToday+=a;
          if(inPer(p.date)){
            var meth=String(p.method||'');
            if(/efectivo/i.test(meth)) cEf+=a;
            else if(isSs(s.client)) cTrSs+=a;
            else cTrReg+=a;
          }
        });
        cxc+=Math.max(0, tot-Math.min(paidSum, tot));
      } else {
        var paid=+s.paid||0;
        cxc+=Math.max(0, tot-paid);
        var pd=s.lastPayDate||s.date;
        if(String(pd||'')===day && paid>0) cashToday+=paid;
        if(inPer(pd) && paid>0){
          if(/efectivo/i.test(String(s.pay||''))) cEf+=paid;
          else if(isSs(s.client)) cTrSs+=paid;
          else cTrReg+=paid;
        }
      }
    });
    var gEf=0,gTr=0,gKlar=0;
    (dbRef.expenses||[]).forEach(function(e){
      if(!inPer(e.date)) return;
      var a=+e.amount||0;
      var m=String(e.method||'');
      if(/efectivo/i.test(m)) gEf+=a;
      else if(/klar|apartado/i.test(m)) gKlar+=a;
      else gTr+=a;
    });
    return {
      cashToday: +cashToday.toFixed(2),
      ventasBrutas: +ventas.toFixed(2),
      ventasSs: +vSs.toFixed(2),
      ventasReg: +vReg.toFixed(2),
      ventasPub: +vPub.toFixed(2),
      cobrosEfectivo: +cEf.toFixed(2),
      cobrosTrReg: +cTrReg.toFixed(2),
      cobrosTrSs: +cTrSs.toFixed(2),
      cobrosTotal: +(cEf+cTrReg+cTrSs).toFixed(2),
      bags: bags,
      reservaTeorica: +(bags*1.5).toFixed(2),
      cxc: +cxc.toFixed(2),
      gEfectivo: +gEf.toFixed(2),
      gTransferencia: +gTr.toFixed(2),
      gKlar: +gKlar.toFixed(2),
      utilidad: +(ventas - gEf - gTr - gKlar).toFixed(2),
      stock: Object.assign({}, dbRef.stock||{}),
      day: day,
      periodMode: (document.getElementById('reportMode')||{}).value||'',
      periodMonth: (document.getElementById('reportMonth')||{}).value||''
    };
  }

  function setTxt(id, text){
    var el=document.getElementById(id);
    if(el) el.textContent=text;
  }

  function refreshAllIndicators(reason){
    try{
      if(!window.db) return null;
      if(typeof LAST_EERR_M!=='undefined'){ try{ LAST_EERR_M=null; }catch(_){ } }
      try{ if(typeof window.LAST_EERR_M!=='undefined') window.LAST_EERR_M=null; }catch(_){}

      if(typeof recalcStock==='function') recalcStock();
      setTxt('stCubo', String((db.stock&&db.stock.Cubo)||0));
      setTxt('stCil', String((db.stock&&db.stock.Cilindro)||0));

      var ref=referenceMetrics(db);

      /* Cobrado hoy — SIEMPRE por fecha de pago */
      setTxt('cashToday', moneyX(ref.cashToday));

      /* CxC global */
      setTxt('debtTotal', moneyX(ref.cxc));
      setTxt('rDeben', moneyX(ref.cxc));

      /* Operación */
      setTxt('opBolsasVend', String(ref.bags));
      var rsv=document.getElementById('opBagReserve');
      if(rsv) rsv.textContent='Reserva bolsas: '+moneyX(ref.reservaTeorica);

      /* EERR / periodo — panel + legacy */
      var m=Object.assign({}, ref, {
        ventasBrutas: ref.ventasBrutas,
        cobrosEfectivo: ref.cobrosEfectivo,
        cobrosTrReg: ref.cobrosTrReg,
        cobrosTrSs: ref.cobrosTrSs,
        cobrosTotal: ref.cobrosTotal,
        utilidadNeta: ref.utilidad,
        __eerrFixed: true,
        __periodKey: (typeof currentPeriodKey==='function'?currentPeriodKey():('audit:'+ref.periodMode+':'+ref.periodMonth)),
        __ref: true,
        __reason: reason||'refresh'
      });
      try{ if(typeof applyEerrVentasCobrosDisplay==='function') applyEerrVentasCobrosDisplay(m); }catch(_){}
      setTxt('rVentas', moneyX(ref.ventasBrutas));
      setTxt('rVEfectivo', moneyX(ref.cobrosEfectivo));
      setTxt('rVTransferencia', moneyX(ref.cobrosTrReg));
      setTxt('rUtil', moneyX(ref.utilidad));
      setTxt('rVentaTot', moneyX(ref.ventasBrutas));
      setTxt('rVentaSs', moneyX(ref.ventasSs));
      setTxt('rVentaReg', moneyX(ref.ventasReg));
      setTxt('rVentaPub', moneyX(ref.ventasPub));
      setTxt('rCobroEf', moneyX(ref.cobrosEfectivo));
      setTxt('rCobroTrReg', moneyX(ref.cobrosTrReg));
      setTxt('rCobroTrSs', moneyX(ref.cobrosTrSs));
      setTxt('rCobroTot', moneyX(ref.cobrosTotal));

      try{ if(typeof applyOperativeKlarDisplay==='function') applyOperativeKlarDisplay();
           else if(typeof applyKlarBankCutDisplay==='function') applyKlarBankCutDisplay(); }catch(_){}

      try{ window.LAST_EERR_M=m; }catch(_){}
      window.__AUDIT_LAST_REF__=ref;
      window.__AUDIT_LAST_REFRESH_AT__=Date.now();
      window.__AUDIT_LAST_REASON__=reason||'refresh';
      return ref;
    }catch(e){
      console.warn('refreshAllIndicators', e);
      return null;
    }
  }

  function wrapRenderOutermost(){
    if(typeof window.render!=='function') return;
    if(window.render.__v83AuditRef) return;
    var _r=window.render;
    window.render=function(){
      var out;
      try{ out=_r.apply(this, arguments); }catch(e){ console.warn('render', e); }
      try{ refreshAllIndicators('render'); }catch(_){}
      return out;
    };
    window.render.__v83AuditRef=true;
  }

  function wrapSaveOutermost(){
    if(typeof window.save!=='function') return;
    if(window.save.__v83AuditRef) return;
    var _s=window.save;
    window.save=function(){
      var out=_s.apply(this, arguments);
      try{ refreshAllIndicators('save'); }catch(_){}
      return out;
    };
    window.save.__v83AuditRef=true;
  }

  function wrapSalePaths(){
    ['saveSale','confirmCobroVenta','commitInlineEdit'].forEach(function(name){
      try{
        var fn=window[name];
        if(typeof fn!=='function' || fn.__v83AuditRef) return;
        window[name]=function(){
          var out=fn.apply(this, arguments);
          try{ refreshAllIndicators(name); }catch(_){}
          return out;
        };
        window[name].__v83AuditRef=true;
      }catch(_){}
    });
  }

  function wrapSyncRefresh(){
    if(typeof window.syncNow!=='function' || window.syncNow.__v83AuditRef) return;
    var _sy=window.syncNow;
    window.syncNow=async function(){
      var out=await _sy.apply(this, arguments);
      try{ refreshAllIndicators('syncNow'); }catch(_){}
      return out;
    };
    window.syncNow.__v83AuditRef=true;
  }

  /** Parche del render base: cashToday por pago (si aún existe la fórmula antigua en el cuerpo). */
  function patchBaseCashTodayFormula(){
    /* No reescribimos el source; refreshAllIndicators lo corrige siempre al final. */
  }

  function rewrapAll(reason){
    wrapRenderOutermost();
    wrapSaveOutermost();
    wrapSalePaths();
    wrapSyncRefresh();
    if(reason) try{ refreshAllIndicators(reason); }catch(_){}
  }

  function boot(){
    /* Debe quedar OUTERMOST respecto a persist/klar (re-wraps a 500–700ms y 2500ms). */
    rewrapAll(null);
    patchBaseCashTodayFormula();
    setTimeout(function(){ rewrapAll('boot'); }, 50);
    setTimeout(function(){ rewrapAll(null); }, 750);
    setTimeout(function(){ rewrapAll(null); }, 1100);
    setTimeout(function(){ rewrapAll('boot-late'); }, 2800);
    setTimeout(function(){ rewrapAll('boot-final'); }, 3500);
    window.__V83_AUDIT_KPI__={
      refreshAllIndicators: refreshAllIndicators,
      referenceMetrics: referenceMetrics,
      op: REFRESH_OP
    };
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
