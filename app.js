'use strict';
const E=window.HandwritingEngine;
let preferenceStorage=null;try{preferenceStorage=window.localStorage;}catch{}
const preferences=window.HandwritingPreferences.create(preferenceStorage,E.APP_DEFAULTS);
const config={...E.APP_DEFAULTS,...preferences.read()};
const sampleText='กระแสไฟฟ้าเหนี่ยวนำเกิดขึ้นในขดลวด เมื่อฟลักซ์แม่เหล็กที่ผ่านขดลวดเปลี่ยนแปลง ทิศของกระแสจะต้านการเปลี่ยนแปลงนั้น\n\nทุกบรรทัดมีจังหวะของตัวเอง ค่อย ๆ ขึ้นแล้วลงเหมือนตอนเขียนด้วยมือ ฟื้น ฝึก ปี่ น้ำ ญาติ ฐาน กุ้ง เกี๊ยว\n\nA little imperfect, a little more me.\nThis is my handwriting, one line at a time. 0123456789';
let data=null,documentLayout=null,zoom=1,renderQueued=false,toastTimer,blankText=sampleText,blankConfig={...E.APP_DEFAULTS},previousPdfMode=false;
const blankElements={text:sampleText,offsets:{}};
const $=id=>document.getElementById(id);
const rangeKeys=['weight','size','trend','drift','jitter','variation','lineHeight','spacing','englishLetterSpacing','englishWordSpacing','markX','markGap','narrow','wordGap','slant','lean','ascender','englishExtra'];
function toast(message){$('toast').textContent=message;$('toast').classList.add('visible');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').classList.remove('visible'),3500);}
function displaySettings(){
  for(const key of rangeKeys){const input=$(key);input.value=config[key];const fill=(config[key]-Number(input.min))/(Number(input.max)-Number(input.min))*100;input.style.setProperty('--fill',fill+'%');
    let label=config[key];if(key==='weight')label=config[key].toFixed(2)+'×';else if(key==='size')label+=' px';else if(['trend','drift','jitter','variation','narrow','wordGap','lean','ascender','englishExtra'].includes(key))label+='%';else if(key==='slant')label=Number(config[key]).toFixed(1)+'°';else if(['lineHeight','englishWordSpacing'].includes(key))label=config[key].toFixed(2)+'×';else if(key==='englishLetterSpacing')label=config[key].toFixed(2)+' px';else label=Number(config[key]).toFixed(1);$(key+'Out').textContent=label;
  }
  $('ink').value=config.ink;$('avoidTails').checked=config.avoidTails;
  document.querySelectorAll('[data-ink]').forEach(b=>b.classList.toggle('active',b.dataset.ink.toLowerCase()===config.ink.toLowerCase()));
}
function render(){
  renderQueued=false;if(!data)return;
  const text=$('textInput').value;let missing=[];
  if(window.PDFEditor.active){missing=window.PDFEditor.syncSelected(text,config,$('showTrend').checked);$('documentStats').textContent=`${window.PDFEditor.pages.length} หน้า · ${window.PDFEditor.boxes.length} กล่องข้อความ`;}
  else{if(window.HandwritingElements.reconcile(blankElements,text))window.ElementEditor.changed(blankElements);documentLayout=E.layout(text,config,data,blankElements.offsets);missing=documentLayout.unsupported;$('pages').innerHTML=documentLayout.pages.map(page=>`<div class="paper-page">${E.pageSVG(page,documentLayout,{guides:$('showTrend').checked})}<span class="page-number">${String(page.index+1).padStart(2,'0')}</span></div>`).join('');$('documentStats').textContent=`${documentLayout.pages.length} หน้า · ${documentLayout.lines.length} บรรทัด`;}
  $('charCount').textContent=Array.from(text).length.toLocaleString('th-TH')+' ตัวอักษร';
  const unsupported=[...new Set(missing)].filter(c=>c!=='◌');
  $('notice').hidden=unsupported.length===0;
  $('notice').textContent=unsupported.length?`ตัวอักษร ${unsupported.slice(0,14).join(' ')} ยังไม่มีตัวอย่างลายมือ ใช้ตัวพิมพ์มาตรฐานแทนในตำแหน่งนั้น`:'';
  refreshExportButtons();updateZoom();window.ElementEditor.mount();window.AnswerPanel.sync();window.PreviewTextEditor.refresh();window.WorkspaceUI?.sync();window.HandwritingHighlighter.mount();
}
function refreshExportButtons(){$('downloadPng').disabled=exporting||!data||(!window.PDFEditor.active&&!$('textInput').value.trim()&&!window.HandwritingHighlighter.hasInk());$('downloadPdf').disabled=$('downloadPng').disabled;$('exportGoodNotes').disabled=$('downloadPng').disabled;}
function schedule(){if(!renderQueued){renderQueued=true;requestAnimationFrame(render);}}
for(const key of rangeKeys)$(key).addEventListener('input',()=>{config[key]=Number($(key).value);displaySettings();schedule();});
for(const key of ['ink','avoidTails'])$(key).addEventListener('input',()=>{config[key]=$(key).type==='checkbox'?$(key).checked:$(key).value;displaySettings();schedule();});
$('textInput').addEventListener('input',schedule);$('showTrend').addEventListener('change',schedule);
$('sampleButton').addEventListener('click',()=>{if($('textInput').value.trim()&&$('textInput').value!==sampleText&&!confirm('แทนที่ข้อความปัจจุบันด้วยข้อความตัวอย่าง?'))return;$('textInput').value=sampleText;schedule();});
$('resetButton').addEventListener('click',()=>{Object.assign(config,E.APP_DEFAULTS);displaySettings();schedule();toast('คืนค่าลายมือแล้ว ข้อความยังอยู่เหมือนเดิม');});
document.querySelectorAll('[data-ink]').forEach(b=>b.addEventListener('click',()=>{config.ink=b.dataset.ink;displaySettings();schedule();}));
$('shuffleButton').addEventListener('click',()=>{config.seed=Math.floor(Math.random()*1e8);schedule();toast('เปลี่ยนจังหวะและรูปตัวอักษรแล้ว');});
function updateZoom(){document.querySelectorAll('.paper-page').forEach(p=>p.style.setProperty('--page-width',(730*zoom)+'px'));$('pages').style.minWidth=zoom>1?(730*zoom)+'px':'';$('zoomLabel').textContent=zoom===1?'พอดีหน้า':Math.round(zoom*100)+'%';}
function changeZoom(next){
  const scroll=$('paperScroll'),page=$('pages').children[currentPreviewPage()];
  if(!page){zoom=next;updateZoom();return;}
  const viewport=scroll.getBoundingClientRect(),before=page.getBoundingClientRect();
  const anchorX=viewport.left+viewport.width/2,anchorY=viewport.top+Math.min(viewport.height/2,Math.max(0,before.bottom-viewport.top));
  const x=(anchorX-before.left)/before.width,y=(anchorY-before.top)/before.height;
  zoom=next;updateZoom();const after=page.getBoundingClientRect();
  scroll.scrollTo({left:scroll.scrollLeft+after.left+x*after.width-anchorX,top:scroll.scrollTop+after.top+y*after.height-anchorY,behavior:'instant'});
  window.PreviewTextEditor.refresh();
}
$('zoomIn').addEventListener('click',()=>changeZoom(Math.min(4,Math.round((zoom+.15)*100)/100)));$('zoomOut').addEventListener('click',()=>changeZoom(Math.max(.55,Math.round((zoom-.15)*100)/100)));
$('settingsToggle').addEventListener('click',()=>window.WorkspaceUI?.showPanel('work',true));
$('previewToggle').addEventListener('click',()=>window.WorkspaceUI?.showSidebar(false));
let exporting=false,exportUrl=null;
window.ElementEditor.init({getContext:()=>window.PDFEditor.active?window.PDFEditor.selected:blankElements,render});
window.PDFEditor.init({getCurrentPage:currentPreviewPage,getConfig:()=>config,getNewConfig:()=>({...config,...preferences.read()}),getData:()=>data,toast});
window.AnswerPanel.init({flush:render,toast});
window.PreviewTextEditor.init({
  resolve(node){const box=node.closest('.handwriting-box');if(window.PDFEditor.active)return box?{key:box.dataset.boxId}:null;const page=node.closest('.paper-page');return page?{key:'blank',page:[...$('pages').children].indexOf(page)}:null;},
  choose(target){if(window.PDFEditor.active&&window.PDFEditor.selected?.id!==target.key)window.PDFEditor.choose(target.key);},
  isSelected(target){return window.PDFEditor.selected?.id===target.key;},
  surface(target,offset){
    if(!data)return null;
    if(window.PDFEditor.active){const box=window.PDFEditor.boxes.find(b=>b.id===target.key);if(!box||window.PDFEditor.selected?.id!==box.id)return null;const page=window.PDFEditor.pages[box.page],layout=window.PDFEditor.getLayout(box);return {text:box.text,lines:layout.layoutLines,size:box.config.size,ink:box.config.ink,x:box.x,y:box.y,page:page.element,pageWidth:page.width,pageHeight:page.height,label:`แก้คำตอบ${box.questionNumber?'ข้อ '+box.questionNumber:''}บนหน้ากระดาษ`};}
    if(!documentLayout)return null;
    if(Number.isFinite(offset)){const page=documentLayout.pages.find(p=>p.lines.some(l=>l.placed.some(t=>offset>=t.start&&offset<=t.end)));if(page)target.page=page.index;}
    const page=documentLayout.pages[Math.min(target.page,documentLayout.pages.length-1)],node=$('pages').children[page?.index];if(!page||!node)return null;return {text:$('textInput').value,lines:page.lines,size:config.size,ink:config.ink,x:0,y:0,page:node,pageWidth:page.width,pageHeight:page.height,label:'แก้ข้อความลายมือบนหน้ากระดาษ'};
  },
  setText(target,text){if(window.PDFEditor.active)window.PDFEditor.setAnswer(target.key,text);else {$('textInput').value=text;render();}}
});
function showPreference(){const stored=preferences.read(),saved={...E.APP_DEFAULTS,...stored};$('preferenceStatus').textContent=stored?`ค่าที่บันทึก: ${saved.size} px · ${saved.weight.toFixed(2)}× · ระยะบรรทัด ${saved.lineHeight.toFixed(2)}×`:'บันทึกค่าปัจจุบันให้กล่องว่างและกล่องใหม่';$('applyPreference').disabled=!stored||(window.PDFEditor.active&&!window.PDFEditor.selected);}
$('savePreference').addEventListener('click',()=>{
  render();
  const persisted=preferences.save(config),count=window.PDFEditor.applyStyleToEmpty(preferences.read());showPreference();
  const message=count?`บันทึกแล้ว · ปรับค่ากล่องว่าง ${count} กล่อง`:'บันทึกค่าลายมือแล้ว';
  toast(persisted?message:message+' · เก็บค่าได้เฉพาะหน้านี้');
});
$('applyPreference').addEventListener('click',()=>{
  const saved=preferences.read();if(!saved||window.PDFEditor.active&&!window.PDFEditor.selected)return;
  render();Object.assign(config,saved);displaySettings();render();
  toast(window.PDFEditor.active?'ใช้ค่าลายมือที่บันทึกกับกล่องนี้แล้ว':'ใช้ค่าลายมือที่บันทึกกับข้อความนี้แล้ว');
});
showPreference();
document.addEventListener('pdf-editor-change',event=>{
  const editor=window.PDFEditor;
  if(event.detail.modeChanged){
    if(editor.active&&!previousPdfMode){blankText=$('textInput').value;blankConfig={...config};if(preferences.read())Object.assign(config,preferences.read());}
    if(!editor.active&&previousPdfMode){$('textInput').value=blankText;Object.assign(config,blankConfig);}
    previousPdfMode=editor.active;
  }
  if(editor.active&&event.detail.selectionChanged){const box=editor.selected;if(box){Object.assign(config,box.config);$('textInput').value=box.text;}else $('textInput').value='';}
  $('textInput').disabled=editor.active&&!editor.selected;$('sampleButton').disabled=$('textInput').disabled;
  $('documentTextEditor').hidden=editor.active;
  $('textInput').placeholder=editor.active?'พิมพ์ข้อความลงในกล่องที่เลือก…':'พิมพ์หรือวางข้อความไทย–อังกฤษที่นี่…';
  $('pdfToolbar').hidden=!editor.active;
  const worksheet=editor.active&&editor.kind!=='blank';
  $('answerControls').hidden=!worksheet;
  $('clearPdf').hidden=!worksheet;
  $('identityControls').hidden=!worksheet;
  document.body.classList.toggle('pdf-mode',editor.active);displaySettings();render();showPreference();
  const titleNote=document.querySelector('.preview-title small');if(titleNote)titleNote.textContent=editor.active?`${editor.kind==='image'?'ภาพ':'PDF'} · คลิกข้อความบนหน้าเพื่อแก้ไข`:'A4 · คลิกข้อความบนหน้าเพื่อแก้ไข';
});
$('closeExport').addEventListener('click',()=>$('exportDialog').close());
let preparedExportFile=null,sharing=false,goodnotesExport=false;
const SHARE_LABEL=$('shareExport').innerHTML;
$('exportDialog').addEventListener('cancel',event=>{if(sharing)event.preventDefault();});
$('shareExport').addEventListener('click',async()=>{
  if(sharing||!window.HandwritingExport.canShareFile(preparedExportFile))return;
  sharing=true;const button=$('shareExport'),original=button.innerHTML;button.disabled=true;button.textContent='กำลังเปิดเมนูแชร์…';$('closeExport').disabled=true;$('exportShareStatus').textContent='';
  try{
    // File preparation happened before this click, preserving native user activation.
    await navigator.share({files:[preparedExportFile],title:preparedExportFile.name});
    $('exportShareStatus').textContent='แชร์ไฟล์แล้ว';
  }catch(error){
    $('exportShareStatus').textContent=error.name==='AbortError'?'ยกเลิกการแชร์แล้ว กดแชร์ใหม่ได้':'เปิดเมนูแชร์ไม่ได้ ลองอีกครั้ง หรือกดดาวน์โหลดไฟล์';
  }finally{sharing=false;button.innerHTML=original;button.disabled=!window.HandwritingExport.canShareFile(preparedExportFile);$('closeExport').disabled=false;}
});
function prepareExportShare(file,goodnotes=false){
  preparedExportFile=window.HandwritingExport.createShareFile(file);
  const available=window.HandwritingExport.canShareFile(preparedExportFile);
  // GoodNotes has no public file format; it imports PDF from the share sheet.
  $('exportTitle').textContent=goodnotes?'พร้อมส่งเข้า GoodNotes':'ไฟล์ลายมือพร้อมแล้ว';
  $('shareExport').innerHTML=goodnotes?SHARE_LABEL.replace('แชร์ไฟล์','เปิดใน GoodNotes'):SHARE_LABEL;
  $('shareExport').disabled=!available;$('exportLink').className='button '+(available?'secondary':'primary');$('exportShareStatus').textContent='';
  $('exportShareTip').textContent=goodnotes
    ?(available?'กดปุ่มนี้ แล้วเลือก GoodNotes ในเมนูแชร์ (ถ้าไม่เห็น กด "เพิ่มเติม") หรือดาวน์โหลด แล้วเปิดไฟล์จากแอปไฟล์':'ดาวน์โหลดไฟล์ .goodnotes แล้วเปิดจากแอปไฟล์ หรือ GoodNotes › นำเข้า')
    :(available?'เลือกแอปหรือบันทึกลงเครื่องจากเมนูแชร์ของอุปกรณ์':'เบราว์เซอร์นี้ยังแชร์ไฟล์โดยตรงไม่ได้ กดดาวน์โหลดไฟล์ แล้วแชร์จากไฟล์ที่บันทึกไว้');
}
let pendingExport=null;
function exportContext(){
  const pdfMode=window.PDFEditor.active,doc=pdfMode?null:E.layout($('textInput').value,{...config},data,blankElements.offsets);
  return {pdfMode,doc,total:pdfMode?window.PDFEditor.pages.length:doc.pages.length,revision:pdfMode?window.PDFEditor.documentRevision:null};
}
function currentPreviewPage(){
  const viewport=$('paperScroll').getBoundingClientRect();let current=0,visible=-1;
  [...$('pages').querySelectorAll('.paper-page')].forEach((page,index)=>{const rect=page.getBoundingClientRect(),height=Math.max(0,Math.min(rect.bottom,viewport.bottom)-Math.max(rect.top,viewport.top));if(height>visible){visible=height;current=index;}});
  return current;
}
function chooseExportPages(type){
  if(exporting||!data)return;render();const context=exportContext();if(!context.total)return;
  pendingExport={type,...context,current:Math.min(currentPreviewPage(),context.total-1)};
  $('exportPagesTitle').textContent=type==='pdf'?'เลือกหน้าส่งออก PDF':'เลือกหน้าบันทึกภาพ';
  $('exportPagesSummary').textContent=`เอกสารทั้งหมด ${context.total} หน้า`;
  $('exportScope').value='all';$('exportCurrentOption').textContent=`หน้าที่กำลังดู (หน้า ${pendingExport.current+1})`;
  $('exportPageNumbers').value='';$('exportPageNumbers').removeAttribute('aria-invalid');$('exportPageNumbers').placeholder=context.total>1?`1, ${context.total}`:'1';
  $('customExportPages').hidden=true;$('exportPagesError').hidden=true;$('exportPagesDialog').showModal();
}
$('exportScope').addEventListener('change',()=>{const custom=$('exportScope').value==='custom';$('customExportPages').hidden=!custom;$('exportPagesError').hidden=true;$('exportPageNumbers').removeAttribute('aria-invalid');if(custom)$('exportPageNumbers').focus();});
$('cancelExportPages').addEventListener('click',()=>$('exportPagesDialog').close());
$('exportPagesDialog').addEventListener('close',()=>pendingExport=null);
$('exportPagesForm').addEventListener('submit',event=>{
  event.preventDefault();if(!pendingExport||exporting)return;const context=exportContext();
  if(context.pdfMode!==pendingExport.pdfMode||context.revision!==pendingExport.revision){$('exportPagesDialog').close();toast('เอกสารเปลี่ยนแล้ว กรุณาเลือกหน้าส่งออกใหม่');return;}
  let indices;try{indices=$('exportScope').value==='current'?[pendingExport.current]:$('exportScope').value==='custom'?window.HandwritingExport.parsePages($('exportPageNumbers').value,context.total):window.HandwritingExport.pageIndices(undefined,context.total);}
  catch(error){$('exportPagesError').textContent=error.message;$('exportPagesError').hidden=false;$('exportPageNumbers').setAttribute('aria-invalid','true');$('exportPageNumbers').focus();return;}
  const type=pendingExport.type;$('exportPagesDialog').close();exportFile(type,indices);
});
// Wrap the exported PDF as a .goodnotes notebook, with a small cover thumbnail.
async function goodnotesFile(pdf,make,selection,ink=[]){
  const bytes=new Uint8Array(await pdf.blob.arrayBuffer());let thumbnail=null;
  try{
    const first=selection?.length?[Math.min(...selection)]:[0],png=await make('png',first),image=await createImageBitmap(png.blob);
    const canvas=document.createElement('canvas'),scale=Math.min(1,600/image.width);canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);
    const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const jpeg=await new Promise(r=>canvas.toBlob(r,'image/jpeg',.85));thumbnail=new Uint8Array(await jpeg.arrayBuffer());
  }catch(error){console.warn('thumbnail',error);}
  const title=pdf.name.replace(/\.[^.]+$/,'');
  const strokes=window.HandwritingGoodNotes.inkToStrokes(ink,pdf.pdfPages||[]);
  return {blob:await window.HandwritingGoodNotes.build(bytes,{title,thumbnail,strokes}),name:title+'.goodnotes',count:pdf.count};
}
async function exportFile(type,selection){
  if(exporting||!data)return;exporting=true;const pdfMode=window.PDFEditor.active,doc=pdfMode?null:E.layout($('textInput').value,{...config},data,blankElements.offsets);const button=goodnotesExport?$('exportGoodNotes'):type==='pdf'?$('downloadPdf'):$('downloadPng');const original=button.innerHTML;
  $('downloadPng').disabled=true;$('downloadPdf').disabled=true;$('exportGoodNotes').disabled=true;
  try{const progress=(i,total)=>{button.textContent=`เตรียม ${i}/${total}`;};const make=(kind,pages)=>pdfMode?window.PDFEditor.exportFile(kind,progress,pages):window.HandwritingExport.exportDocument(doc,kind,progress,pages);let file;if(goodnotesExport){const ink=[];window.HandwritingExport.captureInk(ink);try{file=await make('pdf',selection);}finally{window.HandwritingExport.captureInk(null);}file=await goodnotesFile(file,make,selection,ink);}else file=await make(type,selection);const count=file.count;if(exportUrl)URL.revokeObjectURL(exportUrl);exportUrl=URL.createObjectURL(file.blob);$('exportLink').href=exportUrl;$('exportLink').download=file.name;$('exportFilename').textContent=file.name;$('exportDescription').textContent=goodnotesExport?`${count} หน้า · ไฟล์ GoodNotes (.goodnotes)`:type==='pdf'?`${count} หน้า ${pdfMode&&window.PDFEditor.kind!=='blank'?'รวมข้อความลายมือบนไฟล์ต้นฉบับแล้ว':'A4 พร้อมนำเข้าแอปจดโน้ต'}` : count>1?`ภาพ PNG ${count} หน้า รวมในไฟล์ ZIP`:'ภาพ PNG ความละเอียดสูง';prepareExportShare(file,goodnotesExport);$('exportDialog').showModal();}
  catch(error){console.error(error);toast(error.message||'ส่งออกไม่สำเร็จ ลองใหม่อีกครั้ง');}
  finally{exporting=false;button.innerHTML=original;refreshExportButtons();}
}
$('downloadPdf').addEventListener('click',()=>{goodnotesExport=false;chooseExportPages('pdf');});$('exportGoodNotes').addEventListener('click',()=>{goodnotesExport=true;chooseExportPages('pdf');});$('downloadPng').addEventListener('click',()=>{goodnotesExport=false;chooseExportPages('png');});
$('textInput').value=sampleText;displaySettings();
fetch('glyphs.json?v=ai1').then(r=>{if(!r.ok)throw Error('Cannot load handwriting');return r.json();}).then(d=>{data=d;$('sourceCount').textContent=Object.keys(d.glyphs).length+' ตัว';window.PDFEditor.newBlank(sampleText,true);render();}).catch(error=>{console.error(error);$('errorDialog').showModal();});
window.HandwritingStudio={config,exportPages:(type,indices)=>exportFile(type,indices),get document(){return documentLayout;},get data(){return data;},setText(text){$('textInput').value=text;render();},resetZoom(){changeZoom(1);},render,toast,refreshExportButtons};

