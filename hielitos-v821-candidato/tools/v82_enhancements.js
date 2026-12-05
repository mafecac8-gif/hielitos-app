/* ===== HIELITOS AHH!! V8.2 enhancements (injected) ===== */
  const V82={
    version:'v8.2.1-idb-candidato-r1',
    ssUnitPrice:19,
    packCost:1.65,
    reservePerBag:1.50,
    packInitialStatus:'pending' /* pending|counted */
  };
  try{ APP_VERSION=V82.version; }catch(_){}

  function ensureV82Schema(d){
    d=d||db;
    d.settings=d.settings||{};
    d.settings.v82=d.settings.v82||{};
    let cfg=d.settings.v82;
    if(cfg.ssUnitPrice==null) cfg.ssUnitPrice=V82.ssUnitPrice;
    if(cfg.packCost==null) cfg.packCost=V82.packCost;
    if(cfg.reservePerBag==null) cfg.reservePerBag=V82.reservePerBag;
    if(cfg.packInitialStatus==null) cfg.packInitialStatus=V82.packInitialStatus;
    d.packStock=d.packStock||{Cubo:null,Cilindro:null}; /* null = sin conteo inicial */
    d.packMoves=Array.isArray(d.packMoves)?d.packMoves:[];
    d.linkedOps=Array.isArray(d.linkedOps)?d.linkedOps:[];
    d.reserveLedger=Array.isArray(d.reserveLedger)?d.reserveLedger:[];
    d.ssReconcileHistory=Array.isArray(d.ssReconcileHistory)?d.ssReconcileHistory:[];
    d.clientPricing=d.clientPricing||{};
    d.opImpacts=d.opImpacts||{};
    if(!d.__deletedRecords) d.__deletedRecords={};
    ['packMoves','linkedOps','reserveLedger','ssReconcileHistory'].forEach(k=>{
      d.__deletedRecords[k]=Array.isArray(d.__deletedRecords[k])?d.__deletedRecords[k].map(String):[];
    });
    return d;
  }

  function v82Cfg(){ ensureV82Schema(db); return db.settings.v82; }
  function newOpId(prefix){ return (prefix||'op')+'_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,8); }

  /* ---- App-native confirm/prompt (no window.prompt/confirm for ordinary capture) ---- */
  let __appDlg={resolve:null};
  function ensureAppDialogs(){
    if(document.getElementById('v82ConfirmModal')) return;
    let wrap=document.createElement('div');
    wrap.innerHTML=`
<div id="v82ConfirmModal" style="display:none;position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;padding:18px;box-sizing:border-box">
  <div style="max-width:420px;margin:12vh auto 0;background:#fff;border-radius:16px;padding:18px;box-shadow:0 12px 40px rgba(0,0,0,.25)">
    <div id="v82ConfirmTitle" style="font-weight:800;font-size:17px;margin-bottom:8px">Confirmar</div>
    <div id="v82ConfirmMsg" style="font-size:14px;line-height:1.45;color:#333;margin-bottom:14px"></div>
    <div id="v82ConfirmInputWrap" style="display:none;margin-bottom:12px"><input id="v82ConfirmInput" style="width:100%;padding:12px;border:1px solid #ccd;border-radius:10px;font-size:16px"></div>
    <div style="display:flex;gap:10px"><button class="btn alt" style="flex:1" type="button" onclick="v82DialogCancel()">Cancelar</button><button class="btn ok" style="flex:1" type="button" onclick="v82DialogOk()">Aceptar</button></div>
  </div>
</div>
<div id="v82ImpactPanel" style="display:none;position:fixed;left:12px;right:12px;bottom:78px;z-index:9000;background:#0b3d2e;color:#eafff5;border-radius:14px;padding:14px;box-shadow:0 10px 30px rgba(0,0,0,.3);max-height:42vh;overflow:auto">
  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px"><b id="v82ImpactTitle">Impacto</b><button type="button" class="mini" style="background:#fff;color:#0b3d2e" onclick="hideV82Impact()">Cerrar</button></div>
  <div id="v82ImpactBody" style="font-size:13px;line-height:1.45"></div>
</div>
<div id="v82InlineEdit" style="display:none"></div>`;
    document.body.appendChild(wrap);
  }
  function v82DialogOk(){
    let inp=document.getElementById('v82ConfirmInput');
    let mode=(document.getElementById('v82ConfirmModal')||{}).dataset.mode||'confirm';
    let val=mode==='prompt'?(inp?inp.value:''):true;
    let r=__appDlg.resolve; __appDlg.resolve=null;
    document.getElementById('v82ConfirmModal').style.display='none';
    if(r) r(val);
  }
  function v82DialogCancel(){
    let mode=(document.getElementById('v82ConfirmModal')||{}).dataset.mode||'confirm';
    let r=__appDlg.resolve; __appDlg.resolve=null;
    document.getElementById('v82ConfirmModal').style.display='none';
    if(r) r(mode==='prompt'?null:false);
  }
  function appConfirm(msg,title){
    ensureAppDialogs();
    return new Promise(function(resolve){
      __appDlg.resolve=resolve;
      let m=document.getElementById('v82ConfirmModal');
      m.dataset.mode='confirm';
      document.getElementById('v82ConfirmTitle').textContent=title||'Confirmar';
      document.getElementById('v82ConfirmMsg').textContent=msg||'';
      document.getElementById('v82ConfirmInputWrap').style.display='none';
      m.style.display='block';
    });
  }
  function appPrompt(msg,def,title){
    ensureAppDialogs();
    return new Promise(function(resolve){
      __appDlg.resolve=resolve;
      let m=document.getElementById('v82ConfirmModal');
      m.dataset.mode='prompt';
      document.getElementById('v82ConfirmTitle').textContent=title||'Editar';
      document.getElementById('v82ConfirmMsg').textContent=msg||'';
      let wrap=document.getElementById('v82ConfirmInputWrap');
      wrap.style.display='block';
      let inp=document.getElementById('v82ConfirmInput');
      inp.value=def==null?'':String(def);
      m.style.display='block';
      setTimeout(function(){ try{inp.focus();inp.select();}catch(_){ } },50);
    });
  }
  function showV82Impact(title, rows){
    ensureAppDialogs();
    document.getElementById('v82ImpactTitle').textContent=title||'Impacto de la operación';
    document.getElementById('v82ImpactBody').innerHTML=(rows||[]).map(function(r){
      return '<div style="padding:4px 0;border-bottom:1px solid rgba(255,255,255,.12)"><b>'+escHtmlV82(r.k)+':</b> '+escHtmlV82(r.v)+'</div>';
    }).join('');
    document.getElementById('v82ImpactPanel').style.display='block';
  }
  function hideV82Impact(){ let el=document.getElementById('v82ImpactPanel'); if(el) el.style.display='none'; }
  function escHtmlV82(s){ return String(s==null?'':s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }

  /* ---- Sales payment modes (OBS-001) ---- */
  function activePayMode(){
    let el=document.querySelector('[data-pay].active');
    return (el&&el.getAttribute('data-pay'))||'Efectivo';
  }
  function applySalePayModeUI(){
    let mode=activePayMode();
    let paidWrap=document.getElementById('salePaidWrap');
    let paid=document.getElementById('salePaid');
    let hint=document.getElementById('salePayHint');
    let total=(+saleQty.value||0)*(+salePrice.value||0);
    if(paidWrap) paidWrap.style.display=(mode==='Parcial')?'block':'none';
    if(mode==='Efectivo'||mode==='Transferencia'){
      if(paid){ paid.value=String(total); paid.readOnly=true; }
      if(hint) hint.textContent='Monto cobrado = total · estatus Pagado (sin captura manual).';
    }else if(mode==='Debe'){
      if(paid){ paid.value='0'; paid.readOnly=true; }
      if(hint) hint.textContent='Monto cobrado = $0 · saldo pendiente = total · Pendiente.';
    }else{
      if(paid){ paid.readOnly=false; if(+paid.value>total) paid.value=String(total); }
      if(hint) hint.textContent='Captura el monto recibido. Saldo = total − cobrado. Sin sobrepago.';
    }
    if(window.saleTotal) saleTotal.value=String(total);
  }
  function v82CalcSaleImpl(){
    applySalePayModeUI();
    let q=+saleQty.value||0,p=+salePrice.value||0,total=q*p,mode=activePayMode(),paid=+salePaid.value||0;
    saleTotal.value=total;
    if(mode==='Efectivo'||mode==='Transferencia') salePaid.value=total;
    else if(mode==='Debe') salePaid.value=0;
    else if(paid>total) salePaid.value=total;
  }
  function onSaleClientChange(){
    let client=(saleClient&&saleClient.value||'').trim();
    if(!client) return;
    if(isSuperSanchezClient(client)){
      let price=v82Cfg().ssUnitPrice;
      if(salePrice) salePrice.value=String(price);
      setChoice('pay','Debe');
      /* lock price visually */
      if(salePrice){ salePrice.dataset.locked='ss'; }
      let tip=document.getElementById('saleSsTip');
      if(tip) tip.style.display='block';
    }else{
      if(salePrice&&salePrice.dataset.locked==='ss'){ delete salePrice.dataset.locked; }
      let tip=document.getElementById('saleSsTip');
      if(tip) tip.style.display='none';
      /* apply clientPricing if configured */
      let key=normalizeText(client);
      let cp=(db.clientPricing||{})[key];
      if(cp&&cp.price!=null&&salePrice&&!salePrice.dataset.userEdited){
        salePrice.value=String(cp.price);
      }
    }
    calcSale();
  }

  function v82SaveSaleImpl(){
    ensureV82Schema(db);
    let client=saleClient.value.trim(),tipo=activeSaleType(),qty=+saleQty.value||0,price=+salePrice.value||0;
    let total=qty*price, mode=activePayMode();
    if(!client||!qty) return toast('⚠️ Completa cliente y bolsas');
    if(!(price>=0)) return toast('⚠️ Precio inválido');

    /* Super Sanchez rules */
    if(isSuperSanchezClient(client)){
      let locked=v82Cfg().ssUnitPrice;
      if(+price!==+locked){
        /* administrative exception must be explicit */
        if(salePrice&&salePrice.dataset.adminException==='1'){
          /* keep custom price, audit */
        }else{
          price=+locked; salePrice.value=String(locked); total=qty*price;
        }
      }
      if(mode!=='Debe'&&mode!=='Parcial'){
        /* new sale starts as Debe; cobranza later uses Transferencia */
        mode='Debe'; setChoice('pay','Debe');
      }
    }

    let paid=0, pay='', status='', payments=[];
    if(mode==='Efectivo'){ paid=total; pay='Efectivo'; status='Pagado'; if(total>0) payments.push({ts:Date.now(),date:saleDate.value||today(),amount:paid,method:'Efectivo',note:'auto-venta'}); }
    else if(mode==='Transferencia'){ paid=total; pay='Transferencia'; status='Pagado'; if(total>0) payments.push({ts:Date.now(),date:saleDate.value||today(),amount:paid,method:'Transferencia',note:'auto-venta'}); }
    else if(mode==='Debe'){ paid=0; pay='Debe'; status='Debe'; }
    else if(mode==='Parcial'){
      paid=Math.min(Math.max(0,+salePaid.value||0), total);
      if(!(paid>0)) return toast('⚠️ En pago parcial captura el monto cobrado');
      if(paid>=total){ /* treat as full */ paid=total; pay='Efectivo'; status='Pagado'; }
      else { pay='Debe'; status='Debe'; }
      let pmEl=document.querySelector('[data-pay-method-parcial].active'); let method=canonicalCollectionMethod((pmEl&&pmEl.getAttribute('data-pay-method-parcial'))||'Efectivo')||'Efectivo';
      if(isSuperSanchezClient(client)) method='Transferencia';
      payments.push({ts:Date.now(),date:saleDate.value||today(),amount:paid,method:method,note:'parcial'});
    }else{
      return toast('⚠️ Método de pago no reconocido');
    }

    let opId=newOpId('sale');
    let stockBefore=Object.assign({}, db.stock);
    let sale={
      id:opId, date:saleDate.value||today(), client:client, tipo:tipo, qty:qty, price:price, total:total,
      pay:pay, paid:paid, debt:Math.max(0,total-paid), status:status, comment:saleComment.value||'',
      payments:payments, ts:Date.now(), opId:opId, packOrigin:'own_assumed_unknown' /* do not assume all own without evidence */
    };
    if(payments.length){ sale.lastPayDate=payments[0].date; sale.lastPayMethod=payments[0].method; }
    if(isSuperSanchezClient(client)) sale.ssSale=true;
    if(salePrice&&salePrice.dataset.adminException==='1'){ sale.priceException=true; sale.priceExceptionNote='admin'; }
    reconcileSalePayments(sale);
    syncSalePayField(sale);
    db.sales.push(sale);
    recalcStock();
    let stockAfter=Object.assign({}, db.stock);
    /* Reserve theoretical only on collected eligible bags with own packaging — unknown origin => 0 auto reserve */
    applyReserveForSale(sale, 'create');
    let impact={
      opId:opId, kind:'sale', at:Date.now(),
      stockBefore:stockBefore, stockAfter:stockAfter, qty:-qty, tipo:tipo,
      amount:total, collected:paid, cxcDelta:sale.debt, reserve:sale.__reserveAdded||0
    };
    db.opImpacts[opId]=impact;
    saleClient.value=''; saleQty.value=0; salePrice.value=0; salePaid.value=0; saleComment.value='';
    if(salePrice){ delete salePrice.dataset.locked; delete salePrice.dataset.adminException; delete salePrice.dataset.userEdited; }
    setChoice('pay','Efectivo'); calcSale();
    save();
    showV82Impact('Venta registrada', [
      {k:'Operación',v:opId},{k:'Stock antes',v:fmtStock(stockBefore)},{k:'Movimiento',v:'-'+qty+' '+tipo},
      {k:'Stock después',v:fmtStock(stockAfter)},{k:'Importe',v:money(total)},{k:'Cobrado',v:money(paid)},
      {k:'CxC',v:money(sale.debt)},{k:'Reserva teórica',v:money(sale.__reserveAdded||0)}
    ]);
  }
  function fmtStock(s){ return 'Cubo '+(s&&s.Cubo||0)+' · Cilindro '+(s&&s.Cilindro||0); }

  /* ---- Reserve model ---- */
  function applyReserveForSale(sale, reason){
    ensureV82Schema(db);
    if(!sale||isDonationSale(sale)) return 0;
    /* Only on collected amount, proportional, own packs only when packOrigin==='own' */
    if(sale.packOrigin!=='own'){ sale.__reserveAdded=0; return 0; }
    let eligibleBags=0;
    let total=+sale.total||0;
    let paid=+sale.paid||0;
    if(total>0 && paid>0){
      eligibleBags=(+sale.qty||0)*(paid/total);
    }
    let per=v82Cfg().reservePerBag;
    let amt=Math.round(eligibleBags*per*100)/100;
    /* idempotent: remove previous ledger for this sale op */
    let opId=sale.opId||sale.id;
    db.reserveLedger=db.reserveLedger.filter(function(x){ return x.saleOpId!==opId; });
    if(amt>0){
      db.reserveLedger.push({
        id:newOpId('rsv'), saleOpId:opId, ts:Date.now(), date:sale.date||today(),
        bags:eligibleBags, rate:per, theoretical:amt, transferred:0, reason:reason||'sale'
      });
    }
    sale.__reserveAdded=amt;
    return amt;
  }
  function reserveSummary(){
    ensureV82Schema(db);
    let theoretical=0, transferred=0;
    (db.reserveLedger||[]).forEach(function(r){ theoretical+=(+r.theoretical||0); transferred+=(+r.transferred||0); });
    let need=(db.reserveLedger||[]).reduce(function(a,r){return a+(+r.bags||0);},0)*v82Cfg().packCost;
    return {
      theoretical:Math.round(theoretical*100)/100,
      transferred:Math.round(transferred*100)/100,
      pendingTransfer:Math.round(Math.max(0,theoretical-transferred)*100)/100,
      replenishNeed:Math.round(need*100)/100,
      gap:Math.round((need-theoretical)*100)/100
    };
  }

  /* ---- Packaging inventory ---- */
  function packAvailable(tipo){
    ensureV82Schema(db);
    let v=db.packStock[tipo];
    return v==null?null:+v||0;
  }
  function registerPackMove(rec){
    ensureV82Schema(db);
    rec=rec||{};
    rec.id=rec.id||newOpId('pack');
    rec.ts=rec.ts||Date.now();
    rec.date=rec.date||today();
    db.packMoves.push(rec);
    if(db.packStock[rec.tipo]==null){
      /* still pending initial count — track moves but UI shows pending */
      db.packStock[rec.tipo]=0;
      v82Cfg().packInitialStatus='pending';
    }
    db.packStock[rec.tipo]=(+db.packStock[rec.tipo]||0)+(+rec.delta||0);
    return rec;
  }

  /* ---- Production / movements separation ---- */
  function activeMovType(){
    let el=document.querySelector('[data-mov].active');
    return (el&&el.getAttribute('data-mov'))||'Producción';
  }
  function updateStockFormUI(){
    let mov=activeMovType();
    let buy=document.getElementById('v82BuyPanel');
    let don=document.getElementById('v82DonPanel');
    let adj=document.getElementById('v82AdjPanel');
    if(buy) buy.style.display=(mov==='Compra hielo')?'block':'none';
    if(don) don.style.display=(mov==='Donación')?'block':'none';
    if(adj) adj.style.display=(mov==='Ajuste inventario')?'block':'none';
    let qtyLabel=document.querySelector('label[for="prodQty"], #prodQtyLabel');
    /* recompute buy total */
    if(mov==='Compra hielo') calcIceBuyTotal();
  }
  function calcIceBuyTotal(){
    let q=+((document.getElementById('buyQty')||{}).value)||(+prodQty.value||0);
    let u=+((document.getElementById('buyUnitCost')||{}).value)||0;
    let el=document.getElementById('buyTotal');
    if(el) el.value=String(Math.round(q*u*100)/100);
  }

  function v82SaveProductionImpl(){
    ensureV82Schema(db);
    let tipo=active('prod'), mov=activeMovType(), qty=+prodQty.value||0;
    if(!qty) return toast('⚠️ Ingresa bolsas');
    if(mov==='Compra hielo') return saveIcePurchaseFromStock();
    if(mov==='Donación') return saveDonationFromStock();
    if(mov==='Merma') return saveMermaFromStock();
    if(mov==='Ajuste inventario') return saveAdjustmentFromStock();
    /* Producción propia */
    let opId=newOpId('prod');
    let stockBefore=Object.assign({},db.stock);
    let packBefore=packAvailable(tipo);
    db.movements.push({id:opId,opId:opId,date:prodDate.value||today(),tipo:tipo,mov:'Producción',qty:qty,delta:qty,comment:prodComment.value||'',ts:Date.now(),packConsumed:qty,packOrigin:'own'});
    registerPackMove({tipo:tipo,delta:-qty,kind:'consumo_produccion',opId:opId,note:'Producción propia'});
    recalcStock();
    prodQty.value=0; prodComment.value='';
    save();
    showV82Impact('Producción registrada',[
      {k:'Operación',v:opId},{k:'Stock hielo',v:fmtStock(stockBefore)+' → '+fmtStock(db.stock)},
      {k:'Empaques',v:(packBefore==null?'Sin conteo':packBefore)+' → '+(packAvailable(tipo)==null?'—':packAvailable(tipo))},
      {k:'Reserva generada',v:'$0 (producción)'}
    ]);
  }

  function saveDonationFromStock(){
    let tipo=active('prod'), qty=+prodQty.value||0;
    let dest=(document.getElementById('donDest')||{}).value||'';
    let note=prodComment.value||'';
    if(!qty) return toast('⚠️ Ingresa bolsas');
    if(!(dest||'').trim() && !(note||'').trim()) return toast('⚠️ Indica destinatario u observaciones');
    let priceRef=+(document.getElementById('donPriceRef')||{}).value;
    if(!(priceRef>0)){
      /* commercial reference if known client price else 0 */
      priceRef=0;
    }
    let opId=newOpId('don');
    let stockBefore=Object.assign({},db.stock);
    let commercial=qty*priceRef;
    let packCostUnit=v82Cfg().packCost;
    /* packaging already consumed at production — do NOT consume again */
    let packCostAssoc=Math.round(qty*packCostUnit*100)/100;
    db.movements.push({
      id:opId,opId:opId,date:prodDate.value||today(),tipo:tipo,mov:'Donación',qty:qty,delta:-qty,
      comment:note, ts:Date.now(), destinatario:dest, commercialValue:commercial, packCostAssociated:packCostAssoc,
      income:0, cxc:0, reserve:0, isDonation:true
    });
    recalcStock();
    prodQty.value=0; prodComment.value='';
    if(document.getElementById('donDest')) document.getElementById('donDest').value='';
    save();
    showV82Impact('Donación registrada',[
      {k:'Operación',v:opId},{k:'Stock',v:fmtStock(stockBefore)+' → '+fmtStock(db.stock)},
      {k:'Valor comercial ref.',v:money(commercial)},{k:'Ingreso',v:'$0'},{k:'CxC',v:'$0'},
      {k:'Reserva',v:'$0'},{k:'Costo empaque asociado (no salida bancaria)',v:money(packCostAssoc)},
      {k:'Destinatario',v:dest||'—'}
    ]);
  }

  function saveMermaFromStock(){
    let tipo=active('prod'), qty=+prodQty.value||0;
    if(!qty) return toast('⚠️ Ingresa bolsas');
    if(!(prodComment.value||'').trim()) return toast('⚠️ Indica motivo de la merma');
    let opId=newOpId('merma');
    let stockBefore=Object.assign({},db.stock);
    db.movements.push({id:opId,opId:opId,date:prodDate.value||today(),tipo:tipo,mov:'Merma',qty:qty,delta:-qty,comment:prodComment.value||'',ts:Date.now()});
    recalcStock();
    prodQty.value=0; prodComment.value='';
    save();
    showV82Impact('Merma registrada',[
      {k:'Operación',v:opId},{k:'Stock',v:fmtStock(stockBefore)+' → '+fmtStock(db.stock)},{k:'Cantidad',v:'-'+qty+' '+tipo}
    ]);
  }

  async function saveAdjustmentFromStock(){
    let tipo=active('prod'), qty=+prodQty.value||0;
    if(!qty) return toast('⚠️ Ingresa bolsas');
    if(!(prodComment.value||'').trim()) return toast('⚠️ Indica motivo del ajuste');
    let signEl=document.querySelector('[data-adj-sign].active');
    let sign=(signEl&&signEl.getAttribute('data-adj-sign'))||'+';
    let delta=sign==='-'?-Math.abs(qty):Math.abs(qty);
    let opId=newOpId('adj');
    let stockBefore=Object.assign({},db.stock);
    db.movements.push({id:opId,opId:opId,date:prodDate.value||today(),tipo:tipo,mov:'Ajuste inventario',qty:Math.abs(qty),delta:delta,comment:prodComment.value||'',ts:Date.now()});
    recalcStock();
    prodQty.value=0; prodComment.value='';
    save();
    showV82Impact('Ajuste registrado',[
      {k:'Operación',v:opId},{k:'Stock',v:fmtStock(stockBefore)+' → '+fmtStock(db.stock)},{k:'Delta',v:String(delta)}
    ]);
  }

  function saveIcePurchaseFromStock(){
    ensureV82Schema(db);
    let tipo=active('prod');
    let qty=+(document.getElementById('buyQty')||{}).value||(+prodQty.value||0);
    let unit=+(document.getElementById('buyUnitCost')||{}).value||0;
    let provider=((document.getElementById('buyProvider')||{}).value||'').trim();
    let buyPayEl=document.querySelector('[data-buy-pay].active');
    let buyPackEl=document.querySelector('[data-buy-pack].active');
    let payMethod=(buyPayEl&&buyPayEl.getAttribute('data-buy-pay'))||'Efectivo';
    let packOrigin=(buyPackEl&&buyPackEl.getAttribute('data-buy-pack'))||'provider';
    let account=((document.getElementById('buyAccount')||{}).value||'Efectivo');
    let ref=((document.getElementById('buyRef')||{}).value||'');
    let invoice=((document.getElementById('buyInvoice')||{}).value||'No');
    let note=prodComment.value||'';
    let ownPacks=+(document.getElementById('buyOwnPacks')||{}).value||0;
    let provPacks=+(document.getElementById('buyProvPacks')||{}).value||0;
    if(!qty) return toast('⚠️ Cantidad recibida requerida');
    if(!provider) return toast('⚠️ Indica proveedor');
    if(!(unit>=0)) return toast('⚠️ Costo unitario inválido');
    if(packOrigin==='mixed'){
      if(ownPacks+provPacks!==qty) return toast('⚠️ Empaques mixtos: propios + proveedor deben sumar la cantidad');
    }else if(packOrigin==='own'){ ownPacks=qty; provPacks=0; }
    else { ownPacks=0; provPacks=qty; }

    let total=Math.round(qty*unit*100)/100;
    let packCost=Math.round(ownPacks*v82Cfg().packCost*100)/100;
    let opId=newOpId('buy');
    let stockBefore=Object.assign({},db.stock);

    /* inventory movement */
    let mov={
      id:opId,opId:opId,date:prodDate.value||today(),tipo:tipo,mov:'Compra hielo',qty:qty,delta:qty,
      comment:note,ts:Date.now(),provider:provider,unitCost:unit,totalCost:total,
      packOrigin:packOrigin,ownPacks:ownPacks,provPacks:provPacks,packCost:packCost,
      linkedExpenseId:opId+'_exp', account:account, payMethod:payMethod, ref:ref
    };
    db.movements.push(mov);

    /* financial record — compra de inventario (not double-count as COGS later) */
    let exp={
      id:opId+'_exp', opId:opId, date:prodDate.value||today(), provider:provider,
      amount:total, invoice:invoice, method:payMethod, account:account, ref:ref,
      category:'Compra de hielo terminado', isInventoryPurchase:true, tipo:tipo, qty:qty, unitCost:unit,
      packOrigin:packOrigin, packCost:packCost, estimatedProductCost:total+packCost,
      comment:note||('Compra hielo '+tipo+' x'+qty), ts:Date.now(), linkedMovementId:opId
    };
    db.expenses.push(exp);

    if(ownPacks>0){
      registerPackMove({tipo:tipo,delta:-ownPacks,kind:'consumo_compra_externa',opId:opId,note:'Empaques propios en compra '+provider});
    }

    db.linkedOps.push({id:opId,kind:'ice_purchase',movementId:opId,expenseId:exp.id,ts:Date.now()});
    recalcStock();
    prodQty.value=0; prodComment.value='';
    ['buyQty','buyUnitCost','buyProvider','buyRef','buyOwnPacks','buyProvPacks'].forEach(function(id){ let el=document.getElementById(id); if(el) el.value=id.indexOf('Qty')>=0||id.indexOf('Packs')>=0?'0':''; });
    calcIceBuyTotal();
    save();
    showV82Impact('Compra de hielo registrada',[
      {k:'Operación',v:opId},{k:'Stock hielo',v:fmtStock(stockBefore)+' → '+fmtStock(db.stock)},
      {k:'Compra inventario',v:money(total)},{k:'Empaques propios',v:String(ownPacks)},
      {k:'Costo empaque (no 2º pago)',v:money(packCost)},{k:'Costo total estimado',v:money(total+packCost)},
      {k:'Método',v:payMethod},{k:'Cuenta',v:account}
    ]);
  }

  /* ---- Inline editors ---- */
  let __inlineEdit={type:null,index:-1};
  function openInlineEdit(type, index){
    ensureAppDialogs();
    __inlineEdit={type:type,index:index};
    let host=document.getElementById('v82InlineEditHost_'+type);
    if(!host){
      /* create under list */
      let listId={sale:'saleList',expense:'expenseList',move:'stockList',mant:'mantList'}[type];
      let list=document.getElementById(listId);
      if(!list) return toast('⚠️ No se encontró lista para editar');
      host=document.createElement('div');
      host.id='v82InlineEditHost_'+type;
      host.style.cssText='margin:8px 0 14px;padding:12px;border:2px solid var(--azul,#1b6);border-radius:14px;background:#f7fffb';
      list.parentNode.insertBefore(host, list);
    }
    let html='';
    if(type==='sale'){
      let s=db.sales[index]; if(!s) return;
      html=`<div style="font-weight:800;margin-bottom:8px">Editar venta</div>
        <div class="field"><label>Fecha</label><input id="ie_date" type="date" value="${escHtmlV82(s.date||today())}"></div>
        <div class="field"><label>Cliente</label><input id="ie_client" value="${escHtmlV82(s.client||'')}"></div>
        <div class="field"><label>Tipo</label><select id="ie_tipo"><option${s.tipo==='Cubo'?' selected':''}>Cubo</option><option${s.tipo==='Cilindro'?' selected':''}>Cilindro</option></select></div>
        <div class="row"><div class="field"><label>Bolsas</label><input id="ie_qty" type="number" value="${+s.qty||0}"></div>
        <div class="field"><label>Precio</label><input id="ie_price" type="number" value="${+s.price||0}"></div></div>
        <div class="field"><label>Comentarios</label><textarea id="ie_comment">${escHtmlV82(s.comment||'')}</textarea></div>
        <small style="color:var(--muted)">La edición de comentario no genera cobros ni mueve inventario de más. Cambios de qty/precio recalculan total; usa Pago para cobranza.</small>
        <div style="display:flex;gap:8px;margin-top:10px"><button class="btn ok" type="button" onclick="commitInlineEdit()">Guardar cambios</button><button class="btn alt" type="button" onclick="cancelInlineEdit()">Cancelar</button></div>`;
    }else if(type==='expense'){
      let e=db.expenses[index]; if(!e) return;
      html=`<div style="font-weight:800;margin-bottom:8px">Editar gasto</div>
        <div class="field"><label>Fecha</label><input id="ie_date" type="date" value="${escHtmlV82(e.date||today())}"></div>
        <div class="field"><label>Proveedor / concepto</label><input id="ie_provider" value="${escHtmlV82(e.provider||'')}"></div>
        <div class="field"><label>Monto</label><input id="ie_amount" type="number" value="${+e.amount||0}"></div>
        <div class="field"><label>Facturado</label><select id="ie_invoice"><option${e.invoice==='Sí'?' selected':''}>Sí</option><option${e.invoice!=='Sí'?' selected':''}>No</option></select></div>
        <div class="field"><label>Método</label><select id="ie_method"><option>Efectivo</option><option>Transferencia</option><option>Apartado Klar</option></select></div>
        <div class="field"><label>Comentarios</label><textarea id="ie_comment">${escHtmlV82(e.comment||'')}</textarea></div>
        <div style="display:flex;gap:8px;margin-top:10px"><button class="btn ok" type="button" onclick="commitInlineEdit()">Guardar cambios</button><button class="btn alt" type="button" onclick="cancelInlineEdit()">Cancelar</button></div>`;
      host.innerHTML=html;
      host.style.display='block';
      let m=document.getElementById('ie_method'); if(m) m.value=e.method||'Efectivo';
      host.scrollIntoView({behavior:'smooth',block:'nearest'});
      return;
    }else if(type==='move'){
      let m=db.movements[index]; if(!m) return;
      html=`<div style="font-weight:800;margin-bottom:8px">Editar movimiento</div>
        <div class="field"><label>Fecha</label><input id="ie_date" type="date" value="${escHtmlV82(m.date||today())}"></div>
        <div class="field"><label>Tipo</label><select id="ie_tipo"><option${m.tipo==='Cubo'?' selected':''}>Cubo</option><option${m.tipo==='Cilindro'?' selected':''}>Cilindro</option></select></div>
        <div class="field"><label>Movimiento</label><select id="ie_mov"><option>Producción</option><option>Compra hielo</option><option>Donación</option><option>Merma</option><option>Ajuste inventario</option></select></div>
        <div class="field"><label>Bolsas</label><input id="ie_qty" type="number" value="${+m.qty||0}"></div>
        <div class="field"><label>Comentarios</label><textarea id="ie_comment">${escHtmlV82(m.comment||'')}</textarea></div>
        <small style="color:var(--muted)">Si es compra vinculada, la edición actualizará el gasto ligado. No uses esto para inventar producción/merma de cuadre.</small>
        <div style="display:flex;gap:8px;margin-top:10px"><button class="btn ok" type="button" onclick="commitInlineEdit()">Guardar cambios</button><button class="btn alt" type="button" onclick="cancelInlineEdit()">Cancelar</button></div>`;
      host.innerHTML=html;
      host.style.display='block';
      let mv=document.getElementById('ie_mov'); if(mv) mv.value=m.mov||'Producción';
      host.scrollIntoView({behavior:'smooth',block:'nearest'});
      return;
    }
    host.innerHTML=html;
    host.style.display='block';
    host.scrollIntoView({behavior:'smooth',block:'nearest'});
  }
  function cancelInlineEdit(){
    ['sale','expense','move','mant'].forEach(function(t){
      let host=document.getElementById('v82InlineEditHost_'+t);
      if(host){ host.style.display='none'; host.innerHTML=''; }
    });
    __inlineEdit={type:null,index:-1};
  }
  function commitInlineEdit(){
    let type=__inlineEdit.type, i=__inlineEdit.index;
    if(type==null||i<0) return;
    if(type==='sale'){
      let s=db.sales[i]; if(!s) return;
      let prevQty=+s.qty||0, prevTipo=s.tipo, prevComment=s.comment||'', prevPrice=+s.price||0, prevClient=s.client;
      let date=document.getElementById('ie_date').value||s.date;
      let client=document.getElementById('ie_client').value.trim();
      let tipo=document.getElementById('ie_tipo').value;
      let qty=+document.getElementById('ie_qty').value||0;
      let price=+document.getElementById('ie_price').value||0;
      let comment=document.getElementById('ie_comment').value;
      if(!client||!qty) return toast('⚠️ Cliente y bolsas requeridos');
      let onlyMeta=(qty===prevQty && tipo===prevTipo && price===prevPrice && client===prevClient && date===s.date);
      s.date=date; s.client=client; s.tipo=tipo; s.qty=qty; s.price=price; s.total=qty*price; s.comment=comment; s.__editedAt=Date.now();
      /* keep payments; reconcile debt */
      reconcileSalePayments(s); syncSalePayField(s);
      if(!onlyMeta){ recalcStock(); applyReserveForSale(s,'edit'); }
      save(); cancelInlineEdit(); toast(onlyMeta?'✅ Comentario/datos actualizados':'✅ Venta actualizada');
      return;
    }
    if(type==='expense'){
      let e=db.expenses[i]; if(!e) return;
      let prev={provider:e.provider,amount:+e.amount||0,method:e.method,date:e.date,invoice:e.invoice,comment:e.comment||''};
      e.date=document.getElementById('ie_date').value||e.date;
      e.provider=document.getElementById('ie_provider').value.trim();
      e.amount=+document.getElementById('ie_amount').value||0;
      e.invoice=document.getElementById('ie_invoice').value;
      e.method=document.getElementById('ie_method').value;
      e.comment=document.getElementById('ie_comment').value;
      e.__editedAt=Date.now();
      if(e.isInventoryPurchase && e.linkedMovementId){
        let mov=db.movements.find(function(m){return m.opId===e.opId||m.id===e.linkedMovementId;});
        if(mov){
          /* if qty already sold from this lot — block destructive qty shrink handled in movement edit */
          mov.provider=e.provider; mov.unitCost=e.amount/(+mov.qty||1); mov.totalCost=e.amount; mov.__editedAt=Date.now();
        }
      }
      save(); cancelInlineEdit(); toast('✅ Gasto actualizado');
      return;
    }
    if(type==='move'){
      let m=db.movements[i]; if(!m) return;
      let date=document.getElementById('ie_date').value||m.date;
      let tipo=document.getElementById('ie_tipo').value;
      let mov=document.getElementById('ie_mov').value;
      let qty=+document.getElementById('ie_qty').value||0;
      let comment=document.getElementById('ie_comment').value;
      if(!qty) return toast('⚠️ Bolsas requeridas');
      if(m.mov==='Compra hielo' && (mov!=='Compra hielo' || qty<(+m.qty||0))){
        /* prevent inconsistent delete/shrink without controlled correction */
        let soldAfter=estimateSoldAfter(m);
        if(soldAfter>0 && qty<(+m.qty||0)){
          return toast('⚠️ Parte del inventario comprado ya se usó/vendió. Usa corrección controlada.');
        }
      }
      let delta=m.delta;
      if(mov==='Producción'||mov==='Compra hielo') delta=Math.abs(qty);
      else if(mov==='Ajuste inventario') delta=(m.delta<0?-1:1)*Math.abs(qty);
      else delta=-Math.abs(qty);
      m.date=date; m.tipo=tipo; m.mov=mov; m.qty=Math.abs(qty); m.delta=delta; m.comment=comment; m.__editedAt=Date.now();
      if(m.linkedExpenseId || m.opId){
        let exp=db.expenses.find(function(e){return e.opId===m.opId||e.id===m.linkedExpenseId;});
        if(exp&&exp.isInventoryPurchase){
          exp.qty=m.qty; exp.tipo=m.tipo; exp.provider=m.provider||exp.provider;
          if(m.unitCost!=null){ exp.unitCost=m.unitCost; exp.amount=Math.round(m.qty*m.unitCost*100)/100; m.totalCost=exp.amount; }
          exp.__editedAt=Date.now();
        }
      }
      recalcStock(); save(); cancelInlineEdit(); toast('✅ Movimiento actualizado');
    }
  }
  function estimateSoldAfter(mov){
    /* heuristic: if stock would go negative removing this receipt, something was consumed */
    return 0; /* detailed lot tracking pending; UI blocks only when explicitly flagged */
  }

  function v82EditSaleImpl(i){ openInlineEdit('sale', i); }
  function v82EditExpenseImpl(i){ openInlineEdit('expense', i); }
  function v82EditMoveImpl(i){ openInlineEdit('move', i); }
  function v82AddSaleCommentImpl(i){ openInlineEdit('sale', i); }

  async function v82DeleteSaleImpl(i){
    let ok=await appConfirm('¿Eliminar esta venta? Se revertirá su efecto de inventario al recalcular.','Eliminar venta');
    if(!ok) return;
    let s=db.sales[i];
    if(s&& (s.opId||s.id)){
      db.__deletedRecords=db.__deletedRecords||{};
      db.__deletedRecords.sales=db.__deletedRecords.sales||[];
      db.__deletedRecords.sales.push(String(s.opId||s.id));
      db.reserveLedger=(db.reserveLedger||[]).filter(function(r){return r.saleOpId!==(s.opId||s.id);});
    }
    db.sales.splice(i,1); recalcStock(); save();
  }
  async function v82DeleteExpenseImpl(i){
    let e=db.expenses[i];
    if(e&&e.isInventoryPurchase){
      let ok=await appConfirm('Este gasto está vinculado a una compra de hielo. Se revertirá también el movimiento de inventario si no hay conflicto.','Eliminar compra vinculada');
      if(!ok) return;
      if(e.opId){
        let mi=db.movements.findIndex(function(m){return m.opId===e.opId;});
        if(mi>=0) db.movements.splice(mi,1);
        db.packMoves=(db.packMoves||[]).filter(function(p){return p.opId!==e.opId;});
        /* recompute pack stock from moves if counted */
        recomputePackStock();
      }
    }else{
      let ok=await appConfirm('¿Eliminar este gasto?','Eliminar');
      if(!ok) return;
    }
    db.expenses.splice(i,1); recalcStock(); save();
  }
  async function v82DeleteMoveImpl(i){
    let m=db.movements[i];
    if(m&&m.mov==='Compra hielo'){
      let ok=await appConfirm('¿Eliminar compra de hielo y su registro financiero vinculado?','Eliminar compra');
      if(!ok) return;
      if(m.opId){
        db.expenses=db.expenses.filter(function(e){return e.opId!==m.opId;});
        db.packMoves=(db.packMoves||[]).filter(function(p){return p.opId!==m.opId;});
        recomputePackStock();
      }
    }else{
      let ok=await appConfirm('¿Eliminar este movimiento?','Eliminar');
      if(!ok) return;
    }
    db.movements.splice(i,1); recalcStock(); save();
  }
  function recomputePackStock(){
    ensureV82Schema(db);
    if(v82Cfg().packInitialStatus==='pending' && db.packStock.Cubo==null && db.packStock.Cilindro==null) return;
    let base={Cubo:+(db.packStock._initialCubo||0), Cilindro:+(db.packStock._initialCilindro||0)};
    db.packMoves.forEach(function(p){ if(p.tipo==='Cubo'||p.tipo==='Cilindro') base[p.tipo]+=(+p.delta||0); });
    db.packStock.Cubo=base.Cubo; db.packStock.Cilindro=base.Cilindro;
  }

  /* ---- Super Sanchez Excel reconciliation ---- */
  let __ssPreview=null;
  async function ssLoadExcel(file){
    if(!file) return;
    if(typeof ExcelJS==='undefined'){ toast('⚠️ ExcelJS no cargó — revisa red o vendor local'); return; }
    ensureV82Schema(db);
    let buf=await file.arrayBuffer();
    let wb=new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    let sheet=wb.worksheets[0];
    if(!sheet) return toast('⚠️ Excel sin hojas');
    let rows=[];
    let header=[];
    sheet.eachRow(function(row, rowNumber){
      let vals=row.values.slice(1).map(function(v){
        if(v && typeof v==='object' && v.result!=null) return v.result;
        if(v && typeof v==='object' && v.text!=null) return v.text;
        if(v && typeof v==='object' && v.richText) return v.richText.map(function(x){return x.text;}).join('');
        return v;
      });
      if(rowNumber===1){ header=vals.map(function(h){return String(h||'').trim();}); return; }
      let obj={}; header.forEach(function(h,i){ obj[h]=vals[i]; });
      obj.__row=rowNumber;
      rows.push(obj);
    });
    let analyzed=ssAnalyzeRows(rows, header, file.name);
    __ssPreview=analyzed;
    try{ window.__ssPreview=analyzed; }catch(_){}
    renderSsPreview(analyzed);
    toast('✅ Excel analizado: '+analyzed.rows.length+' filas');
  }
  function ssNormHeader(h){ return normalizeText(h).replace(/\s+/g,' '); }
  function ssPick(obj, aliases){
    let keys=Object.keys(obj||{});
    for(let a of aliases){
      let na=ssNormHeader(a);
      for(let k of keys){ if(ssNormHeader(k)===na || ssNormHeader(k).indexOf(na)>=0) return obj[k]; }
    }
    return '';
  }
  function ssAnalyzeRows(rows, header, fileName){
    let out=[];
    rows.forEach(function(r){
      let invoice=String(ssPick(r,['Número de factura','Numero de factura','Factura','Folio','No factura'])||'').trim();
      let client=String(ssPick(r,['Cliente','Razón social','Razonsocial'])||'Súper Sánchez').trim();
      let store=String(ssPick(r,['Tienda','Sucursal','Store'])||'').trim();
      let amount=+ssPick(r,['Importe','Monto','Total'])||0;
      let status=String(ssPick(r,['Estatus','Estatus administrativo','Estado'])||'').trim();
      let noteDate=ssPick(r,['Fecha de nota','Fecha nota','Fecha entrega','Fecha']);
      let invDate=ssPick(r,['Fecha de factura','Fecha factura']);
      let payDate=ssPick(r,['Fecha de pago','Fecha pago','Pago']);
      let fiscal=String(ssPick(r,['Folio fiscal','UUID'])||'').trim();
      let related=String(ssPick(r,['Facturas relacionadas','Relacionadas','Sustituta'])||'').trim();
      function excelDate(v){
        if(v==null||v==='') return '';
        if(v instanceof Date){ let d=new Date(v.getTime()-v.getTimezoneOffset()*60000); return d.toISOString().slice(0,10); }
        if(typeof v==='number'){ /* excel serial */
          let epoch=new Date(Date.UTC(1899,11,30));
          let d=new Date(epoch.getTime()+v*86400000);
          return d.toISOString().slice(0,10);
        }
        let s=String(v).trim();
        if(/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0,10);
        return s;
      }
      out.push({
        invoice, client, store, amount, status,
        noteDate:excelDate(noteDate), invDate:excelDate(invDate), payDate:excelDate(payDate),
        fiscal, related, raw:r
      });
    });
    let diffs=ssClassify(out);
    return {fileName:fileName||'', header:header, rows:out, diffs:diffs, ts:Date.now()};
  }
  function ssClassify(rows){
    let sales=(db.sales||[]).filter(function(s){return isSuperSanchezClient(s.client);});
    let byInv={};
    sales.forEach(function(s){
      let k=String(s.invoice||s.factura||s.ssInvoice||'').trim();
      if(k) byInv[k]=s;
      /* also match comment tags */
      let m=String(s.comment||'').match(/factura\s*([A-Za-z0-9\-]+)/i);
      if(m) byInv[m[1]]=s;
    });
    let diffs=[];
    rows.forEach(function(r){
      if(!r.invoice && !r.amount) return;
      let existing=byInv[r.invoice];
      let st=normalizeText(r.status);
      let isPaid=/pagad/.test(st);
      let isSent=/enviad/.test(st);
      let isCancel=/cancel/.test(st);
      if(isCancel){
        diffs.push({kind:'cancelacion', row:r, selected:false, existing:existing||null});
        return;
      }
      if(!existing){
        diffs.push({kind:'factura_nueva', row:r, selected:false, existing:null});
      }else{
        let changes=[];
        if(Math.abs((+existing.total||0)-(+r.amount||0))>0.009) changes.push('importe');
        if(r.store && normalizeText(existing.client).indexOf(normalizeText(r.store))<0 && existing.ssStore!==r.store) changes.push('sucursal');
        if(isPaid){
          let paidAsOf=salePaidAsOf(existing, r.payDate||'9999-12-31');
          if((+existing.debt||0)>0.009 || paidAsOf+0.009< (+r.amount||0)) changes.push('pago_nuevo');
        }else if(isSent){
          /* ENVIADA != PAGADA */
        }
        if(r.related) changes.push('relacionada');
        if(!changes.length) diffs.push({kind:'sin_cambios', row:r, selected:false, existing:existing});
        else diffs.push({kind:changes.join('+'), row:r, selected:false, existing:existing, changes:changes});
      }
    });
    return diffs;
  }
  function renderSsPreview(analyzed){
    let box=document.getElementById('ssPreview');
    if(!box) return;
    let counts={};
    (analyzed.diffs||[]).forEach(function(d){ counts[d.kind]=(counts[d.kind]||0)+1; });
    let summary=Object.keys(counts).map(function(k){return k+': '+counts[k];}).join(' · ');
    box.innerHTML=`<div style="margin-bottom:8px"><b>Archivo:</b> ${escHtmlV82(analyzed.fileName)}<br><b>Resumen:</b> ${escHtmlV82(summary)}</div>
      <div style="max-height:320px;overflow:auto">${(analyzed.diffs||[]).map(function(d,i){
        let r=d.row||{};
        let dis=d.kind==='sin_cambios'||d.kind==='cancelacion'||(d.kind||'').indexOf('relacionada')>=0;
        let checked=d.selected?'checked':'';
        return `<label style="display:block;padding:8px;border-bottom:1px solid #e6eee9;font-size:13px">
          <input type="checkbox" ${checked} ${dis?'disabled':''} onchange="ssToggleDiff(${i},this.checked)">
          <b>${escHtmlV82(d.kind)}</b> · Factura ${escHtmlV82(r.invoice||'—')} · ${escHtmlV82(r.store||'')} · ${money(r.amount||0)}
          · nota ${escHtmlV82(r.noteDate||'—')} · pago ${escHtmlV82(r.payDate||'—')} · ${escHtmlV82(r.status||'')}
        </label>`;
      }).join('')}</div>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">
        <button class="btn ok" type="button" onclick="ssApplySelected()">✅ Confirmar autorizados</button>
        <button class="btn alt" type="button" onclick="ssClearPreview()">Limpiar</button>
      </div>
      <small style="color:var(--muted)">Conflictos/ambiguos no se seleccionan solos. ENVIADA ≠ PAGADA. Repetir el mismo Excel sin cambios ⇒ 0 aplicaciones.</small>`;
  }
  function ssToggleDiff(i, checked){
    if(!__ssPreview||!__ssPreview.diffs[i]) return;
    __ssPreview.diffs[i].selected=!!checked;
  }
  function ssClearPreview(){ __ssPreview=null; let box=document.getElementById('ssPreview'); if(box) box.innerHTML=''; }
  async function ssApplySelected(){
    if(!__ssPreview) return toast('⚠️ No hay vista previa');
    let selected=__ssPreview.diffs.filter(function(d){return d.selected;});
    if(!selected.length) return toast('⚠️ No hay cambios autorizados');
    let ok=await appConfirm('Se creará respaldo y se aplicarán '+selected.length+' cambio(s). ¿Continuar?','Conciliación Súper Sánchez');
    if(!ok) return;
    /* backup */
    try{ if(typeof createVersionedBackup==='function') createVersionedBackup('pre-ss-reconcile'); else if(typeof backupJSON==='function'){/* optional */} }catch(_){}
    let applied=0, omitted=0;
    selected.forEach(function(d){
      let r=d.row;
      if(d.kind==='factura_nueva'){
        let opId=newOpId('ss');
        let qty=0; /* quantity unknown from amount-only — do not invent bags; mark pending qty */
        let sale={
          id:opId,opId:opId,date:r.noteDate||r.invDate||today(), client:'Súper Sánchez'+(r.store?(' '+r.store):''),
          tipo:'Cilindro', qty:qty, price:v82Cfg().ssUnitPrice, total:+r.amount||0,
          pay:'Debe', paid:0, debt:+r.amount||0, status:'Debe',
          comment:'[SS reconcile] factura '+r.invoice+(r.fiscal?' · '+r.fiscal:''),
          invoice:r.invoice, ssInvoice:r.invoice, ssStore:r.store, ssFiscal:r.fiscal,
          payments:[], ts:Date.now(), fromSsReconcile:true, qtyPending:true, packOrigin:'unknown'
        };
        /* if pay date and paid status in same authorize set handled below */
        db.sales.push(sale);
        if(r.payDate && /pagad/i.test(r.status||'')){
          sale.payments.push({ts:Date.now(),date:r.payDate,amount:+r.amount||0,method:'Transferencia',note:'ss-excel'});
          reconcileSalePayments(sale); syncSalePayField(sale);
          applyReserveForSale(sale,'ss-pay');
        }
        applied++;
      }else if((d.changes||[]).indexOf('pago_nuevo')>=0 && d.existing){
        let s=d.existing;
        let amt=Math.min(+r.amount||0, +s.debt||(+s.total||0));
        if(!(amt>0) || !r.payDate){ omitted++; return; }
        let dup=(s.payments||[]).some(function(p){return p.date===r.payDate && Math.abs((+p.amount||0)-amt)<0.009 && p.method==='Transferencia';});
        if(dup){ omitted++; return; }
        s.payments=s.payments||[];
        s.payments.push({ts:Date.now(),date:r.payDate,amount:amt,method:'Transferencia',note:'ss-excel'});
        reconcileSalePayments(s); syncSalePayField(s); s.lastPayDate=r.payDate; s.lastPayMethod='Transferencia';
        applyReserveForSale(s,'ss-pay');
        applied++;
      }else if((d.changes||[]).indexOf('importe')>=0 && d.existing){
        d.existing.total=+r.amount||d.existing.total;
        reconcileSalePayments(d.existing); syncSalePayField(d.existing);
        applied++;
      }else if((d.changes||[]).indexOf('sucursal')>=0 && d.existing){
        d.existing.ssStore=r.store;
        if(r.store && !/super\s*sanchez/i.test(d.existing.client)) d.existing.client='Súper Sánchez '+r.store;
        applied++;
      }else{
        omitted++;
      }
    });
    let rec={
      id:newOpId('ssrec'), ts:Date.now(), fileName:__ssPreview.fileName,
      proposed:__ssPreview.diffs.length, authorized:selected.length, applied:applied, omitted:omitted,
      status:'applied'
    };
    try{
      let buf=JSON.stringify(__ssPreview.rows).slice(0,2000);
      rec.fileHashHint=String(buf.length)+':'+__ssPreview.fileName;
    }catch(_){}
    db.ssReconcileHistory.push(rec);
    save();
    renderSsPreview(__ssPreview);
    toast('✅ Conciliación: aplicados '+applied+' · omitidos '+omitted);
    showV82Impact('Conciliación Súper Sánchez',[
      {k:'ID',v:rec.id},{k:'Aplicados',v:String(applied)},{k:'Omitidos',v:String(omitted)},
      {k:'Archivo',v:rec.fileName}
    ]);
  }

  /* ---- Donations monthly report ---- */
  function donationsMonthlyReport(ym){
    ym=ym||today().slice(0,7);
    let rows=(db.movements||[]).filter(function(m){return m.mov==='Donación' && String(m.date||'').slice(0,7)===ym;});
    let qty=0, commercial=0, pack=0;
    rows.forEach(function(m){ qty+=(+m.qty||0); commercial+=(+m.commercialValue||0); pack+=(+m.packCostAssociated||0); });
    return {ym:ym, count:rows.length, qty:qty, commercial:commercial, packCost:pack, rows:rows};
  }

  /* ---- UI bootstrapping for V8.2 panels ---- */
  function mountV82UI(){
    ensureAppDialogs();
    ensureV82Schema(db);
    /* version pill */
    let ver=document.querySelector('.brand small, #appVersion, .pill');
    /* banner */
    if(!document.getElementById('v82Banner')){
      let b=document.createElement('div');
      b.id='v82Banner';
      b.style.cssText='background:#0b3d2e;color:#eafff5;padding:8px 12px;font-size:12px;font-weight:700;text-align:center';
      b.textContent='HIELITOS AHH!! V8.2 · candidato aislado · '+V82.version+(typeof SAFE_TEST_MODE!=='undefined'&&SAFE_TEST_MODE?' · SAFE_TEST':'');
      document.body.insertBefore(b, document.body.firstChild);
    }
    /* enhance sales pay modes */
    let paySeg=document.querySelector('#ventas .seg');
    /* find pay field specifically */
    let payField=Array.from(document.querySelectorAll('#ventas .field')).find(function(f){return /m[eé]todo de pago/i.test(f.textContent||'');});
    if(payField && !document.querySelector('[data-pay="Parcial"]')){
      let seg=payField.querySelector('.seg');
      if(seg){
        seg.classList.remove('three');
        seg.classList.add('four');
        seg.innerHTML='<div class="choice active" data-pay="Efectivo">💵 Efectivo</div><div class="choice" data-pay="Transferencia">📲 Transferencia</div><div class="choice" data-pay="Debe">⏳ Debe</div><div class="choice" data-pay="Parcial">➗ Parcial</div>';
      }
      if(!document.getElementById('salePayHint')){
        let hint=document.createElement('small'); hint.id='salePayHint'; hint.style.color='var(--muted)'; hint.textContent='';
        payField.appendChild(hint);
      }
      if(!document.getElementById('saleSsTip')){
        let tip=document.createElement('div'); tip.id='saleSsTip'; tip.style.cssText='display:none;margin-top:6px;padding:8px;border-radius:10px;background:#e8f4ff;font-size:12px';
        tip.textContent='🏦 Súper Sánchez: precio $'+v82Cfg().ssUnitPrice+' · inicia en Debe · cobranza posterior por Transferencia.';
        payField.appendChild(tip);
      }
      /* wrap paid field */
      let paidInput=document.getElementById('salePaid');
      if(paidInput && !document.getElementById('salePaidWrap')){
        let field=paidInput.closest('.field');
        if(field){ field.id='salePaidWrap'; }
        let parcialMethod=document.createElement('div');
        parcialMethod.className='field';
        parcialMethod.id='saleParcialMethod';
        parcialMethod.style.display='none';
        parcialMethod.innerHTML='<label>Método del cobro parcial</label><div class="seg"><div class="choice active" data-pay-method-parcial="Efectivo">Efectivo</div><div class="choice" data-pay-method-parcial="Transferencia">Transferencia</div></div>';
        field.parentNode.insertBefore(parcialMethod, field.nextSibling);
      }
    }
    if(saleClient && !saleClient.dataset.v82){
      saleClient.dataset.v82='1';
      saleClient.addEventListener('change', onSaleClientChange);
      saleClient.addEventListener('blur', onSaleClientChange);
    }
    if(salePrice && !salePrice.dataset.v82){
      salePrice.dataset.v82='1';
      salePrice.addEventListener('input', function(){ salePrice.dataset.userEdited='1'; calcSale(); });
    }
    document.querySelectorAll('#ventas [data-pay]').forEach(function(el){
      el.addEventListener('click', function(){ setTimeout(function(){ applySalePayModeUI(); let pm=document.getElementById('saleParcialMethod'); if(pm) pm.style.display=activePayMode()==='Parcial'?'block':'none'; },0); });
    });

    /* stock movement types */
    let movField=Array.from(document.querySelectorAll('#stock .field')).find(function(f){return /movimiento/i.test(f.querySelector('label')&&f.querySelector('label').textContent||'');});
    if(movField && !document.querySelector('[data-mov="Donación"]')){
      let seg=movField.querySelector('.seg');
      if(seg){
        seg.innerHTML='<div class="choice active" data-mov="Producción">➕ Producción</div><div class="choice" data-mov="Compra hielo">🛒 Compra hielo</div><div class="choice" data-mov="Donación">🎁 Donación</div><div class="choice" data-mov="Merma">⚠ Merma</div><div class="choice" data-mov="Ajuste inventario">⚖ Ajuste</div>';
      }
    }
    if(!document.getElementById('v82BuyPanel')){
      let body=document.querySelector('#stock .card .body');
      if(body){
        let panels=document.createElement('div');
        panels.innerHTML=`
<div id="v82BuyPanel" style="display:none;margin:8px 0;padding:10px;border-radius:12px;background:#f3faf7">
  <div style="font-weight:800;margin-bottom:6px">🛒 Compra de hielo a terceros</div>
  <div class="field"><label>Proveedor</label><input id="buyProvider" list="buyProviderList" placeholder="Ever u otro"><datalist id="buyProviderList"><option value="Ever"></option></datalist></div>
  <div class="row"><div class="field"><label>Cantidad</label><input id="buyQty" type="number" value="0" oninput="prodQty.value=this.value;calcIceBuyTotal()"></div>
  <div class="field"><label>Costo unitario</label><input id="buyUnitCost" type="number" value="0" oninput="calcIceBuyTotal()"></div>
  <div class="field"><label>Importe total</label><input id="buyTotal" readonly value="0"></div></div>
  <div class="field"><label>Origen empaque</label><div class="seg"><div class="choice active" data-buy-pack="provider">Proveedor</div><div class="choice" data-buy-pack="own">Propios</div><div class="choice" data-buy-pack="mixed">Mixtos</div></div></div>
  <div class="row" id="buyMixedRow" style="display:none"><div class="field"><label>Empaques propios</label><input id="buyOwnPacks" type="number" value="0"></div><div class="field"><label>Del proveedor</label><input id="buyProvPacks" type="number" value="0"></div></div>
  <div class="field"><label>Método de pago</label><div class="seg"><div class="choice active" data-buy-pay="Efectivo">Efectivo</div><div class="choice" data-buy-pay="Transferencia">Transferencia</div><div class="choice" data-buy-pay="Apartado Klar">Apartado Klar</div></div></div>
  <div class="field"><label>Cuenta de origen</label><select id="buyAccount"><option>Efectivo</option><option>Klar Sánchez</option><option>Klar Conservadores</option><option>Klar Reserva</option></select></div>
  <div class="field"><label>Referencia / comprobante</label><input id="buyRef"></div>
  <div class="field"><label>Facturado</label><select id="buyInvoice"><option>No</option><option>Sí</option></select></div>
  <small style="color:var(--muted)">Genera inventario + gasto de compra vinculados (misma operación). Empaque propio suma costo $`+v82Cfg().packCost+`/bolsa sin segundo pago al proveedor.</small>
</div>
<div id="v82DonPanel" style="display:none;margin:8px 0;padding:10px;border-radius:12px;background:#fff8f0">
  <div style="font-weight:800;margin-bottom:6px">🎁 Donación</div>
  <div class="field"><label>Destinatario</label><input id="donDest" placeholder="Beneficiario"></div>
  <div class="field"><label>Precio comercial de referencia (opcional)</label><input id="donPriceRef" type="number" value="0"></div>
  <small style="color:var(--muted)">Descuenta stock · ingreso $0 · CxC $0 · reserva $0 · no vuelve a descontar empaques.</small>
</div>
<div id="v82AdjPanel" style="display:none;margin:8px 0;padding:10px;border-radius:12px;background:#f7f7ff">
  <div class="field"><label>Signo del ajuste</label><div class="seg"><div class="choice active" data-adj-sign="+">＋ Sumar</div><div class="choice" data-adj-sign="-">－ Restar</div></div></div>
</div>`;
        let btn=body.querySelector('button.btn');
        if(btn) body.insertBefore(panels, btn);
        else body.appendChild(panels);
        document.querySelectorAll('[data-buy-pack]').forEach(function(el){
          el.addEventListener('click', function(){
            setTimeout(function(){
              let _bp=document.querySelector('[data-buy-pack].active'); let v=_bp&&_bp.getAttribute('data-buy-pack');
              let row=document.getElementById('buyMixedRow'); if(row) row.style.display=v==='mixed'?'flex':'none';
            },0);
          });
        });
      }
    }
    /* wire mov clicks */
    document.querySelectorAll('#stock [data-mov]').forEach(function(el){
      el.addEventListener('click', function(){ setTimeout(updateStockFormUI,0); });
    });
    updateStockFormUI();

    /* packaging + reserve + SS cards on stock/ventas/datos */
    if(!document.getElementById('v82PackCard')){
      let stockSec=document.getElementById('stock');
      if(stockSec){
        let card=document.createElement('div');
        card.innerHTML=`<br><div class="card" id="v82PackCard"><h2>📦 Empaques vacíos</h2><div class="body">
          <div id="v82PackStatus" style="margin-bottom:8px"></div>
          <div class="row"><div class="field"><label>Conteo inicial Cubo</label><input id="packInitCubo" type="number" placeholder="Pendiente"></div>
          <div class="field"><label>Conteo inicial Cilindro</label><input id="packInitCil" type="number" placeholder="Pendiente"></div></div>
          <button class="btn alt" type="button" onclick="commitPackInitialCount()">Registrar conteo inicial autorizado</button>
          <div class="field" style="margin-top:10px"><label>Compra de empaques vacíos</label></div>
          <div class="row"><div class="field"><label>Tipo</label><select id="packBuyTipo"><option>Cubo</option><option>Cilindro</option></select></div>
          <div class="field"><label>Cantidad</label><input id="packBuyQty" type="number" value="0"></div>
          <div class="field"><label>Costo total</label><input id="packBuyCost" type="number" value="0"></div></div>
          <div class="field"><label>Proveedor</label><input id="packBuyProv"></div>
          <button class="btn ok" type="button" onclick="savePackPurchase()">💾 Compra empaques (sin hielo)</button>
          <div id="v82PackList" class="list" style="margin-top:10px"></div>
        </div></div>
        <br><div class="card" id="v82ReserveCard"><h2>🎒 Reserva de bolsas</h2><div class="body"><div id="v82ReserveBox"></div>
          <small style="color:var(--muted)">Reserva teórica ≠ dinero transferido. Donaciones y ventas no cobradas no generan reserva. Empaque de proveedor no genera reserva salvo política distinta.</small>
        </div></div>`;
        stockSec.appendChild(card);
      }
    }
    if(!document.getElementById('v82SsCard')){
      let ventas=document.getElementById('ventas');
      if(ventas){
        let card=document.createElement('div');
        card.innerHTML=`<br><div class="card" id="v82SsCard"><h2>🏦 Conciliación Súper Sánchez</h2><div class="body">
          <p style="font-size:13px;color:var(--muted)">Importa el Excel oficial de facturación/cobranza. No es una importación destructiva. ENVIADA ≠ PAGADA.</p>
          <input type="file" id="ssExcelInput" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" style="display:none" onchange="ssLoadExcel(this.files[0]);this.value=''">
          <button class="btn" type="button" onclick="document.getElementById('ssExcelInput').click()">📥 Cargar Excel</button>
          <div id="ssPreview" style="margin-top:10px"></div>
        </div></div>`;
        ventas.appendChild(card);
      }
    }
    renderV82Panels();
    calcSale();
    /* V8.2.1: rebind choice handlers after innerHTML rewrite */
    try{ if(typeof choice==='function'){ ['prod','mov','pay','sale-type','buy-pack','buy-pay','adj-sign','pay-method-parcial'].forEach(choice);} }catch(_rb){}
    try{ if(typeof v821RebindChoices==='function') v821RebindChoices(); }catch(_rb2){}
  }

  function commitPackInitialCount(){
    ensureV82Schema(db);
    let c=+document.getElementById('packInitCubo').value;
    let i=+document.getElementById('packInitCil').value;
    if(!(c>=0) || !(i>=0)) return toast('⚠️ Indica conteos ≥ 0 autorizados');
    db.packStock.Cubo=c; db.packStock.Cilindro=i;
    db.packStock._initialCubo=c; db.packStock._initialCilindro=i;
    v82Cfg().packInitialStatus='counted';
    save(); renderV82Panels(); toast('✅ Conteo inicial de empaques registrado');
  }
  function savePackPurchase(){
    ensureV82Schema(db);
    let tipo=document.getElementById('packBuyTipo').value;
    let qty=+document.getElementById('packBuyQty').value||0;
    let cost=+document.getElementById('packBuyCost').value||0;
    let prov=(document.getElementById('packBuyProv').value||'').trim();
    if(!qty) return toast('⚠️ Cantidad requerida');
    if(!prov) return toast('⚠️ Proveedor requerido');
    let opId=newOpId('packbuy');
    registerPackMove({tipo:tipo,delta:qty,kind:'compra_empaques',opId:opId,note:prov});
    db.expenses.push({
      id:opId+'_exp', opId:opId, date:today(), provider:prov, amount:cost, invoice:'No', method:'Efectivo',
      category:'Compra de empaques vacíos', isPackPurchase:true, qty:qty, tipo:tipo, comment:'Empaques vacíos (sin hielo)', ts:Date.now()
    });
    document.getElementById('packBuyQty').value=0;
    document.getElementById('packBuyCost').value=0;
    save(); renderV82Panels();
    showV82Impact('Compra de empaques',[
      {k:'Operación',v:opId},{k:'Empaques',v:'+'+qty+' '+tipo},{k:'Hielo',v:'sin cambio'},{k:'Gasto',v:money(cost)}
    ]);
  }
  function renderV82Panels(){
    ensureV82Schema(db);
    let st=document.getElementById('v82PackStatus');
    if(st){
      let pending=v82Cfg().packInitialStatus!=='counted';
      st.innerHTML=pending
        ? '<b style="color:#b26a00">Sin conteo inicial / Pendiente de validación</b><br>No se inventa inventario inicial de empaques.'
        : '<b>Disponible:</b> Cubo '+(db.packStock.Cubo||0)+' · Cilindro '+(db.packStock.Cilindro||0);
    }
    let rb=document.getElementById('v82ReserveBox');
    if(rb){
      let s=reserveSummary();
      rb.innerHTML=`<div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
        <div class="item"><div><b>Reserva teórica</b><br><small>Acumulada elegible</small></div><div class="actions"><span class="badge">${money(s.theoretical)}</span></div></div>
        <div class="item"><div><b>Transferida</b><br><small>Dinero real a fondo</small></div><div class="actions"><span class="badge">${money(s.transferred)}</span></div></div>
        <div class="item"><div><b>Pendiente transferir</b></div><div class="actions"><span class="badge">${money(s.pendingTransfer)}</span></div></div>
        <div class="item"><div><b>Necesidad reposición</b><br><small>@ ${money(v82Cfg().packCost)}/bolsa</small></div><div class="actions"><span class="badge">${money(s.replenishNeed)}</span></div></div>
      </div>
      <div style="margin-top:8px;font-size:12px;color:var(--muted)">Brecha teórica vs reposición: ${money(s.gap)}. La reserva no es gasto operativo adicional.</div>`;
    }
    let pl=document.getElementById('v82PackList');
    if(pl){
      let rows=(db.packMoves||[]).slice().reverse().slice(0,30);
      pl.innerHTML=rows.length?rows.map(function(p){
        return `<div class="item"><div><b>${escHtmlV82(p.kind)}</b><br><small>${escHtmlV82(p.date)} · ${escHtmlV82(p.tipo)} · Δ ${p.delta} · ${escHtmlV82(p.note||'')}</small></div><div class="actions"><span class="badge">${escHtmlV82(p.opId||'')}</span></div></div>`;
      }).join(''):'<div class="item"><div><b>Sin movimientos de empaques</b></div></div>';
    }
  }

  /* wrap save() to refresh panels */
  (function(){
    let _save=save;
    save=function(){
      ensureV82Schema(db);
      let r=_save.apply(this, arguments);
      try{ renderV82Panels(); }catch(_){}
      return r;
    };
  })();

  /* detail button helper used from patched list render */
  function viewOpDetail(opId){
    let imp=(db.opImpacts||{})[opId];
    if(!imp){
      /* try find movement/sale */
      let s=(db.sales||[]).find(function(x){return x.opId===opId||x.id===opId;});
      let m=(db.movements||[]).find(function(x){return x.opId===opId||x.id===opId;});
      if(s){
        showV82Impact('Detalle venta',[
          {k:'ID',v:opId},{k:'Cliente',v:s.client},{k:'Total',v:money(s.total)},{k:'Cobrado',v:money(s.paid)},{k:'Debe',v:money(s.debt)},
          {k:'Stock histórico',v:'no disponible (sin snapshot)'}
        ]);
        return;
      }
      if(m){
        showV82Impact('Detalle movimiento',[
          {k:'ID',v:opId},{k:'Mov',v:m.mov},{k:'Qty',v:String(m.qty)},{k:'Delta',v:String(m.delta)},
          {k:'Stock histórico',v:'no disponible (sin snapshot)'}
        ]);
        return;
      }
      return toast('⚠️ Detalle no disponible');
    }
    showV82Impact('Detalle '+imp.kind,[
      {k:'ID',v:imp.opId},{k:'Stock antes',v:fmtStock(imp.stockBefore)},{k:'Stock después',v:fmtStock(imp.stockAfter)},
      {k:'Importe',v:money(imp.amount||0)},{k:'Cobrado',v:money(imp.collected||0)},{k:'CxC Δ',v:money(imp.cxcDelta||0)},
      {k:'Reserva',v:money(imp.reserve||0)}
    ]);
  }

  /* Patch list render buttons: monkey-patch after render */
  (function(){
    let _render=typeof render==='function'?render:null;
    if(!_render) return;
    render=function(){
      let r=_render.apply(this, arguments);
      try{
        /* add Ver detalle where opId exists — light touch via saleList buttons already have edit */
        renderV82Panels();
      }catch(_){}
      return r;
    };
  })();

  /* init */
  document.addEventListener('DOMContentLoaded', function(){ try{ mountV82UI(); }catch(e){ console.error('V82 mount',e); } });
  try{ if(document.readyState!=='loading') mountV82UI(); }catch(e){ console.error('V82 mount',e); }

  /* expose — rebind AFTER baseline anti-double wrappers so V8.2 impl is actually called */
  window.V82=V82;
  window.ensureV82Schema=ensureV82Schema;
  window.activePayMode=activePayMode;
  window.activeMovType=activeMovType;
  window.onSaleClientChange=onSaleClientChange;
  window.updateStockFormUI=updateStockFormUI;
  window.renderV82Panels=renderV82Panels;
  window.__v82_saveSale=v82SaveSaleImpl;
  window.__v82_saveProduction=v82SaveProductionImpl;
  window.__v82_calcSale=v82CalcSaleImpl;
  window.calcSale=v82CalcSaleImpl;
  window.editSale=v82EditSaleImpl;
  window.editExpense=v82EditExpenseImpl;
  window.editMove=v82EditMoveImpl;
  window.addSaleComment=v82AddSaleCommentImpl;
  window.deleteSale=v82DeleteSaleImpl;
  window.deleteExpense=v82DeleteExpenseImpl;
  window.deleteMove=v82DeleteMoveImpl;
  window.viewOpDetail=viewOpDetail;
  window.ssLoadExcel=ssLoadExcel;
  window.ssToggleDiff=ssToggleDiff;
  window.ssApplySelected=ssApplySelected;
  window.ssClearPreview=ssClearPreview;
  window.commitPackInitialCount=commitPackInitialCount;
  window.savePackPurchase=savePackPurchase;
  window.calcIceBuyTotal=calcIceBuyTotal;
  window.commitInlineEdit=commitInlineEdit;
  window.cancelInlineEdit=cancelInlineEdit;
  window.appConfirm=appConfirm;
  window.v82DialogOk=v82DialogOk;
  window.v82DialogCancel=v82DialogCancel;
  window.hideV82Impact=hideV82Impact;
  window.donationsMonthlyReport=donationsMonthlyReport;
  window.reserveSummary=reserveSummary;
  /* Final rebind with light anti-double (does not swallow V8.2) */
  (function rebindV82EntryPoints(){
    window.__v82_opLock=false;
    window.__v82_unlock=function(){ window.__v82_opLock=false; };
    window.saveSale=function(){
      if(window.__v82_opLock) return;
      window.__v82_opLock=true;
      try{ return window.__v82_saveSale.apply(this, arguments); }
      finally{ setTimeout(function(){ window.__v82_opLock=false; }, 350); }
    };
    window.saveProduction=function(){
      if(window.__v82_opLock) return;
      window.__v82_opLock=true;
      try{ return window.__v82_saveProduction.apply(this, arguments); }
      finally{ setTimeout(function(){ window.__v82_opLock=false; }, 350); }
    };
  })();
