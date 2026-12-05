// Save the current work in this browser (IndexedDB) and reopen it after a reload.
(function(root){
  'use strict';
  const $=id=>document.getElementById(id);
  // Sites on the same origin (fastnotes, aldolase) keep separate saves.
  const DB='fastnotes-saved-work',STORE='work',KEY=location.pathname;
  let busy=false,banner=null;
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
  const read=()=>run('readonly',s=>s.get(KEY)),write=v=>run('readwrite',s=>s.put(v,KEY));
  function toast(message){const t=$('toast');if(!t)return;t.textContent=message;t.classList.add('visible');clearTimeout(toast.timer);toast.timer=setTimeout(()=>t.classList.remove('visible'),3500);}
  const when=t=>new Date(t).toLocaleString('th-TH',{day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  async function refreshRow(){
    const row=$('restoreWork');if(!row)return;
    try{const saved=await read();row.hidden=!saved;if(saved)row.querySelector('span').textContent=`เปิดงานที่บันทึกไว้ · ${when(saved.savedAt)}`;}catch{row.hidden=true;}
  }
  async function save(){
    const editor=root.PDFEditor;if(busy||!editor?.active)return;
    const state=editor.saveState();if(!state){toast('ยังไม่มีงานให้บันทึก');return;}
    busy=true;$('saveWork').disabled=true;
    try{await write({state,savedAt:Date.now()});toast('บันทึกงานแล้ว · รีเฟรชแล้วกด “เปิดงานต่อ” ได้');closeBanner();refreshRow();}
    catch(error){console.error(error);toast(error?.name==='QuotaExceededError'?'พื้นที่ในเบราว์เซอร์ไม่พอ บันทึกงานไม่ได้':'บันทึกงานไม่สำเร็จ ลองอีกครั้ง');}
    finally{busy=false;$('saveWork').disabled=false;}
  }
  async function restore(){
    const editor=root.PDFEditor;if(busy||!editor)return;busy=true;closeBanner();root.GoodNotesUI?.closePopover?.();
    try{
      const saved=await read();if(!saved){toast('ไม่พบงานที่บันทึกไว้');return;}
      toast('กำลังเปิดงานที่บันทึกไว้…');
      toast(await editor.restoreState(saved.state)?'เปิดงานที่บันทึกไว้แล้ว':'เปิดงานที่บันทึกไว้ไม่สำเร็จ');
    }catch(error){console.error(error);toast('เปิดงานที่บันทึกไว้ไม่สำเร็จ');}
    finally{busy=false;}
  }
  function closeBanner(){banner?.remove();banner=null;}
  function offer(saved){
    banner=document.createElement('div');banner.className='saved-work-banner';banner.setAttribute('role','status');
    banner.innerHTML='<span></span><button type="button" class="restore">เปิดงานต่อ</button><button type="button" class="dismiss" aria-label="ปิด">✕</button>';
    banner.querySelector('span').textContent=`มีงานที่บันทึกไว้ ${when(saved.savedAt)}`;
    banner.querySelector('.restore').addEventListener('click',restore);banner.querySelector('.dismiss').addEventListener('click',closeBanner);
    document.body.append(banner);
  }
  function init(){
    $('saveWork')?.addEventListener('click',save);$('restoreWork')?.addEventListener('click',restore);
    document.addEventListener('keydown',event=>{if((event.ctrlKey||event.metaKey)&&!event.shiftKey&&!event.altKey&&event.key.toLowerCase()==='s'){event.preventDefault();save();}});
    refreshRow();
    // Offer the saved work once the starting page (and the glyphs) are ready.
    const ready=()=>{if(!root.PDFEditor?.active)return;document.removeEventListener('pdf-editor-change',ready);read().then(saved=>{if(saved)offer(saved);}).catch(()=>{});};
    document.addEventListener('pdf-editor-change',ready);ready();
  }
  root.SavedWork={save,restore};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})(window);
