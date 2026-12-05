// Save the current work in this browser (IndexedDB) and reopen it after a reload.
// Saves happen on the save button / Ctrl+S, and automatically a moment after
// each change and when the page is hidden or closed.
(function(root){
  'use strict';
  const $=id=>document.getElementById(id);
  // Sites on the same origin (fastnotes, aldolase) keep separate saves.
  const DB='fastnotes-saved-work',STORE='work',KEY=location.pathname,PREVIOUS=KEY+'#previous',SOURCE=token=>KEY+'#src:'+token;
  const TICK=1500;
  let busy=false,banner=null,ready=false,lastSaved='',lastSeen='',pendingSave=false,keepPrevious=false;
  const storedSources=new Set();
  function db(){
    return new Promise((resolve,reject)=>{
      const request=indexedDB.open(DB,1);
      request.onupgradeneeded=()=>request.result.createObjectStore(STORE);
      request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error);
    });
  }
  async function run(mode,fn){
    const conn=await db();
    try{return await new Promise((resolve,reject)=>{const tx=conn.transaction(STORE,mode),req=fn(tx.objectStore(STORE));tx.oncomplete=()=>resolve(req?.result);tx.onerror=tx.onabort=()=>reject(tx.error);});}
    finally{conn.close();}
  }
  const read=(key=KEY)=>run('readonly',s=>s.get(key));
  const keys=()=>run('readonly',s=>s.getAllKeys());
  function toast(message){const t=$('toast');if(!t)return;t.textContent=message;t.classList.add('visible');clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.classList.remove('visible'),3500);}
  const when=t=>new Date(t).toLocaleString('th-TH',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  // Cheap fingerprint of everything a save keeps, to spot unsaved changes.
  function signature(){
    const ed=root.PDFEditor;if(!ed?.active||!ed.pages.length)return '';
    return [ed.docToken,ed.pages.length,ed.paper,ed.includePaper,JSON.stringify(ed.boxes),JSON.stringify(root.HandwritingHighlighter?.snapshot('pdf')||[])].join('|');
  }
  async function refreshRows(){
    for(const [id,key,label]of [['restoreWork',KEY,'เปิดงานที่บันทึกไว้'],['restorePrevious',PREVIOUS,'เปิดงานก่อนหน้า']]){
      const row=$(id);if(!row)continue;
      try{const saved=await read(key);row.hidden=!saved;if(saved)row.querySelector('span').textContent=`${label} · ${when(saved.savedAt)}`;}catch{row.hidden=true;}
    }
  }
  function showSaved(auto){
    const button=$('saveWork');if(!button)return;const time=new Date().toLocaleTimeString('th-TH',{hour:'2-digit',minute:'2-digit'});
    button.title=`${auto?'บันทึกอัตโนมัติ':'บันทึก'}แล้ว ${time} · กดเพื่อบันทึกทันที (Ctrl+S)`;button.classList.add('just-saved');clearTimeout(showSaved.timer);showSaved.timer=setTimeout(()=>button.classList.remove('just-saved'),1200);
  }
  async function write({auto=false}={}){
    const editor=root.PDFEditor,state=editor.saveState({withSource:false});if(!state)return false;const sig=signature();
    const conn=await db();
    try{
      const needSource=state.kind!=='blank'&&state.token&&!storedSources.has(state.token);
      const full=needSource?editor.saveState():null;
      await new Promise((resolve,reject)=>{
        const tx=conn.transaction(STORE,'readwrite'),store=tx.objectStore(STORE);
        tx.oncomplete=resolve;tx.onerror=tx.onabort=()=>reject(tx.error);
        // The first save of a session that did not reopen the stored work keeps
        // that work as "previous" instead of losing it.
        if(keepPrevious){const old=store.get(KEY);old.onsuccess=()=>{if(old.result)store.put(old.result,PREVIOUS);};keepPrevious=false;}
        if(full?.source)store.put({bytes:full.source,type:full.sourceType},SOURCE(state.token));
        store.put({state,savedAt:Date.now(),auto},KEY);
      });
      if(needSource)storedSources.add(state.token);
    }finally{conn.close();}
    lastSaved=sig;showSaved(auto);refreshRows();cleanSources().catch(()=>{});return true;
  }
  // Drop stored originals that no save points to any more.
  async function cleanSources(){
    const [current,previous,all]=await Promise.all([read(KEY),read(PREVIOUS),keys()]);
    const live=new Set([current?.state?.token,previous?.state?.token].filter(Boolean).map(SOURCE));
    const stale=all.filter(k=>typeof k==='string'&&k.startsWith(KEY+'#src:')&&!live.has(k));
    if(stale.length)await run('readwrite',s=>{for(const k of stale)s.delete(k);});
    for(const k of stale)storedSources.delete(k.slice((KEY+'#src:').length));
  }
  async function save({auto=false}={}){
    const editor=root.PDFEditor;if(!editor?.active)return;
    if(busy){pendingSave=true;return;}
    busy=true;if(!auto)$('saveWork').disabled=true;
    try{if(await write({auto})){if(!auto){toast('บันทึกงานแล้ว · ระบบบันทึกอัตโนมัติด้วย');}closeBanner();}else if(!auto)toast('ยังไม่มีงานให้บันทึก');}
    catch(error){console.error(error);toast(error?.name==='QuotaExceededError'?'พื้นที่ในเบราว์เซอร์ไม่พอ บันทึกงานไม่ได้':'บันทึกงานไม่สำเร็จ ลองอีกครั้ง');}
    finally{busy=false;$('saveWork').disabled=false;if(pendingSave){pendingSave=false;if(signature()!==lastSaved)save({auto:true});}}
  }
  async function restore(key=KEY){
    const editor=root.PDFEditor;if(busy||!editor)return;busy=true;closeBanner();root.GoodNotesUI?.closePopover?.();
    try{
      const saved=await read(key);if(!saved){toast('ไม่พบงานที่บันทึกไว้');return;}
      const state={...saved.state};
      if(!state.source&&state.kind!=='blank'&&state.token){const src=await read(SOURCE(state.token));if(!src){toast('ไม่พบไฟล์ต้นฉบับของงานนี้');return;}state.source=src.bytes;state.sourceType=src.type||state.sourceType;}
      toast('กำลังเปิดงานที่บันทึกไว้…');
      const ok=await editor.restoreState(state);
      if(ok){
        if(state.token&&state.kind!=='blank'&&key===KEY)storedSources.add(state.token);
        // Reopening the older save makes it the current one from now on.
        keepPrevious=key!==KEY;lastSaved=key===KEY?signature():'';lastSeen=signature();
      }
      toast(ok?'เปิดงานที่บันทึกไว้แล้ว':'เปิดงานที่บันทึกไว้ไม่สำเร็จ');
    }catch(error){console.error(error);toast('เปิดงานที่บันทึกไว้ไม่สำเร็จ');}
    finally{busy=false;}
  }
  function closeBanner(){banner?.remove();banner=null;}
  function offer(saved){
    banner=document.createElement('div');banner.className='saved-work-banner';banner.setAttribute('role','status');
    banner.innerHTML='<span></span><button type="button" class="restore">เปิดงานต่อ</button><button type="button" class="dismiss" aria-label="ปิด">✕</button>';
    banner.querySelector('span').textContent=`มีงานที่บันทึกไว้ ${when(saved.savedAt)}`;
    banner.querySelector('.restore').addEventListener('click',()=>restore());banner.querySelector('.dismiss').addEventListener('click',closeBanner);
    document.body.append(banner);
  }
  // Autosave once the work has stopped changing for one tick.
  function tick(){
    if(!ready||busy)return;const sig=signature();
    if(!sig||sig===lastSaved){lastSeen=sig;return;}
    if(sig!==lastSeen){lastSeen=sig;return;}
    save({auto:true});
  }
  function flush(){if(ready&&!busy&&signature()&&signature()!==lastSaved)save({auto:true});}
  function init(){
    $('saveWork')?.addEventListener('click',()=>save());$('restoreWork')?.addEventListener('click',()=>restore(KEY));$('restorePrevious')?.addEventListener('click',()=>restore(PREVIOUS));
    document.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&!event.shiftKey&&!event.altKey&&event.key.toLowerCase()==='s'){event.preventDefault();save();}});
    document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')flush();});
    addEventListener('pagehide',flush);
    refreshRows();
    // Start once the starting page (and the glyphs) are ready. The starting
    // sample page is not saved until something changes.
    const start=()=>{
      if(!root.PDFEditor?.active)return;document.removeEventListener('pdf-editor-change',start);
      // Let the starting page finish building before taking the baseline.
      setTimeout(()=>{lastSaved=lastSeen=signature();ready=true;setInterval(tick,TICK);},1000);
      read().then(saved=>{if(saved){keepPrevious=true;offer(saved);}}).catch(()=>{});
    };
    document.addEventListener('pdf-editor-change',start);start();
  }
  root.SavedWork={save,restore,flush};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})(window);