// Structured actions use the same state and renderer as the visible controls.
const modelContext=document.modelContext;
if(modelContext?.registerTool){
  const lifecycle=new AbortController();
  const state=()=>{const editor=window.PDFEditor,box=editor.selected,block=editor.active&&box&&data?window.PDFEditor.getLayout(box):null;return {mode:editor.active?'pdf':'blank',characters:Array.from($('textInput').value).length,pages:editor.active?editor.pages.length:documentLayout?.pages.length||0,lines:editor.active?(block?.lines||0):documentLayout?.lines.length||0,settings:{...config},unsupported:editor.active?(block?.unsupported||[]):documentLayout?.unsupported||[],selectedBox:box?.id||null,boxes:editor.boxes.map(b=>({id:b.id,page:b.page+1,x:b.x,y:b.y,width:b.w,height:b.h,text:b.text}))};};
  const limits={size:[4,64],weight:[.5,3.5],width:[320,690],lineHeight:[.8,10],spacing:[0,10],englishLetterSpacing:[0,20],englishWordSpacing:[.5,5],trend:[0,100],drift:[0,100],jitter:[0,100],variation:[0,100],markX:[-3,3],markGap:[.3,3],narrow:[0,100],wordGap:[0,100],slant:[-10,20],lean:[0,100],ascender:[0,100],englishExtra:[0,100]};
  const tools=[
    {name:'read_handwriting_settings',title:'อ่านการตั้งค่าลายมือ',description:'Read current handwriting settings, page counts, and on-device answer and student-field detection diagnostics.',inputSchema:{type:'object',properties:{},additionalProperties:false},annotations:{readOnlyHint:true,untrustedContentHint:false},execute(input){if(input&&Object.keys(input).length)throw Error('Unexpected parameter');return {...state(),answerDetection:window.PDFEditor.pages.map(p=>p.answerDiagnostics).filter(Boolean),identityDetection:window.PDFEditor.pages.map(p=>p.identityDiagnostics).filter(Boolean)};}},
    {name:'configure_handwriting',title:'ปรับลายมือ',description:'Adjust weight, baseline trend, spacing, width, size, ink and paper using the same controls as the interface.',inputSchema:{type:'object',properties:Object.fromEntries([...Object.entries(limits).map(([key,[minimum,maximum]])=>[key,{type:'number',minimum,maximum}]),['ink',{type:'string',pattern:'^#[0-9a-fA-F]{6}$'}],['paper',{type:'string',enum:['ruled','grid','dots','blank']}]]),additionalProperties:false},annotations:{readOnlyHint:false,untrustedContentHint:false},execute(input){
      if(!input||typeof input!=='object'||Array.isArray(input))throw Error('Expected settings object');
      for(const [key,value]of Object.entries(input)){if(limits[key]){if(typeof value!=='number'||!Number.isFinite(value)||value<limits[key][0]||value>limits[key][1])throw Error(`Invalid ${key}`);}else if(key==='ink'){if(typeof value!=='string'||!/^#[0-9a-fA-F]{6}$/.test(value))throw Error('Invalid ink');}else if(key==='paper'){if(!['ruled','grid','dots','blank'].includes(value))throw Error('Invalid paper');}else throw Error(`Unknown setting ${key}`);}
      Object.assign(config,input);displaySettings();render();return state();
    }},
    {name:'set_handwriting_text',title:'เปลี่ยนข้อความ',description:'Replace text in the selected document text box or blank handwriting document.',inputSchema:{type:'object',properties:{text:{type:'string',maxLength:10000}},required:['text'],additionalProperties:false},annotations:{readOnlyHint:false,untrustedContentHint:true},execute(input){if(!input||typeof input.text!=='string'||input.text.length>10000||Object.keys(input).some(k=>k!=='text'))throw Error('Invalid text');if(window.PDFEditor.active&&!window.PDFEditor.selected)throw Error('Select or add a PDF text box first');$('textInput').value=input.text;render();return state();}},
    {name:'add_pdf_text_box',title:'เพิ่มกล่องข้อความบน PDF',description:'Add and select a handwriting text box on a page of the locally opened PDF or image document. Page numbers start at 1.',inputSchema:{type:'object',properties:{page:{type:'integer',minimum:1},text:{type:'string',maxLength:10000},x:{type:'number',minimum:0},y:{type:'number',minimum:0}},required:['page'],additionalProperties:false},annotations:{readOnlyHint:false,untrustedContentHint:true},execute(input){if(!window.PDFEditor.active)throw Error('Open a PDF first');if(!input||Object.keys(input).some(k=>!['page','text','x','y'].includes(k))||!Number.isInteger(input.page)||input.page<1||input.page>window.PDFEditor.pages.length||('text'in input&&(typeof input.text!=='string'||input.text.length>10000))||['x','y'].some(k=>k in input&&(!Number.isFinite(input[k])||input[k]<0)))throw Error('Invalid text box');window.PDFEditor.addBox(input.page-1,input.x??56,input.y??100,input.text??'');return state();}},
    {name:'update_pdf_text_box',title:'เลือกและปรับกล่องข้อความ',description:'Select an existing PDF text box, edit its text and move or resize it. Geometry is clamped to the page.',inputSchema:{type:'object',properties:{id:{type:'string'},text:{type:'string',maxLength:10000},x:{type:'number',minimum:0},y:{type:'number',minimum:0},width:{type:'number',minimum:80},height:{type:'number',minimum:40}},required:['id'],additionalProperties:false},annotations:{readOnlyHint:false,untrustedContentHint:true},execute(input){if(!input||Object.keys(input).some(k=>!['id','text','x','y','width','height'].includes(k))||!window.PDFEditor.active||!window.PDFEditor.boxes.some(b=>b.id===input.id)||('text'in input&&(typeof input.text!=='string'||input.text.length>10000))||['x','y','width','height'].some(k=>k in input&&(!Number.isFinite(input[k])||input[k]<(k==='width'?80:k==='height'?40:0))))throw Error('Invalid box update');window.PDFEditor.choose(input.id);if('text'in input){$('textInput').value=input.text;render();}const geometry={};for(const [k,key]of [['x','x'],['y','y'],['width','w'],['height','h']])if(k in input)geometry[key]=input[k];window.PDFEditor.setGeometry(geometry);return state();}}
  ];
  for(const tool of tools)try{Promise.resolve(modelContext.registerTool(tool,{signal:lifecycle.signal})).catch(()=>{});}catch{}
  window.addEventListener('pagehide',()=>lifecycle.abort(),{once:true});
}
