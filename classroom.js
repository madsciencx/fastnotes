// Google Classroom import. Talks to the user's own Apps Script web app
// (classroom-bridge/Code.gs): lists their assigned work and fetches an
// attachment, which then opens on the paper like any picked PDF or image.
(function(root){
  'use strict';
  const $=id=>document.getElementById(id);
  const STORE='fastnotes.classroom.v1',LIST='fastnotes.classroom.list.v1';
  const FRESH_MS=2*60*1000,PREFETCH_MS=10*60*1000,FILE_TTL=3*864e5,FILE_KEEP=12;
  let items=[],filter='todo',loading=null,fetchedAt=0;

  // Last list shown, kept on this device so the dialog opens instantly while a fresh copy loads.
  function readList(){try{const v=JSON.parse(root.localStorage.getItem(LIST));if(v&&Array.isArray(v.items)&&Number.isFinite(v.at))return v;}catch{}return null;}
  function writeList(value){try{root.localStorage.setItem(LIST,JSON.stringify(value));}catch{}}
  {const cached=readList();if(cached){items=cached.items;fetchedAt=cached.at;}}

  // Opened worksheets (not your own editable copies) are kept for a few days in IndexedDB, so opening one again needs no download.
  let dbPromise=null;
  function db(){
    if(!dbPromise)dbPromise=new Promise((resolve,reject)=>{if(!root.indexedDB){reject(Error('no idb'));return;}const r=root.indexedDB.open('fastnotes-classroom',1);r.onupgradeneeded=()=>r.result.createObjectStore('files',{keyPath:'id'});r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);}).catch(e=>{dbPromise=null;throw e;});
    return dbPromise;
  }
  function tx(mode,run){return db().then(d=>new Promise((resolve,reject)=>{const t=d.transaction('files',mode),store=t.objectStore('files');let out;Promise.resolve(run(store,v=>{out=v;})).catch(reject);t.oncomplete=()=>resolve(out);t.onerror=t.onabort=()=>reject(t.error);}));}
  const cachedFile=id=>tx('readonly',(store,done)=>{const r=store.get(id);r.onsuccess=()=>{const v=r.result;done(v&&Date.now()-v.at<FILE_TTL?v:null);};}).catch(()=>null);
  function keepFile(entry){
    return tx('readwrite',store=>{store.put(entry);const all=store.getAll();all.onsuccess=()=>{const old=all.result.sort((a,b)=>b.at-a.at).filter((v,i)=>i>=FILE_KEEP||Date.now()-v.at>=FILE_TTL);for(const v of old)store.delete(v.id);};}).catch(()=>{});
  }
  function forgetFiles(){return tx('readwrite',store=>{store.clear();}).catch(()=>{});}

  function settings(){try{const s=JSON.parse(root.localStorage.getItem(STORE))||{};return {url:typeof s.url==='string'?s.url:'',key:typeof s.key==='string'?s.key:''};}catch{return {url:'',key:''};}}
  function saveSettings(value){try{root.localStorage.setItem(STORE,JSON.stringify(value));}catch{}}
  const validUrl=url=>/^https:\/\/script\.google\.com\/(a\/[^/]+\/)?macros\/s\/[\w-]+\/exec$/.test(url);

  // Apps Script answers a text/plain POST (no CORS preflight) through a redirect that allows any origin.
  async function call(body,config=settings()){
    if(!validUrl(config.url))throw Error('ยังไม่ได้ตั้งค่า Web app URL');
    let response;const abort=new AbortController(),timer=setTimeout(()=>abort.abort(),90000);
    try{response=await fetch(config.url,{method:'POST',body:JSON.stringify({...body,key:config.key}),redirect:'follow',credentials:'omit',signal:abort.signal});}
    catch{clearTimeout(timer);throw Error(abort.signal.aborted?'Classroom ตอบช้าเกินไป ลองใหม่อีกครั้ง':'เชื่อมต่อไม่ได้ · เช็กอินเทอร์เน็ต และว่า Deploy แบบ Anyone แล้ว');}
    clearTimeout(timer);
    const text=await response.text();let data;
    try{data=JSON.parse(text);}catch{throw Error(response.ok?'Web app ตอบกลับไม่ถูกต้อง · เช็กว่า URL ลงท้าย /exec':`Web app ตอบกลับ ${response.status}`);}
    if(!data.ok)throw Error(data.error||'Classroom ตอบกลับว่าไม่สำเร็จ');
    return data;
  }

  function showSetup(message=''){
    const s=settings();$('classroomSetup').hidden=false;$('classroomList').hidden=true;
    $('classroomRefresh').hidden=true;$('classroomSettings').hidden=true;
    $('classroomUrl').value=s.url;$('classroomKey').value=s.key;$('classroomForget').hidden=!s.url;
    $('classroomSetupStatus').textContent=message;$('classroomSetupStatus').classList.toggle('error',!!message);
  }
  function showList(){
    $('classroomSetup').hidden=true;$('classroomList').hidden=false;
    $('classroomRefresh').hidden=false;$('classroomSettings').hidden=false;
  }
  function status(text,error=false){$('classroomStatus').textContent=text;$('classroomStatus').classList.toggle('error',error);}

  const DAY=['อา.','จ.','อ.','พ.','พฤ.','ศ.','ส.'],MONTH=['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
  function dueText(iso){
    if(!iso)return 'ไม่มีกำหนดส่ง';const d=new Date(iso);
    const time=d.getHours()||d.getMinutes()?` ${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`:'';
    return `ส่ง ${DAY[d.getDay()]} ${d.getDate()} ${MONTH[d.getMonth()]}${time}`;
  }
  // Overdue work counts only from the start of last week (weeks start on Sunday, like Classroom's to-do list).
  function lastWeekStart(now=new Date()){const d=new Date(now.getFullYear(),now.getMonth(),now.getDate());d.setDate(d.getDate()-d.getDay()-7);return d.getTime();}
  const pendingNow=(item,now=Date.now())=>!item.done&&(!item.due||Date.parse(item.due)>=lastWeekStart(new Date(now)));
  function render(){
    const now=Date.now(),list=items.filter(i=>filter==='all'||pendingNow(i,now));
    for(const b of document.querySelectorAll('.cr-filters button'))b.setAttribute('aria-pressed',String(b.dataset.filter===filter));
    const groups=filter==='all'?[['ทั้งหมด',list]]:[
      ['ต้องส่ง',list.filter(i=>i.due&&Date.parse(i.due)>=now)],
      ['เลยกำหนด (สัปดาห์นี้–สัปดาห์ก่อน)',list.filter(i=>i.due&&Date.parse(i.due)<now)],
      ['ไม่มีกำหนดส่ง',list.filter(i=>!i.due)],
    ];
    const byDue=(a,b)=>(a.due?Date.parse(a.due):Infinity)-(b.due?Date.parse(b.due):Infinity)||a.course.localeCompare(b.course,'th');
    const nodes=[];
    for(const [label,group]of groups){
      if(!group.length)continue;
      const head=document.createElement('div');head.className='cr-group';head.textContent=`${label} · ${group.length}`;nodes.push(head);
      for(const item of group.sort(filter==='all'?(a,b)=>byDue(b,a):byDue)){
        const card=document.createElement('article');card.className='cr-item';
        const top=document.createElement('div');top.className='cr-item-top';
        const title=document.createElement('div');title.className='cr-item-title';title.textContent=item.title;
        const due=document.createElement('span');due.className='cr-due';due.textContent=item.done?'ส่งแล้ว':dueText(item.due);
        if(!item.done&&item.due&&Date.parse(item.due)<now)due.classList.add('late');
        top.append(title,due);
        const course=document.createElement('div');course.className='cr-course';course.textContent=item.course;
        const files=document.createElement('div');files.className='cr-files';
        for(const f of item.files){
          const b=document.createElement('button');b.type='button';b.className='cr-file';b.title=`เปิด ${f.title} บนกระดาษ`;
          const name=document.createElement('span');name.textContent=f.title;b.append(name);
          if(f.mine){const tag=document.createElement('small');tag.textContent='ของฉัน';b.append(tag);}
          b.addEventListener('click',()=>openFile(f,b));files.append(b);
        }
        if(!item.files.length){const none=document.createElement('span');none.className='cr-nofile';none.textContent='ไม่มีไฟล์แนบ';files.append(none);}
        if(/^https:\/\/classroom\.google\.com\//.test(item.link)){const a=document.createElement('a');a.className='cr-link';a.href=item.link;a.target='_blank';a.rel='noopener';a.textContent='เปิดใน Classroom';files.append(a);}
        card.append(top,course,files);nodes.push(card);
      }
    }
    if(!nodes.length){const empty=document.createElement('p');empty.className='cr-empty';empty.textContent=filter==='todo'?'ไม่มีงานค้าง เยี่ยมมาก':'ยังไม่มีงาน';nodes.push(empty);}
    $('classroomItems').replaceChildren(...nodes);
  }

  const dialogOpen=()=>$('classroomDialog').open;
  function ago(at){const m=Math.round((Date.now()-at)/60000);return m<1?'เมื่อสักครู่':m<60?`${m} นาทีก่อน`:`${Math.round(m/60)} ชม. ก่อน`;}
  function summary(errors=0){const pending=items.filter(i=>pendingNow(i)).length;return `ยังไม่ส่ง ${pending} งาน${errors?` · ดึงไม่ได้ ${errors} ห้อง`:''} · แตะชื่อไฟล์เพื่อเปิดเขียน`;}
  // One request at a time; a quiet refresh (background prefetch) never shows errors.
  function refresh(quiet=false){
    if(loading)return loading;
    if(!quiet||dialogOpen()){$('classroomRefresh').disabled=true;status(items.length?`${summary()} · กำลังอัปเดต…`:'กำลังดึงงานจาก Classroom…');}
    loading=(async()=>{
      try{
        const data=await call({action:'list'});items=Array.isArray(data.items)?data.items:[];fetchedAt=Date.now();
        writeList({at:fetchedAt,items,errors:data.errors?.length||0});
        if(dialogOpen()){status(summary(data.errors?.length||0));render();}
      }catch(error){if(dialogOpen())status(items.length?`${summary()} · ข้อมูลเมื่อ ${ago(fetchedAt)} · อัปเดตไม่สำเร็จ: ${error.message}`:error.message,true);}
      finally{loading=null;$('classroomRefresh').disabled=false;}
    })();
    return loading;
  }

  function bytesFromBase64(data){if(Uint8Array.fromBase64)return Uint8Array.fromBase64(data);const raw=atob(data),bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);return bytes;}
  async function openFile(file,button){
    if(button.getAttribute('aria-busy')==='true')return;
    button.setAttribute('aria-busy','true');const label=button.firstChild.textContent;button.firstChild.textContent='กำลังโหลด…';
    status(`กำลังโหลด ${file.title}…`);
    try{
      let entry=file.mine?null:await cachedFile(file.id);
      if(!entry){
        const data=await call({action:'file',id:file.id}),info=data.file||{};
        if(typeof info.data!=='string')throw Error('ไฟล์ที่ได้รับไม่สมบูรณ์');
        entry={id:file.id,at:Date.now(),type:info.mimeType||'application/pdf',name:info.name,bytes:bytesFromBase64(info.data)};
        if(!file.mine)keepFile(entry);
      }
      const type=entry.type;
      const name=String(entry.name||file.title||'Classroom').replace(/[\\/:*?"<>|]+/g,' ').trim()||'Classroom';
      const picked=new File([entry.bytes],/\.[a-z0-9]{2,5}$/i.test(name)?name:`${name}${type==='application/pdf'?'.pdf':''}`,{type});
      $('classroomDialog').close();
      await root.PDFEditor.loadFile(picked);
    }catch(error){status(error.message,true);}
    finally{button.removeAttribute('aria-busy');button.firstChild.textContent=label;}
  }

  $('classroomButton').addEventListener('click',()=>{
    root.GoodNotesUI?.closePopover();$('classroomDialog').showModal();
    if(!validUrl(settings().url)||!settings().key){showSetup();$('classroomUrl').focus();return;}
    showList();
    if(items.length){render();status(`${summary()} · อัปเดตล่าสุด ${ago(fetchedAt)}`);}
    if(!items.length||Date.now()-fetchedAt>FRESH_MS||loading)refresh();
  });
  // Fetch the list in the background shortly after the app opens, so the dialog is ready when tapped.
  function prefetch(){const s=settings();if(validUrl(s.url)&&s.key&&Date.now()-fetchedAt>PREFETCH_MS)refresh(true);}
  if(document.readyState==='complete')setTimeout(prefetch,2500);else root.addEventListener('load',()=>setTimeout(prefetch,2500),{once:true});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')prefetch();});
  $('classroomClose').addEventListener('click',()=>$('classroomDialog').close());
  $('classroomDialog').addEventListener('click',event=>{if(event.target===$('classroomDialog'))$('classroomDialog').close();});
  $('classroomRefresh').addEventListener('click',()=>refresh());
  $('classroomSettings').addEventListener('click',()=>showSetup());
  for(const b of document.querySelectorAll('.cr-filters button'))b.addEventListener('click',()=>{filter=b.dataset.filter;render();});
  $('classroomSave').addEventListener('click',async()=>{
    const config={url:$('classroomUrl').value.trim(),key:$('classroomKey').value.trim()};
    if(!validUrl(config.url)){showSetup('URL ต้องเป็น https://script.google.com/macros/s/…/exec');$('classroomUrl').value=config.url;$('classroomKey').value=config.key;return;}
    if(!config.key){showSetup('ใส่รหัสที่ได้จาก setupKey');$('classroomUrl').value=config.url;return;}
    $('classroomSave').disabled=true;$('classroomSetupStatus').classList.remove('error');$('classroomSetupStatus').textContent='กำลังทดสอบการเชื่อมต่อ…';
    try{await call({action:'ping'},config);saveSettings(config);items=[];fetchedAt=0;try{root.localStorage.removeItem(LIST);}catch{}showList();refresh();}
    catch(error){$('classroomSetupStatus').textContent=error.message;$('classroomSetupStatus').classList.add('error');}
    finally{$('classroomSave').disabled=false;}
  });
  $('classroomForget').addEventListener('click',()=>{try{root.localStorage.removeItem(STORE);root.localStorage.removeItem(LIST);}catch{}items=[];fetchedAt=0;forgetFiles();showSetup('ลบการเชื่อมต่อจากเครื่องนี้แล้ว');});
  root.ClassroomImport={refresh,settings};
})(window);
