/* ===== V8.3 R2 — persistencia honesta + Klar operativo dinámico =====
 * - Corrige wrapper persistLocal que descartaba el return (falso “En memoria”)
 * - Estados claros: memoria / local / pendiente sync / nube
 * - Klar: corte bancario = referencia; saldo operativo = corte + post-corte
 * - Cobrado hoy por fecha de pago
 * - Confirmación compacta de impacto al cobrar
 * Sin rediseño. Sin tocar datos históricos. Sin writes a prod desde este archivo.
 */
(function v83PersistKlarOps(){
  var CUT_REF = {
    asOf: '2026-12-04',
    pots: { sanchez_facturas: 50808.05, conservadores: 9471, noviembre: 570.41, diciembre: 1100, total: 61949.46 }
  };

  function moneyL(n){
    try{ return (typeof moneyLocal==='function'?moneyLocal(n):('$'+Number(n||0).toLocaleString('es-MX',{minimumFractionDigits:2,maximumFractionDigits:2}))); }
    catch(_){ return '$'+Number(n||0).toFixed(2); }
  }
  function isSs(c){
    try{ return typeof isSuperSanchezClient==='function' ? isSuperSanchezClient(c) : /super\s*sanchez|^ss(\s|-|#|\d|$)/i.test(String(c||'')); }
    catch(_){ return /super\s*sanchez|^ss/i.test(String(c||'')); }
  }
  function isDon(s){
    try{ return typeof isDonationSale==='function' ? isDonationSale(s) : !!(s&&(s.status==='Donación'||s.pay==='Donación')); }
    catch(_){ return false; }
  }
  function isDup(p){ return !!(p && p.__ssDupExcluded); }
  function saneDate(d){
    d=String(d||'');
    if(!/^\d{4}-\d{2}-\d{2}/.test(d)) return '';
    var y=+d.slice(0,4);
    if(y<2024 || y>2030) return '';
    return d.slice(0,10);
  }
  function afterCut(d, asOf){
    d=saneDate(d); asOf=saneDate(asOf)||CUT_REF.asOf;
    return !!(d && asOf && d>asOf);
  }

  /* ── Persistencia: devolver resultado del save local ───────────────── */
  function wrapPersistLocalReturn(){
    if(typeof persistLocal!=='function' || persistLocal.__v83Ret) return;
    var _p=persistLocal;
    window.persistLocal=function(){
      var r;
      try{ r=_p.apply(this, arguments); }catch(err){
        try{
          if(typeof persistStatus==='object' && persistStatus){
            persistStatus.local='solo_memoria';
            persistStatus.lastError=(err&&err.name)||String(err);
          }
        }catch(_){}
        r={ok:false,error:err,quota:/quota|exceeded/i.test(String(err&&err.name)+' '+String(err&&err.message))};
      }
      /* Wrappers previos podían devolver undefined aunque el write OK */
      if(r==null){
        var loc=(typeof persistStatus==='object' && persistStatus && persistStatus.local)||'';
        r={ok:loc==='ok', store:loc||'unknown', inferred:true};
      }
      return r;
    };
    window.persistLocal.__v83Ret=true;
  }

  /* Compacta respaldos versionados si LS está bajo presión (no borra legacy autobackup). */
  function compactVersionedBackupsSoft(){
    try{
      if(typeof loadVersionedBackups!=='function' || typeof saveVersionedBackups!=='function') return 0;
      var store=loadVersionedBackups();
      if(!store || !Array.isArray(store.items) || store.items.length<=1) return 0;
      var before=store.items.length;
      /* conservar el más reciente + uno previo; soltar el resto */
      store.items=store.items.slice(0,2);
      try{ saveVersionedBackups(store); }catch(_){
        store.items=store.items.slice(0,1);
        try{ saveVersionedBackups(store); }catch(__){ return 0; }
      }
      return Math.max(0, before-store.items.length);
    }catch(_){ return 0; }
  }

  function wrapPersistWithQuotaRelief(){
    if(typeof persistLocal!=='function' || persistLocal.__v83Quota) return;
    var _p=persistLocal;
    window.persistLocal=function(){
      var r=_p.apply(this, arguments);
      if(r && r.ok) return r;
      /* un intento: compactar respaldos y reintentar una vez */
      try{
        var freed=compactVersionedBackupsSoft();
        if(freed>0){
          var r2=_p.apply(this, arguments);
          if(r2 && r2.ok){
            try{ if(typeof toast==='function') toast('✅ Guardado local (respaldos compactados)'); }catch(_){}
            return r2;
          }
          return r2||r;
        }
      }catch(_){}
      return r;
    };
    window.persistLocal.__v83Quota=true;
    window.persistLocal.__v83Ret=true;
  }

  /* save(): mensajes honestos según local + cola de sync */
  function wrapSaveHonest(){
    if(typeof save!=='function' || save.__v83Honest) return;
    var _s=save;
    window.save=function(){
      /* Intercept toast path by wrapping after original if possible.
         Prefer patching: call core logic via original then fix misleading toast — 
         original always toasts. So replace save entirely mirroring core. */
      try{
        if(typeof reconcileAllSales==='function') reconcileAllSales(db);
        if(typeof recalcAllActivosFromPagos==='function') recalcAllActivosFromPagos(db);
        db.__updatedAt=Date.now();
        var rL=typeof persistLocal==='function'?persistLocal():{ok:false};
        try{ if(typeof createVersionedBackup==='function') createVersionedBackup(db,'auto',{silent:true}); }catch(_){}
        if(rL&&rL.ok){ try{ persistLocal(); }catch(_){} }
        if(typeof window.render==='function') window.render();
        else if(typeof render==='function') render();
        try{
          if(window.__V83_AUDIT_KPI__ && typeof window.__V83_AUDIT_KPI__.refreshAllIndicators==='function'){
            window.__V83_AUDIT_KPI__.refreshAllIndicators('save-honest');
          }
        }catch(_ar){}
        if(typeof updatePersistChips==='function') updatePersistChips();
        if(rL&&rL.ok){
          try{ if(typeof flushPendingOpsAfterPersistOk==='function') flushPendingOpsAfterPersistOk(); }catch(_){}
        } else {
          try{
            if(typeof enqueuePendingOp==='function') enqueuePendingOp({ts:Date.now(),kind:'save',note:'persist_failed'});
            else if(typeof pendingOpsQueue!=='undefined') pendingOpsQueue.push({ts:Date.now(),kind:'save',note:'persist_failed'});
          }catch(_){}
        }
        if(typeof queueCloudSync==='function') queueCloudSync({localOk:!!(rL&&rL.ok), memoryOk:true});
        /* Toast honest — no afirmar “no guardado” si solo falló LS pero IDB/meta OK, ni ocultar riesgo real */
        var loc=(typeof persistStatus==='object' && persistStatus && persistStatus.local)||'';
        if(rL&&rL.ok){
          try{ toast('✅ Guardado en el teléfono · sincronizando…'); }catch(_){}
        } else if(loc==='ok'){
          try{ toast('✅ Guardado local · sincronizando…'); }catch(_){}
        } else {
          try{ toast('⚠️ Memoria del navegador llena — cobro en RAM. Sincronizando a la nube… Usa «Exportación emergencia» si puedes.'); }catch(_){}
        }
        return rL;
      }catch(e){
        try{ return _s.apply(this, arguments); }catch(__){ throw e; }
      }
    };
    window.save.__v83Honest=true;
  }

  /* ── Klar operativo ───────────────────────────────────────────────── */
  function bankCutRef(){
    try{
      var c=(window.db&&db.settings&&db.settings.bankCut)||null;
      if(c && c.pots && c.asOf) return { asOf:c.asOf, pots:Object.assign({}, c.pots) };
    }catch(_){}
    return { asOf:CUT_REF.asOf, pots:Object.assign({}, CUT_REF.pots) };
  }

  function computeOperativeKlar(dbRef){
    dbRef=dbRef||(window.db)||{};
    var cut=bankCutRef();
    var asOf=cut.asOf||CUT_REF.asOf;
    var base={
      sanchez_facturas:+(cut.pots&&cut.pots.sanchez_facturas)||0,
      conservadores:+(cut.pots&&cut.pots.conservadores)||0,
      noviembre:+(cut.pots&&cut.pots.noviembre)||0,
      diciembre:+(cut.pots&&cut.pots.diciembre)||0
    };
    var delta={sanchez_facturas:0,conservadores:0,noviembre:0,diciembre:0};
    var inSs=0, outCons=0, outSanchez=0;

    (dbRef.sales||[]).forEach(function(s){
      if(!isSs(s.client) || isDon(s)) return;
      (Array.isArray(s.payments)?s.payments:[]).forEach(function(p){
        if(isDup(p)) return;
        if(!afterCut(p.date, asOf)) return;
        var a=+p.amount||0;
        if(a<=0) return;
        /* Cobros SS posteriores al corte → Sánchez Facturas (una sola vez por payment vivo) */
        delta.sanchez_facturas+=a;
        inSs+=a;
      });
    });

    (dbRef.expenses||[]).forEach(function(e){
      if(!afterCut(e.date, asOf)) return;
      var a=+e.amount||0; if(a<=0) return;
      var meth=String(e.method||'');
      var cat=String(e.category||'')+' '+String(e.provider||'')+' '+String(e.comment||'');
      if(/apartado\s*klar/i.test(meth) || /conservador/i.test(meth+cat)){
        delta.conservadores-=a; outCons+=a;
      } else if(/klar/i.test(meth) && !/efectivo|transferencia/i.test(meth)){
        /* Klar / Klar SS sin ser Apartado → Sánchez Facturas */
        delta.sanchez_facturas-=a; outSanchez+=a;
      }
    });

    var op={
      sanchez_facturas: +(base.sanchez_facturas+delta.sanchez_facturas).toFixed(2),
      conservadores: +(base.conservadores+delta.conservadores).toFixed(2),
      noviembre: +(base.noviembre+delta.noviembre).toFixed(2),
      diciembre: +(base.diciembre+delta.diciembre).toFixed(2)
    };
    op.total=+(op.sanchez_facturas+op.conservadores+op.noviembre+op.diciembre).toFixed(2);
    return {
      asOf: asOf,
      cut: base,
      cutTotal: +(base.sanchez_facturas+base.conservadores+base.noviembre+base.diciembre).toFixed(2),
      operative: op,
      delta: delta,
      postCutInSs: +inSs.toFixed(2),
      postCutOutCons: +outCons.toFixed(2),
      postCutOutSanchez: +outSanchez.toFixed(2)
    };
  }

  function applyOperativeKlarDisplay(){
    if(applyOperativeKlarDisplay._busy) return window.__KLAR_OPS__||null;
    applyOperativeKlarDisplay._busy=true;
    try{
      var info=computeOperativeKlar(db);
      var op=info.operative;
      var block=document.getElementById('v83KlarPots');
      if(!block){
        /* Create shell without re-entering wrapped display */
        var section=document.getElementById('rKlarSaldo');
        section=section && section.closest('[style*="border-left"]');
        if(section){
          var grid=section.querySelector('[style*="grid"]') || section;
          block=document.createElement('div');
          block.id='v83KlarPots';
          block.style.cssText='display:grid;grid-template-columns:1fr 1fr;gap:8px;width:100%';
          Array.prototype.slice.call(grid.querySelectorAll('.kpi')).forEach(function(k){ k.style.display='none'; });
          grid.appendChild(block);
        }
      }
      if(block){
        block.innerHTML=
          '<div class="kpi" style="border-top-color:var(--azul)"><span>Sánchez Facturas (operativo)</span><b id="rKlarPotSanchez">'+moneyL(op.sanchez_facturas)+'</b></div>'+
          '<div class="kpi" style="border-top-color:var(--azul)"><span>Conservadores (operativo)</span><b id="rKlarPotCons">'+moneyL(op.conservadores)+'</b></div>'+
          '<div class="kpi" style="border-top-color:var(--azul)"><span>Noviembre</span><b id="rKlarPotNov">'+moneyL(op.noviembre)+'</b></div>'+
          '<div class="kpi" style="border-top-color:var(--azul)"><span>Diciembre</span><b id="rKlarPotDic">'+moneyL(op.diciembre)+'</b></div>'+
          '<div class="kpi" style="border-top-color:var(--azul);grid-column:1/-1"><span>Total Klar operativo</span><b id="rKlarPotTotal">'+moneyL(op.total)+'</b></div>';
      }
      var host=block && (block.parentElement||block);
      var box=document.getElementById('v83BankCutNote');
      if(!box && host){
        box=document.createElement('div');
        box.id='v83BankCutNote';
        box.style.cssText='grid-column:1/-1;margin:4px 0 0;padding:8px 10px;background:#f0f7ff;border:1px solid #cfe0f5;border-radius:10px;font-size:11px;line-height:1.45;color:#17324d';
        host.appendChild(box);
      }
      if(box){
        box.innerHTML=
          'Corte bancario confirmado <b>'+info.asOf+'</b> (referencia): Sánchez '+moneyL(info.cut.sanchez_facturas)+
          ' · Total corte '+moneyL(info.cutTotal)+'.'+
          '<br>Operativo = corte + movimientos <b>posteriores</b> al corte (sin duplicar lo ya incluido).'+
          (info.postCutInSs?('<br>Cobros SS post-corte: +'+moneyL(info.postCutInSs)+'.'):'')+
          (info.postCutOutCons?('<br>Salidas Apartado/Conservadores post-corte: −'+moneyL(info.postCutOutCons)+'.'):'')+
          (info.postCutOutSanchez?('<br>Salidas Klar SS post-corte: −'+moneyL(info.postCutOutSanchez)+'.'):'')+
          '<br><span style="color:#68788c">Efectivo físico ref. 2026-10-31: $35,638 (no es saldo actual).</span>';
      }
      try{
        if(typeof rKlarSaldo!=='undefined' && rKlarSaldo) rKlarSaldo.textContent=moneyL(op.sanchez_facturas);
        if(typeof rKlarActivosSaldo!=='undefined' && rKlarActivosSaldo) rKlarActivosSaldo.textContent=moneyL(op.conservadores);
      }catch(_){}
      window.__KLAR_OPS__=info;
      return info;
    }catch(_){ return null; }
    finally { applyOperativeKlarDisplay._busy=false; }
  }

  function wrapKlarDisplay(){
    /* Hotfix define applyKlarBankCutDisplay en IIFE (no global). Exponemos operativo en window
       y envolvemos window.render para repintar DESPUÉS del hotfix. */
    var _prev = window.applyKlarBankCutDisplay;
    window.applyKlarBankCutDisplay=function(){
      try{ if(typeof _prev==='function') _prev.apply(this, arguments); }catch(_){}
      return applyOperativeKlarDisplay();
    };
    window.applyKlarBankCutDisplay.__v83Ops=true;
    window.applyOperativeKlarDisplay=applyOperativeKlarDisplay;

    if(typeof ensureBankCutInDb==='function' && !ensureBankCutInDb.__v83Ops){
      var _e=ensureBankCutInDb;
      window.ensureBankCutInDb=function(){
        try{
          if(window.db){
            db.settings=db.settings||{};
            if(!db.settings.bankCut || !db.settings.bankCut.pots || !db.settings.bankCut.asOf){
              db.settings.bankCut={
                asOf:CUT_REF.asOf,
                pots:Object.assign({}, CUT_REF.pots),
                note:'Corte bancario confirmado (referencia histórica)'
              };
            }
            if(!db.settings.cashPhysicalCut){
              db.settings.cashPhysicalCut={asOf:'2026-10-31', amount:35638, note:'Efectivo físico de referencia; no es efectivo actual'};
            }
            db.settings.klarDisplayMode='operative_plus_cut';
            return db.settings.bankCut;
          }
        }catch(_){}
        try{ return _e.apply(this, arguments); }catch(__){ return { asOf:CUT_REF.asOf, pots:Object.assign({}, CUT_REF.pots) }; }
      };
      window.ensureBankCutInDb.__v83Ops=true;
    }
  }

  /* ── Cobrado hoy por fecha de pago ────────────────────────────────── */
  function cobradoOnDate(day){
    day=day|| (typeof today==='function'?today():'');
    var tot=0;
    (db.sales||[]).forEach(function(s){
      if(isDon(s)) return;
      var pays=Array.isArray(s.payments)&&s.payments.length?s.payments:null;
      if(pays){
        pays.forEach(function(p){
          if(isDup(p)) return;
          if(String(p.date||'')===day) tot+=(+p.amount||0);
        });
      } else if((+s.paid||0)>0){
        var pd=s.lastPayDate||s.date;
        if(String(pd||'')===day) tot+=(+s.paid||0);
      }
    });
    return tot;
  }

  function wrapRenderCashToday(){
    if(typeof render!=='function' || render.__v83CashToday) return;
    var _r=render;
    window.render=function(){
      var out=_r.apply(this, arguments);
      try{
        if(typeof cashToday!=='undefined' && cashToday){
          cashToday.textContent=(typeof money==='function'?money(cobradoOnDate()):moneyL(cobradoOnDate()));
        }
        applyOperativeKlarDisplay();
        updatePersistStatusBanner();
      }catch(_){}
      return out;
    };
    window.render.__v83CashToday=true;
  }

  function updatePersistStatusBanner(){
    try{
      var loc=(persistStatus&&persistStatus.local)||'';
      var rem=(persistStatus&&persistStatus.remote)||'';
      var el=document.getElementById('v83PersistHint');
      if(!el){
        var host=document.querySelector('.toprow')||document.querySelector('header.top');
        if(!host) return;
        el=document.createElement('div');
        el.id='v83PersistHint';
        el.style.cssText='width:100%;font-size:11px;padding:4px 8px;margin:0;color:#17324d';
        host.parentElement&&host.parentElement.insertBefore(el, host.nextSibling);
      }
      var txt='Estado: ';
      if(loc==='ok') txt+='guardado en el teléfono';
      else if(loc==='solo_memoria') txt+='⚠️ solo en memoria del navegador';
      else txt+='local '+loc;
      txt+=' · ';
      if(rem==='ok') txt+='nube confirmada';
      else if(rem==='syncing') txt+='sincronizando…';
      else if(rem==='error') txt+='nube con error';
      else if(rem==='blocked') txt+='nube bloqueada (prueba)';
      else txt+='nube '+rem;
      el.textContent=txt;
      el.style.background=loc==='solo_memoria'?'#fff3cd':'#eef7ff';
    }catch(_){}
  }

  /* ── Confirmación compacta de cobro ───────────────────────────────── */
  function folioOf(s){
    var m=String(s&&s.comment||'').match(/FOLIO\s*#?\s*(\d+)/i);
    return m?m[1]:'—';
  }
  function wrapConfirmCobro(){
    if(typeof confirmCobroVenta!=='function' || confirmCobroVenta.__v83Impact) return;
    var _c=confirmCobroVenta;
    window.confirmCobroVenta=function(){
      var ctx=null;
      try{ ctx=(typeof __cobroCtx!=='undefined'&&__cobroCtx)||window.__cobroCtx||null; }catch(_){ ctx=window.__cobroCtx||null; }
      if(!ctx) return _c.apply(this, arguments);
      var i=ctx.index;
      var s=db.sales&&db.sales[i];
      if(!s) return _c.apply(this, arguments);
      var debtBefore=+s.debt||0;
      var fechaEl=document.getElementById('cobroFecha');
      var montoEl=document.getElementById('cobroMonto');
      var payDate=(fechaEl&&fechaEl.value)|| (typeof today==='function'?today():'');
      var extra=+((montoEl&&montoEl.value)||0);
      extra=Math.min(extra, debtBefore);
      var method=ctx.forceTransfer?'Transferencia': (typeof canonicalCollectionMethod==='function'?canonicalCollectionMethod(ctx.method):ctx.method);
      if(isSs(s.client)) method='Transferencia';
      var klarBefore=computeOperativeKlar(db);
      var out=_c.apply(this, arguments);
      try{
        var debtAfter=+s.debt||0;
        var klarAfter=computeOperativeKlar(db);
        var dest=isSs(s.client)?'Klar Sánchez Facturas':(/efectivo/i.test(String(method||''))?'Efectivo':'Transferencia');
        var dKlar=+(klarAfter.operative.sanchez_facturas-klarBefore.operative.sanchez_facturas).toFixed(2);
        var loc=(persistStatus&&persistStatus.local)||'';
        var rem=(persistStatus&&persistStatus.remote)||'';
        var persistTxt=loc==='ok'?'Guardado local':(loc==='solo_memoria'?'Solo memoria (sync en curso)':loc);
        if(rem==='ok') persistTxt+=' · Nube OK';
        else if(rem==='syncing') persistTxt+=' · Sincronizando';
        var msg='💳 '+String(s.client||'')+' · Folio '+folioOf(s)+
          '\nCobrado '+moneyL(extra)+' · '+String(method||'')+' → '+dest+
          '\nDeuda '+moneyL(debtBefore)+' → '+moneyL(debtAfter)+
          (isSs(s.client)?('\nKlar Sánchez '+moneyL(klarBefore.operative.sanchez_facturas)+' → '+moneyL(klarAfter.operative.sanchez_facturas)+(dKlar?(' ('+(dKlar>0?'+':'')+moneyL(dKlar)+')'):'')):'')+
          '\n'+persistTxt;
        setTimeout(function(){ try{ toast(msg); }catch(_){} }, 200);
        applyOperativeKlarDisplay();
      }catch(_){}
      return out;
    };
    window.confirmCobroVenta.__v83Impact=true;
  }

  function boot(){
    wrapPersistLocalReturn();
    wrapPersistWithQuotaRelief();
    wrapSaveHonest();
    wrapKlarDisplay();
    wrapRenderCashToday();
    wrapConfirmCobro();
    setTimeout(wrapPersistLocalReturn, 300);
    setTimeout(wrapPersistWithQuotaRelief, 400);
    setTimeout(wrapSaveHonest, 500);
    setTimeout(wrapKlarDisplay, 600);
    setTimeout(wrapRenderCashToday, 700);
    setTimeout(wrapConfirmCobro, 800);
    setTimeout(function(){ try{ applyOperativeKlarDisplay(); updatePersistStatusBanner(); }catch(_){} }, 900);
    setTimeout(function(){ try{ applyOperativeKlarDisplay(); }catch(_){} }, 2500);
    /* Expose for isolated tests */
    window.__V83_PERSIST_KLAR__={
      computeOperativeKlar: computeOperativeKlar,
      cobradoOnDate: cobradoOnDate,
      compactVersionedBackupsSoft: compactVersionedBackupsSoft,
      bankCutRef: bankCutRef
    };
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
