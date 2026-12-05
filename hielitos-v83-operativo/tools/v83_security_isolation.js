/* ===== V8.3 security isolation — SAFE_TEST / cloud-off by default ===== */
(function v83SecurityIsolation(){
  try{ if(typeof SAFE_TEST_MODE==='undefined'){ window.SAFE_TEST_MODE=true; } }catch(_){}
  try{ window.CLOUD_DISABLED=true; }catch(_){}
  try{ if(typeof SUPABASE_URL!=='undefined') SUPABASE_URL=''; }catch(_){}
  try{ if(typeof SUPABASE_KEY!=='undefined') SUPABASE_KEY=''; }catch(_){}
  try{ if(typeof SUPABASE_API!=='undefined') SUPABASE_API=''; }catch(_){}

  function escHtml(s){
    return String(s==null?'':s).replace(/[&<>"']/g, function(c){
      return ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]);
    });
  }
  window.escHtmlV83=escHtml;
  try{ if(typeof escHtmlV82!=='function') window.escHtmlV82=escHtml; }catch(_){}

  /* Harden list item renderer against stored XSS from business fields */
  try{
    if(typeof item==='function'){
      var _item=item;
      window.item=function(a,b,c,actions){
        return _item(escHtml(a), b==null?'':String(b).replace(/<(?!\/?(br|small|b|i)\b)[^>]*>/gi,''), escHtml(c||''), actions||'');
      };
    }
  }catch(_){}

  function blockCloud(reason){
    try{ console.warn('V83 isolation: cloud blocked —', reason||'SAFE_TEST'); }catch(_){}
    return {ok:false, blocked:true, reason:reason||'CLOUD_DISABLED'};
  }

  /* Neutralize browser→Supabase credential paths */
  ['syncNow','queueCloudSync','pushCloud','pullCloud','uploadCheckPhoto','uploadPhotoToCloud','ensureFotosBucket','createBucket'].forEach(function(name){
    try{
      if(typeof window[name]==='function'){
        window[name]=function(){ return Promise.resolve(blockCloud(name)); };
      }
    }catch(_){}
  });

  /* Intercept fetch to Supabase hosts just in case */
  try{
    var _fetch=window.fetch;
    window.fetch=function(input, init){
      var url=typeof input==='string'?input:(input&&input.url)||'';
      if(/supabase\.co/i.test(String(url))){
        return Promise.resolve(new Response(JSON.stringify({error:'blocked_by_v83_isolation'}), {status:403, headers:{'Content-Type':'application/json'}}));
      }
      return _fetch.apply(this, arguments);
    };
  }catch(_){}

  /* Prefer local ExcelJS vendor; never rely on CDN for pilot */
  try{
    if(typeof ExcelJS==='undefined'){
      var s=document.createElement('script');
      s.src='vendor/exceljs.min.js';
      s.defer=false;
      document.head.appendChild(s);
    }
  }catch(_){}

  window.V83_SECURITY={isolated:true, cloudDisabled:true, version:'v8.3-operativo-estable', phase2_excel:false};
})();
