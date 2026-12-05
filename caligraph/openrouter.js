// Generates worksheet answers with a free OpenRouter model, using the user's own API key.
// The key stays in this browser (localStorage) and is sent only to openrouter.ai.
(function(root){
  'use strict';
  const $=id=>document.getElementById(id);
  const KEY='fastnotes.openrouter.key',MODEL='fastnotes.openrouter.model',API='https://openrouter.ai/api/v1';
  const FALLBACK=['google/gemma-4-31b-it:free','google/gemma-4-26b-a4b-it:free','nvidia/nemotron-3.5-super-vl:free'];
  const MAX_PAGES=10;
  let models=[],busy=null;
  const store={get(k){try{return root.localStorage.getItem(k)||'';}catch{return '';}},set(k,v){try{v?root.localStorage.setItem(k,v):root.localStorage.removeItem(k);return true;}catch{return false;}}};
  let toastTimer=0;
  // The status line lives in the AI settings popover; when that is closed, show it as a toast instead.
  const status=text=>{$('orStatus').textContent=text;const toast=$('toast'),pop=$('aiSettingsPopover');if(!toast||!pop||!$('aiPopover')?.hidden||!text)return;toast.textContent=text;toast.classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove('visible'),4000);};
  const vision=m=>(m.architecture?.input_modalities||[]).includes('image');

  function fillModels(list){
    const select=$('orModel'),saved=store.get(MODEL)||select.value;
    const options=list.map(m=>{const o=document.createElement('option');o.value=m.id;o.textContent=`${m.name||m.id}${vision(m)?' · อ่านภาพได้':' · ข้อความเท่านั้น'}`;o.dataset.vision=vision(m)?'1':'';return o;});
    select.replaceChildren(...options);
    const pick=list.find(m=>m.id===saved)||list.find(m=>m.id===FALLBACK[0])||list.find(vision)||list[0];
    if(pick)select.value=pick.id;
  }
  async function loadModels(){
    try{
      const res=await fetch(API+'/models');if(!res.ok)throw new Error(res.status);
      const data=(await res.json()).data||[];
      models=data.filter(m=>(m.id.endsWith(':free')||m.id==='openrouter/free')&&(m.architecture?.output_modalities||['text']).includes('text'))
        .sort((a,b)=>vision(b)-vision(a)||(a.name||a.id).localeCompare(b.name||b.id));
      if(!models.length)throw new Error('empty');
      fillModels(models);
    }catch{
      fillModels(FALLBACK.map(id=>({id,name:id,architecture:{input_modalities:['text','image']}})));
    }
  }

  // Worksheet pages as JPEG images, without the answers already written on them.
  async function pageImages(){
    const pages=root.PDFEditor.pages.slice(0,MAX_PAGES),out=[];
    for(const info of pages){
      if(!info.pdfPage)continue;
      const width=1100,ratio=width/info.width,canvas=document.createElement('canvas');
      canvas.width=Math.ceil(info.width*ratio);canvas.height=Math.ceil(info.height*ratio);
      const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
      await info.pdfPage.render({canvasContext:ctx,viewport:info.pdfPage.getViewport({scale:info.scale*ratio})}).promise;
      out.push(canvas.toDataURL('image/jpeg',.82));canvas.width=canvas.height=1;
    }
    return out;
  }

  function answerText(data){
    const content=data?.choices?.[0]?.message?.content;
    const text=Array.isArray(content)?content.map(p=>p.text||'').join(''):String(content||'');
    return text.replace(/^\s*```(?:json)?\s*/i,'').replace(/\s*```\s*$/,'').trim();
  }
  function errorText(status,data){
    const msg=data?.error?.message||'';
    if(status===401)return 'API Key ไม่ถูกต้อง ตรวจคีย์อีกครั้ง';
    if(status===402)return 'บัญชี OpenRouter ต้องมีเครดิตหรือเลือกโมเดลฟรี';
    if(status===429)return 'โมเดลฟรีถูกใช้เต็มโควตาชั่วคราว ลองใหม่อีกครั้งหรือเปลี่ยนโมเดล';
    if(/image|vision|modalit/i.test(msg))return 'โมเดลนี้อ่านภาพไม่ได้ เลือกโมเดลที่ “อ่านภาพได้”';
    return msg?`OpenRouter: ${msg}`:`OpenRouter ตอบกลับผิดพลาด (${status})`;
  }

  async function generate(){
    if(busy){busy.abort();return;}
    const key=$('orKey').value.trim(),model=$('orModel').value;
    if(!key){status('ใส่ OpenRouter API Key ในตั้งค่าก่อน');root.GoodNotesUI?.openAISettings();setTimeout(()=>$('orKey').focus());return;}
    if(!root.PDFEditor.boxes.some(b=>b.questionNumber)){status('ยังไม่มีช่องคำตอบที่มีเลขข้อ ค้นหาเส้นคำตอบก่อน');return;}
    store.set(KEY,key);store.set(MODEL,model);
    const canSee=$('orModel').selectedOptions[0]?.dataset.vision==='1';
    busy=new AbortController();const button=$('orGenerate');button.textContent='ยกเลิก';button.classList.replace('primary','secondary');
    try{
      status(canSee?'กำลังเตรียมภาพใบงาน…':'กำลังเตรียมพรอมต์…');
      const images=canSee?await pageImages():[];
      const content=[{type:'text',text:$('aiPrompt').value},...images.map(url=>({type:'image_url',image_url:{url}}))];
      status(`กำลังสร้างคำตอบด้วย ${model}${images.length?` · ส่ง ${images.length} หน้า`:''}…`);
      const res=await fetch(API+'/chat/completions',{method:'POST',signal:busy.signal,headers:{'Content-Type':'application/json',Authorization:'Bearer '+key,'HTTP-Referer':root.location.origin,'X-Title':'FastNotes'},body:JSON.stringify({model,messages:[{role:'user',content}],temperature:.2})});
      const data=await res.json().catch(()=>null);
      if(!res.ok||data?.error)throw new Error(errorText(data?.error?.code||res.status,data));
      const text=answerText(data);if(!text)throw new Error('โมเดลไม่ได้ส่งคำตอบกลับมา ลองใหม่หรือเปลี่ยนโมเดล');
      const input=$('aiAnswerInput');input.value=text;input.dispatchEvent(new Event('input',{bubbles:true}));
      status('ได้คำตอบแล้ว กำลังนำเข้า…');
      $('importAiAnswers').click();
      const result=$('aiImportStatus').textContent;
      status(result.startsWith('กรอกแล้ว')?`สร้างคำตอบเสร็จ · ${result}`:`AI ตอบกลับมาแล้ว แต่นำเข้าไม่ได้: ${result} · ดูคำตอบดิบในช่องด้านล่าง แล้วลองใหม่หรือเปลี่ยนโมเดล`);
    }catch(error){
      status(error.name==='AbortError'?'ยกเลิกแล้ว':error.message==='Failed to fetch'?'เชื่อมต่อ OpenRouter ไม่ได้ ตรวจอินเทอร์เน็ต':error.message);
    }finally{busy=null;button.textContent='สร้างคำตอบด้วย AI';button.classList.replace('secondary','primary');}
  }

  function init(){
    if(!$('orKey'))return;
    $('orKey').value=store.get(KEY);
    $('orKey').addEventListener('change',()=>store.set(KEY,$('orKey').value.trim()));
    $('orShowKey').addEventListener('click',()=>{const k=$('orKey'),show=k.type==='password';k.type=show?'text':'password';$('orShowKey').textContent=show?'ซ่อน':'แสดง';});
    $('orForget').addEventListener('click',()=>{$('orKey').value='';store.set(KEY,'');status('ลบ API Key ออกจากเบราว์เซอร์นี้แล้ว');});
    $('orModel').addEventListener('change',()=>store.set(MODEL,$('orModel').value));
    $('orGenerate').addEventListener('click',generate);
    loadModels();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
  root.OpenRouterAnswers={generate};
})(window);
