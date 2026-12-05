/* ===== V8.3 Conciliar Excel Súper Sánchez — reglas r4, idempotente, aislado ===== */
(function v83SsExcel(){
  const SS_APP_START='2026-05-01';
  const SS_REF={pendingInvoices:35, pendingBags:685, ssDebt:13015, regDebt:930, totalDebt:13945};
  const SS_UNIT=19;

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
    return '';
  }

  function fileHash(buf){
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

  function pickSsSheet(wb){
    let sheets=wb.worksheets||[];
    let byName=sheets.find(function(ws){ return /super\s*sanchez|s[uú]per\s*s[aá]nchez/i.test(ws.name||''); });
    if(byName) return {sheet:byName, how:'nombre Súper Sánchez'};
    let byHint=sheets.find(function(ws){ return /folio|control|factura|jalpa|nacajuca/i.test(ws.name||''); });
    if(byHint) return {sheet:byHint, how:'nombre afín ('+byHint.name+')'};
    return {sheet:sheets[0]||null, how:'primera hoja (sin hoja SS explícita)'};
  }

  function deriveBags(amount, bags){
    let b=+bags||0;
    if(b>0) return {bags:b, derived:false};
    let amt=+amount||0;
    if(amt>0 && Math.abs(amt % SS_UNIT)<0.009){
      return {bags:Math.round(amt/SS_UNIT), derived:true};
    }
    return {bags:0, derived:false, ambiguous:amt>0};
  }

  function findExistingSale(invoice, fiscal){
    let sales=(db.sales||[]).filter(function(s){ return typeof isSuperSanchezClient==='function'?isSuperSanchezClient(s.client):/super\s*sanchez|\bss\d/i.test(s.client||''); });
    let inv=String(invoice||'').trim();
    let fis=String(fiscal||'').trim();
    for(let s of sales){
      if(inv && (String(s.invoice||'')===inv || String(s.ssInvoice||'')===inv || String(s.factura||'')===inv)) return s;
      if(fis && (String(s.ssFiscal||'')===fis || String(s.fiscal||'')===fis)) return s;
      let m=String(s.comment||'').match(/(?:factura|folio)\s*([A-Za-z0-9\-]+)/i);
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

  /** r4: ENVIADA ≠ PAGADA, pero fecha de pago válida SÍ cuenta como cobro */
  function hasRecognizablePayment(row, st){
    if(st.cancel) return false;
    /* No inventar fechas: solo si Excel trae fecha de pago real */
    return !!row.payDate;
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
      if(!row.noteDate && !row.invDate){
        return {kind:'sin_fecha_historica', unambiguous:false, selected:false, row:row, existing:null,
          reason:'Sin fecha de nota ni factura — no usar fecha actual como sustituto',
          impact:{cxc:0, inventory:0}};
      }
      let bagInfo=deriveBags(row.amount, row.bags);
      if(bagInfo.ambiguous){
        return {kind:'factura_nueva_cantidad_ambigua', unambiguous:false, selected:false, row:row, existing:null,
          reason:'Factura nueva sin cantidad y monto no divisible entre $'+SS_UNIT+' — revisión',
          impact:{cxc:+row.amount||0, inventory:0}};
      }
      let impactAmt=+row.amount||0;
      let after={date:row.noteDate||row.invDate, total:impactAmt, pay:'Debe', paid:0, debt:impactAmt, store:row.store, bags:bagInfo.bags};
      let reason='Factura SS no encontrada en la app';
      if(bagInfo.derived) reason+=' · cantidad derivada de importe/$'+SS_UNIT;
      let kind='factura_nueva';
      if(hasRecognizablePayment(row, st)){
        after.paid=impactAmt; after.debt=0; after.status='Pagado'; after.payDate=row.payDate;
        kind='factura_nueva+pago';
        reason+=' · con fecha de pago válida (cobro Transferencia)';
      }else if(st.sent){
        reason+=' · ENVIADA sin fecha de pago → queda a crédito';
      }
      return {kind:kind, unambiguous:true, selected:true, row:row, existing:null,
        before:null, after:after, reason:reason,
        impact:{cxc:after.debt, inventory:0, note:'Sin descuento de inventario histórico automático'}};
    }

    let changes=[], reasons=[];
    let before={total:+existing.total||0, paid:+existing.paid||0, debt:+existing.debt||0, date:existing.date, store:existing.ssStore||'', status:existing.status, qty:+existing.qty||0};
    let after=Object.assign({}, before);

    if(Math.abs((+existing.total||0)-(+row.amount||0))>0.009){
      changes.push('importe'); after.total=+row.amount||0; reasons.push('Importe Excel ≠ venta');
      /* consistency: if qty known and price 19, flag mismatch */
      let expectQty=deriveBags(row.amount, row.bags);
      if(expectQty.bags && before.qty && expectQty.bags!==before.qty){
        changes.push('cantidad_inconsistente');
        reasons.push('Cantidad/importe inconsistentes — revisar');
      }
    }
    if(row.store && nt(existing.ssStore||'')!==nt(row.store) && nt(existing.client||'').indexOf(nt(row.store))<0){
      changes.push('sucursal'); after.store=row.store; reasons.push('Sucursal distinta');
    }
    if(row.noteDate && existing.date && row.noteDate!==existing.date){
      changes.push('fecha'); after.date=row.noteDate; reasons.push('Fecha de nota distinta');
    }

    if(hasRecognizablePayment(row, st)){
      if(st.sent && !st.paid) reasons.push('ENVIADA con fecha de pago válida → cobro reconocido');
      let already=(existing.payments||[]).some(function(p){
        return p.date===row.payDate && Math.abs((+p.amount||0)-(+row.amount||0))<0.009 && /transfer/i.test(p.method||'');
      });
      let debt=+existing.debt||0;
      if(already){
        reasons.push('Pago ya registrado — no duplicar');
      }else if(debt<=0.009){
        changes.push('pago_sobre_saldado');
        reasons.push('Excel indica pago pero saldo pendiente es 0 — no generar cobro ficticio');
      }else{
        changes.push('pago_nuevo');
        let payAmt=Math.min(+row.amount||debt, debt);
        after.paid=(+existing.paid||0)+payAmt;
        after.debt=Math.max(0, (+existing.total||after.total)-after.paid);
        after.status=after.debt>0.009?'Parcial':'Pagado';
        reasons.push('Pago por transferencia según Excel (columna fecha de pago)');
      }
    }else if(st.sent){
      reasons.push('ENVIADA sin fecha de pago — no implica cobro');
    }else if(st.paid && !row.payDate){
      return {kind:'pago_sin_fecha', unambiguous:false, selected:false, row:row, existing:existing, changes:changes, before:before, after:after,
        reason:'Estatus pagado sin fecha de pago en Excel — no inventar fecha', impact:{cxc:0, inventory:0}};
    }

    if(row.related) changes.push('relacionada');

    if(!changes.length){
      return {kind:'sin_cambios', unambiguous:true, selected:false, row:row, existing:existing, before:before, after:before,
        reason:reasons.join(' · ')||'Coincide con registro existente', impact:{cxc:0, inventory:0}};
    }

    let blocked=changes.indexOf('pago_sobre_saldado')>=0 || changes.indexOf('cantidad_inconsistente')>=0;
    let amb=blocked || (/relacionada|fecha/.test(changes.join('+')) && changes.indexOf('pago_nuevo')<0 && changes.indexOf('factura_nueva')<0);
    let cxcDelta=0;
    if(changes.indexOf('pago_nuevo')>=0) cxcDelta=-(Math.min(+row.amount||(+existing.debt||0), +existing.debt||0));
    else if(changes.indexOf('importe')>=0) cxcDelta=(+after.total||0)-(+before.total||0);
    return {
      kind:changes.join('+'), unambiguous:!amb && changes.indexOf('relacionada')<0 && !blocked,
      selected:!amb && changes.indexOf('relacionada')<0 && !blocked,
      row:row, existing:existing, changes:changes, before:before, after:after,
      reason:reasons.join(' · ')||changes.join(', '),
      impact:{cxc:cxcDelta, inventory:0, note:'No re-descontar hielo de ventas históricas'}
    };
  }

  async function ssLoadExcel(file){
    if(!file) return;
    let stEl=document.getElementById('ssExcelStatus');
    try{
      if(stEl) stEl.textContent='Cargando lector Excel…';
      if(typeof ensureExcelJS==='function') await ensureExcelJS(20000);
    }catch(e){
      if(stEl) stEl.textContent='ExcelJS no disponible: '+(e&&e.message||e);
      toast('⚠️ ExcelJS local no disponible. Verifica que vendor/exceljs.min.js esté desplegado.');
      return;
    }
    if(typeof ExcelJS==='undefined'){
      if(stEl) stEl.textContent='ExcelJS undefined tras carga';
      toast('⚠️ ExcelJS local no disponible');
      return;
    }
    if(!/\.xlsx$/i.test(file.name||'') && file.type && file.type.indexOf('sheet')<0 && file.type!=='application/octet-stream'){
      toast('⚠️ Archivo no reconocido como .xlsx');
      if(stEl) stEl.textContent='Archivo inválido: se espera .xlsx';
      return;
    }
    if(typeof ensureV82Schema==='function') ensureV82Schema(db);
    let buf;
    try{ buf=await file.arrayBuffer(); }
    catch(e){ toast('⚠️ No se pudo leer el archivo'); if(stEl) stEl.textContent='Lectura fallida'; return; }
    if(!buf || !buf.byteLength){ toast('⚠️ Archivo vacío o dañado'); return; }
    let fh=fileHash(buf);
    let hist=(db.ssReconcileHistory||[]);
    let prev=hist.filter(function(h){return h.fileHash===fh && h.status==='applied';}).pop();
    let wb=new ExcelJS.Workbook();
    try{ await wb.xlsx.load(buf); }
    catch(e){
      toast('⚠️ Excel dañado o no procesable');
      if(stEl) stEl.textContent='Error al parsear xlsx: '+(e&&e.message||e);
      return;
    }
    let picked=pickSsSheet(wb);
    let sheet=picked.sheet;
    if(!sheet) return toast('⚠️ Excel sin hojas');
    if(stEl) stEl.textContent='Hoja: '+(sheet.name||'?')+' ('+picked.how+') · leyendo…';

    let payDateCarry='';
    let payCarryInvoice='';
    let payColIdx=-1;
    let invColIdx=-1;
    let header=[];
    let rows=[];
    sheet.eachRow(function(row, rowNumber){
      let vals=row.values.slice(1).map(function(v){
        if(v && typeof v==='object' && v.result!=null) return v.result;
        if(v && typeof v==='object' && v.text!=null) return v.text;
        if(v && typeof v==='object' && v.richText) return v.richText.map(function(x){return x.text;}).join('');
        return v;
      });
      if(rowNumber===1 || (!header.length && vals.some(function(v){return /factura|importe|estatus|tienda/i.test(String(v||''));}))){
        if(!header.length){
          header=vals.map(function(h){return String(h||'').trim();});
          payColIdx=header.findIndex(function(h){return /fecha\s*de\s*pago|fecha\s*pago/i.test(h);});
          invColIdx=header.findIndex(function(h){return /n[uú]mero\s*de\s*factura|factura|folio/i.test(h);});
          /* Prefer column O (index 14) if header matches weakly */
          if(payColIdx<0 && header.length>=15 && /fecha/i.test(header[14]||'')) payColIdx=14;
          return;
        }
      }
      if(!header.length) return;
      let obj={}; header.forEach(function(h,i){ obj[h]=vals[i]; });
      obj.__row=rowNumber;
      let invNow=invColIdx>=0?String(vals[invColIdx]==null?'':vals[invColIdx]).trim():'';
      if(payColIdx>=0){
        let rawPay=vals[payColIdx];
        let parsed=excelDate(rawPay, '');
        if(parsed){
          payDateCarry=parsed;
          payCarryInvoice=invNow||payCarryInvoice;
        }else if((rawPay==null||rawPay==='') && payDateCarry){
          /* Solo arrastrar fecha de celdas combinadas DENTRO de la misma factura */
          if(!invNow || invNow===payCarryInvoice){
            obj[header[payColIdx]]=payDateCarry;
          }else{
            payDateCarry='';
            payCarryInvoice=invNow;
          }
        }
      }
      if(invNow) payCarryInvoice=payCarryInvoice||invNow;
      rows.push(obj);
    });

    if(!header.length){
      toast('⚠️ No se reconocieron encabezados del Excel');
      if(stEl) stEl.textContent='Encabezados no detectados';
      return;
    }

    let parsed=rows.map(function(r){
      let invoice=String(ssPick(r,['Número de factura','Numero de factura','Factura','Folio','No factura'])||'').trim();
      let store=String(ssPick(r,['Tienda','Sucursal','Store'])||'').trim();
      let amount=+ssPick(r,['Importe','Monto','Total'])||0;
      let bags=+ssPick(r,['Bolsas','Cantidad','Piezas','Qty'])||0;
      let status=String(ssPick(r,['Estatus','Estatus administrativo','Estado'])||'').trim();
      let noteDate=excelDate(ssPick(r,['Fecha de nota','Fecha nota','Fecha entrega']), '');
      let invDate=excelDate(ssPick(r,['Fecha de factura','Fecha factura']), '');
      let payDate=excelDate(ssPick(r,['Fecha de pago','Fecha pago','Pago']), '');
      if(!noteDate) noteDate=invDate;
      let fiscal=String(ssPick(r,['Folio fiscal','UUID'])||'').trim();
      let related=String(ssPick(r,['Facturas relacionadas','Relacionadas','Sustituta'])||'').trim();
      return {invoice, store, amount, bags, status, noteDate, invDate, payDate, fiscal, related, client:'Súper Sánchez', raw:r};
    });

    let diffs=parsed.map(function(row){
      if(!row.invoice && !row.amount) return null;
      let existing=findExistingSale(row.invoice, row.fiscal);
      return proposeDiff(row, existing);
    }).filter(Boolean);

    if(prev){
      diffs.forEach(function(d){
        if(d.kind==='factura_nueva' || d.kind.indexOf('factura_nueva')===0 || (d.changes||[]).indexOf('pago_nuevo')>=0){
          d.idempotentSkip=true; d.selected=false; d.unambiguous=true;
          d.reason=(d.reason||'')+' · Ya aplicado en conciliación '+prev.id;
        }
      });
    }

    let analyzed={
      fileName:file.name, fileHash:fh, header:header, rows:parsed, diffs:diffs, ts:Date.now(),
      sheetName:sheet.name, sheetHow:picked.how, refCut:SS_REF, previousApply:prev||null
    };
    window.__ssPreview=analyzed;
    renderSsPreviewV83(analyzed);
    if(stEl) stEl.textContent='Analizado: '+diffs.length+' hallazgos · hoja '+sheet.name;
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
      '<div style="margin-bottom:10px"><b>Conciliación Súper Sánchez</b><br>'+
      '<small>Archivo: '+esc(analyzed.fileName)+' · hash '+esc(analyzed.fileHash)+
      ' · hoja '+esc(analyzed.sheetName||'')+' ('+esc(analyzed.sheetHow||'')+')'+
      (analyzed.previousApply?' · <b>reimportación idempotente</b>':'')+'</small></div>'+
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">'+
      '<div class="item"><div><b>'+(analyzed.rows||[]).length+'</b><br><small>Facturas analizadas</small></div></div>'+
      '<div class="item"><div><b>'+(counts.sin_cambios||0)+'</b><br><small>Sin discrepancias</small></div></div>'+
      '<div class="item"><div><b>'+auto+'</b><br><small>Inequívocos preseleccionados</small></div></div>'+
      '<div class="item"><div><b>'+amb+'</b><br><small>Conflictos a revisar</small></div></div>'+
      '<div class="item"><div><b>'+money(cxcImpact)+'</b><br><small>Impacto CxC estimado</small></div></div>'+
      '<div class="item"><div><b>'+money(ssCxcSS())+'</b><br><small>CxC SS actual</small></div></div></div>'+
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
      '<small style="color:#68788c;display:block;margin-top:8px">ENVIADA ≠ PAGADA, pero fecha de pago válida sí cuenta. Cobros SS = Transferencia. Idempotente. Respaldo previo obligatorio.</small>'+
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
    return (db.sales||[]).filter(function(s){return typeof isSuperSanchezClient==='function'?isSuperSanchezClient(s.client):/super\s*sanchez|\bss\d/i.test(s.client||'');})
      .reduce(function(a,s){return a+(+s.debt||0);},0);
  }

  async function ssApplySelected(){
    if(!window.__ssPreview) return toast('⚠️ No hay vista previa');
    let selected=window.__ssPreview.diffs.filter(function(d){return d.selected && !d.idempotentSkip;});
    if(!selected.length) return toast('⚠️ No hay cambios autorizados');
    let ok=await (typeof appConfirm==='function'?appConfirm('Respaldo previo y aplicación de '+selected.length+' cambio(s) SS. ¿Continuar?','Conciliación Súper Sánchez'):confirm('¿Continuar?'));
    if(!ok) return;

    /* Respaldo obligatorio: si falla, DETENER */
    let backupId='';
    let backupOk=false;
    try{
      if(typeof createVersionedBackup==='function'){
        let b=createVersionedBackup(db,'pre-ss-reconcile',{silent:false});
        if(typeof b==='string' && b){ backupId=b; backupOk=true; }
        else if(b && b.id){ backupId=b.id; backupOk=true; }
        else if(b){ backupId=String(b); backupOk=true; }
      }
    }catch(e){
      backupOk=false;
      toast('⛔ Respaldo falló — conciliación detenida: '+(e&&e.message||e));
      return;
    }
    if(!backupOk){
      toast('⛔ Respaldo previo no creado — conciliación detenida');
      return;
    }

    let cxcBefore=ssCxcSS();
    let applied=0, omitted=0;
    let affected=[];

    selected.forEach(function(d){
      let r=d.row;
      let changes=d.changes||[];
      if(d.kind==='factura_nueva' || d.kind.indexOf('factura_nueva')===0){
        let opId=(typeof newOpId==='function'?newOpId('ss'):('ss_'+Date.now()+'_'+Math.random().toString(36).slice(2,6)));
        let bagInfo=deriveBags(r.amount, r.bags);
        let qty=bagInfo.bags||0;
        let saleDate=r.noteDate||r.invDate;
        if(!saleDate){ omitted++; return; }
        let sale={
          id:opId, opId:opId, date:saleDate,
          client:'Súper Sánchez'+(r.store?(' '+r.store):''),
          tipo:'Cilindro', qty:qty, price:SS_UNIT,
          total:+r.amount||0, pay:'Debe', paid:0, debt:+r.amount||0, status:'Debe',
          comment:'[SS reconcile] factura '+r.invoice+(r.fiscal?' · '+r.fiscal:''),
          invoice:r.invoice, ssInvoice:r.invoice, ssStore:r.store, ssFiscal:r.fiscal,
          payments:[], ts:Date.now(), fromSsReconcile:true, qtyPending:!qty,
          packOrigin:'unknown', skipInventory:true, historicalImport:true
        };
        db.sales.push(sale);
        if(hasRecognizablePayment(r, classifyStatus(r.status))){
          sale.payments.push({ts:Date.now(), date:r.payDate, amount:+r.amount||0, method:'Transferencia', note:'ss-excel'});
          if(typeof reconcileSalePayments==='function') reconcileSalePayments(sale);
          if(typeof syncSalePayField==='function') syncSalePayField(sale);
          if(typeof applyReserveForSale==='function') applyReserveForSale(sale,'ss-pay');
        }
        affected.push({op:'create', id:opId, invoice:r.invoice, before:null, after:{total:sale.total,debt:sale.debt}});
        applied++;
        return;
      }

      if(!d.existing){ omitted++; return; }
      let s=d.existing;
      let beforeSnap={total:s.total, paid:s.paid, debt:s.debt, date:s.date, store:s.ssStore};
      let did=false;

      /* Aplicar TODAS las correcciones seleccionadas (no excluyentes) */
      if(changes.indexOf('pago_nuevo')>=0){
        if(!r.payDate){ /* skip pay */ }
        else{
          let amt=Math.min(+r.amount||(+s.debt||0), +s.debt||0);
          if(amt>0){
            let dup=(s.payments||[]).some(function(p){return p.date===r.payDate && Math.abs((+p.amount||0)-amt)<0.009 && /transfer/i.test(p.method||'');});
            if(!dup){
              s.payments=s.payments||[];
              s.payments.push({ts:Date.now(), date:r.payDate, amount:amt, method:'Transferencia', note:'ss-excel'});
              if(typeof reconcileSalePayments==='function') reconcileSalePayments(s);
              if(typeof syncSalePayField==='function') syncSalePayField(s);
              s.lastPayDate=r.payDate; s.lastPayMethod='Transferencia';
              if(typeof applyReserveForSale==='function') applyReserveForSale(s,'ss-pay');
              did=true;
            }
          }
        }
      }
      if(changes.indexOf('importe')>=0){
        let newTotal=+r.amount||s.total;
        s.total=newTotal;
        if(typeof reconcileSalePayments==='function') reconcileSalePayments(s);
        /* verificar consistencia post */
        let paidSum=(s.payments||[]).reduce(function(a,p){return a+(+p.amount||0);},0);
        s.paid=paidSum;
        s.debt=Math.max(0, newTotal-paidSum);
        if(typeof syncSalePayField==='function') syncSalePayField(s);
        did=true;
      }
      if(changes.indexOf('sucursal')>=0){
        s.ssStore=r.store;
        if(r.store) s.client='Súper Sánchez '+r.store;
        did=true;
      }
      if(changes.indexOf('fecha')>=0 && r.noteDate){
        s.date=r.noteDate;
        did=true;
      }
      if(changes.indexOf('pago_sobre_saldado')>=0 || changes.indexOf('cantidad_inconsistente')>=0){
        /* never auto-apply these */
        omitted++;
        return;
      }
      if(did){
        affected.push({op:'update', id:s.id||s.opId, invoice:r.invoice, before:beforeSnap, after:{total:s.total,paid:s.paid,debt:s.debt,date:s.date,store:s.ssStore}});
        applied++;
      }else omitted++;
    });

    let cxcAfter=ssCxcSS();
    let rec={
      id:(typeof newOpId==='function'?newOpId('ssrec'):('ssrec_'+Date.now())),
      ts:Date.now(), fileName:window.__ssPreview.fileName, fileHash:window.__ssPreview.fileHash,
      sheetName:window.__ssPreview.sheetName,
      proposed:window.__ssPreview.diffs.length, authorized:selected.length, applied:applied, omitted:omitted,
      cxcBefore:cxcBefore, cxcAfter:cxcAfter, backupId:backupId, status:'applied',
      affected:affected,
      revertHint:'Restaurar respaldo '+backupId+' desde Datos → respaldos versionados (preserva ops posteriores si se hace merge)'
    };
    db.ssReconcileHistory=db.ssReconcileHistory||[];
    db.ssReconcileHistory.push(rec);
    if(typeof save==='function') save();
    if(typeof render==='function') render();
    /* mark preview as applied for idempotent UI */
    window.__ssPreview.previousApply=rec;
    window.__ssPreview.diffs.forEach(function(d){
      if(d.selected){ d.idempotentSkip=true; d.selected=false; }
    });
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

  window.ssLoadExcel=ssLoadExcel;
  window.ssApplySelected=ssApplySelected;
  window.ssToggleDiff=ssToggleDiff;
  window.ssClearPreview=ssClearPreview;
  window.ssSelectUnambiguous=ssSelectUnambiguous;
  window.renderSsPreview=renderSsPreviewV83;
  window.__v83SsR4={pickSsSheet:pickSsSheet, hasRecognizablePayment:hasRecognizablePayment, deriveBags:deriveBags, SS_UNIT:SS_UNIT};

  function relabelSsCard(){
    let card=document.getElementById('v82SsCard');
    if(!card) return;
    let h=card.querySelector('h2');
    if(h) h.textContent='Conciliación Súper Sánchez';
    let p=card.querySelector('p');
    if(p) p.textContent='Carga CONTROL FOLIO FACTURAS (.xlsx) desde el celular o la computadora. ENVIADA con fecha de pago válida sí cuenta. Idempotente.';
    let btn=document.getElementById('ssLoadBtn')||card.querySelector('button.btn');
    if(btn && btn.id!=='ssLoadBtn'){ /* layout patch owns click */ btn.textContent='Cargar Excel'; }
  }
  setTimeout(relabelSsCard, 200);
  setTimeout(relabelSsCard, 1200);
})();
