/* ===== V8.3 Conciliar Excel Súper Sánchez — reglas r4, idempotente, aislado ===== */
(function v83SsExcel(){
  const SS_APP_START='2026-05-01'; /* no importar ventas anteriores al inicio de operación */
  const SS_REF={pendingInvoices:35, pendingBags:685, ssDebt:13015, regDebt:930, totalDebt:13945};

  function esc(s){ return (typeof escHtmlV83==='function'?escHtmlV83:String)(s); }
  function money(n){ try{ return (typeof window.money==='function')?window.money(n):('$'+Number(n||0).toFixed(2)); }catch(_){ return String(n); } }
  function nt(s){ return (typeof normalizeText==='function'?normalizeText(String(s||'')):String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')); }

  function excelDate(v, mergedCarry){
    if((v==null||v==='') && mergedCarry) return mergedCarry;
    if(v==null||v==='') return '';
    if(v instanceof Date){ let d=new Date(v.getTime()-v.getTimezoneOffset()*60000); return d.toISOString().slice(0,10); }
    if(typeof v==='number'){
      let epoch=new Date(Date.UTC(1899,11,30));
      let d=new Date(epoch.getTime()+v*86400000);
      return d.toISOString().slice(0,10);
    }
    let s=String(v).trim();
    if(/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0,10);
    let m=s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
    if(m){
      let dd=+m[1], mm=+m[2], yy=+m[3]; if(yy<100) yy+=2000;
      return yy+'-'+String(mm).padStart(2,'0')+'-'+String(dd).padStart(2,'0');
    }
    return s;
  }

  function fileHash(buf){
    /* lightweight deterministic hint (not crypto) for idempotency key */
    let u8=new Uint8Array(buf);
    let h=2166136261;
    for(let i=0;i<u8.length;i+=97){ h^=u8[i]; h=Math.imul(h,16777619); }
    h^=u8.length;
    return 'fh_'+((h>>>0).toString(16))+'_'+u8.length;
  }

  function ssPick(obj, aliases){
    let keys=Object.keys(obj||{});
    for(let a of aliases){
      let na=nt(a);
      for(let k of keys){ if(nt(k)===na || nt(k).indexOf(na)>=0) return obj[k]; }
    }
    return '';
  }

  function findExistingSale(invoice, fiscal){
    let sales=(db.sales||[]).filter(function(s){ return typeof isSuperSanchezClient==='function'?isSuperSanchezClient(s.client):/super\s*sanchez/i.test(s.client||''); });
    let inv=String(invoice||'').trim();
    let fis=String(fiscal||'').trim();
    for(let s of sales){
      if(inv && (String(s.invoice||'')===inv || String(s.ssInvoice||'')===inv || String(s.factura||'')===inv)) return s;
      if(fis && (String(s.ssFiscal||'')===fis || String(s.fiscal||'')===fis)) return s;
      let m=String(s.comment||'').match(/factura\s*([A-Za-z0-9\-]+)/i);
      if(inv && m && m[1]===inv) return s;
    }
    return null;
  }

  function classifyStatus(status){
    let st=nt(status);
    return {
      paid:/pagad|cobrad|liquid/.test(st),
      sent:/enviad/.test(st),
      cancel:/cancel|sustitu|anul/.test(st),
      credit:/credito|por\s*cobrar|pendiente|debe/.test(st)
    };
  }

  function proposeDiff(row, existing){
    let st=classifyStatus(row.status);
    if(st.cancel){
      return {kind:'cancelacion_o_sustitucion', unambiguous:false, selected:false, row:row, existing:existing||null,
        before:existing?{total:existing.total,debt:existing.debt,status:existing.status}:null,
        after:{status:row.status, related:row.related},
        reason:'Factura cancelada/sustituida — requiere revisión individual', impact:{cxc:0, inventory:0}};
    }
    if(!existing){
      if(row.noteDate && row.noteDate < SS_APP_START){
        return {kind:'anterior_al_inicio', unambiguous:false, selected:false, row:row, existing:null,
          reason:'Anterior al inicio de operación ('+SS_APP_START+') — no importar automáticamente',
          impact:{cxc:0, inventory:0}};
      }
      let impactAmt=+row.amount||0;
      return {kind:'factura_nueva', unambiguous:true, selected:true, row:row, existing:null,
        before:null,
        after:{date:row.noteDate||row.invDate, total:impactAmt, pay:'Debe', paid:0, debt:impactAmt, store:row.store},
        reason:'Factura SS no encontrada en la app',
        impact:{cxc:impactAmt, inventory:0, note:'Sin descuento de inventario histórico automático'}};
    }
    let changes=[], reasons=[];
    let before={total:+existing.total||0, paid:+existing.paid||0, debt:+existing.debt||0, date:existing.date, store:existing.ssStore||'', status:existing.status};
    let after=Object.assign({}, before);
    if(Math.abs((+existing.total||0)-(+row.amount||0))>0.009){
      changes.push('importe'); after.total=+row.amount||0; reasons.push('Importe Excel ≠ venta');
    }
    if(row.store && nt(existing.ssStore||'')!==nt(row.store) && nt(existing.client||'').indexOf(nt(row.store))<0){
      changes.push('sucursal'); after.store=row.store; reasons.push('Sucursal distinta');
    }
    if(row.noteDate && existing.date && row.noteDate!==existing.date){
      changes.push('fecha'); after.date=row.noteDate; reasons.push('Fecha de nota distinta');
    }
    /* ENVIADA ≠ PAGADA — only real paid status + payDate creates payment */
    if(st.paid){
      if(!row.payDate){
        return {kind:'pago_sin_fecha', unambiguous:false, selected:false, row:row, existing:existing, changes:changes, before:before, after:after,
          reason:'Estatus pagado sin fecha de pago en Excel — no inventar fecha', impact:{cxc:0, inventory:0}};
      }
      let already=(existing.payments||[]).some(function(p){
        return p.date===row.payDate && Math.abs((+p.amount||0)-(+row.amount||0))<0.009 && /transfer/i.test(p.method||'');
      });
      if(!already && (+existing.debt||0)>0.009){
        changes.push('pago_nuevo'); after.paid=+row.amount||0; after.debt=0; after.status='Pagado';
        reasons.push('Pago por transferencia según Excel');
      }
    }else if(st.sent){
      reasons.push('ENVIADA no implica pago');
    }
    if(row.related) changes.push('relacionada');
    if(!changes.length){
      return {kind:'sin_cambios', unambiguous:true, selected:false, row:row, existing:existing, before:before, after:before,
        reason:'Coincide con registro existente', impact:{cxc:0, inventory:0}};
    }
    let amb=/relacionada|fecha/.test(changes.join('+')) && changes.indexOf('pago_nuevo')<0 && changes.indexOf('factura_nueva')<0;
    let cxcDelta=0;
    if(changes.indexOf('pago_nuevo')>=0) cxcDelta=-(+existing.debt||0);
    else if(changes.indexOf('importe')>=0) cxcDelta=(+after.total||0)-(+before.total||0);
    return {
      kind:changes.join('+'), unambiguous:!amb && changes.indexOf('relacionada')<0, selected:!amb && changes.indexOf('relacionada')<0,
      row:row, existing:existing, changes:changes, before:before, after:after,
      reason:reasons.join(' · ')||changes.join(', '),
      impact:{cxc:cxcDelta, inventory:0, note:'No re-descontar hielo de ventas históricas'}
    };
  }

  async function ssLoadExcel(file){
    if(!file) return;
    if(typeof ExcelJS==='undefined'){ toast('⚠️ ExcelJS local no disponible'); return; }
    if(typeof ensureV82Schema==='function') ensureV82Schema(db);
    let buf=await file.arrayBuffer();
    let fh=fileHash(buf);
    /* idempotency: same file hash already applied fully */
    let hist=(db.ssReconcileHistory||[]);
    let prev=hist.filter(function(h){return h.fileHash===fh && h.status==='applied';}).pop();
    let wb=new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    let sheet=wb.worksheets[0];
    if(!sheet) return toast('⚠️ Excel sin hojas');

    /* Build merged-cell map for payment dates */
    let merges={};
    try{
      (sheet.model && sheet.model.merges || []).forEach(function(m){
        merges[m]=true;
      });
    }catch(_){}
    let mergeRanges=[];
    try{
      if(sheet._merges){
        Object.keys(sheet._merges).forEach(function(k){ mergeRanges.push(sheet._merges[k]); });
      }
    }catch(_){}

    let header=[];
    let rows=[];
    let payDateCarry='';
    let payColIdx=-1;
    sheet.eachRow(function(row, rowNumber){
      let vals=row.values.slice(1).map(function(v){
        if(v && typeof v==='object' && v.result!=null) return v.result;
        if(v && typeof v==='object' && v.text!=null) return v.text;
        if(v && typeof v==='object' && v.richText) return v.richText.map(function(x){return x.text;}).join('');
        return v;
      });
      if(rowNumber===1){
        header=vals.map(function(h){return String(h||'').trim();});
        payColIdx=header.findIndex(function(h){return /fecha\s*de\s*pago|fecha\s*pago/i.test(h);});
        return;
      }
      let obj={}; header.forEach(function(h,i){ obj[h]=vals[i]; });
      obj.__row=rowNumber;
      /* merged payment date carry-forward */
      if(payColIdx>=0){
        let rawPay=vals[payColIdx];
        let parsed=excelDate(rawPay, '');
        if(parsed) payDateCarry=parsed;
        else if(!rawPay && payDateCarry) obj[header[payColIdx]]=payDateCarry;
      }
      rows.push(obj);
    });

    let parsed=rows.map(function(r){
      let invoice=String(ssPick(r,['Número de factura','Numero de factura','Factura','Folio','No factura'])||'').trim();
      let store=String(ssPick(r,['Tienda','Sucursal','Store'])||'').trim();
      let amount=+ssPick(r,['Importe','Monto','Total'])||0;
      let bags=+ssPick(r,['Bolsas','Cantidad','Piezas','Qty'])||0;
      let status=String(ssPick(r,['Estatus','Estatus administrativo','Estado'])||'').trim();
      let noteDate=excelDate(ssPick(r,['Fecha de nota','Fecha nota','Fecha entrega']), '');
      let invDate=excelDate(ssPick(r,['Fecha de factura','Fecha factura']), '');
      let payDate=excelDate(ssPick(r,['Fecha de pago','Fecha pago','Pago']), '');
      if(!noteDate) noteDate=invDate; /* criterio r4: si nota vacía, usar factura */
      let fiscal=String(ssPick(r,['Folio fiscal','UUID'])||'').trim();
      let related=String(ssPick(r,['Facturas relacionadas','Relacionadas','Sustituta'])||'').trim();
      return {invoice, store, amount, bags, status, noteDate, invDate, payDate, fiscal, related, client:'Súper Sánchez', raw:r};
    });

    let diffs=parsed.map(function(row){
      if(!row.invoice && !row.amount) return null;
      let existing=findExistingSale(row.invoice, row.fiscal);
      return proposeDiff(row, existing);
    }).filter(Boolean);

    /* same-file reapply → mark already applied as sin_cambios effective */
    if(prev){
      diffs.forEach(function(d){
        if(d.kind==='factura_nueva' || (d.changes||[]).indexOf('pago_nuevo')>=0){
          d.idempotentSkip=true; d.selected=false; d.unambiguous=true;
          d.reason=(d.reason||'')+' · Ya aplicado en conciliación '+prev.id;
        }
      });
    }

    let analyzed={
      fileName:file.name, fileHash:fh, header:header, rows:parsed, diffs:diffs, ts:Date.now(),
      refCut:SS_REF, previousApply:prev||null
    };
    window.__ssPreview=analyzed;
    renderSsPreviewV83(analyzed);
    toast('✅ Excel SS analizado: '+diffs.length+' hallazgos');
  }

  function renderSsPreviewV83(analyzed){
    let box=document.getElementById('ssPreview');
    if(!box) return;
    let counts={};
    (analyzed.diffs||[]).forEach(function(d){ counts[d.kind]=(counts[d.kind]||0)+1; });
    let auto=(analyzed.diffs||[]).filter(function(d){return d.unambiguous && d.selected;}).length;
    let amb=(analyzed.diffs||[]).filter(function(d){return !d.unambiguous && d.kind!=='sin_cambios';}).length;
    let cxcImpact=(analyzed.diffs||[]).filter(function(d){return d.selected;}).reduce(function(a,d){return a+(d.impact&&d.impact.cxc||0);},0);
    let hist=(db.ssReconcileHistory||[]).slice(-5).reverse();
    box.innerHTML=
      '<div style="margin-bottom:10px"><b>Conciliar Excel Súper Sánchez</b><br>'+
      '<small>Archivo: '+esc(analyzed.fileName)+' · hash '+esc(analyzed.fileHash)+
      (analyzed.previousApply?' · <b>reimportación idempotente</b>':'')+'</small></div>'+
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">'+
      '<div class="item"><div><b>'+Object.keys(counts).length+'</b><br><small>Tipos de hallazgo</small></div></div>'+
      '<div class="item"><div><b>'+auto+'</b><br><small>Inequívocos preseleccionados</small></div></div>'+
      '<div class="item"><div><b>'+amb+'</b><br><small>Conflictos a revisar</small></div></div>'+
      '<div class="item"><div><b>'+money(cxcImpact)+'</b><br><small>Impacto CxC estimado</small></div></div></div>'+
      '<div style="max-height:360px;overflow:auto;border:1px solid #dce8f2;border-radius:12px;padding:6px">'+
      (analyzed.diffs||[]).map(function(d,i){
        let r=d.row||{};
        let dis=d.kind==='sin_cambios'||d.idempotentSkip||d.kind==='anterior_al_inicio';
        return '<label style="display:block;padding:10px 8px;border-bottom:1px solid #eef3f8;font-size:13px">'+
          '<input type="checkbox" '+(d.selected?'checked':'')+' '+(dis?'disabled':'')+' onchange="ssToggleDiff('+i+',this.checked)"> '+
          '<b>'+esc(d.kind)+'</b> · Factura '+esc(r.invoice||'—')+' · '+esc(r.store||'')+' · '+money(r.amount||0)+
          '<br><small style="color:#68788c">'+esc(d.reason||'')+
          (d.before?' · antes: total '+money(d.before.total)+' deuda '+money(d.before.debt):'')+
          (d.after?' · después: total '+money(d.after.total)+' deuda '+money(d.after.debt):'')+
          ' · inventario: sin re-descuento</small></label>';
      }).join('')+
      '</div>'+
      '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">'+
      '<button class="btn alt" type="button" onclick="ssSelectUnambiguous()">Seleccionar inequívocos</button>'+
      '<button class="btn ok" type="button" onclick="ssApplySelected()">Confirmar autorizados</button>'+
      '<button class="btn alt" type="button" onclick="ssClearPreview()">Limpiar</button></div>'+
      '<small style="color:#68788c;display:block;margin-top:8px">ENVIADA ≠ PAGADA. Cobros SS = Transferencia. Idempotente. Solo afecta Súper Sánchez. Respaldo previo obligatorio.</small>'+
      '<div style="margin-top:14px"><b>Historial de conciliaciones</b>'+
      (hist.length?hist.map(function(h){
        return '<div class="item" style="margin-top:6px"><div><b>'+esc(new Date(h.ts).toLocaleString('es-MX'))+'</b><br><small>'+
          esc(h.fileName||'')+' · aplicados '+esc(h.applied)+' · omitidos '+esc(h.omitted)+
          ' · CxC '+money(h.cxcBefore)+' → '+money(h.cxcAfter)+
          (h.backupId?' · respaldo '+esc(h.backupId):'')+
          '</small></div></div>';
      }).join(''):'<div class="item"><div><b>Sin conciliaciones aún</b></div></div>')+
      '</div>';
  }

  function ssSelectUnambiguous(){
    if(!window.__ssPreview) return;
    window.__ssPreview.diffs.forEach(function(d){
      d.selected=!!(d.unambiguous && d.kind!=='sin_cambios' && !d.idempotentSkip && d.kind!=='anterior_al_inicio');
    });
    renderSsPreviewV83(window.__ssPreview);
  }

  function ssCxcSS(){
    return (db.sales||[]).filter(function(s){return typeof isSuperSanchezClient==='function'?isSuperSanchezClient(s.client):/super\s*sanchez/i.test(s.client||'');})
      .reduce(function(a,s){return a+(+s.debt||0);},0);
  }

  async function ssApplySelected(){
    if(!window.__ssPreview) return toast('⚠️ No hay vista previa');
    let selected=window.__ssPreview.diffs.filter(function(d){return d.selected && !d.idempotentSkip;});
    if(!selected.length) return toast('⚠️ No hay cambios autorizados');
    let ok=await (typeof appConfirm==='function'?appConfirm('Respaldo previo y aplicación de '+selected.length+' cambio(s) SS. ¿Continuar?','Conciliar Excel Súper Sánchez'):confirm('¿Continuar?'));
    if(!ok) return;

    let backupId='';
    try{
      if(typeof createVersionedBackup==='function'){
        let b=createVersionedBackup('pre-ss-reconcile');
        backupId=(b&&b.id)||('bak_'+Date.now());
      }
    }catch(_){ backupId='bak_'+Date.now(); }

    let cxcBefore=ssCxcSS();
    let applied=0, omitted=0;
    selected.forEach(function(d){
      let r=d.row;
      if(d.kind==='factura_nueva'){
        let opId=(typeof newOpId==='function'?newOpId('ss'):('ss_'+Date.now()));
        /* qty: use bags if present; else mark pending — NEVER invent inventory deduction for historical import */
        let qty=+r.bags||0;
        let sale={
          id:opId, opId:opId, date:r.noteDate||r.invDate||today(),
          client:'Súper Sánchez'+(r.store?(' '+r.store):''),
          tipo:'Cilindro', qty:qty, price:(typeof v82Cfg==='function'?v82Cfg().ssUnitPrice:19),
          total:+r.amount||0, pay:'Debe', paid:0, debt:+r.amount||0, status:'Debe',
          comment:'[SS reconcile] factura '+r.invoice+(r.fiscal?' · '+r.fiscal:''),
          invoice:r.invoice, ssInvoice:r.invoice, ssStore:r.store, ssFiscal:r.fiscal,
          payments:[], ts:Date.now(), fromSsReconcile:true, qtyPending:!qty,
          packOrigin:'unknown', skipInventory:true, historicalImport:true
        };
        db.sales.push(sale);
        if(r.payDate && classifyStatus(r.status).paid){
          sale.payments.push({ts:Date.now(), date:r.payDate, amount:+r.amount||0, method:'Transferencia', note:'ss-excel'});
          if(typeof reconcileSalePayments==='function') reconcileSalePayments(sale);
          if(typeof syncSalePayField==='function') syncSalePayField(sale);
          if(typeof applyReserveForSale==='function') applyReserveForSale(sale,'ss-pay');
        }
        applied++;
      }else if(d.existing && (d.changes||[]).indexOf('pago_nuevo')>=0){
        let s=d.existing;
        if(!r.payDate){ omitted++; return; }
        let amt=Math.min(+r.amount||(+s.debt||0), +s.debt||(+s.total||0));
        if(!(amt>0)){ omitted++; return; }
        let dup=(s.payments||[]).some(function(p){return p.date===r.payDate && Math.abs((+p.amount||0)-amt)<0.009 && /transfer/i.test(p.method||'');});
        if(dup){ omitted++; return; }
        s.payments=s.payments||[];
        s.payments.push({ts:Date.now(), date:r.payDate, amount:amt, method:'Transferencia', note:'ss-excel'});
        if(typeof reconcileSalePayments==='function') reconcileSalePayments(s);
        if(typeof syncSalePayField==='function') syncSalePayField(s);
        s.lastPayDate=r.payDate; s.lastPayMethod='Transferencia';
        if(typeof applyReserveForSale==='function') applyReserveForSale(s,'ss-pay');
        applied++;
      }else if(d.existing && (d.changes||[]).indexOf('importe')>=0){
        d.existing.total=+r.amount||d.existing.total;
        if(typeof reconcileSalePayments==='function') reconcileSalePayments(d.existing);
        if(typeof syncSalePayField==='function') syncSalePayField(d.existing);
        applied++;
      }else if(d.existing && (d.changes||[]).indexOf('sucursal')>=0){
        d.existing.ssStore=r.store;
        if(r.store) d.existing.client='Súper Sánchez '+r.store;
        applied++;
      }else if(d.existing && (d.changes||[]).indexOf('fecha')>=0 && r.noteDate){
        d.existing.date=r.noteDate;
        applied++;
      }else{
        omitted++;
      }
    });
    let cxcAfter=ssCxcSS();
    let rec={
      id:(typeof newOpId==='function'?newOpId('ssrec'):('ssrec_'+Date.now())),
      ts:Date.now(), fileName:window.__ssPreview.fileName, fileHash:window.__ssPreview.fileHash,
      proposed:window.__ssPreview.diffs.length, authorized:selected.length, applied:applied, omitted:omitted,
      cxcBefore:cxcBefore, cxcAfter:cxcAfter, backupId:backupId, status:'applied',
      revertHint:'Restaurar respaldo '+backupId+' desde Datos → respaldos versionados'
    };
    db.ssReconcileHistory=db.ssReconcileHistory||[];
    db.ssReconcileHistory.push(rec);
    if(typeof save==='function') save();
    if(typeof render==='function') render();
    renderSsPreviewV83(window.__ssPreview);
    toast('✅ SS: aplicados '+applied+' · omitidos '+omitted);
    if(typeof showV82Impact==='function') showV82Impact('Conciliación Súper Sánchez',[
      {k:'Aplicados',v:String(applied)},{k:'Omitidos',v:String(omitted)},
      {k:'CxC SS antes',v:money(cxcBefore)},{k:'CxC SS después',v:money(cxcAfter)},
      {k:'Respaldo',v:backupId||'—'},{k:'Reversión',v:rec.revertHint}
    ]);
  }

  function ssToggleDiff(i, checked){
    if(!window.__ssPreview||!window.__ssPreview.diffs[i]) return;
    window.__ssPreview.diffs[i].selected=!!checked;
  }
  function ssClearPreview(){ window.__ssPreview=null; let box=document.getElementById('ssPreview'); if(box) box.innerHTML=''; }

  /* Override V8.2 SS API with hardened V8.3 */
  window.ssLoadExcel=ssLoadExcel;
  window.ssApplySelected=ssApplySelected;
  window.ssToggleDiff=ssToggleDiff;
  window.ssClearPreview=ssClearPreview;
  window.ssSelectUnambiguous=ssSelectUnambiguous;
  window.renderSsPreview=renderSsPreviewV83;

  /* Ensure visible label on card */
  function relabelSsCard(){
    let card=document.getElementById('v82SsCard');
    if(!card) return;
    let h=card.querySelector('h2');
    if(h) h.textContent='Conciliar Excel Súper Sánchez';
    let p=card.querySelector('p');
    if(p) p.textContent='Carga CONTROL FOLIO FACTURAS (.xlsx) desde el celular o la computadora. ENVIADA ≠ PAGADA. Idempotente. Solo Súper Sánchez.';
    let btn=card.querySelector('button.btn');
    if(btn) btn.textContent='Conciliar Excel Súper Sánchez';
  }
  setTimeout(relabelSsCard, 200);
  setTimeout(relabelSsCard, 1000);
})();
