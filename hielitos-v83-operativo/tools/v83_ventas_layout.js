/* ===== V8.3 Ventas layout: form → Conciliación SS → historial contraído ===== */
(function v83VentasLayout(){
  function ensureSsCardPlacement(){
    var ventas=document.getElementById('ventas');
    if(!ventas) return;
    var card=document.getElementById('v82SsCard');
    var saleList=document.getElementById('saleList');
    if(!saleList) return;

    /* Create card if missing */
    if(!card){
      var wrap=document.createElement('div');
      wrap.innerHTML='<br><div class="card" id="v82SsCard"><h2>Conciliación Súper Sánchez</h2><div class="body">'+
        '<p style="font-size:13px;color:var(--muted)">Carga CONTROL FOLIO FACTURAS (.xlsx) desde el celular o la computadora. ENVIADA con fecha de pago válida sí cuenta como cobro. Idempotente.</p>'+
        '<input type="file" id="ssExcelInput" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" style="display:none" onchange="ssLoadExcel(this.files[0]);this.value=\'\'">'+
        '<button class="btn" type="button" id="ssLoadBtn">Cargar Excel</button>'+
        '<div id="ssExcelStatus" style="margin-top:8px;font-size:12px;color:var(--muted)"></div>'+
        '<div id="ssPreview" style="margin-top:10px"></div></div></div>';
      card=wrap.querySelector('#v82SsCard');
    }

    /* Place SS card immediately before historial */
    var histHost=document.getElementById('v83SaleHistHost');
    if(histHost){
      if(card.parentElement!==histHost.parentElement || card.nextSibling!==histHost){
        histHost.parentNode.insertBefore(card, histHost);
        if(card.previousSibling && card.previousSibling.nodeType===3) {/* ok */}
        else {
          var br=document.createElement('br');
          histHost.parentNode.insertBefore(br, card);
        }
      }
    }else if(saleList.parentElement){
      var parent=saleList.closest('.card')||saleList.parentElement;
      if(parent && parent.parentNode){
        parent.parentNode.insertBefore(card, parent);
      }
    }

    var h=card.querySelector('h2'); if(h) h.textContent='Conciliación Súper Sánchez';
    var btn=document.getElementById('ssLoadBtn')||card.querySelector('button.btn');
    if(btn){
      btn.textContent='Cargar Excel';
      btn.onclick=async function(){
        var st=document.getElementById('ssExcelStatus');
        try{
          if(st) st.textContent='Preparando lector Excel…';
          if(typeof ensureExcelJS==='function') await ensureExcelJS();
          if(typeof ExcelJS==='undefined'){
            if(st) st.textContent='No se pudo cargar el lector Excel. Reabre la app o recarga.';
            if(typeof toast==='function') toast('⚠️ Lector Excel no disponible');
            return;
          }
          if(st) st.textContent='Listo. Selecciona tu archivo .xlsx';
          document.getElementById('ssExcelInput').click();
        }catch(e){
          if(st) st.textContent='Error al preparar Excel: '+(e&&e.message||e);
          if(typeof toast==='function') toast('⚠️ ExcelJS no disponible en este entorno');
        }
      };
    }
  }

  function collapseSaleHistory(){
    var saleList=document.getElementById('saleList');
    if(!saleList) return;
    if(document.getElementById('v83SaleHistHost')) return;

    var card=saleList.closest('.card');
    if(!card){
      /* wrap list */
      var host=document.createElement('div');
      host.id='v83SaleHistHost';
      saleList.parentNode.insertBefore(host, saleList);
      host.appendChild(saleList);
      card=host;
    }else{
      card.id=card.id||'v83SaleHistHost';
      if(!card.id) card.id='v83SaleHistHost';
      card.setAttribute('data-v83-hist','1');
    }

    var host=document.getElementById('v83SaleHistHost');
    if(!host){
      host=document.createElement('div');
      host.id='v83SaleHistHost';
      card.parentNode.insertBefore(host, card);
      host.appendChild(card);
    }else if(host!==card && !host.contains(card)){
      /* already */
    }

    var outer=document.getElementById('v83SaleHistHost');
    if(outer && !outer.querySelector('#v83HistToggle')){
      var bar=document.createElement('div');
      bar.className='card';
      bar.innerHTML='<div class="body" style="padding:12px 16px">'+
        '<button type="button" id="v83HistToggle" class="btn alt" style="width:100%">Historial de ventas ▸ (contraído)</button>'+
        '<div id="v83HistFilters" style="display:none;margin-top:10px">'+
        '<div class="row"><div class="field"><label>Mes</label><input type="month" id="v83HistMonth"></div>'+
        '<div class="field"><label>Desde</label><input type="date" id="v83HistFrom"></div>'+
        '<div class="field"><label>Hasta</label><input type="date" id="v83HistTo"></div></div>'+
        '<button type="button" class="btn alt" id="v83HistAll">Ver todo el historial</button>'+
        '<small style="display:block;margin-top:6px;color:var(--muted)">Filtro visual: no altera datos, cálculos ni exportaciones.</small>'+
        '</div></div>';
      outer.insertBefore(bar, outer.firstChild);

      var listCard=saleList.closest('.card')||saleList.parentElement;
      if(listCard) listCard.style.display='none';
      listCard && listCard.setAttribute('data-v83-hist-body','1');

      var open=false;
      function setOpen(v){
        open=!!v;
        var body=outer.querySelector('[data-v83-hist-body]')||saleList.closest('.card');
        var filters=document.getElementById('v83HistFilters');
        var tog=document.getElementById('v83HistToggle');
        if(body) body.style.display=open?'':'none';
        if(filters) filters.style.display=open?'block':'none';
        if(tog) tog.textContent=open?'Historial de ventas ▾ (ocultar)':'Historial de ventas ▸ (contraído)';
        if(open) applyHistFilter();
      }
      document.getElementById('v83HistToggle').onclick=function(){ setOpen(!open); };
      var month=document.getElementById('v83HistMonth');
      if(month){
        var now=new Date();
        month.value=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');
        month.onchange=applyHistFilter;
      }
      var from=document.getElementById('v83HistFrom');
      var to=document.getElementById('v83HistTo');
      if(from) from.onchange=applyHistFilter;
      if(to) to.onchange=applyHistFilter;
      document.getElementById('v83HistAll').onclick=function(){
        if(month) month.value='';
        if(from) from.value='';
        if(to) to.value='';
        applyHistFilter(true);
      };
      window.__v83SaleHistOpen=function(){ return open; };
      window.__v83ApplySaleHistFilter=applyHistFilter;
    }
  }

  function applyHistFilter(all){
    var list=document.getElementById('saleList');
    if(!list) return;
    var month=(document.getElementById('v83HistMonth')||{}).value||'';
    var from=(document.getElementById('v83HistFrom')||{}).value||'';
    var to=(document.getElementById('v83HistTo')||{}).value||'';
    var items=list.querySelectorAll('.item');
    if(all || (!month && !from && !to)){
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
      if(!d && (month||from||to)) show=true; /* keep undated visible */
      el.style.display=show?'':'none';
    });
  }

  function boot(){
    try{
      if(typeof mountV82UI==='function'){
        var _m=mountV82UI;
        window.mountV82UI=function(){
          var r=_m.apply(this, arguments);
          setTimeout(function(){ collapseSaleHistory(); ensureSsCardPlacement(); }, 0);
          return r;
        };
      }
    }catch(_){}
    setTimeout(function(){ collapseSaleHistory(); ensureSsCardPlacement(); }, 100);
    setTimeout(function(){ collapseSaleHistory(); ensureSsCardPlacement(); }, 800);
    setTimeout(function(){ collapseSaleHistory(); ensureSsCardPlacement(); }, 2000);
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
