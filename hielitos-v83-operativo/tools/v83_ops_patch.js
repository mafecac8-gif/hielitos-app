/* ===== HIELITOS AHH!! V8.3 operativo — parches funcionales SIN rediseño visual =====
   Conserva apariencia/navegación de la app publicada.
   Solo: rebind de selectores, endurecer compra de hielo, confirmación no bloqueante.
*/
(function v83OpsPatch(){
  const V83={version:'v8.3-operativo-r1', strategy:'published-ui + proven functional patches'};
  try{ APP_VERSION=V83.version; }catch(_){}
  try{ if(window.V82) V82.version=V83.version; }catch(_){}

  function rebindChoices(attrs){
    (attrs||['prod','mov','pay','sale-type','equipo','mtipo','buy-pack','buy-pay','adj-sign','pay-method-parcial']).forEach(function(attr){
      document.querySelectorAll('[data-'+attr+']').forEach(function(el){
        el.onclick=function(){
          document.querySelectorAll('[data-'+attr+']').forEach(function(x){ x.classList.remove('active'); });
          el.classList.add('active');
          if(attr==='pay'){
            try{ if(typeof calcSale==='function') calcSale(); }catch(_){}
            try{
              var pm=document.getElementById('saleParcialMethod');
              if(pm) pm.style.display=(el.getAttribute('data-pay')==='Parcial')?'block':'none';
            }catch(_){}
          }
          if(attr==='mov'){ try{ if(typeof updateStockFormUI==='function') updateStockFormUI(); }catch(_){} }
          if(attr==='equipo'){ try{ if(typeof updateMantDetail==='function') updateMantDetail(); }catch(_){} }
          if(attr==='buy-pack'){
            var row=document.getElementById('buyMixedRow');
            if(row) row.style.display=(el.getAttribute('data-buy-pack')==='mixed')?'flex':'none';
          }
        };
      });
    });
  }
  window.v83RebindChoices=rebindChoices;
  window.v821RebindChoices=rebindChoices; /* alias for V8.2 mount hooks */

  /* Compact confirmation if dark overlay exists — keep original chrome otherwise */
  function ensureToast(){
    if(document.getElementById('v83Toast')) return;
    var t=document.createElement('div');
    t.id='v83Toast';
    t.style.cssText='display:none;position:fixed;left:12px;right:12px;bottom:96px;z-index:90;pointer-events:none';
    t.innerHTML='<div style="pointer-events:auto;background:#fff;border:1px solid #dce8f2;border-radius:16px;padding:12px 14px;box-shadow:0 8px 24px rgba(0,56,130,.18);max-width:520px;margin:0 auto">'+
      '<div style="display:flex;gap:10px;align-items:flex-start"><span style="width:22px;height:22px;border-radius:999px;background:#d1fae5;color:#009b72;display:inline-flex;align-items:center;justify-content:center;font-weight:800">✓</span>'+
      '<div style="flex:1"><div id="v83ToastTitle" style="font-weight:800;color:#17324d"></div><div id="v83ToastSub" style="color:#009b72;font-weight:800;font-size:17px;margin-top:2px"></div></div>'+
      '<button type="button" onclick="hideV83Toast()" style="border:0;background:transparent;font-size:20px;color:#68788c">×</button></div>'+
      '<div id="v83ToastMetrics" style="margin-top:8px"></div>'+
      '<button type="button" id="v83ToastDetailBtn" style="display:none;margin-top:8px;border:0;background:transparent;color:#003882;font-weight:700" onclick="toggleV83ToastDetail()">Ver detalle</button>'+
      '<div id="v83ToastDetail" style="display:none;margin-top:6px"></div>'+
      '<div id="v83ToastPersist" style="margin-top:8px;font-size:12px;color:#68788c"></div></div>';
    document.body.appendChild(t);
  }
  window.hideV83Toast=function(){ var t=document.getElementById('v83Toast'); if(t) t.style.display='none'; };
  window.toggleV83ToastDetail=function(){
    var d=document.getElementById('v83ToastDetail');
    var b=document.getElementById('v83ToastDetailBtn');
    if(!d) return;
    var open=d.style.display!=='none';
    d.style.display=open?'none':'block';
    if(b) b.textContent=open?'Ver detalle':'Ocultar detalle';
  };
  function persistLabel(){
    try{
      var local=persistStatus&&persistStatus.local;
      var remote=persistStatus&&persistStatus.remote;
      if(local==='ok' && remote==='ok') return 'Sincronizado';
      if(local==='ok' && (remote==='blocked'||remote==='error'||!remote)) return 'Guardado localmente';
      if(local==='ok' && remote==='syncing') return 'Guardado local · Pendiente de sincronización';
      if(local==='solo_memoria'||local==='error') return 'Error de persistencia — no guardado';
      return 'Guardado localmente';
    }catch(_){ return 'Guardado localmente'; }
  }
  var _showImpact=window.showV82Impact;
  window.showV82Impact=function(title, rows){
    ensureToast();
    try{ var p=document.getElementById('v82ImpactPanel'); if(p) p.style.display='none'; }catch(_){}
    rows=rows||[];
    var primary=rows.filter(function(r){ return /stock|bolsas|importe|cobrado|cxc|empaque|cantidad|delta|reserva/i.test(r.k||''); }).slice(0,4);
    if(!primary.length) primary=rows.slice(0,3);
    document.getElementById('v83ToastTitle').textContent=title||'Operación registrada';
    var hit=rows.find(function(r){return /movimiento|cantidad|delta|bolsas/i.test(r.k||'');});
    document.getElementById('v83ToastSub').textContent=hit?String(hit.v||''):'';
    function esc(s){ return String(s==null?'':s).replace(/[&<>"']/g,function(c){return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]);}); }
    document.getElementById('v83ToastMetrics').innerHTML=primary.map(function(r){
      return '<div style="display:flex;justify-content:space-between;gap:12px;padding:4px 0;border-bottom:1px solid #eef3f8;font-size:13px"><span style="color:#68788c">'+esc(r.k)+'</span><b>'+esc(r.v)+'</b></div>';
    }).join('');
    var det=document.getElementById('v83ToastDetail');
    det.innerHTML=rows.map(function(r){ return '<div style="display:flex;justify-content:space-between;gap:12px;padding:3px 0;font-size:12px"><span style="color:#68788c">'+esc(r.k)+'</span><b>'+esc(r.v)+'</b></div>'; }).join('');
    det.style.display='none';
    var btn=document.getElementById('v83ToastDetailBtn');
    if(btn){ btn.style.display=rows.length?'inline-block':'none'; btn.textContent='Ver detalle'; }
    document.getElementById('v83ToastPersist').textContent=persistLabel();
    document.getElementById('v83Toast').style.display='block';
    clearTimeout(window.__v83ToastTimer);
    window.__v83ToastTimer=setTimeout(function(){ if(det.style.display==='none') hideV83Toast(); }, 6000);
  };

  /* Harden ice purchase: never fall through to Producción when buy panel is active */
  function readActiveMov(){
    try{
      if(typeof activeMovType==='function') return activeMovType();
      var el=document.querySelector('#stock [data-mov].active')||document.querySelector('[data-mov].active');
      return (el&&el.getAttribute('data-mov'))||'Producción';
    }catch(_){ return 'Producción'; }
  }
  function wrapSaveProduction(){
    var prev=window.saveProduction;
    window.saveProduction=function(){
      try{ rebindChoices(['mov','buy-pack','buy-pay','prod','adj-sign']); }catch(_){}
      var mov=readActiveMov();
      var buyVisible=false;
      try{
        var buy=document.getElementById('v82BuyPanel');
        buyVisible=!!(buy && buy.style.display!=='none' && getComputedStyle(buy).display!=='none');
      }catch(_){}
      if(buyVisible && mov!=='Compra hielo'){
        /* force compra path when panel open */
        try{
          document.querySelectorAll('#stock [data-mov]').forEach(function(el){
            el.classList.toggle('active', el.getAttribute('data-mov')==='Compra hielo');
          });
        }catch(_){}
        mov='Compra hielo';
      }
      if(mov==='Compra hielo'){
        if(typeof saveIcePurchaseFromStock==='function') return saveIcePurchaseFromStock();
        if(typeof window.__v82_saveProduction==='function') return window.__v82_saveProduction.apply(this, arguments);
      }
      if(typeof prev==='function') return prev.apply(this, arguments);
    };
  }

  function boot(){
    setTimeout(function(){
      try{ if(typeof mountV82UI==='function') mountV82UI(); }catch(_){}
      rebindChoices();
      wrapSaveProduction();
      /* ensure mountV82UI rebind hook exists */
      try{
        if(typeof mountV82UI==='function'){
          var _m=mountV82UI;
          window.mountV82UI=function(){
            var r=_m.apply(this, arguments);
            rebindChoices();
            wrapSaveProduction();
            return r;
          };
        }
      }catch(_){}
      try{ if(typeof updateStockFormUI==='function') updateStockFormUI(); }catch(_){}
      try{ if(typeof calcSale==='function') calcSale(); }catch(_){}
    }, 60);
    setTimeout(rebindChoices, 400);
    setTimeout(rebindChoices, 1200);
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
  window.V83=V83;
})();
