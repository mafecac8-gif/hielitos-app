/* ===== V8.3 R2 PROD hotfix puntual (sin rediseño) =====
 * - Selector de clientes usable en Safari iPhone
 * - Etiquetas de versión consistentes (sin V8.2/candidato/R1)
 * - Encabezado sin overflow
 */
(function v83ProdHotfix(){
  var PROD_VER='v8.3-operativo-r2-prod';

  try{ APP_VERSION=PROD_VER; }catch(_){}
  try{ if(window.V82) V82.version=PROD_VER; }catch(_){}
  try{ if(window.V83) V83.version=PROD_VER; }catch(_){}
  try{ if(window.V83_SECURITY){ V83_SECURITY.version=PROD_VER; V83_SECURITY.production=true; V83_SECURITY.isolated=false; V83_SECURITY.cloudDisabled=false; } }catch(_){}

  function fixLabels(){
    try{
      document.title='Hielitos AHH!!';
      var t=document.querySelector('title'); if(t) t.textContent='Hielitos AHH!!';
    }catch(_){}
    ['v82Banner','v83PilotBanner','v821Banner'].forEach(function(id){
      var el=document.getElementById(id); if(el) el.remove();
    });
    document.querySelectorAll('[id*="Banner"], .v82-banner, .safe-banner').forEach(function(el){
      var tx=(el.textContent||'');
      if(/candidato|aislad|SAFE_TEST|V8\.2|R1|piloto/i.test(tx)) el.remove();
    });
    /* Header: evitar desborde en iPhone — logo + pastilla corta + sync compacto */
    var narrow = (window.innerWidth||400) < 520;
    var brand=document.querySelector('.brand');
    if(brand){
      brand.style.minWidth='0';
      brand.style.flex='1 1 auto';
      brand.style.overflow='hidden';
      var h1=brand.querySelector('h1');
      if(h1){
        if(narrow){ h1.style.display='none'; }
        else {
          h1.style.display='';
          h1.style.whiteSpace='nowrap';
          h1.style.overflow='hidden';
          h1.style.textOverflow='ellipsis';
          h1.style.maxWidth='42vw';
        }
      }
      var img=brand.querySelector('img');
      if(img && narrow){
        img.style.width='92px';
        img.style.maxHeight='48px';
      }
    }
    var pill=document.getElementById('appVer')||document.querySelector('.brand small, #appVersion, .pill');
    if(pill){
      pill.id=pill.id||'appVer';
      pill.textContent=narrow ? 'R2 PROD' : PROD_VER;
      pill.title=PROD_VER;
      pill.style.flex='0 0 auto';
      pill.style.maxWidth=narrow ? '78px' : '160px';
      pill.style.overflow='hidden';
      pill.style.textOverflow='ellipsis';
      pill.style.whiteSpace='nowrap';
      pill.style.fontSize=narrow ? '11px' : '12px';
      pill.style.padding=narrow ? '6px 8px' : '';
    }
    var top=document.querySelector('header.top, .top');
    if(top){
      top.style.overflowX='hidden';
    }
    var toprow=document.querySelector('.toprow');
    if(toprow){
      toprow.style.display='flex';
      toprow.style.flexWrap='nowrap';
      toprow.style.alignItems='center';
      toprow.style.gap=narrow ? '8px' : '12px';
      toprow.style.minWidth='0';
      toprow.style.maxWidth='100%';
      toprow.style.width='100%';
    }
    /* Compactar chip de sync si existe a la derecha del header */
    document.querySelectorAll('.toprow > *:last-child, #onlineStatus, .syncchip, .statuspill').forEach(function(el){
      if(!el || el===brand || el===pill) return;
      el.style.flex='0 1 auto';
      el.style.minWidth='0';
      el.style.maxWidth=narrow ? '42vw' : '46vw';
      el.style.overflow='hidden';
      el.style.textOverflow='ellipsis';
      el.style.whiteSpace='nowrap';
      el.style.fontSize=narrow ? '11px' : '';
    });
  }

  function norm(s){
    return String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').trim();
  }
  function isSS(c){
    return /super\s*sanchez|^ss(\s|-|#|\d|$)|^super\s/.test(norm(c));
  }

  function uniqueClients(){
    var seen=new Set(), out=[];
    (db.sales||[]).forEach(function(s){
      var n=String(s.client||'').trim();
      var k=norm(n);
      if(!n||seen.has(k)) return;
      seen.add(k); out.push(n);
    });
    out.sort(function(a,b){ return a.localeCompare(b,'es'); });
    return out;
  }

  function applyClientCommercial(name){
    var inp=document.getElementById('saleClient');
    if(inp) inp.value=name;
    if(isSS(name)){
      try{
        document.querySelectorAll('[data-sale-type]').forEach(function(el){
          el.classList.toggle('active', el.getAttribute('data-sale-type')==='Cilindro');
        });
        document.querySelectorAll('[data-pay]').forEach(function(el){
          el.classList.toggle('active', el.getAttribute('data-pay')==='Debe');
        });
        var price=document.getElementById('salePrice');
        if(price) price.value=String((typeof v82Cfg==='function'?v82Cfg().ssUnitPrice:19)||19);
        var paid=document.getElementById('salePaid');
        if(paid) paid.value='0';
        if(typeof calcSale==='function') calcSale();
      }catch(_){}
    }
  }

  function ensureClientPicker(){
    var inp=document.getElementById('saleClient');
    if(!inp) return;
    /* Keep datalist for desktop; add iOS-friendly list for Safari */
    if(!document.getElementById('clientDatalist') && typeof refreshClientDatalist==='function'){
      try{ refreshClientDatalist(); }catch(_){}
    }
    if(document.getElementById('v83ClientPicker')) return;

    var wrap=inp.closest('.field')||inp.parentElement;
    if(!wrap) return;
    wrap.style.position=wrap.style.position||'relative';

    var box=document.createElement('div');
    box.id='v83ClientPicker';
    box.setAttribute('role','listbox');
    box.style.cssText='display:none;position:absolute;left:0;right:0;top:100%;z-index:40;max-height:220px;overflow:auto;background:#fff;border:1px solid #cfd8e3;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.12);';
    wrap.appendChild(box);

    function renderOpts(q){
      var all=uniqueClients();
      var nq=norm(q);
      var list=nq?all.filter(function(n){ return norm(n).indexOf(nq)>=0; }):all;
      list=list.slice(0,40);
      if(!list.length){
        box.innerHTML='<div style="padding:10px 12px;color:#68788c;font-size:13px">Sin coincidencias — se registrará como cliente nuevo</div>';
        box.style.display='block';
        return;
      }
      box.innerHTML=list.map(function(n){
        return '<button type="button" class="v83-client-opt" data-name="'+String(n).replace(/"/g,'&quot;')+'" style="display:block;width:100%;text-align:left;padding:10px 12px;border:0;border-bottom:1px solid #eef3f8;background:#fff;font-size:14px">'+(isSS(n)?'🏦 ':'')+n+'</button>';
      }).join('');
      box.style.display='block';
      box.querySelectorAll('.v83-client-opt').forEach(function(btn){
        btn.onclick=function(e){
          e.preventDefault();
          applyClientCommercial(btn.getAttribute('data-name')||btn.textContent.replace(/^🏦\s*/,''));
          box.style.display='none';
        };
      });
    }

    inp.addEventListener('focus', function(){ renderOpts(inp.value); try{ if(typeof refreshClientDatalist==='function') refreshClientDatalist(); }catch(_){}});
    inp.addEventListener('input', function(){ renderOpts(inp.value); });
    inp.addEventListener('click', function(){ renderOpts(inp.value); });
    document.addEventListener('click', function(e){
      if(e.target===inp || box.contains(e.target)) return;
      box.style.display='none';
    });
  }

  function ensureLocalBackupOnce(){
    try{
      if(typeof createVersionedBackup!=='function') return;
      var k='v83_r2_local_backup_done';
      if(localStorage.getItem(k)==='1') return;
      if(!window.db || !Array.isArray(db.sales) || !db.sales.length) return;
      var id=createVersionedBackup(db,'auto-r2-device',{silent:true});
      if(id){
        localStorage.setItem(k,'1');
        try{ if(typeof renderBackupsList==='function') renderBackupsList(); }catch(_){}
        try{ if(typeof updatePersistChips==='function') updatePersistChips(); }catch(_){}
      }
    }catch(_){}
  }

  function boot(){
    fixLabels();
    ensureClientPicker();
    setTimeout(fixLabels, 300);
    setTimeout(fixLabels, 1200);
    setTimeout(ensureClientPicker, 400);
    setTimeout(function(){ try{ if(typeof refreshClientDatalist==='function') refreshClientDatalist(); }catch(_){} }, 600);
    setTimeout(ensureLocalBackupOnce, 2500);
    try{
      if(typeof mountV82UI==='function' && !mountV82UI.__v83Hotfix){
        var _m=mountV82UI;
        window.mountV82UI=function(){
          var r=_m.apply(this, arguments);
          setTimeout(function(){ fixLabels(); ensureClientPicker(); }, 0);
          return r;
        };
        window.mountV82UI.__v83Hotfix=true;
      }
    }catch(_){}
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
