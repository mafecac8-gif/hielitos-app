/* ===== Carga de conciliación histórica r4 en SAFE_TEST (no producción) ===== */
(function v83HistoricoLoader(){
  var SRC='datos/HISTORICO_R4_SIMULACION.json';

  function isSafe(){
    try{ return !!(typeof SAFE_TEST_MODE!=='undefined' && SAFE_TEST_MODE); }catch(_){ return true; }
  }

  async function loadHistoricoR4(){
    if(!isSafe()){
      toast('⛔ Solo disponible en piloto aislado (SAFE_TEST)');
      return;
    }
    var ok=await (typeof appConfirm==='function'
      ? appConfirm('Cargar simulación histórica r4 (corte 4-dic) en este piloto aislado? Se crea respaldo previo. NO escribe en producción.','Histórico r4')
      : confirm('¿Cargar histórico r4 en piloto?'));
    if(!ok) return;

    try{
      if(typeof createVersionedBackup==='function'){
        var b=createVersionedBackup(db,'pre-historico-r4',{silent:true});
        if(!b){ toast('⛔ Respaldo previo falló — carga cancelada'); return; }
      }
    }catch(e){
      toast('⛔ Respaldo previo falló — carga cancelada');
      return;
    }

    var st=document.getElementById('v83HistLoadStatus');
    if(st) st.textContent='Descargando simulación r4…';
    var res=await fetch(SRC,{cache:'no-store'});
    if(!res.ok){
      toast('❌ No se encontró '+SRC);
      if(st) st.textContent='Error HTTP '+res.status;
      return;
    }
    var payload=await res.json();
    var data=payload.data||payload.db||payload;
    if(!data || !Array.isArray(data.sales)){
      toast('❌ JSON histórico inválido');
      return;
    }
    if(typeof normalize==='function') data=normalize(data);
    if(typeof mergeBackupIntoDb==='function'){
      db=normalize(mergeBackupIntoDb(data));
    }else{
      db=data;
    }
    if(typeof recalcStock==='function') recalcStock();
    if(typeof persistLocal==='function') persistLocal();
    else if(typeof save==='function') save();
    if(typeof render==='function') render();
    if(typeof renderBackupsList==='function') renderBackupsList();

    var cxc=0, ss=0, reg=0, pg=0;
    (db.sales||[]).forEach(function(s){
      var d=+s.debt||0; cxc+=d;
      var c=String(s.client||'');
      var isSS=typeof isSuperSanchezClient==='function'?isSuperSanchezClient(c):/^ss(\s|-|#|\d|$)|super\s*sanchez/i.test(c);
      if(isSS) ss+=d;
      else if(/p[uú]blico|general/i.test(c)) pg+=d;
      else reg+=d;
    });
    if(st) st.textContent='Cargado: '+(db.sales||[]).length+' ventas · CxC $'+cxc.toFixed(2)+' (SS $'+ss.toFixed(2)+' · reg $'+reg.toFixed(2)+' · pg $'+pg.toFixed(2)+')';
    toast('✅ Histórico r4 cargado en piloto (aislados)');
  }

  function mountBtn(){
    var datos=document.getElementById('datos');
    if(!datos || document.getElementById('v83HistLoadBtn')) return;
    var card=document.createElement('div');
    card.className='card';
    card.id='v83HistLoadCard';
    card.innerHTML='<h2>📦 Conciliación histórica r4</h2><div class="body">'+
      '<p style="font-size:13px;color:var(--muted);line-height:1.45">Recupera la simulación conciliada del 4-dic (donaciones, CxC $13,945, correcciones) <b>solo en este piloto aislado</b>. No escribe en producción ni en gh-pages.</p>'+
      '<button class="btn ok" type="button" id="v83HistLoadBtn">Cargar histórico r4 (SAFE_TEST)</button>'+
      '<div id="v83HistLoadStatus" style="margin-top:8px;font-size:12px;color:var(--muted)"></div>'+
      '</div>';
    datos.insertBefore(card, datos.firstChild);
    document.getElementById('v83HistLoadBtn').onclick=function(){ loadHistoricoR4().catch(function(e){ toast('❌ '+e.message); }); };
  }

  window.loadHistoricoR4=loadHistoricoR4;
  function boot(){ mountBtn(); setTimeout(mountBtn, 800); }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
