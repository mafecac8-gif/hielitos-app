/* ===== V8.3 R2 — parche conciliación Excel SS (sin auto-aplicar masivo) =====
 * Causa de 624/270: alias de sucursal marcado como cambio + facturas ya pagadas
 * tratadas como hallazgos accionables; pre-mayo mezclado en la lista.
 * Este parche redefine matching, categorías y UI sobre v83_ss_excel.js.
 */
(function v83SsExcelFixR2(){
  var SS_APP_START='2026-05-01';
  var SS_UNIT=19;

  function esc(s){ return (typeof escHtmlV83==='function'?escHtmlV83:String)(s); }
  function money(n){ try{ return (typeof window.money==='function')?window.money(n):('$'+Number(n||0).toFixed(2)); }catch(_){ return String(n); } }
  function nt(s){ return (typeof normalizeText==='function'?normalizeText(String(s||'')):String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')); }

  function storeKey(s){
    var t=nt(s).replace(/^super\s+sanchez\s+/,'').replace(/^super\s+/,'').replace(/^ss\s*/, 'ss');
    t=t.replace(/\s+/g,'').replace(/[^a-z0-9]/g,'');
    /* SS4 ↔ nacajuca4, ss10jalpa ↔ jalpa10 */
    t=t.replace(/^ss(?=\d)/,'ss');
    return t;
  }
  function storesMatch(excelStore, client, ssStore){
    if(!excelStore) return true;
    var a=storeKey(excelStore);
    var b=storeKey(ssStore||'');
    var c=storeKey(client||'');
    if(a && (a===b || a===c)) return true;
    if(a && c && (c.indexOf(a)>=0 || a.indexOf(c)>=0)) return true;
    /* SS4 vs nacajuca4 / jalpa */
    var num=(a.match(/(\d+)/)||[])[1];
    if(num && (c==='ss'+num || c.indexOf(num)>=0 || b.indexOf(num)>=0)) return true;
    return false;
  }

  function controlFolioFromComment(comment){
    var m=String(comment||'').match(/(?:factura|folio)\s*#?\s*([0-9]+)/i);
    return m?String(m[1]):'';
  }

  function findExistingSaleR2(invoice, fiscal){
    var sales=(db.sales||[]).filter(function(s){
      return typeof isSuperSanchezClient==='function'?isSuperSanchezClient(s.client):/super\s*sanchez|\bss\d/i.test(s.client||'');
    });
    var inv=String(invoice||'').trim();
    var fis=String(fiscal||'').trim();
    for(var i=0;i<sales.length;i++){
      var s=sales[i];
      if(inv && (String(s.invoice||'')===inv || String(s.ssInvoice||'')===inv || String(s.factura||'')===inv)) return s;
      if(fis && fis.length>8 && (String(s.ssFiscal||'')===fis || String(s.fiscal||'')===fis)) return s;
      var cf=controlFolioFromComment(s.comment);
      if(inv && cf && cf===inv) return s;
    }
    return null;
  }

  function classifyStatus(status){
    var st=nt(status);
    return {
      paid:/pagad|cobrad|liquid/.test(st),
      sent:/enviad/.test(st),
      cancel:/cancel|sustitu|anul/.test(st),
      credit:/credito|por\s*cobrar|pendiente|debe/.test(st)
    };
  }
  function hasRecognizablePayment(row, st){
    if(st.cancel) return false;
    return !!row.payDate;
  }
  function deriveBags(amount, bags){
    var b=+bags||0;
    if(b>0) return {bags:b, derived:false};
    var amt=+amount||0;
    if(amt>0 && Math.abs(amt % SS_UNIT)<0.009) return {bags:Math.round(amt/SS_UNIT), derived:true};
    return {bags:0, derived:false, ambiguous:amt>0};
  }

  function categoryOf(d){
    if(!d) return 'other';
    if(d.kind==='anterior_al_inicio') return 'excluded_pre_start';
    if(d.kind==='sin_cambios' || d.kind==='ya_conciliada' || d.idempotentSkip) return 'already_ok';
    if(d.kind==='factura_nueva' || d.kind.indexOf('factura_nueva')===0) return 'new_invoice';
    if((d.changes||[]).indexOf('pago_nuevo')>=0 || d.kind==='pago_nuevo') return 'new_payment';
    if(d.kind==='cancelacion_o_sustitucion' || d.kind==='pago_sin_fecha' || d.kind==='pago_sobre_saldado' || (d.changes||[]).indexOf('pago_sobre_saldado')>=0) return 'conflict';
    if(d.kind==='sin_fecha_historica' || d.kind==='factura_nueva_cantidad_ambigua') return 'conflict';
    if(!d.unambiguous) return 'conflict';
    if(d.changes && d.changes.length) return 'real_correction';
    return 'other';
  }

  function proposeDiffR2(row, existing){
    var st=classifyStatus(row.status);
    if(st.cancel){
      return {kind:'cancelacion_o_sustitucion', category:'conflict', unambiguous:false, selected:false, row:row, existing:existing||null,
        reason:'Factura cancelada/sustituida — revisión individual', impact:{cxc:0, inventory:0}};
    }
    if(!existing){
      if(row.noteDate && row.noteDate < SS_APP_START){
        return {kind:'anterior_al_inicio', category:'excluded_pre_start', unambiguous:true, selected:false, row:row, existing:null,
          reason:'Anterior al inicio de operación ('+SS_APP_START+') — excluida de importación operativa',
          impact:{cxc:0, inventory:0}};
      }
      if(!row.noteDate && !row.invDate){
        return {kind:'sin_fecha_historica', category:'conflict', unambiguous:false, selected:false, row:row, existing:null,
          reason:'Sin fecha de nota ni factura', impact:{cxc:0, inventory:0}};
      }
      var bagInfo=deriveBags(row.amount, row.bags);
      if(bagInfo.ambiguous){
        return {kind:'factura_nueva_cantidad_ambigua', category:'conflict', unambiguous:false, selected:false, row:row, existing:null,
          reason:'Factura nueva sin cantidad clara', impact:{cxc:+row.amount||0, inventory:0}};
      }
      var after={date:row.noteDate||row.invDate, total:+row.amount||0, pay:'Debe', paid:0, debt:+row.amount||0, store:row.store, bags:bagInfo.bags};
      var reason='Factura SS no encontrada en la app';
      var kind='factura_nueva';
      if(hasRecognizablePayment(row, st)){
        after.paid=+row.amount||0; after.debt=0; after.status='Pagado'; after.payDate=row.payDate;
        kind='factura_nueva+pago'; reason+=' · con fecha de pago válida';
      }else if(st.sent){ reason+=' · ENVIADA sin pago → crédito'; }
      return {kind:kind, category:'new_invoice', unambiguous:true, selected:false, row:row, existing:null, before:null, after:after, reason:reason,
        impact:{cxc:after.debt, inventory:0, note:'Sin descuento de inventario histórico'}};
    }

    var changes=[], reasons=[];
    var before={total:+existing.total||0, paid:+existing.paid||0, debt:+existing.debt||0, date:existing.date, store:existing.ssStore||'', status:existing.status, qty:+existing.qty||0};
    var afterObj=Object.assign({}, before);

    if(Math.abs((+existing.total||0)-(+row.amount||0))>0.009){
      changes.push('importe'); afterObj.total=+row.amount||0; reasons.push('Importe Excel ≠ venta');
    }
    if(row.store && !storesMatch(row.store, existing.client, existing.ssStore)){
      changes.push('sucursal'); afterObj.store=row.store; reasons.push('Sucursal distinta (no alias)');
    }
    if(row.noteDate && existing.date && row.noteDate!==existing.date){
      changes.push('fecha'); afterObj.date=row.noteDate; reasons.push('Fecha de nota distinta');
    }

    var alreadyPaid = (existing.payments||[]).some(function(p){
      if(p && p.__ssDupExcluded) return false;
      if(row.payDate && p.date===row.payDate && Math.abs((+p.amount||0)-(+row.amount||0))<0.009) return true;
      if(/conciliaci[oó]n\s*excel\s*ss/i.test(String(p.note||'')) && Math.abs((+p.amount||0)-(+row.amount||0))<0.009) return true;
      return false;
    }) || ((+existing.debt||0)<=0.009 && (+existing.paid||0)>0);

    if(hasRecognizablePayment(row, st)){
      if(alreadyPaid || (+existing.debt||0)<=0.009){
        reasons.push('Cobro ya registrado o saldo en cero — no duplicar');
      }else{
        changes.push('pago_nuevo');
        var payAmt=Math.min(+row.amount||(+existing.debt||0), +existing.debt||0);
        afterObj.paid=(+existing.paid||0)+payAmt;
        afterObj.debt=Math.max(0, (+existing.total||afterObj.total)-afterObj.paid);
        afterObj.status=afterObj.debt>0.009?'Parcial':'Pagado';
        reasons.push('Pago por transferencia según Excel');
      }
    }else if(st.sent){
      reasons.push('ENVIADA sin fecha de pago — no implica cobro');
    }else if(st.paid && !row.payDate){
      return {kind:'pago_sin_fecha', category:'conflict', unambiguous:false, selected:false, row:row, existing:existing, changes:changes, before:before, after:afterObj,
        reason:'Estatus pagado sin fecha de pago — no inventar fecha', impact:{cxc:0, inventory:0}};
    }

    var hasRelated = !!(row.related && String(row.related).trim() && !/^n\/?a$/i.test(String(row.related).trim()));
    var hasNewPaidInv = !!(row.newPaidInvoice && String(row.newPaidInvoice).trim() && !/^n\/?a$/i.test(String(row.newPaidInvoice).trim()));
    if(hasRelated || hasNewPaidInv){
      /* Sustitución fiscal: si ya hay cobro (directo/relacionada) no es conflicto accionable */
      if(alreadyPaid || hasRecognizablePayment(row, st)){
        reasons.push('Factura relacionada/sustitución con cobro Excel reconocido — sin duplicar');
      }else{
        changes.push('relacionada');
        reasons.push('Factura relacionada sin cobro comprobado — revisar');
      }
    }

    if(!changes.length){
      return {kind:'ya_conciliada', category:'already_ok', unambiguous:true, selected:false, row:row, existing:existing, before:before, after:before,
        reason:reasons.join(' · ')||'Coincide con conciliación histórica', impact:{cxc:0, inventory:0}};
    }

    /* Alias-only / cosmetic: treat as already ok */
    var onlyStore=changes.length===1 && changes[0]==='sucursal';
    if(onlyStore){
      return {kind:'ya_conciliada', category:'already_ok', unambiguous:true, selected:false, row:row, existing:existing, before:before, after:before,
        reason:'Sucursal equivalente / alias — sin cambio operativo', impact:{cxc:0, inventory:0}};
    }

    /* Fecha sola (sin importe/pago nuevo) cuando cobro ya cuadra → already_ok */
    var onlyFecha=changes.length===1 && changes[0]==='fecha';
    if(onlyFecha && (alreadyPaid || Math.abs((+existing.total||0)-(+row.amount||0))<0.009)){
      return {kind:'ya_conciliada', category:'already_ok', unambiguous:true, selected:false, row:row, existing:existing, before:before, after:before,
        reason:'Fecha nota≠app pero importe/cobro ya conciliados — sin cambio operativo', impact:{cxc:0, inventory:0}};
    }

    var blocked=changes.indexOf('pago_sobre_saldado')>=0;
    var amb=blocked || changes.indexOf('relacionada')>=0 || (changes.indexOf('fecha')>=0 && changes.indexOf('pago_nuevo')<0 && changes.indexOf('importe')<0);
    var cxcDelta=0;
    if(changes.indexOf('pago_nuevo')>=0) cxcDelta=-(Math.min(+row.amount||(+existing.debt||0), +existing.debt||0));
    else if(changes.indexOf('importe')>=0) cxcDelta=(+afterObj.total||0)-(+before.total||0);
    var cat=changes.indexOf('pago_nuevo')>=0?'new_payment':(amb?'conflict':'real_correction');
    return {
      kind:changes.join('+'), category:cat, unambiguous:!amb && !blocked,
      selected:false, /* nunca preseleccionar masivo */
      row:row, existing:existing, changes:changes, before:before, after:afterObj,
      reason:reasons.join(' · ')||changes.join(', '),
      impact:{cxc:cxcDelta, inventory:0, note:'No re-descontar hielo histórico'}
    };
  }

  function pickStatus(r){
    /* Prefer administrative STATUS with PAGADA/ENVIADA/CANCELADA, not trailing empty STATUS */
    var keys=Object.keys(r||{});
    var best='';
    keys.forEach(function(k){
      if(!/status|estatus|estado/i.test(k)) return;
      var v=String(r[k]==null?'':r[k]).trim();
      if(/pagad|enviad|cancel|pendiente|credito/i.test(v)) best=v;
    });
    return best;
  }

  function pickControlInvoice(r){
    /* Prefer NO. FACTURA (folio de control operativo) over UUID FOLIO column */
    if(r['NO. FACTURA']!=null && String(r['NO. FACTURA']).trim()!=='') return String(r['NO. FACTURA']).trim();
    if(r['No. Factura']!=null) return String(r['No. Factura']).trim();
    var keys=Object.keys(r||{});
    for(var i=0;i<keys.length;i++){
      if(/^no\.?\s*factura$/i.test(keys[i])) return String(r[keys[i]]||'').trim();
    }
    /* fallback */
    for(var j=0;j<keys.length;j++){
      if(/^factura$/i.test(keys[j]) || /^folio$/i.test(keys[j])){
        var val=String(r[keys[j]]||'').trim();
        if(/^\d+$/.test(val)) return val;
      }
    }
    return '';
  }

  /* Monkey-patch find/propose used by ssLoadExcel via wrapping ssLoadExcel */
  var _origLoad=window.ssLoadExcel;
  if(typeof _origLoad!=='function'){
    console.warn('v83SsExcelFixR2: ssLoadExcel missing');
    return;
  }

  window.ssLoadExcel=async function(file){
    /* Run original parse path but replace diff generation by intercepting render — cleaner: reimplement light wrapper */
    if(!file) return;
    var stEl=document.getElementById('ssExcelStatus');
    try{
      if(stEl) stEl.textContent='Cargando lector Excel…';
      if(typeof ensureExcelJS==='function') await ensureExcelJS(20000);
    }catch(e){
      if(stEl) stEl.textContent='ExcelJS no disponible';
      return toast('⚠️ ExcelJS no disponible');
    }
    if(typeof ExcelJS==='undefined') return toast('⚠️ ExcelJS undefined');
    if(typeof ensureV82Schema==='function') ensureV82Schema(db);
    var buf; try{ buf=await file.arrayBuffer(); }catch(_){ return toast('⚠️ No se pudo leer'); }
    if(!buf||!buf.byteLength) return toast('⚠️ Archivo vacío');
    var fh=(function(buf){var u8=new Uint8Array(buf),h=2166136261;for(var i=0;i<u8.length;i+=97){h^=u8[i];h=Math.imul(h,16777619);}h^=u8.length;return 'fh_'+((h>>>0).toString(16))+'_'+u8.length;})(buf);
    var hist=(db.ssReconcileHistory||[]);
    var prev=hist.filter(function(h){return h.fileHash===fh && h.status==='applied';}).pop();
    var wb=new ExcelJS.Workbook();
    try{ await wb.xlsx.load(buf); }catch(e){ return toast('⚠️ Excel no procesable'); }
    var sheets=wb.worksheets||[];
    var sheet=sheets.find(function(ws){return /super\s*sanchez|s[uú]per\s*s[aá]nchez/i.test(ws.name||'');})||sheets.find(function(ws){return /folio|control|factura/i.test(ws.name||'');})||sheets[0];
    if(!sheet) return toast('⚠️ Excel sin hojas');
    if(stEl) stEl.textContent='Hoja: '+(sheet.name||'?')+' · leyendo…';

    function excelDate(v, mergedCarry){
      if((v==null||v==='') && mergedCarry) return mergedCarry;
      if(v==null||v==='') return '';
      if(v instanceof Date){ var d=new Date(v.getTime()-v.getTimezoneOffset()*60000); return d.toISOString().slice(0,10); }
      if(typeof v==='number'){ var epoch=new Date(Date.UTC(1899,11,30)); var d2=new Date(epoch.getTime()+v*86400000); return d2.toISOString().slice(0,10); }
      if(typeof v==='object' && v.result!=null) return excelDate(v.result, mergedCarry);
      var s=String(v).trim();
      if(!s) return '';
      if(/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0,10);
      var m=s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
      if(m){ var dd=+m[1], mm=+m[2], yy=+m[3]; if(yy<100) yy+=2000; return yy+'-'+String(mm).padStart(2,'0')+'-'+String(dd).padStart(2,'0'); }
      /* Fechas en español / typos frecuentes (AGOSOT, Dic, 1 Dic, 20 agosto 2026) */
      var months={ene:1,enero:1,feb:2,febrero:2,mar:3,marzo:3,abr:4,abril:4,may:5,mayo:5,jun:6,junio:6,jul:7,julio:7,ago:8,agosot:8,agosto:8,sep:9,sept:9,septiembre:9,oct:10,octubre:10,nov:11,noviembre:11,dic:12,diciembre:12};
      var es=s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\./g,' ');
      var em=es.match(/^(\d{1,2})\s+([a-z]+)\s+(\d{2,4})$/) || es.match(/^(\d{1,2})\s+([a-z]+)$/);
      if(em){
        var day=+em[1], mon=months[em[2]], year=em[3]?+em[3]:2026;
        if(year<100) year+=2000;
        if(mon) return year+'-'+String(mon).padStart(2,'0')+'-'+String(day).padStart(2,'0');
      }
      return '';
    }

    function colLettersToIndex(letters){
      var n=0, s=String(letters||'').toUpperCase();
      for(var i=0;i<s.length;i++) n=n*26+(s.charCodeAt(i)-64);
      return n; /* 1-based Excel column */
    }
    /** Mapa fila→fecha de pago SOLO dentro de rangos merge reales de la columna de pago. */
    function buildMergedPayMap(ws, payCol1Based){
      var map={};
      var merges=(ws.model && ws.model.merges) || [];
      merges.forEach(function(str){
        var m=String(str).match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/i);
        if(!m) return;
        var c1=colLettersToIndex(m[1]), c2=colLettersToIndex(m[3]), r1=+m[2], r2=+m[4];
        if(c1!==payCol1Based || c2!==payCol1Based) return;
        var master=ws.getRow(r1).getCell(payCol1Based).value;
        var dt=excelDate(master,'');
        if(!dt) return;
        for(var rr=r1; rr<=r2; rr++) map[rr]=dt;
      });
      return map;
    }

    var payColIdx=-1, header=[], rows=[], headerRowNum=1;
    sheet.eachRow(function(row, rowNumber){
      var vals=row.values.slice(1).map(function(v){
        if(v && typeof v==='object' && v.result!=null) return v.result;
        if(v && typeof v==='object' && v.text!=null) return v.text;
        if(v && typeof v==='object' && v.richText) return v.richText.map(function(x){return x.text;}).join('');
        return v;
      });
      if(rowNumber===1 || (!header.length && vals.some(function(v){return /factura|importe|estatus|tienda|status/i.test(String(v||''));}))){
        if(!header.length){
          header=vals.map(function(h){return String(h||'').trim();});
          payColIdx=header.findIndex(function(h){return /fecha\s*de\s*pago|fecha\s*pago/i.test(h);});
          headerRowNum=rowNumber;
          return;
        }
      }
      if(!header.length) return;
      var obj={}; header.forEach(function(h,i){ obj[h]=vals[i]; });
      obj.__rowNumber=rowNumber;
      rows.push(obj);
    });
    if(!header.length){ toast('⚠️ Encabezados no detectados'); return; }

    var payCol1Based = payColIdx>=0 ? (payColIdx+1) : 15;
    var mergedPay = buildMergedPayMap(sheet, payCol1Based);

    var parsed=rows.map(function(r){
      var invoice=pickControlInvoice(r);
      var store=String(r['TIENDA']||r['Tienda']||r['Sucursal']||'').trim();
      var amount=+(r['IMPORTE']||r['Importe']||r['Monto']||r['Total']||0)||0;
      var bags=+(r['Bolsas']||r['Cantidad']||0)||0;
      var status=pickStatus(r);
      var noteDate=excelDate(r['FECHA NOTA']||r['Fecha de nota']||r['Fecha nota'],'');
      var invDate=excelDate(r['FECHA FACTURA']||r['Fecha de factura']||r['Fecha factura'],'');
      var payRaw=r['FECHA DE PAGO']||r['Fecha de pago']||r['Fecha pago'];
      var payDate=excelDate(payRaw,'') || mergedPay[r.__rowNumber] || '';
      if(!noteDate) noteDate=invDate;
      var fiscal=String(r['FOLIO FISCAL']||r['Folio fiscal']||r['UUID']||'').trim();
      var related=String(r['FOLIO FACTURA RELACIONADA']||r['Facturas relacionadas']||'').trim();
      var newPaidInvoice=String(r['FOLIO NUEVA FACTURA PAGADA']||r['Folio nueva factura pagada']||'').trim();
      return {invoice:invoice, store:store, amount:amount, bags:bags, status:status, noteDate:noteDate, invDate:invDate, payDate:payDate, fiscal:fiscal, related:related, newPaidInvoice:newPaidInvoice, client:'Súper Sánchez', raw:r, __rowNumber:r.__rowNumber, __payFromMerge:!!(!excelDate(payRaw,'') && mergedPay[r.__rowNumber])};
    }).filter(function(row){ return !!(row.invoice || row.amount); });

    /* Segunda pasada: pago válido en factura relacionada / nueva factura pagada */
    var payByInvoice={};
    parsed.forEach(function(row){ if(row.invoice && row.payDate) payByInvoice[String(row.invoice)]=row.payDate; });
    parsed.forEach(function(row){
      if(row.payDate) return;
      var rel=String(row.related||'').trim();
      var neu=String(row.newPaidInvoice||'').trim();
      if(rel && payByInvoice[rel]) row.payDate=payByInvoice[rel];
      else if(neu && payByInvoice[neu]) row.payDate=payByInvoice[neu];
    });

    var diffs=parsed.map(function(row){
      var existing=findExistingSaleR2(row.invoice, row.fiscal);
      var d=proposeDiffR2(row, existing);
      d.category=d.category||categoryOf(d);
      return d;
    });

    if(prev){
      diffs.forEach(function(d){
        if(d.category==='new_invoice' || d.category==='new_payment' || d.category==='real_correction'){
          d.idempotentSkip=true; d.selected=false; d.category='already_ok';
          d.reason=(d.reason||'')+' · Ya aplicado en '+prev.id;
        }
      });
    }

    var analyzed={
      fileName:file.name, fileHash:fh, header:header, rows:parsed, diffs:diffs, ts:Date.now(),
      sheetName:sheet.name, sheetHow:'Súper Sanchez / control folio', previousApply:prev||null,
      uiFilter:'actionable'
    };
    window.__ssPreview=analyzed;
    renderSsPreviewR2(analyzed);
    if(stEl){
      var cats=countCats(diffs);
      stEl.textContent='Analizado '+diffs.length+' · accionables '+(cats.new_invoice+cats.new_payment+cats.real_correction+cats.conflict)+' · ya OK '+cats.already_ok+' · pre-inicio '+cats.excluded_pre_start;
    }
    toast('✅ Excel SS: ver novedades accionables (sin auto-aplicar)');
  };

  function countCats(diffs){
    var c={excluded_pre_start:0, already_ok:0, new_invoice:0, new_payment:0, real_correction:0, conflict:0, other:0};
    (diffs||[]).forEach(function(d){ var k=d.category||categoryOf(d); c[k]=(c[k]||0)+1; });
    return c;
  }

  function renderSsPreviewR2(analyzed){
    var box=document.getElementById('ssPreview');
    if(!box) return;
    var cats=countCats(analyzed.diffs);
    var filter=analyzed.uiFilter||'actionable';
    var actionable=['new_invoice','new_payment','real_correction','conflict'];
    function visible(d){
      var cat=d.category||categoryOf(d);
      if(filter==='all') return true;
      if(filter==='actionable') return actionable.indexOf(cat)>=0;
      return cat===filter;
    }
    var list=(analyzed.diffs||[]).filter(visible);
    var cxcImpact=(analyzed.diffs||[]).filter(function(d){return d.selected;}).reduce(function(a,d){return a+(d.impact&&d.impact.cxc||0);},0);
    var hist=(db.ssReconcileHistory||[]).slice(-5).reverse();
    var tabs=[
      ['actionable','Accionables'],
      ['new_invoice','Nuevas'],
      ['new_payment','Cobros'],
      ['real_correction','Correcciones'],
      ['conflict','Conflictos'],
      ['already_ok','Ya OK'],
      ['excluded_pre_start','Pre 1-may'],
      ['all','Todas']
    ];
    box.innerHTML=
      '<div style="margin-bottom:10px"><b>Conciliación Súper Sánchez</b><br>'+
      '<small>Archivo: '+esc(analyzed.fileName)+' · hoja '+esc(analyzed.sheetName||'')+
      (analyzed.previousApply?' · <b>reimportación idempotente</b>':'')+
      '<br>ENVIADA ≠ PAGADA · Excel oficial · sin auto-aplicar · pre-1-may excluidas</small></div>'+
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:10px">'+
      '<div class="item"><div><b>'+(analyzed.rows||[]).length+'</b><br><small>Filas leídas</small></div></div>'+
      '<div class="item"><div><b>'+cats.already_ok+'</b><br><small>Ya conciliadas / sin cambio</small></div></div>'+
      '<div class="item"><div><b>'+cats.excluded_pre_start+'</b><br><small>Anteriores al 1-may (excluidas)</small></div></div>'+
      '<div class="item"><div><b>'+(cats.new_invoice+cats.new_payment+cats.real_correction)+'</b><br><small>Novedades reales</small></div></div>'+
      '<div class="item"><div><b>'+cats.conflict+'</b><br><small>Conflictos a revisar</small></div></div>'+
      '<div class="item"><div><b>'+money(cxcImpact)+'</b><br><small>Impacto CxC de selección</small></div></div></div>'+
      '<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px">'+tabs.map(function(t){
        var active=filter===t[0];
        return '<button type="button" class="mini'+(active?' ok':'')+'" onclick="ssSetFilter(\''+t[0]+'\')">'+t[1]+'</button>';
      }).join('')+'</div>'+
      '<div style="max-height:360px;overflow:auto;border:1px solid #dce8f2;border-radius:12px;padding:6px">'+
      (list.length?list.map(function(d){
        var i=(analyzed.diffs||[]).indexOf(d);
        var r=d.row||{};
        var dis=d.category==='already_ok'||d.category==='excluded_pre_start'||d.idempotentSkip;
        return '<label style="display:block;padding:10px 8px;border-bottom:1px solid #eef3f8;font-size:13px">'+
          '<input type="checkbox" '+(d.selected?'checked':'')+' '+(dis?'disabled':'')+' onchange="ssToggleDiff('+i+',this.checked)"> '+
          '<b>'+esc(d.category||d.kind)+'</b> · Folio '+esc(r.invoice||'—')+' · '+esc(r.store||'')+' · '+money(r.amount||0)+
          '<br><small style="color:#68788c">'+esc(d.reason||'')+' · inventario: sin re-descuento</small></label>';
      }).join(''):'<div class="item"><div><b>Sin ítems en esta categoría</b><br><small>Prueba otra pestaña</small></div></div>')+
      '</div>'+
      '<div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap">'+
      '<button class="btn alt" type="button" onclick="ssSelectUnambiguous()">Marcar novedades inequívocas</button>'+
      '<button class="btn ok" type="button" onclick="ssApplySelected()">Confirmar autorizados</button>'+
      '<button class="btn alt" type="button" onclick="ssClearPreview()">Limpiar</button></div>'+
      '<small style="color:#68788c;display:block;margin-top:8px">No se aplican cambios hasta que confirmes selección. Respaldo previo obligatorio. Idempotente.</small>'+
      '<div style="margin-top:14px"><b>Historial de conciliaciones</b>'+
      (hist.length?hist.map(function(h){
        return '<div class="item" style="margin-top:6px"><div><b>'+esc(new Date(h.ts).toLocaleString('es-MX'))+'</b><br><small>'+
          esc(h.fileName||'')+' · aplicados '+esc(h.applied)+' · CxC '+money(h.cxcBefore)+' → '+money(h.cxcAfter)+'</small></div></div>';
      }).join(''):'<div class="item"><div><b>Sin conciliaciones aún</b></div></div>')+
      '</div>';
  }

  window.ssSetFilter=function(f){
    if(!window.__ssPreview) return;
    window.__ssPreview.uiFilter=f||'actionable';
    renderSsPreviewR2(window.__ssPreview);
  };
  window.ssSelectUnambiguous=function(){
    if(!window.__ssPreview) return;
    window.__ssPreview.diffs.forEach(function(d){
      var cat=d.category||categoryOf(d);
      d.selected=!!(d.unambiguous && !d.idempotentSkip && (cat==='new_invoice'||cat==='new_payment'||cat==='real_correction'));
    });
    renderSsPreviewR2(window.__ssPreview);
  };
  window.renderSsPreview=renderSsPreviewR2;
  window.renderSsPreviewV83=renderSsPreviewR2;
  window.__v83SsR2Fix={storesMatch:storesMatch, findExistingSaleR2:findExistingSaleR2, proposeDiffR2:proposeDiffR2};
})();
