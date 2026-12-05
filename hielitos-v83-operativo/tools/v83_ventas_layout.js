/* ===== V8.3 ESTABLE — Ventas: form → SS (Fase 2) → historial contraíble =====
 * Regresión R2: se ocultaba el card completo del historial (incl. toggle).
 * Esta revisión NO elimina saleList ni sus controles; solo lo contrae.
 */
(function v83VentasLayout(){
  var PHASE2_EXCEL = false; /* Fase 1: no aplicar cambios SS a datos operativos */
  var histOpen = false;

  function histCard(){
    var saleList=document.getElementById('saleList');
    return saleList ? saleList.closest('.card') : null;
  }

  function ensureHistStructure(){
    var saleList=document.getElementById('saleList');
    if(!saleList) return null;
    var card=histCard();
    if(!card) return null;

    var host=document.getElementById('v83SaleHistHost');
    if(!host){
      host=document.createElement('div');
      host.id='v83SaleHistHost';
      card.parentNode.insertBefore(host, card);
      host.appendChild(card);
    }else if(!host.contains(card)){
      host.appendChild(card);
    }

    card.setAttribute('data-v83-hist-body','1');
    /* Restore title if wiped */
    var h2=card.querySelector('h2');
    if(h2 && !/historial/i.test(h2.textContent||'')) h2.textContent='📋 Historial ventas';

    if(!host.querySelector('#v83HistToggle')){
      var bar=document.createElement('div');
      bar.className='card';
      bar.id='v83HistBar';
      bar.innerHTML=
        '<div class="body" style="padding:12px 16px">'+
        '<button type="button" id="v83HistToggle" class="btn alt" style="width:100%">Historial de ventas ▸ (contraído)</button>'+
        '<div id="v83HistFilters" style="display:none;margin-top:10px">'+
        '<div class="row"><div class="field"><label>Mes</label><input type="month" id="v83HistMonth"></div>'+
        '<div class="field"><label>Desde</label><input type="date" id="v83HistFrom"></div>'+
        '<div class="field"><label>Hasta</label><input type="date" id="v83HistTo"></div></div>'+
        '<div class="field"><label>Buscar cliente</label><input id="v83HistClient" placeholder="Nombre…"></div>'+
        '<button type="button" class="btn alt" id="v83HistAll">Ver todo el historial</button>'+
        '<small style="display:block;margin-top:6px;color:var(--muted)">Filtro solo visual: no altera datos, reportes ni exportaciones.</small>'+
        '</div></div>';
      host.insertBefore(bar, card);

      document.getElementById('v83HistToggle').addEventListener('click', function(){
        setHistOpen(!histOpen);
      });
      var month=document.getElementById('v83HistMonth');
      if(month && !month.value){
        var now=new Date();
        month.value=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');
      }
      ['v83HistMonth','v83HistFrom','v83HistTo','v83HistClient'].forEach(function(id){
        var el=document.getElementById(id);
        if(el) el.addEventListener('input', function(){ applyHistFilter(false); });
        if(el) el.addEventListener('change', function(){ applyHistFilter(false); });
      });
      document.getElementById('v83HistAll').addEventListener('click', function(){
        var m=document.getElementById('v83HistMonth'); if(m) m.value='';
        var f=document.getElementById('v83HistFrom'); if(f) f.value='';
        var t=document.getElementById('v83HistTo'); if(t) t.value='';
        var c=document.getElementById('v83HistClient'); if(c) c.value='';
        applyHistFilter(true);
      });
    }

    /* Apply collapsed/open without hiding the toggle bar */
    setHistOpen(histOpen, true);
    return host;
  }

  function setHistOpen(v, silent){
    histOpen=!!v;
    var body=document.querySelector('#v83SaleHistHost [data-v83-hist-body]');
    var filters=document.getElementById('v83HistFilters');
    var tog=document.getElementById('v83HistToggle');
    if(body) body.style.display=histOpen?'':'none';
    if(filters) filters.style.display=histOpen?'block':'none';
    if(tog) tog.textContent=histOpen?'Historial de ventas ▾ (ocultar)':'Historial de ventas ▸ (contraído)';
    if(histOpen) applyHistFilter(false);
    if(!silent) try{ /* keep */ }catch(_){}
  }

  function applyHistFilter(all){
    var list=document.getElementById('saleList');
    if(!list) return;
    var month=(document.getElementById('v83HistMonth')||{}).value||'';
    var from=(document.getElementById('v83HistFrom')||{}).value||'';
    var to=(document.getElementById('v83HistTo')||{}).value||'';
    var client=((document.getElementById('v83HistClient')||{}).value||'').toLowerCase().trim();
    var items=list.querySelectorAll('.item');
    if(all || (!month && !from && !to && !client)){
      items.forEach(function(el){ el.style.display=''; });
      return;
    }
    items.forEach(function(el){
      var txt=el.textContent||'';
      var m=txt.match(/(\d{4}-\d{2}-\d{2})/);
      var d=m?m[1]:'';
      var show=true;
      if(month && d) show=d.slice(0,7)===month;
      if(from && d && d<from) show=false;
      if(to && d && d>to) show=false;
      if(client && txt.toLowerCase().indexOf(client)<0) show=false;
      el.style.display=show?'':'none';
    });
  }

  function ensureSsCard(){
    var host=document.getElementById('v83SaleHistHost');
    var ventas=document.getElementById('ventas');
    if(!ventas) return;

    var card=document.getElementById('v82SsCard');
    if(!card){
      var wrap=document.createElement('div');
      wrap.innerHTML='<br><div class="card" id="v82SsCard"></div>';
      card=wrap.querySelector('#v82SsCard');
    }

    /* Place: after form card, before historial host */
    if(host && card.parentElement!==host.parentElement){
      host.parentNode.insertBefore(card, host);
    }else if(host && card.nextSibling!==host){
      host.parentNode.insertBefore(card, host);
    }else if(!host){
      var hc=histCard();
      if(hc && hc.parentNode) hc.parentNode.insertBefore(card, hc);
      else ventas.appendChild(card);
    }

    var body=card.querySelector('.body')||card;
    if(!card.querySelector('h2')){
      card.innerHTML='<h2>Conciliación Súper Sánchez</h2><div class="body"></div>';
      body=card.querySelector('.body');
    }else{
      card.querySelector('h2').textContent='Conciliación Súper Sánchez';
      if(!card.querySelector('.body')){
        var b=document.createElement('div'); b.className='body';
        while(card.children.length>1) b.appendChild(card.children[1]);
        card.appendChild(b); body=b;
      }else body=card.querySelector('.body');
    }

    if(PHASE2_EXCEL){
      body.innerHTML=
        '<p style="font-size:13px;color:var(--muted)">Carga CONTROL FOLIO FACTURAS (.xlsx). Reglas r4. Idempotente.</p>'+
        '<input type="file" id="ssExcelInput" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet">'+
        '<div id="ssExcelStatus" style="margin-top:8px;font-size:12px;color:var(--muted)"></div>'+
        '<div id="ssPreview" style="margin-top:10px"></div>';
      var inp=document.getElementById('ssExcelInput');
      if(inp){
        inp.style.display='block';
        inp.onchange=function(){
          var f=this.files&&this.files[0];
          this.value='';
          if(f && typeof ssLoadExcel==='function') ssLoadExcel(f);
        };
      }
    }else{
      /* Fase 2 deshabilitada: no bloquea operación diaria; no modifica datos */
      body.innerHTML=
        '<div style="padding:10px;background:#fff8e6;border:1px solid #f0d78c;border-radius:10px;font-size:13px;line-height:1.45">'+
        '<b>Fase 2 — pendiente</b><br>'+
        'La importación automática de Excel está deshabilitada en esta versión operativa para no retrasar el uso diario ni alterar datos reales.<br>'+
        'La conciliación histórica r4 ya realizada se recupera por separado (Datos → historial / simulación SAFE_TEST).'+
        '</div>'+
        '<div id="ssPreview" style="display:none"></div>'+
        '<input type="file" id="ssExcelInput" style="display:none" disabled aria-hidden="true">';
      /* Block apply even if called */
      try{
        window.ssApplySelected=async function(){ toast('⏸️ Conciliación Excel en Fase 2 — deshabilitada'); };
        window.ssLoadExcel=async function(){ toast('⏸️ Conciliación Excel en Fase 2 — deshabilitada'); };
      }catch(_){}
    }
  }

  function afterSaleOpenHist(){
    /* Tras registrar, permitir localizar la venta de inmediato */
    try{
      setHistOpen(true);
      var m=document.getElementById('v83HistMonth');
      if(m){
        var now=new Date();
        m.value=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');
      }
      applyHistFilter(false);
      var bar=document.getElementById('v83HistBar');
      if(bar) bar.scrollIntoView({block:'nearest', behavior:'smooth'});
    }catch(_){}
  }

  function hookSaveSale(){
    try{
      if(typeof saveSale==='function' && !saveSale.__v83HistHook){
        var _s=saveSale;
        window.saveSale=function(){
          var r=_s.apply(this, arguments);
          setTimeout(afterSaleOpenHist, 200);
          return r;
        };
        window.saveSale.__v83HistHook=true;
      }
    }catch(_){}
  }

  function hookRender(){
    try{
      if(typeof render==='function' && !render.__v83HistHook){
        var _r=render;
        window.render=function(){
          var out=_r.apply(this, arguments);
          setTimeout(function(){
            ensureHistStructure();
            ensureSsCard();
            if(histOpen) applyHistFilter(false);
          }, 0);
          return out;
        };
        window.render.__v83HistHook=true;
      }
    }catch(_){}
  }

  function boot(){
    hookRender();
    hookSaveSale();
    try{
      if(typeof mountV82UI==='function' && !mountV82UI.__v83LayoutHook){
        var _m=mountV82UI;
        window.mountV82UI=function(){
          var r=_m.apply(this, arguments);
          setTimeout(function(){ ensureHistStructure(); ensureSsCard(); hookSaveSale(); }, 0);
          return r;
        };
        window.mountV82UI.__v83LayoutHook=true;
      }
    }catch(_){}
    setTimeout(function(){ ensureHistStructure(); ensureSsCard(); hookSaveSale(); }, 50);
    setTimeout(function(){ ensureHistStructure(); ensureSsCard(); }, 500);
    setTimeout(function(){ ensureHistStructure(); ensureSsCard(); }, 1500);
  }

  window.__v83SetHistOpen=setHistOpen;
  window.__v83ApplySaleHistFilter=applyHistFilter;
  window.V83_PHASE2_EXCEL=PHASE2_EXCEL;

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
