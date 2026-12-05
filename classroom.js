// Google Classroom import. Talks to the user's own Apps Script web app
// (classroom-bridge/Code.gs): lists their assigned work and fetches an
// attachment, which then opens on the paper like any picked PDF or image.
(function(root){
  'use strict';
  const $=id=>document.getElementById(id);
  const STORE='fastnotes.classroom.v1';
  let items=[],filter='todo',loading=false;

  function settings(){try{const s=JSON.parse(root.localStorage.getItem(STORE))||{};return {url:typeof s.url==='string'?s.url:'',key:typeof s.key==='string'?s.key:''};}catch{return {url:'',key:''};}}
  function saveSettings(value){try{root.localStorage.setItem(STORE,JSON.stringify(value));}catch{}}
  const validUrl=url=>/^https:\/\/script\.google\.com\/(a\/[^/]+\/)?macros\/s\/[\w-]+\/exec$/.test(url);

  // Apps Script answers a text/plain POST (no CORS preflight) through a redirect that allows any origin.
  async function call(body,config=settings()){
    if(!validUrl(config.url))throw Error('ยังไม่ได้ตั้งค่า Web app URL');
    let response;
    try{response=await fetch(config.url,{method:'POST',body:JSON.stringify({...body,key:config.key}),redirect:'follow',credentials:'omit'});}
    catch{throw Error('เชื่อมต่อไม่ได้ · เช็กอินเทอร์เน็ต และว่า Deploy แบบ Anyone แล้ว');}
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
      ['เลยกำหนด (สัปดาห์นี้–สัปดาห์ก่อน)',list.filter(i=>i.due&&Date.parse(i.due)<now)],
      ['ต้องส่ง',list.filter(i=>i.due&&Date.parse(i.due)>=now)],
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

  async function refresh(){
    if(loading)return;loading=true;$('classroomRefresh').disabled=true;status('กำลังดึงงานจาก Classroom…');
    try{
      const data=await call({action:'list'});items=Array.isArray(data.items)?data.items:[];
      const pending=items.filter(i=>pendingNow(i)).length;
      status(`ยังไม่ส่ง ${pending} งาน${data.errors?.length?` · ดึงไม่ได้ ${data.errors.length} ห้อง`:''} · แตะชื่อไฟล์เพื่อเปิดเขียน`);render();
    }catch(error){status(error.message,true);}
    finally{loading=false;$('classroomRefresh').disabled=false;}
  }

  function bytesFromBase64(data){const raw=atob(data),bytes=new Uint8Array(raw.length);for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);return bytes;}
  async function openFile(file,button){
    if(button.getAttribute('aria-busy')==='true')return;
    button.setAttribute('aria-busy','true');const label=button.firstChild.textContent;button.firstChild.textContent='กำลังโหลด…';
    status(`กำลังโหลด ${file.title}…`);
    try{
      const data=await call({action:'file',id:file.id}),info=data.file||{};
      if(typeof info.data!=='string')throw Error('ไฟล์ที่ได้รับไม่สมบูรณ์');
      const type=info.mimeType||'application/pdf';
      const name=String(info.name||file.title||'Classroom').replace(/[\\/:*?"<>|]+/g,' ').trim()||'Classroom';
      const picked=new File([bytesFromBase64(info.data)],/\.[a-z0-9]{2,5}$/i.test(name)?name:`${name}${type==='application/pdf'?'.pdf':''}`,{type});
      $('classroomDialog').close();
      await root.PDFEditor.loadFile(picked);
    }catch(error){status(error.message,true);}
    finally{button.removeAttribute('aria-busy');button.firstChild.textContent=label;}
  }

  $('classroomButton').addEventListener('click',()=>{
    root.GoodNotesUI?.closePopover();$('classroomDialog').showModal();
    if(!validUrl(settings().url)||!settings().key){showSetup();$('classroomUrl').focus();return;}
    showList();if(!items.length)refresh();else render();
  });
  $('classroomClose').addEventListener('click',()=>$('classroomDialog').close());
  $('classroomDialog').addEventListener('click',event=>{if(event.target===$('classroomDialog'))$('classroomDialog').close();});
  $('classroomRefresh').addEventListener('click',refresh);
  $('classroomSettings').addEventListener('click',()=>showSetup());
  for(const b of document.querySelectorAll('.cr-filters button'))b.addEventListener('click',()=>{filter=b.dataset.filter;render();});
  $('classroomSave').addEventListener('click',async()=>{
    const config={url:$('classroomUrl').value.trim(),key:$('classroomKey').value.trim()};
    if(!validUrl(config.url)){showSetup('URL ต้องเป็น https://script.google.com/macros/s/…/exec');$('classroomUrl').value=config.url;$('classroomKey').value=config.key;return;}
    if(!config.key){showSetup('ใส่รหัสที่ได้จาก setupKey');$('classroomUrl').value=config.url;return;}
    $('classroomSave').disabled=true;$('classroomSetupStatus').classList.remove('error');$('classroomSetupStatus').textContent='กำลังทดสอบการเชื่อมต่อ…';
    try{await call({action:'ping'},config);saveSettings(config);items=[];showList();refresh();}
    catch(error){$('classroomSetupStatus').textContent=error.message;$('classroomSetupStatus').classList.add('error');}
    finally{$('classroomSave').disabled=false;}
  });
  $('classroomForget').addEventListener('click',()=>{try{root.localStorage.removeItem(STORE);}catch{}items=[];showSetup('ลบการเชื่อมต่อจากเครื่องนี้แล้ว');});
  root.ClassroomImport={refresh,settings};
})(window);
