/* ===== HIELITOS AHH!! V8.2.1 stabilization (injected after V8.2) ===== */
  (function v821Stabilize(){
    const V821={version:'v8.2.1-idb-candidato-r1', brandBlue:'#1768AC', bg:'#F1F5F9', card:'#FFFFFF', ink:'#172B40'};
    try{ APP_VERSION=V821.version; }catch(_){}
    try{ if(window.V82) V82.version=V821.version; }catch(_){}

    function rebindChoices(attrs){
      (attrs||['prod','mov','pay','sale-type','equipo','mtipo','buy-pack','buy-pay','adj-sign','pay-method-parcial']).forEach(function(attr){
        document.querySelectorAll('[data-'+attr+']').forEach(function(el){
          el.onclick=function(){
            document.querySelectorAll('[data-'+attr+']').forEach(function(x){ x.classList.remove('active'); });
            el.classList.add('active');
            if(attr==='pay'){
              try{ if(typeof v82CalcSaleImpl==='function') v82CalcSaleImpl(); else if(typeof calcSale==='function') calcSale(); }catch(_){}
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
    window.v821RebindChoices=rebindChoices;

    /* Compact non-blocking confirmation (replaces dark impact panel) */
    function ensureV821Toast(){
      if(document.getElementById('v821Toast')) return;
      var t=document.createElement('div');
      t.id='v821Toast';
      t.className='v821-toast';
      t.style.display='none';
      t.innerHTML='<div class="v821-toast-card"><div class="v821-toast-top"><span class="v821-toast-ok" aria-hidden="true">✓</span><div><div id="v821ToastTitle" class="v821-toast-title"></div><div id="v821ToastSub" class="v821-toast-sub"></div></div><button type="button" class="v821-toast-x" onclick="hideV821Toast()" aria-label="Cerrar">×</button></div><div id="v821ToastMetrics" class="v821-toast-metrics"></div><button type="button" id="v821ToastDetailBtn" class="v821-link" style="display:none" onclick="toggleV821ToastDetail()">Ver detalle de la operación</button><div id="v821ToastDetail" class="v821-toast-detail" style="display:none"></div><div id="v821ToastPersist" class="v821-toast-persist"></div></div>';
      document.body.appendChild(t);
    }
    var __v821DetailRows=[];
    window.hideV821Toast=function(){ var t=document.getElementById('v821Toast'); if(t) t.style.display='none'; };
    window.toggleV821ToastDetail=function(){
      var d=document.getElementById('v821ToastDetail');
      var b=document.getElementById('v821ToastDetailBtn');
      if(!d) return;
      var open=d.style.display!=='none';
      d.style.display=open?'none':'block';
      if(b) b.textContent=open?'Ver detalle de la operación':'Ocultar detalle';
    };
    function persistLabel(){
      try{
        var local=persistStatus&&persistStatus.local;
        var remote=persistStatus&&persistStatus.remote;
        if(local==='ok' && (remote==='ok')) return 'Sincronizado';
        if(local==='ok' && (remote==='blocked'||remote==='error'||!remote)) return 'Guardado localmente';
        if(local==='ok' && remote==='syncing') return 'Guardado local · Pendiente de sincronización';
        if(local==='solo_memoria'||local==='error') return 'Error de persistencia — no guardado';
        return 'Estado desconocido';
      }catch(_){ return 'Guardado localmente'; }
    }
    window.showV82Impact=function(title, rows){
      ensureV821Toast();
      hideV82Impact&&document.getElementById('v82ImpactPanel')&&(document.getElementById('v82ImpactPanel').style.display='none');
      rows=rows||[];
      __v821DetailRows=rows;
      var primary=rows.filter(function(r){ return /stock|bolsas|importe|cobrado|cxc|empaque|cantidad|delta|reserva teórica/i.test(r.k||''); }).slice(0,4);
      if(!primary.length) primary=rows.slice(0,3);
      document.getElementById('v821ToastTitle').textContent=title||'Operación registrada';
      var sub='';
      var hit=rows.find(function(r){return /movimiento|cantidad|delta|bolsas/i.test(r.k||'');});
      if(hit) sub=String(hit.v||'');
      document.getElementById('v821ToastSub').textContent=sub;
      document.getElementById('v821ToastMetrics').innerHTML=primary.map(function(r){
        return '<div class="v821-kv"><span>'+escHtmlV82(r.k)+'</span><b>'+escHtmlV82(r.v)+'</b></div>';
      }).join('');
      var det=document.getElementById('v821ToastDetail');
      det.innerHTML=rows.map(function(r){ return '<div class="v821-kv"><span>'+escHtmlV82(r.k)+'</span><b>'+escHtmlV82(r.v)+'</b></div>'; }).join('');
      det.style.display='none';
      var btn=document.getElementById('v821ToastDetailBtn');
      if(btn){ btn.style.display=rows.length?'inline-block':'none'; btn.textContent='Ver detalle de la operación'; }
      var pl=persistLabel();
      var pe=document.getElementById('v821ToastPersist');
      pe.textContent=pl;
      pe.className='v821-toast-persist'+( /Error/.test(pl)?' is-err':' is-ok');
      var toast=document.getElementById('v821Toast');
      toast.style.display='block';
      clearTimeout(window.__v821ToastTimer);
      window.__v821ToastTimer=setTimeout(function(){ if(det.style.display==='none') hideV821Toast(); }, 6000);
    };

    /* Design system CSS + 5-tab nav */
    function injectV821Theme(){
      if(document.getElementById('v821-css')) return;
      var css=document.createElement('style');
      css.id='v821-css';
      css.textContent=`
:root{--v821-blue:#1768AC;--v821-bg:#F1F5F9;--v821-card:#FFFFFF;--v821-ink:#172B40;--v821-muted:#64748B;--v821-line:#E2E8F0;--v821-ok:#15803D;--v821-warn:#C2410C;--v821-bad:#B91C1C;--v821-radius:16px;--v821-nav-h:64px;--v821-safe-bottom:env(safe-area-inset-bottom,0px);}
html,body{background:var(--v821-bg)!important;color:var(--v821-ink)!important;font-family:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif!important;}
#v82Banner,#v821Banner{display:none!important;}
.top{position:sticky!important;top:0!important;z-index:30!important;background:var(--v821-bg)!important;color:var(--v821-ink)!important;border:0!important;border-bottom:1px solid var(--v821-line)!important;box-shadow:none!important;padding:10px 12px!important;}
.toprow{background:transparent!important;border:0!important;box-shadow:none!important;}
.brand img{max-height:40px!important;background:#fff!important;border-radius:12px!important;padding:2px!important;}
.brand h1,.top h1{color:var(--v821-blue)!important;font-size:16px!important;font-weight:800!important;}
.top .sub,.top small,.top .muted{color:var(--v821-muted)!important;}
.pill{background:var(--v821-card)!important;border:1px solid var(--v821-line)!important;border-radius:999px!important;color:var(--v821-muted)!important;font-size:12px!important;padding:6px 10px!important;}
.card{background:var(--v821-card)!important;border:1px solid var(--v821-line)!important;border-radius:var(--v821-radius)!important;box-shadow:0 1px 2px rgba(15,23,42,.04)!important;margin:0 0 12px!important;}
.card h2{color:var(--v821-ink)!important;font-size:17px!important;font-weight:800!important;margin:0!important;padding:14px 16px 0!important;border:0!important;}
.card .body{padding:12px 16px 16px!important;}
.field{margin:0 0 10px!important;}
.field label{display:block;font-size:12px;color:var(--v821-muted);margin:0 0 6px;font-weight:600;text-transform:none;}
.field input,.field textarea,.field select{width:100%;box-sizing:border-box;border:1px solid var(--v821-line)!important;border-radius:12px!important;padding:10px 12px!important;font-size:15px!important;color:var(--v821-ink)!important;background:#fff!important;min-height:44px;}
.field textarea{min-height:72px;}
.seg{display:flex;flex-wrap:wrap;gap:8px!important;}
.seg .choice,.seg.four .choice{flex:1 1 calc(50% - 8px);min-height:44px!important;border-radius:12px!important;border:1px solid var(--v821-line)!important;background:#F8FAFC!important;color:var(--v821-ink)!important;font-size:13px!important;font-weight:600!important;padding:10px 8px!important;text-align:center;cursor:pointer;-webkit-tap-highlight-color:transparent;}
.seg .choice.active{background:var(--v821-blue)!important;border-color:var(--v821-blue)!important;color:#fff!important;}
.btn{min-height:44px!important;border-radius:12px!important;font-size:14px!important;font-weight:700!important;padding:10px 14px!important;border:0!important;}
.btn:not(.alt):not(.bad),.btn.ok{background:var(--v821-blue)!important;color:#fff!important;}
.btn.alt{background:#fff!important;color:var(--v821-ink)!important;border:1px solid var(--v821-line)!important;}
.btn.bad{background:#FEF2F2!important;color:var(--v821-bad)!important;border:1px solid #FECACA!important;}
.item{border:1px solid var(--v821-line)!important;border-radius:14px!important;background:#fff!important;padding:12px!important;margin:0 0 8px!important;box-shadow:none!important;}
.badge{background:#F1F5F9!important;color:var(--v821-ink)!important;border-radius:999px!important;}
.money,.v821-money{font-variant-numeric:tabular-nums;font-weight:800;color:var(--v821-ink);}
.nav{position:fixed!important;left:0;right:0;bottom:0;height:calc(var(--v821-nav-h) + var(--v821-safe-bottom))!important;padding:6px 8px var(--v821-safe-bottom)!important;background:rgba(255,255,255,.96)!important;border-top:1px solid var(--v821-line)!important;backdrop-filter:blur(10px);display:grid!important;grid-template-columns:repeat(5,1fr)!important;gap:0!important;z-index:50!important;}
.nav button{background:transparent!important;border:0!important;color:var(--v821-muted)!important;min-height:52px!important;font-size:11px!important;font-weight:600!important;border-radius:12px!important;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;}
.nav button.active,.nav button[aria-current="page"]{color:var(--v821-blue)!important;background:#E8F1F8!important;}
.nav button b{font-size:16px;font-weight:400;line-height:1;}
body{padding-bottom:calc(var(--v821-nav-h) + var(--v821-safe-bottom) + 16px)!important;}
.screen{max-width:720px;margin:0 auto;padding:12px 12px 8px;}
@media(min-width:900px){
  .screen{max-width:980px;padding:16px 20px 24px;}
  .v821-grid-2{display:grid;grid-template-columns:1fr 1fr;gap:12px;}
  .seg .choice{flex:1 1 0;}
}
#persistBanner,.persist-banner{z-index:40!important;max-width:min(420px,92vw)!important;left:50%!important;transform:translateX(-50%)!important;bottom:calc(var(--v821-nav-h) + var(--v821-safe-bottom) + 10px)!important;top:auto!important;border-radius:12px!important;font-size:12px!important;}
#v82ImpactPanel{display:none!important;}
.v821-toast{position:fixed;left:12px;right:12px;bottom:calc(var(--v821-nav-h) + var(--v821-safe-bottom) + 12px);z-index:80;pointer-events:none;}
.v821-toast-card{pointer-events:auto;background:#fff;border:1px solid var(--v821-line);border-radius:16px;padding:12px 14px;box-shadow:0 8px 24px rgba(15,23,42,.12);max-width:520px;margin:0 auto;}
.v821-toast-top{display:flex;gap:10px;align-items:flex-start;}
.v821-toast-ok{width:22px;height:22px;border-radius:999px;background:#DCFCE7;color:var(--v821-ok);display:inline-flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;flex:0 0 auto;}
.v821-toast-title{font-weight:800;color:var(--v821-ink);font-size:14px;}
.v821-toast-sub{color:var(--v821-ok);font-weight:800;font-size:18px;margin-top:2px;}
.v821-toast-x{margin-left:auto;border:0;background:transparent;font-size:20px;color:var(--v821-muted);cursor:pointer;}
.v821-toast-metrics,.v821-toast-detail{margin-top:8px;}
.v821-kv{display:flex;justify-content:space-between;gap:12px;padding:4px 0;font-size:13px;border-bottom:1px solid var(--v821-line);}
.v821-kv span{color:var(--v821-muted);} .v821-kv b{color:var(--v821-ink);font-weight:700;text-align:right;}
.v821-link{margin-top:8px;border:0;background:transparent;color:var(--v821-blue);font-weight:700;font-size:13px;padding:0;cursor:pointer;}
.v821-toast-persist{margin-top:8px;font-size:12px;color:var(--v821-muted);}
.v821-toast-persist.is-ok{color:var(--v821-ok);} .v821-toast-persist.is-err{color:var(--v821-bad);}
.v821-status-ok{color:var(--v821-ok)!important;font-weight:700;}
.v821-status-warn{color:var(--v821-warn)!important;font-weight:700;}
#v82InlineEditHost_sale,#v82InlineEditHost_expense,#v82InlineEditHost_move,#v82InlineEditHost_mant{border:1px solid var(--v821-line)!important;border-radius:16px!important;background:#fff!important;padding:14px!important;}
.v821-pack-tile{flex:1;border:1px solid var(--v821-line);border-radius:14px;padding:12px;background:#F8FAFC;cursor:pointer;}
.v821-pack-tile.active{border-color:var(--v821-blue);background:#E8F1F8;}
.v821-pack-tile small{display:block;color:var(--v821-muted);margin-top:4px;font-size:12px;}
`;
      document.head.appendChild(css);
    }

    function rebuildNav(){
      var nav=document.querySelector('nav.nav');
      if(!nav) return;
      nav.innerHTML='';
      var tabs=[
        {id:'inicio',label:'Inicio',icon:'⌂'},
        {id:'stock',label:'Stock',icon:'▤'},
        {id:'ventas',label:'Ventas',icon:'☰'},
        {id:'gastos',label:'Gastos',icon:'▣'},
        {id:'mas',label:'Más',icon:'☰'}
      ];
      tabs.forEach(function(t){
        var b=document.createElement('button');
        b.type='button';
        b.id='tab-'+t.id;
        b.innerHTML='<b>'+t.icon+'</b>'+t.label;
        b.onclick=function(){ goV821(t.id); };
        nav.appendChild(b);
      });
      if(!document.getElementById('mas')){
        var sec=document.createElement('section');
        sec.id='mas';
        sec.className='screen';
        sec.style.display='none';
        var moreItems=[
          ['mant','Mantenimiento'],
          ['check','Checklist operativo'],
          ['activos','Activos y conservadores'],
          ['clientes','Clientes'],
          ['datos','Datos y respaldos']
        ];
        /* Optional modules if present in DOM */
        if(document.getElementById('reportes')||document.getElementById('cierres')) moreItems.push([document.getElementById('reportes')?'reportes':'cierres','Reportes y cierres']);
        if(document.getElementById('config')||document.getElementById('configuracion')) moreItems.push([document.getElementById('config')?'config':'configuracion','Configuración']);
        sec.innerHTML='<div class="card"><div class="body v821-more-list"><div style="color:var(--v821-blue);font-weight:800;font-size:15px;margin-bottom:4px">Hielitos AHH!!</div><div style="font-weight:800;font-size:20px;margin-bottom:8px">Más</div>'+
          moreItems.map(function(x){
            return '<button type="button" class="v821-more-item" onclick="goV821(\''+x[0]+'\')"><span>'+x[1]+'</span><span>›</span></button>';
          }).join('')+
          '<div class="v821-kv" style="border:0;margin-top:12px"><span>Estado de conexión</span><b id="v821ConnLabel" class="v821-status-ok">Local</b></div>'+
          '<div style="color:var(--v821-muted);font-size:12px;margin-top:6px">Hielitos AHH!! · V8.2.1</div>'+
        '</div></div>';
        document.body.appendChild(sec);
        var st=document.createElement('style');
        st.textContent='.v821-more-item{width:100%;display:flex;justify-content:space-between;align-items:center;padding:14px 4px;border:0;border-bottom:1px solid var(--v821-line);background:transparent;color:var(--v821-ink);font-size:15px;font-weight:600;cursor:pointer;text-align:left;} .v821-more-item:last-of-type{border-bottom:0;}';
        document.head.appendChild(st);
      }
    }

    var __origGo=typeof go==='function'?go:null;
    window.goV821=function(id){
      var map={mas:'mas', inicio:'inicio', stock:'stock', ventas:'ventas', gastos:'gastos', mant:'mant', check:'check', activos:'activos', clientes:'clientes', datos:'datos'};
      var target=map[id]||id;
      if(target==='mas'){
        document.querySelectorAll('.screen').forEach(function(s){
          s.classList.remove('active');
          s.style.display='none';
        });
        var m=document.getElementById('mas'); if(m) m.style.display='block';
        document.querySelectorAll('.nav button').forEach(function(b){ b.classList.toggle('active', b.id==='tab-mas'); b.removeAttribute('aria-current'); });
        var tb=document.getElementById('tab-mas'); if(tb){ tb.classList.add('active'); tb.setAttribute('aria-current','page'); }
        return;
      }
      /* Clear inline display:none left by Más so .screen.active can show again */
      document.querySelectorAll('.screen').forEach(function(s){ s.style.display=''; });
      var mas=document.getElementById('mas'); if(mas) mas.style.display='none';
      if(__origGo) __origGo(target);
      else {
        document.querySelectorAll('.screen').forEach(function(s){ s.classList.remove('active'); });
        var el=document.getElementById(target); if(el) el.classList.add('active');
        try{ if(typeof render==='function') render(); }catch(_){}
      }
      document.querySelectorAll('.nav button').forEach(function(b){
        var on=(b.id==='tab-'+target) || (['mant','check','activos','clientes','datos'].indexOf(target)>=0 && b.id==='tab-mas');
        b.classList.toggle('active', !!on);
        if(on) b.setAttribute('aria-current','page'); else b.removeAttribute('aria-current');
      });
    };
    if(typeof go==='function'){
      window.go=function(id){ return goV821(id); };
    }

    function stripDecorEmoji(s){
      return String(s||'').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu,'').replace(/\s{2,}/g,' ').trim();
    }
    function polishPayAndStockControls(){
      /* Ensure 4 pay modes exist and rebound */
      var payField=Array.from(document.querySelectorAll('#ventas .field')).find(function(f){return /m[eé]todo de pago/i.test((f.querySelector('label')&&f.querySelector('label').textContent)||'');});
      if(payField){
        var seg=payField.querySelector('.seg')||payField;
        if(!payField.querySelector('[data-pay="Parcial"]')){
          seg.innerHTML='<div class="choice active" data-pay="Efectivo">Efectivo</div><div class="choice" data-pay="Transferencia">Transferencia</div><div class="choice" data-pay="Debe">Debe</div><div class="choice" data-pay="Parcial">Parcial</div>';
        }else{
          payField.querySelectorAll('[data-pay]').forEach(function(el){
            var p=el.getAttribute('data-pay');
            el.textContent=p;
          });
        }
      }
      var movField=Array.from(document.querySelectorAll('#stock .field')).find(function(f){return /movimiento/i.test((f.querySelector('label')&&f.querySelector('label').textContent)||'');});
      if(movField){
        var seg2=movField.querySelector('.seg');
        if(seg2){
          seg2.innerHTML='<div class="choice active" data-mov="Producción">Producción</div><div class="choice" data-mov="Compra hielo">Compra de hielo</div><div class="choice" data-mov="Merma">Merma</div><div class="choice" data-mov="Donación">Donación</div><div class="choice" data-mov="Ajuste inventario">Ajuste</div><div class="choice" data-mov="Compra empaques">Compra de empaques</div>';
        }
      }
      /* Product toggles without emoji */
      document.querySelectorAll('[data-prod],[data-sale-type]').forEach(function(el){
        var v=el.getAttribute('data-prod')||el.getAttribute('data-sale-type');
        if(v) el.textContent=v;
      });
      /* Strip decorative emoji from card titles and primary buttons */
      document.querySelectorAll('.card h2, button.btn').forEach(function(el){
        var t=stripDecorEmoji(el.textContent);
        if(t && t!==el.textContent) el.textContent=t;
      });
      var buyBtn=document.querySelector('#stock button.btn');
      if(buyBtn) buyBtn.textContent='Registrar movimiento';
      var saleBtn=document.querySelector('#ventas button.btn');
      if(saleBtn) saleBtn.textContent='Registrar venta';
      /* pack origin tiles copy */
      var buy=document.getElementById('v82BuyPanel');
      if(buy){
        var packSeg=buy.querySelector('[data-buy-pack]')&&buy.querySelector('[data-buy-pack]').parentElement;
        if(packSeg){
          packSeg.innerHTML='<div class="v821-pack-tile choice" data-buy-pack="provider"><b>Bolsas del proveedor</b><small>No afecta nuestros empaques.</small></div><div class="v821-pack-tile choice active" data-buy-pack="own"><b>Bolsas propias</b><small>Descuenta nuestros empaques.</small></div><div class="v821-pack-tile choice" data-buy-pack="mixed"><b>Mixtos</b><small>Indicar cantidades.</small></div>';
          packSeg.className='seg';
          packSeg.style.display='flex';
        }
        var buyTitle=buy.querySelector('div[style*="font-weight"]');
        if(buyTitle) buyTitle.textContent='Compra de hielo a proveedores';
      }
      var don=document.getElementById('v82DonPanel');
      if(don){
        var donTitle=don.querySelector('div[style*="font-weight"]');
        if(donTitle) donTitle.textContent='Donación';
      }
      rebindChoices();
      try{ if(typeof updateStockFormUI==='function') updateStockFormUI(); }catch(_){}
      try{ if(typeof calcSale==='function') calcSale(); }catch(_){}
    }

    /* Super Sanchez: disable non-Debe for regular UI when SS selected — keep available for regular clients */
    var _onSaleClientChange=window.onSaleClientChange;
    window.onSaleClientChange=function(){
      if(typeof _onSaleClientChange==='function') _onSaleClientChange();
      var client=(window.saleClient&&saleClient.value||'').trim();
      var ss=typeof isSuperSanchezClient==='function' && isSuperSanchezClient(client);
      document.querySelectorAll('#ventas [data-pay]').forEach(function(el){
        var p=el.getAttribute('data-pay');
        if(ss){
          var allow=p==='Debe'||p==='Parcial';
          el.style.opacity=allow?'1':'0.45';
          el.style.pointerEvents=allow?'auto':'none';
        }else{
          el.style.opacity='1';
          el.style.pointerEvents='auto';
        }
      });
    };

    /* Compra empaques as movement shortcut */
    var _updateStock=window.updateStockFormUI;
    window.updateStockFormUI=function(){
      if(typeof _updateStock==='function') _updateStock();
      var mov=typeof activeMovType==='function'?activeMovType():'';
      if(mov==='Compra empaques'){
        var buy=document.getElementById('v82BuyPanel'); if(buy) buy.style.display='none';
        var don=document.getElementById('v82DonPanel'); if(don) don.style.display='none';
        var adj=document.getElementById('v82AdjPanel'); if(adj) adj.style.display='none';
        goV821('stock');
        var card=document.getElementById('v82PackCard');
        if(card) card.scrollIntoView({behavior:'smooth',block:'start'});
      }
    };

    function boot(){
      injectV821Theme();
      rebuildNav();
      ensureV821Toast();
      /* wait for V82 mount then polish */
      setTimeout(function(){
        try{ if(typeof mountV82UI==='function') mountV82UI(); }catch(_){}
        polishPayAndStockControls();
        rebindChoices();
        var b=document.getElementById('v82Banner');
        if(b){ b.id='v821Banner'; b.textContent='HIELITOS AHH!! V8.2.1 · SAFE_TEST'; b.style.cssText='display:none'; }
        try{ goV821('inicio'); }catch(_){ try{ go('inicio'); }catch(__){} }
      }, 50);
      setTimeout(rebindChoices, 300);
      setTimeout(rebindChoices, 1000);
    }

    if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', boot);
    else boot();

    window.V821=V821;
  })();
