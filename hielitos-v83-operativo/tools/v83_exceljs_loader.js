/* ===== V8.3 ExcelJS reliable loader (Safari iPhone + hosted pilot) ===== */
(function v83ExcelJsLoader(){
  var PATHS=[
    'vendor/exceljs.min.js',
    './vendor/exceljs.min.js',
    '/vendor/exceljs.min.js'
  ];
  var loading=null;

  function loadScript(src){
    return new Promise(function(resolve, reject){
      var s=document.createElement('script');
      s.src=src;
      s.async=false;
      s.onload=function(){ resolve(src); };
      s.onerror=function(){ reject(new Error('fail '+src)); };
      document.head.appendChild(s);
    });
  }

  window.ensureExcelJS=function(timeoutMs){
    timeoutMs=timeoutMs||15000;
    if(typeof ExcelJS!=='undefined') return Promise.resolve(ExcelJS);
    if(loading) return loading;
    loading=(async function(){
      var lastErr=null;
      for(var i=0;i<PATHS.length;i++){
        if(typeof ExcelJS!=='undefined') return ExcelJS;
        try{
          await loadScript(PATHS[i]);
          if(typeof ExcelJS!=='undefined') return ExcelJS;
        }catch(e){ lastErr=e; }
      }
      /* wait briefly in case a head script finishes late */
      var start=Date.now();
      while(typeof ExcelJS==='undefined' && Date.now()-start<timeoutMs){
        await new Promise(function(r){ setTimeout(r,50); });
      }
      if(typeof ExcelJS!=='undefined') return ExcelJS;
      throw lastErr||new Error('ExcelJS no disponible en este entorno');
    })().finally(function(){ loading=null; });
    return loading;
  };

  /* Preload early */
  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded', function(){ try{ ensureExcelJS(8000).catch(function(){}); }catch(_){}});
  }else{
    try{ ensureExcelJS(8000).catch(function(){}); }catch(_){}
  }
})();
