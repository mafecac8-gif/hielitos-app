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
    /* Header: logo + R2 PROD + estado en línea (sin subtítulo que se parte en iPhone) */
    var narrow = true;
    try{ narrow = !!(window.matchMedia && window.matchMedia('(max-width: 720px)').matches) || (window.innerWidth||400) < 720; }catch(_){ narrow = (window.innerWidth||400) < 720; }
    var brand=document.querySelector('.brand');
    if(brand){
      brand.style.minWidth='0';
      brand.style.flex='0 1 auto';
      brand.style.overflow='hidden';
      brand.style.maxWidth=narrow ? '46%' : '60%';
      /* Ocultar "Sistema Operativo Móvil" — provoca el desborde Si/O/M en Safari */
      brand.querySelectorAll('div').forEach(function(d){
        var tx=(d.textContent||'').trim();
        if(/sistema\s*operativo|candidato|aislad/i.test(tx)){
          d.style.display='none';
        }
      });
      var h1=brand.querySelector('h1');
      if(h1) h1.style.display='none';
      var img=brand.querySelector('img');
      if(img){
        img.style.width=narrow ? '96px' : '118px';
        img.style.maxHeight=narrow ? '50px' : '60px';
        img.style.flex='0 0 auto';
      }
    }
    var ver=document.getElementById('appVer');
    if(ver){
      ver.textContent='R2 PROD';
      ver.title=PROD_VER;
      ver.style.flex='0 0 auto';
      ver.style.whiteSpace='nowrap';
      ver.style.maxWidth='72px';
      ver.style.overflow='hidden';
    }
    var top=document.querySelector('header.top, .top');
    if(top){ top.style.overflowX='hidden'; }
    var toprow=document.querySelector('.toprow');
    if(toprow){
      toprow.style.display='flex';
      toprow.style.flexWrap='nowrap';
      toprow.style.alignItems='center';
      toprow.style.gap='8px';
      toprow.style.minWidth='0';
      toprow.style.maxWidth='100%';
      toprow.style.width='100%';
    }
    /* Pastilla En línea / fecha */
    var statusPill=document.querySelector('.toprow > .pill');
    if(statusPill){
      statusPill.style.flex='1 1 auto';
      statusPill.style.minWidth='0';
      statusPill.style.maxWidth=narrow ? '44%' : '40%';
      statusPill.style.overflow='hidden';
      statusPill.style.fontSize=narrow ? '11px' : '12px';
      statusPill.style.lineHeight='1.2';
      statusPill.style.whiteSpace='nowrap';
      statusPill.style.textOverflow='ellipsis';
    }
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

  function moneyLocal(n){
    try{ return (typeof money==='function')?money(n):('$'+Number(n||0).toLocaleString('es-MX',{minimumFractionDigits:2})); }catch(_){ return String(n); }
  }

  /* Corte bancario autorizado 2026-12-04 — independiente del mes del EERR.
     Folios 890/891 NO pagados: sin proyección post-corte. */
  var BANK_CUT_R2={
    asOf:'2026-12-04',
    pots:{sanchez_facturas:50808.05, conservadores:9471, noviembre:570.41, diciembre:1100, total:61949.46},
    postCutPending:null,
    note:'Corte bancario confirmado'
  };
  var CASH_PHYS_R2={asOf:'2026-10-31', amount:35638, note:'Efectivo físico de referencia; no es efectivo actual'};

  function ensureBankCutInDb(){
    try{
      if(!window.db) return null;
      db.settings=db.settings||{};
      var missing=!db.settings.bankCut || !db.settings.bankCut.pots;
      var hadProj=!!(db.settings.bankCut && db.settings.bankCut.postCutPending);
      db.settings.bankCut=BANK_CUT_R2;
      db.settings.cashPhysicalCut=CASH_PHYS_R2;
      db.settings.klarDisplayMode='bank_cut_dated';
      if(missing || hadProj){
        try{ if(typeof persistLocal==='function') persistLocal(); else if(typeof save==='function') save(); }catch(_){}
        try{ if(typeof queueCloudSync==='function') queueCloudSync(); }catch(_){}
      }
      return db.settings.bankCut;
    }catch(_){ return BANK_CUT_R2; }
  }

  /** Klar: 4 apartados + total + fecha de corte (sin proyección $627) */
  function applyKlarBankCutDisplay(){
    try{
      var cut=ensureBankCutInDb()||BANK_CUT_R2;
      var pots=cut.pots||{};
      var host=document.getElementById('v83KlarPots') || document.getElementById('rKlarSaldo');
      host=host && (document.getElementById('v83KlarPots') || (host.closest('[style*="border-left"]') || host.parentElement));
      var block=document.getElementById('v83KlarPots');
      if(!block){
        var section=document.getElementById('rKlarSaldo');
        section=section && section.closest('[style*="border-left"]');
        if(section){
          var grid=section.querySelector('[style*="grid"]') || section;
          block=document.createElement('div');
          block.id='v83KlarPots';
          block.style.cssText='display:grid;grid-template-columns:1fr 1fr;gap:8px;width:100%';
          /* hide legacy 3 KPIs */
          Array.prototype.slice.call(grid.querySelectorAll('.kpi')).forEach(function(k){ k.style.display='none'; });
          grid.appendChild(block);
        }
      }
      if(block){
        block.innerHTML=
          '<div class="kpi" style="border-top-color:var(--azul)"><span>Sánchez Facturas</span><b id="rKlarPotSanchez">'+moneyLocal(pots.sanchez_facturas)+'</b></div>'+
          '<div class="kpi" style="border-top-color:var(--azul)"><span>Conservadores</span><b id="rKlarPotCons">'+moneyLocal(pots.conservadores)+'</b></div>'+
          '<div class="kpi" style="border-top-color:var(--azul)"><span>Noviembre</span><b id="rKlarPotNov">'+moneyLocal(pots.noviembre)+'</b></div>'+
          '<div class="kpi" style="border-top-color:var(--azul)"><span>Diciembre</span><b id="rKlarPotDic">'+moneyLocal(pots.diciembre)+'</b></div>'+
          '<div class="kpi" style="border-top-color:var(--azul);grid-column:1/-1"><span>Total Klar (corte '+escHtmlSafe(cut.asOf||'')+')</span><b id="rKlarPotTotal">'+moneyLocal(pots.total)+'</b></div>';
      }
      var box=document.getElementById('v83BankCutNote');
      if(!box && block){
        box=document.createElement('div');
        box.id='v83BankCutNote';
        box.style.cssText='grid-column:1/-1;margin:4px 0 0;padding:8px 10px;background:#f0f7ff;border:1px solid #cfe0f5;border-radius:10px;font-size:11px;line-height:1.4;color:#17324d';
        (block.parentElement||block).appendChild(box);
      }
      if(box){
        box.innerHTML='Último corte bancario confirmado: <b>'+escHtmlSafe(cut.asOf||'')+'</b>. Independiente del mes del estado de resultados.'+
          '<br><span style="color:#68788c">Efectivo físico ref. '+escHtmlSafe(CASH_PHYS_R2.asOf)+': '+moneyLocal(CASH_PHYS_R2.amount)+' (no es saldo actual).</span>';
      }
      /* keep legacy ids populated for any other code */
      var elS=document.getElementById('rKlarSaldo'); if(elS) elS.textContent=moneyLocal(pots.sanchez_facturas||0);
      var elA=document.getElementById('rKlarActivosSaldo'); if(elA) elA.textContent=moneyLocal(pots.conservadores||0);
      var elI=document.getElementById('rKlarIngresos'); if(elI) elI.textContent=moneyLocal(0);
    }catch(_){}
  }

  function wrapMergeKeepBankCut(){
    if(typeof mergeKeepHistory!=='function' || mergeKeepHistory.__v83Bank) return;
    var _mk=mergeKeepHistory;
    window.mergeKeepHistory=function(a,b){
      var out=_mk.apply(this, arguments);
      try{
        out.settings=out.settings||{};
        var sa=(a&&a.settings)||{}, sb=(b&&b.settings)||{};
        out.settings.bankCut=sa.bankCut||sb.bankCut||BANK_CUT_R2;
        out.settings.cashPhysicalCut=sa.cashPhysicalCut||sb.cashPhysicalCut||CASH_PHYS_R2;
        out.settings.klarDisplayMode='bank_cut_dated';
        if(sa.klarInitial!=null) out.settings.klarInitial=sa.klarInitial;
        else if(sb.klarInitial!=null) out.settings.klarInitial=sb.klarInitial;
        if(sa.physicalInventoryCut||sb.physicalInventoryCut)
          out.settings.physicalInventoryCut=sa.physicalInventoryCut||sb.physicalInventoryCut;
        /* Nunca perder catálogo de exclusiones SS */
        if(sa.ssDupPaymentFix||sb.ssDupPaymentFix){
          out.settings.ssDupPaymentFix=Object.assign({}, sb.ssDupPaymentFix||{}, sa.ssDupPaymentFix||{});
          var sigA=(sa.ssDupPaymentFix&&sa.ssDupPaymentFix.signatures)||[];
          var sigB=(sb.ssDupPaymentFix&&sb.ssDupPaymentFix.signatures)||[];
          if(sigA.length||sigB.length) out.settings.ssDupPaymentFix.signatures=sigA.length>=sigB.length?sigA:sigB;
        }
      }catch(_){}
      return out;
    };
    window.mergeKeepHistory.__v83Bank=true;
  }
  function escHtmlSafe(s){ return String(s||'').replace(/[&<>"']/g,function(c){return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]);}); }

  function findExpenseForMant(m){
    if(!m||!window.db) return null;
    var list=db.expenses||[];
    for(var i=0;i<list.length;i++){
      var e=list[i];
      if(e.linkedMantTs===m.ts || e.opId==='exp-mant-'+m.ts) return e;
      if(m.linkedExpenseOpId && (e.opId===m.linkedExpenseOpId || e.id===m.linkedExpenseOpId)) return e;
      if(e.date===m.date && Math.abs((+e.amount||0)-(+m.cost||0))<0.01 && /mantenimiento|torrey|preventivo/i.test(String(e.provider||'')+String(e.comment||''))) return e;
    }
    return null;
  }

  function upsertExpenseForMant(m, opts){
    opts=opts||{};
    if(!m || !(+m.cost>0)) return null;
    var existing=findExpenseForMant(m);
    if(existing){
      existing.amount=+m.cost;
      existing.date=m.date||existing.date;
      existing.linkedMantTs=m.ts;
      m.linkedExpenseOpId=existing.opId||existing.id;
      m.linkedExpenseTs=existing.ts;
      return existing;
    }
    var method=opts.method||'Pendiente confirmar';
    var account=opts.account||null;
    var payStatus=opts.paymentStatus||'pendiente_confirmacion';
    var exp={
      ts:Date.now(),
      opId:'exp-mant-'+m.ts,
      date:m.date|| (typeof today==='function'?today():''),
      provider:'Mantenimiento '+(m.tipo||'')+' '+(m.detalle||m.equipo||'')+' '+(m.tech||''),
      amount:+m.cost,
      invoice:'No',
      method:method,
      paymentStatus:payStatus,
      account:account,
      category:'Mantenimiento '+(m.tipo||'equipo'),
      comment:'Vinculado a mantenimiento ts '+m.ts+(opts.note?(' · '+opts.note):''),
      linkedMantTs:m.ts,
      fromMantLink:true,
      doesNotAffectCashUntilPaid: payStatus!=='pagado'
    };
    db.expenses=db.expenses||[];
    db.expenses.push(exp);
    m.linkedExpenseOpId=exp.opId;
    m.linkedExpenseTs=exp.ts;
    db.linkedOps=db.linkedOps||[];
    db.linkedOps.push({id:'link-mant-'+m.ts, kind:'maintenance_expense', mantTs:m.ts, expenseId:exp.opId, ts:Date.now()});
    return exp;
  }

  function wrapMantExpenseLink(){
    if(typeof saveMant!=='function' || saveMant.__v83Linked) return;
    var _sm=saveMant;
    window.saveMant=function(){
      var beforeLen=(db.maintenance||[]).length;
      var r=_sm.apply(this, arguments);
      try{
        var m=(db.maintenance||[])[(db.maintenance||[]).length-1];
        if(m && (db.maintenance||[]).length>beforeLen && +m.cost>0){
          var method='Pendiente confirmar', account=null, paymentStatus='pendiente_confirmacion';
          try{
            var ask=window.prompt('Mantenimiento con costo $'+m.cost+'. Método de pago (Efectivo / Transferencia / Apartado Klar / Pendiente confirmar):','Pendiente confirmar');
            if(ask!=null && String(ask).trim()) method=String(ask).trim();
            if(!/^pendiente/i.test(method)){
              var acc=window.prompt('Cuenta de origen (Efectivo / Klar Sánchez / Klar Conservadores) o vacío si pendiente:','');
              if(acc!=null && String(acc).trim()) account=String(acc).trim();
              paymentStatus='pagado';
            }
          }catch(_){}
          upsertExpenseForMant(m,{method:method, account:account, paymentStatus:paymentStatus});
          if(typeof save==='function') save();
          if(typeof render==='function') render();
          try{ toast('🔗 Gasto vinculado al mantenimiento'); }catch(_){}
        }
      }catch(_){}
      return r;
    };
    window.saveMant.__v83Linked=true;

    /* Edit cost sync */
    if(typeof editMant==='function' && !editMant.__v83Linked){
      /* best-effort: after edits, sync linked expense if present via periodic hook in render */
    }
  }

  function syncMantExpenseCosts(){
    try{
      (db.maintenance||[]).forEach(function(m){
        if(!(+m.cost>0)) return;
        var e=findExpenseForMant(m);
        if(e && Math.abs((+e.amount||0)-(+m.cost||0))>0.01){
          e.amount=+m.cost;
          e.linkedMantTs=m.ts;
        }
      });
    }catch(_){}
  }

  function isPubClient(c){
    return /p[uú]blico|mostrador|general|walk.?in/i.test(String(c||''));
  }
  function isSsClientHF(c){
    try{ return typeof isSuperSanchezClient==='function' ? isSuperSanchezClient(c) : /super\s*sanchez|^ss(\s|-|#|\d|$)/i.test(String(c||'')); }
    catch(_){ return /super\s*sanchez|^ss/i.test(String(c||'')); }
  }
  function isDonSaleHF(s){
    try{ return typeof isDonationSale==='function' ? isDonationSale(s) : !!(s&&(s.status==='Donación'||s.pay==='Donación')); }
    catch(_){ return false; }
  }

  function isDupExcludedPay(p){ return !!(p && p.__ssDupExcluded); }

  /** Ventas por fecha de venta + cobros por fecha de pago (ignora duplicados SS marcados). */
  function computeVentasCobros(periodSales, allSales){
    var vSs=0,vReg=0,vPub=0,vTot=0;
    (periodSales||[]).forEach(function(s){
      if(isDonSaleHF(s)) return;
      var tot=+s.total||0;
      vTot+=tot;
      if(isSsClientHF(s.client)) vSs+=tot;
      else if(isPubClient(s.client)) vPub+=tot;
      else vReg+=tot;
    });
    var cEf=0,cTrReg=0,cTrSs=0,cDup=0;
    (allSales||[]).forEach(function(s){
      if(isDonSaleHF(s)) return;
      var pays=Array.isArray(s.payments)&&s.payments.length?s.payments:null;
      if(pays){
        pays.forEach(function(p){
          if(typeof inPeriod==='function' ? !inPeriod(p.date) : true) return;
          var a=+p.amount||0;
          if(isDupExcludedPay(p)){ cDup+=a; return; }
          var meth=String(p.method||'');
          if(/efectivo/i.test(meth)) cEf+=a;
          else if(isSsClientHF(s.client)) cTrSs+=a;
          else cTrReg+=a;
        });
      } else if((+s.paid||0)>0){
        var pd=s.lastPayDate||s.date;
        if(typeof inPeriod==='function' && !inPeriod(pd)) return;
        var a2=+s.paid||0;
        if(/efectivo/i.test(String(s.pay||''))) cEf+=a2;
        else if(isSsClientHF(s.client)) cTrSs+=a2;
        else if(/transf/i.test(String(s.pay||''))) cTrReg+=a2;
      }
    });
    return {
      ventasSs:vSs, ventasReg:vReg, ventasPub:vPub, ventasBrutas:vTot,
      cobrosEfectivo:cEf, cobrosTrReg:cTrReg, cobrosTrSs:cTrSs,
      cobrosTotal:cEf+cTrReg+cTrSs, cobrosDupExcluded:cDup
    };
  }

  function ensureEerrPanels(){
    var ingresosTitle=null;
    document.querySelectorAll('div').forEach(function(d){
      if((d.textContent||'').trim()==='💵 Ingresos' && d.children.length===0) ingresosTitle=d;
    });
    var host=document.getElementById('rVentas');
    host=host && host.closest('[style*="border-left"]');
    if(!host) return;
    if(ingresosTitle) ingresosTitle.textContent='Ventas y cobros del periodo';
    var legacy=host.querySelector('.kpi-grid-3');
    if(legacy) legacy.style.display='none';
    var panel=document.getElementById('v83EerrSplit');
    if(!panel){
      panel=document.createElement('div');
      panel.id='v83EerrSplit';
      host.appendChild(panel);
    }
    return panel;
  }

  function applyEerrVentasCobrosDisplay(m){
    try{
      var panel=ensureEerrPanels();
      if(!panel || !m) return;
      panel.innerHTML=
        '<div style="font-size:10px;font-weight:900;color:var(--ok);text-transform:uppercase;margin:0 0 6px">Ventas del mes (fecha de venta)</div>'+
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">'+
        '<div class="kpi" style="border-top-color:var(--ok)"><span>Súper Sánchez</span><b id="rVentaSs">'+moneyLocal(m.ventasSs)+'</b></div>'+
        '<div class="kpi" style="border-top-color:var(--ok)"><span>Clientes regulares</span><b id="rVentaReg">'+moneyLocal(m.ventasReg)+'</b></div>'+
        '<div class="kpi" style="border-top-color:var(--ok)"><span>Público general</span><b id="rVentaPub">'+moneyLocal(m.ventasPub)+'</b></div>'+
        '<div class="kpi" style="border-top-color:var(--ok)"><span>Total ventas</span><b id="rVentaTot">'+moneyLocal(m.ventasBrutas)+'</b></div>'+
        '</div>'+
        '<div style="font-size:10px;font-weight:900;color:var(--azul);text-transform:uppercase;margin:0 0 6px">Cobros recibidos (fecha de pago)</div>'+
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">'+
        '<div class="kpi" style="border-top-color:var(--azul)"><span>Efectivo</span><b id="rCobroEf">'+moneyLocal(m.cobrosEfectivo)+'</b></div>'+
        '<div class="kpi" style="border-top-color:var(--azul)"><span>Transf. regulares</span><b id="rCobroTrReg">'+moneyLocal(m.cobrosTrReg)+'</b></div>'+
        '<div class="kpi" style="border-top-color:var(--azul)"><span>Transf. Súper Sánchez</span><b id="rCobroTrSs">'+moneyLocal(m.cobrosTrSs)+'</b></div>'+
        '<div class="kpi" style="border-top-color:var(--azul)"><span>Total cobrado</span><b id="rCobroTot">'+moneyLocal(m.cobrosTotal)+'</b></div>'+
        '</div>'+
        (m.cobrosDupExcluded?('<div style="margin-top:6px;font-size:11px;color:#68788c">Duplicados SS excluidos del periodo: '+moneyLocal(m.cobrosDupExcluded)+' (auditable, no borrados).</div>'):'')+
        '<div style="margin-top:8px;font-size:11px;color:#68788c">Resultado del periodo = ventas − gastos (preliminar; aún sin costo de inventario ni amortizaciones completas).</div>';
      /* legacy ids */
      var rV=document.getElementById('rVentas'); if(rV) rV.textContent=moneyLocal(m.ventasBrutas);
      var rE=document.getElementById('rVEfectivo'); if(rE) rE.textContent=moneyLocal(m.cobrosEfectivo);
      var rT=document.getElementById('rVTransferencia'); if(rT) rT.textContent=moneyLocal(m.cobrosTrReg);
      var rU=document.getElementById('rUtil'); if(rU && m.utilidadNeta!=null) rU.textContent=moneyLocal(m.utilidadNeta);
      try{
        var utilLab=rU && rU.parentElement && rU.parentElement.querySelector('span');
        if(utilLab) utilLab.textContent='Resultado preliminar';
      }catch(_){}
    }catch(_){}
  }

  function wrapReconcileSkipDupPays(){
    if(typeof reconcileSalePayments!=='function' || reconcileSalePayments.__v83Dup) return;
    var _rec=reconcileSalePayments;
    window.reconcileSalePayments=function(s){
      var out=_rec.apply(this, arguments);
      try{
        if(s && Array.isArray(s.payments) && s.payments.some(isDupExcludedPay) && !isDonSaleHF(s)){
          var sum=s.payments.filter(function(p){ return !isDupExcludedPay(p); }).reduce(function(a,p){ return a+(+p.amount||0); },0);
          s.paid=Math.min(sum, +s.total||0);
          s.debt=Math.max(0, (+s.total||0)-s.paid);
          s.status=s.debt>0.009?'Debe':'Pagado';
          if(s.debt>0.009) s.pay='Debe';
        }
      }catch(_){}
      return out||s;
    };
    window.reconcileSalePayments.__v83Dup=true;
  }

  function wrapSaleCobradoSkipDup(){
    if(typeof saleCobradoByMethod!=='function' || saleCobradoByMethod.__v83Dup) return;
    var _sc=saleCobradoByMethod;
    window.saleCobradoByMethod=function(s, method){
      if(!s||isSsClientHF(s.client)||isDonSaleHF(s)) return _sc.apply(this, arguments);
      if(Array.isArray(s.payments)&&s.payments.length){
        return s.payments.filter(function(p){ return !isDupExcludedPay(p) && String(p.method||'')===method; })
          .reduce(function(a,p){ return a+(+p.amount||0); },0);
      }
      return _sc.apply(this, arguments);
    };
    window.saleCobradoByMethod.__v83Dup=true;
  }

  function wrapMergePreferDupFlags(){
    if(typeof mergeTwoSales!=='function' || mergeTwoSales.__v83Dup) return;
    var _m=mergeTwoSales;
    window.mergeTwoSales=function(a,b){
      var merged=_m.apply(this, arguments);
      try{
        /* Prefer payment objects that carry __ssDupExcluded when keys collide after normalize */
        var byLoose={};
        (merged.payments||[]).forEach(function(p){
          var k=[p.date||'',(+p.amount||0),p.method||'',p.note||''].join('|');
          var prev=byLoose[k];
          if(!prev) byLoose[k]=p;
          else if(p.__ssDupExcluded && !prev.__ssDupExcluded) byLoose[k]=p;
          else if(p.__ssDupExcluded===prev.__ssDupExcluded && (+p.__ssDupAt||p.__ssDupAt||'')>(+prev.__ssDupAt||prev.__ssDupAt||'')) byLoose[k]=p;
        });
        /* Also: if same date+amount+Apartado Klar from both sides, keep excluded */
        merged.payments=Object.values(byLoose);
        if((a&&a.__ssDupFixOp)||(b&&b.__ssDupFixOp)){
          merged.__ssDupFixOp=a.__ssDupFixOp||b.__ssDupFixOp;
          merged.__ssDupFixAt=Math.max(+a.__ssDupFixAt||0,+b.__ssDupFixAt||0);
        }
      }catch(_){}
      return merged;
    };
    window.mergeTwoSales.__v83Dup=true;
  }

  var LAST_EERR_M=null;

  /** Clave del periodo UI: invalida cache EERR al cambiar mes/día/rango/año. */
  function currentPeriodKey(){
    try{
      var modeEl=document.getElementById('reportMode');
      var mode=(modeEl&&modeEl.value)||'month';
      if(mode==='day') return 'day:'+String((document.getElementById('reportDate')||{}).value||'');
      if(mode==='range') return 'range:'+String((document.getElementById('reportStart')||{}).value||'')+'..'+String((document.getElementById('reportEnd')||{}).value||'');
      if(mode==='year') return 'year:'+String((document.getElementById('reportYear')||{}).value||'');
      return 'month:'+String((document.getElementById('reportMonth')||{}).value||'');
    }catch(_){ return 'unknown'; }
  }

  function metricsForCurrentPeriod(){
    var all=(window.db&&db.sales)||[];
    var salesD=all.filter(function(s){ return typeof inPeriod==='function'?inPeriod(s.date):true; });
    var expD=((window.db&&db.expenses)||[]).filter(function(e){ return typeof inPeriod==='function'?inPeriod(e.date):true; });
    var pagosD=((window.db&&db.pagosActivos)||[]).filter(function(p){ return typeof inPeriod==='function'?inPeriod(p.fecha):true; });
    return typeof calcCfoMetrics==='function'?calcCfoMetrics(salesD,expD,db,pagosD):null;
  }

  function wrapCalcCfoMetrics(){
    if(typeof calcCfoMetrics!=='function' || calcCfoMetrics.__v83Bank) return;
    var _c=calcCfoMetrics;
    window.calcCfoMetrics=function(sales, expenses, dbRef, pagosPeriodo){
      var m=_c.apply(this, arguments);
      try{
        var cut=ensureBankCutInDb()||BANK_CUT_R2;
        if(m && cut && cut.pots){
          m.klarSaldo=+cut.pots.sanchez_facturas||0;
          m.klarActivosSaldo=+cut.pots.conservadores||0;
          m.bankCutAsOf=cut.asOf;
          m.bankCutPots=cut.pots;
        }
        var all=(dbRef&&dbRef.sales)||(window.db&&db.sales)||[];
        /* Array explícito (incluso []) = filtro del caller; no rellenar con otro mes. */
        var period=Array.isArray(sales) ? sales : null;
        if(period===null){
          if(typeof inPeriod==='function'){
            period=(all||[]).filter(function(s){ return inPeriod(s.date); });
          } else {
            try{
              var modeEl=document.getElementById('reportMode');
              var monthEl=document.getElementById('reportMonth');
              if(modeEl && modeEl.value==='month' && monthEl && monthEl.value){
                period=all.filter(function(s){ return String(s.date||'').startsWith(monthEl.value); });
              } else {
                period=all.slice();
              }
            }catch(_){ period=all.slice(); }
          }
        }
        if(!Array.isArray(period)) period=[];
        var split=computeVentasCobros(period, all);
        Object.assign(m, split);
        /* Estado de resultados: utilidad sobre VENTAS del periodo, no sobre cobros mezclados */
        m.ventasTotal=split.ventasBrutas;
        m.klarIngresos=split.cobrosTrSs; /* cobros SS del periodo (fecha pago), no “ventas Klar” */
        m.vEfectivo=split.cobrosEfectivo;
        m.vTransferencia=split.cobrosTrReg;
        m.utilidadNeta=split.ventasBrutas - (+m.gEfectivo||0) - (+m.gTransferencia||0) - (+m.gKlar||0);
        m.__eerrFixed=true;
        m.__periodKey=currentPeriodKey();
        m.__periodSalesCount=(period||[]).length;
        LAST_EERR_M=m;
        /* Crítico: los listeners change del periodo llaman al render ORIGINAL (no window.render).
           Pintar aquí garantiza que ventas/cobros/resultado sigan el mes aunque el wrapper no corra. */
        applyEerrVentasCobrosDisplay(m);
        applyKlarBankCutDisplay();
      }catch(_){}
      return m;
    };
    window.calcCfoMetrics.__v83Bank=true;
  }

  /** Re-enlaza controles de periodo a window.render (cubre wrappers posteriores). */
  function rebindPeriodControls(){
    try{
      ['reportMode','reportDate','reportStart','reportEnd','reportMonth','reportYear'].forEach(function(id){
        var el=document.getElementById(id);
        if(!el || el.__v83PeriodBound) return;
        el.addEventListener('change', function(){
          try{
            if(id==='reportMode' && typeof toggleReportControls==='function') toggleReportControls();
            if(typeof window.render==='function') window.render();
            else if(typeof metricsForCurrentPeriod==='function'){
              var m=metricsForCurrentPeriod();
              applyEerrVentasCobrosDisplay(m);
              applyKlarBankCutDisplay();
            }
          }catch(_){}
        });
        el.__v83PeriodBound=true;
      });
    }catch(_){}
  }

  function wrapRenderKlar(){
    if(typeof render!=='function' || render.__v83Klar) return;
    var _r=render;
    window.render=function(){
      var out=_r.apply(this, arguments);
      try{
        /* Alinear panel EERR al periodo UI actual (no reutilizar mes anterior). */
        var key=currentPeriodKey();
        var m=LAST_EERR_M;
        if(!m || !m.__eerrFixed || m.__periodKey!==key){
          m=metricsForCurrentPeriod();
        }
        if(!m || m.__periodKey!==key){
          LAST_EERR_M=null;
          m=metricsForCurrentPeriod();
        }
        applyEerrVentasCobrosDisplay(m);
        applyKlarBankCutDisplay();
        syncMantExpenseCosts();
        rebindPeriodControls();
      }catch(_){}
      return out;
    };
    window.render.__v83Klar=true;
  }

  /** Reaplica marcas de duplicado SS si sync trae líneas sin flag (idempotente). */
  function ensureSsDupFlagsLocal(){
    try{
      if(!window.db) return 0;
      var n=0;
      /* Incluso sin settings: re-excluir migración gemela de Excel SS */
      (db.sales||[]).forEach(function(s){
        if(!isSsClientHF(s.client) || isDonSaleHF(s)) return;
        var pays=s.payments||[];
        var excel=pays.filter(function(p){ return /conciliaci[oó]n\s*excel\s*ss/i.test(String(p.note||'')) && !p.__ssDupExcluded; });
        if(!excel.length) return;
        pays.forEach(function(p){
          if(p.__ssDupExcluded) return;
          if(!/migraci[oó]n/i.test(String(p.note||''))) return;
          var twin=excel.some(function(e){ return Math.abs((+e.amount||0)-(+p.amount||0))<0.009; });
          if(twin){
            p.__ssDupExcluded=true;
            p.__ssDupOpId=p.__ssDupOpId||'ss-migracion-twin-local';
            p.__ssDupReason='Re-marcado local: migración gemela de Excel SS';
            p.__ssDupSticky=true;
            n++;
          }
        });
      });
      if(!db.settings || !db.settings.ssDupPaymentFix){
        if(n){ try{ if(typeof persistLocal==='function') persistLocal(); }catch(_){ } }
        return n;
      }
      (db.sales||[]).forEach(function(s){
        if(!isSsClientHF(s.client) || isDonSaleHF(s)) return;
        var pays=s.payments||[];
        var excel=pays.filter(function(p){ return /conciliaci[oó]n\s*excel\s*ss/i.test(String(p.note||'')); });
        if(!excel.length) return;
        var excelSum=excel.reduce(function(a,p){ return a+(+p.amount||0); },0);
        var total=+s.total||0;
        var excelAmts={};
        excel.forEach(function(p){ excelAmts[(+p.amount||0).toFixed(2)]=true; });
        var covers=excelSum>=total-0.02 && total>0;
        pays.forEach(function(p){
          if(p.__ssDupExcluded) return;
          var meth=String(p.method||'');
          if(!/apartado\s*klar/i.test(meth) && !(/klar/i.test(meth)&&!String(p.note||'').trim())) return;
          var amt=(+p.amount||0).toFixed(2);
          if(excelAmts[amt] || covers){
            p.__ssDupExcluded=true;
            p.__ssDupOpId=db.settings.ssDupPaymentFix.opId||'ss-dup-exclude-local';
            p.__ssDupReason=excelAmts[amt]?'Re-marcado local: mismo importe que Excel SS':'Re-marcado local: factura cubierta por Excel SS';
            n++;
          }
        });
        if(n) s.__editedAt=Date.now();
      });
      if(n){
        try{ if(typeof persistLocal==='function') persistLocal(); }catch(_){}
        try{ if(typeof queueCloudSync==='function') queueCloudSync(); }catch(_){}
      }
      return n;
    }catch(_){ return 0; }
  }

  function boot(){
    wrapMergeKeepBankCut();
    wrapMergePreferDupFlags();
    wrapReconcileSkipDupPays();
    wrapSaleCobradoSkipDup();
    wrapCalcCfoMetrics();
    ensureBankCutInDb();
    ensureSsDupFlagsLocal();
    fixLabels();
    ensureClientPicker();
    wrapMantExpenseLink();
    wrapRenderKlar();
    rebindPeriodControls();
    setTimeout(rebindPeriodControls, 500);
    setTimeout(rebindPeriodControls, 2000);
    setTimeout(fixLabels, 300);
    setTimeout(fixLabels, 1200);
    setTimeout(ensureClientPicker, 400);
    setTimeout(function(){ try{ if(typeof refreshClientDatalist==='function') refreshClientDatalist(); }catch(_){} }, 600);
    setTimeout(ensureLocalBackupOnce, 2500);
    setTimeout(applyKlarBankCutDisplay, 800);
    setTimeout(applyKlarBankCutDisplay, 2500);
    setTimeout(ensureBankCutInDb, 1500);
    setTimeout(ensureBankCutInDb, 5000);
    setTimeout(ensureSsDupFlagsLocal, 3000);
    setTimeout(ensureSsDupFlagsLocal, 8000);
    try{
      if(typeof mountV82UI==='function' && !mountV82UI.__v83Hotfix){
        var _m=mountV82UI;
        window.mountV82UI=function(){
          var r=_m.apply(this, arguments);
          setTimeout(function(){ fixLabels(); ensureClientPicker(); applyKlarBankCutDisplay(); }, 0);
          return r;
        };
        window.mountV82UI.__v83Hotfix=true;
      }
    }catch(_){}
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
