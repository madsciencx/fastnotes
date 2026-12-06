(function(root){
  'use strict';
  const M=root.HandwritingPDFModel,X=root.HandwritingExport;
  const $=id=>document.getElementById(id);
  let options={},pdf=null,original=null,sourceBytes=null,sourceType='',documentKind='pdf',filename='',pages=[],boxes=[],selectedId=null,active=false,currentPage=0,serial=0,observer=null,pdfjsPromise=null,loading=false;
  const selected=()=>active?boxes.find(b=>b.id===selectedId)||null:null;
  const emit=(selectionChanged=false,modeChanged=false)=>document.dispatchEvent(new CustomEvent('pdf-editor-change',{detail:{selectionChanged,modeChanged}}));
  // The student's details are typed into the Answers panel and kept only in
  // this browser's storage, never in the source code.
  const PROFILE_KEY='handwriting-studio.student.v1',PROFILE_FIELDS=['givenName','surname','room','number'];
  function studentProfile(){let saved={};try{saved=JSON.parse(root.localStorage.getItem(PROFILE_KEY))||{};}catch{}return Object.fromEntries(PROFILE_FIELDS.map(k=>[k,typeof saved[k]==='string'?saved[k].trim().slice(0,60):'']));}
  function saveStudentProfile(){const value=Object.fromEntries(PROFILE_FIELDS.map(k=>[k,$('student-'+k).value.trim().slice(0,60)]));try{root.localStorage.setItem(PROFILE_KEY,JSON.stringify(value));return true;}catch{return false;}}
  const newConfig=()=>({...(options.getNewConfig||options.getConfig)()});
  let scan=null,documentRevision=0,sequenceAfterDelete=false;const dismissedAnswerKeys=new Set();
  // Blank paper is a document of A4 pages with no source file: the same text
  // boxes, highlights, page tools and export work on it as on a PDF.
  let paper='ruled',includePaper=true,docToken='';
  const newToken=()=>root.crypto?.randomUUID?.()||String(Date.now())+Math.random();
  const A4W=595.28,A4H=841.89*794/A4W,RULE_TOP=105,RULE_STEP=9.5*2.1;
  function blankPage(index){const scale=794/A4W;return {index,blank:true,width:794,height:A4H,scale,transform:[scale,0,0,-scale,0,A4H],element:null,canvas:null,layer:null,task:null,rendered:false};}
  function paintPaper(ctx,width,height,ratio,style){
    ctx.save();ctx.scale(ratio,ratio);ctx.fillStyle='#fff';ctx.fillRect(0,0,width,height);
    if(style==='ruled'){ctx.strokeStyle='#dfe6f2';ctx.lineWidth=1;ctx.beginPath();for(let y=RULE_TOP;y<1060;y+=RULE_STEP){ctx.moveTo(40,y+3);ctx.lineTo(754,y+3);}ctx.stroke();}
    else if(style==='grid'){ctx.strokeStyle='#e9edf5';ctx.lineWidth=.8;ctx.beginPath();for(let x=0;x<=width;x+=24){ctx.moveTo(x,0);ctx.lineTo(x,height);}for(let y=0;y<=height;y+=24){ctx.moveTo(0,y);ctx.lineTo(width,y);}ctx.stroke();}
    else if(style==='dots'){ctx.fillStyle='#dce3ef';for(let x=12;x<width;x+=24)for(let y=12;y<height;y+=24){ctx.beginPath();ctx.arc(x,y,.8,0,Math.PI*2);ctx.fill();}}
    ctx.restore();
  }
  // Hand-drawn X marks (choice-marks.js) become the variants of ✗ used for multiple-choice answers.
  const glyphs=()=>{const d=options.getData();if(d?.glyphs&&root.HandwritingChoiceMarks&&!d.glyphs['✗'])d.glyphs['✗']=root.HandwritingChoiceMarks;if(d?.glyphs&&root.HandwritingTickMarks&&!d.glyphs['✓'])d.glyphs['✓']=root.HandwritingTickMarks;return d;};
  const boxNodes=new Map();
  const getLayout=(box,guides=false)=>M.cachedBlock(box,glyphs(),guides);
  // One pdf.js worker is started ahead of time and shared by every document, so
  // opening a file does not wait for the 2 MB worker to download and start.
  let sharedWorker=null;
  async function pdfjs(){
    if(!pdfjsPromise)pdfjsPromise=import('./vendor/pdfjs/pdf.mjs').then(lib=>{lib.GlobalWorkerOptions.workerSrc=new URL('./vendor/pdfjs/pdf.worker.mjs',document.baseURI).href;return lib;}).catch(e=>{pdfjsPromise=null;throw e;});
    return pdfjsPromise;
  }
  function pdfWorker(lib){if(!sharedWorker||sharedWorker.destroyed){try{sharedWorker=new lib.PDFWorker({name:'fastnotes'});}catch{sharedWorker=null;}}return sharedWorker;}
  function warmUp(){pdfjs().then(pdfWorker).catch(()=>{});}
  if(typeof root.addEventListener==='function'){if(document.readyState==='complete')setTimeout(warmUp,800);else root.addEventListener('load',()=>setTimeout(warmUp,800),{once:true});}
  function stopPreview(){if(observer)observer.disconnect();for(const page of pages){page.task?.cancel();page.task=null;page.rendered=false;if(page.canvas){page.canvas.width=1;page.canvas.height=1;}}}
  async function paintPage(info){
    if(info.rendered||info.task||!active)return;
    if(info.blank){const r=Math.min(1.7,Math.sqrt(6000000/(info.width*info.height)));info.canvas.width=Math.ceil(info.width*r);info.canvas.height=Math.ceil(info.height*r);paintPaper(info.canvas.getContext('2d'),info.width,info.height,r,paper);info.rendered=true;info.element.classList.add('pdf-rendered');return;}
    const ratio=Math.min(1.7,8192/info.width,8192/info.height,Math.sqrt(6000000/(info.width*info.height)));
    const viewport=info.pdfPage.getViewport({scale:info.scale*ratio});
    info.canvas.width=Math.ceil(viewport.width);info.canvas.height=Math.ceil(viewport.height);
    const task=info.pdfPage.render({canvasContext:info.canvas.getContext('2d'),viewport});info.task=task;
    try{await task.promise;if(info.task===task){info.rendered=true;info.element.classList.add('pdf-rendered');}}
    catch(error){if(error.name!=='RenderingCancelledException'){console.error(error);info.element.dataset.renderError='เปิดภาพหน้านี้ไม่สำเร็จ ลองเลือกไฟล์อีกครั้ง';}}
    finally{if(info.task===task)info.task=null;}
  }
  function selectPage(index,scroll=false){currentPage=Math.max(0,Math.min(pages.length-1,index));$('pdfPageSelect').value=String(currentPage);if(scroll){if(root.WorkspaceUI)root.WorkspaceUI.scrollToPage(currentPage);else pages[currentPage]?.element.scrollIntoView({block:'start',inline:'start',behavior:'instant'});}}
  function mount(){
    if(!active)return;stopPreview();$('pages').replaceChildren();
    for(const info of pages){
      if(!info.element){
        const element=document.createElement('div');element.className='paper-page pdf-page';element.style.aspectRatio=`794 / ${info.height}`;
        const canvas=document.createElement('canvas');canvas.className='pdf-background';canvas.setAttribute('role','img');
        const layer=document.createElement('div');layer.className='box-layer';
        const number=document.createElement('span');number.className='page-number';
        element.append(canvas,layer,number);info.element=element;info.canvas=canvas;info.layer=layer;
        element.addEventListener('click',event=>{if(event.target.closest('.handwriting-box'))return;selectPage(info.index);});
      }
      const label=documentKind==='blank'?'กระดาษ':documentKind==='image'?'ภาพ':'PDF';info.element.dataset.page=info.index;info.element.setAttribute('aria-label',`${label} หน้า ${info.index+1}`);info.canvas.setAttribute('aria-label',`${documentKind==='blank'?'พื้นกระดาษ':'ต้นฉบับ '+label} หน้า ${info.index+1}`);info.element.querySelector('.page-number').textContent=String(info.index+1).padStart(2,'0');
      $('pages').append(info.element);info.element.classList.remove('pdf-rendered');
    }
    observer=new IntersectionObserver(entries=>{for(const entry of entries){const info=pages[Number(entry.target.dataset.page)];if(entry.isIntersecting)paintPage(info);else{info.task?.cancel();info.task=null;info.rendered=false;info.canvas.width=1;info.canvas.height=1;info.element.classList.remove('pdf-rendered');}}},{root:$('paperScroll'),rootMargin:'500px'});
    pages.forEach(p=>observer.observe(p.element));renderBoxes();selectPage(currentPage);
  }
  async function loadFile(file,{confirmed=false,quiet=false}={}){
    if(loading||!file)return false;
    if(!confirmed&&(boxes.some(b=>b.text.trim())||root.HandwritingHighlighter?.hasInk('pdf'))&&!confirm('เปิดไฟล์ใหม่แทนไฟล์เดิม? ส่งออกงานเดิมก่อน หากต้องการเก็บข้อความและไฮไลต์ที่เพิ่มไว้'))return;
    if(scan){scan.cancelled=true;scan.task?.cancel();}
    loading=true;$('uploadPdf').disabled=true;$('clearPdf').disabled=true;$('pdfStatus').textContent='กำลังเปิดไฟล์…';let candidate=null,task=null,passwordRequired=false;
    try{
      if(file.size>80*1024*1024)throw Error('ไฟล์ใหญ่กว่า 80 MB กรุณาลดขนาดก่อน');
      const reader=pdfjs();reader.catch(()=>{});
      const inputBytes=new Uint8Array(await file.arrayBuffer()),converted=await root.HandwritingImageDocument.toPDF(file,inputBytes,n=>{$('pdfStatus').textContent=`กำลังเปิดภาพ หน้า ${n}…`;}),bytes=converted.bytes,lib=await reader;
      const worker=pdfWorker(lib);
      task=lib.getDocument({data:bytes.slice(),...(worker?{worker}:{}),cMapUrl:new URL('./vendor/pdfjs/cmaps/',document.baseURI).href,cMapPacked:true,standardFontDataUrl:new URL('./vendor/pdfjs/standard_fonts/',document.baseURI).href,wasmUrl:new URL('./vendor/pdfjs/wasm/',document.baseURI).href,isEvalSupported:false});
      let rejectPassword;const passwordFailure=new Promise((resolve,reject)=>{rejectPassword=reject;});
      task.onPassword=()=>{passwordRequired=true;rejectPassword(Error('Protected PDF'));};candidate=await Promise.race([task.promise,passwordFailure]);
      if(candidate.numPages>500)throw Error('PDF เกิน 500 หน้า กรุณาแยกไฟล์ก่อน');
      // All page requests go to the worker at once; it answers them in one pass.
      if(candidate.numPages>1)$('pdfStatus').textContent=`กำลังเปิด ${candidate.numPages} หน้า…`;
      const nextPages=await Promise.all(Array.from({length:candidate.numPages},async(_,index)=>{
        const page=await candidate.getPage(index+1),base=page.getViewport({scale:1}),scale=794/base.width,viewport=page.getViewport({scale});
        return {index,source:index,pdfPage:page,width:794,height:viewport.height,scale,transform:[...viewport.transform],element:null,canvas:null,layer:null,task:null,rendered:false};
      }));
      stopPreview();if(pdf)await pdf.loadingTask.destroy();pdf=candidate;candidate=null;original=bytes;sourceBytes=inputBytes;sourceType=converted.kind==='pdf'?'application/pdf':file.type||'application/octet-stream';documentKind=converted.kind;filename=file.name;documentRevision++;docToken=newToken();pages=nextPages;boxes=[];boxNodes.clear();selectedId=null;currentPage=0;sequenceAfterDelete=false;dismissedAnswerKeys.clear();
      $('pdfPageSelect').replaceChildren(...pages.map(p=>{const option=document.createElement('option');option.value=p.index;option.textContent=`${p.index+1} / ${pages.length}`;return option;}));
      $('pdfFilename').textContent=filename;$('pdfFilename').title=filename;
      $('pdfStatus').textContent=`${filename} · ${pages.length} หน้า · เปิดในอุปกรณ์ของคุณ${converted.note?' · '+converted.note:''}`;
      $('answerStatus').textContent='';root.HandwritingHighlighter?.reset('pdf');active=true;clearBoxHistory();mount();emit(true,true);if(!quiet)options.toast('เปิดไฟล์แล้ว กด “ค้นหาเส้นคำตอบ” หรือเพิ่มกล่องเองได้');
      $('identityStatus').textContent='';return true;
    }catch(error){console.error(error);if(task)await task.destroy().catch(()=>{});const message=passwordRequired?'PDF นี้มีรหัสผ่าน กรุณาเปิดและบันทึกฉบับไม่มีรหัสผ่านก่อน':/^(ไฟล์|PDF เกิน|ภาพ|TIFF|เปิดภาพ|เปิดตัวอ่าน|สร้างภาพ|ไม่พบภาพ)/.test(error.message||'')?error.message:'เปิดไฟล์ไม่สำเร็จ กรุณาเลือก PDF หรือภาพที่สมบูรณ์';$('pdfStatus').textContent=message;options.toast(message);}
    finally{loading=false;$('uploadPdf').disabled=false;$('clearPdf').disabled=false;$('pdfInput').value='';}
    return false;
  }
  async function clearDocument(confirmed=false){
    if(loading||!pages.length)return;
    if((boxes.some(b=>b.text.trim())||root.HandwritingHighlighter?.hasInk('pdf')||$('aiAnswerInput').value.trim())&&confirmed!==true){$('clearPdfDialog').showModal();return;}
    if(scan){const job=scan;job.cancelled=true;job.task?.cancel();scan=null;if(job.ocr){const worker=job.ocr;job.ocr=null;worker.terminate().catch(()=>{});}}
    for(const node of boxNodes.values())node.remove();
    boxes=[];boxNodes.clear();selectedId=null;currentPage=0;serial=0;documentRevision++;sequenceAfterDelete=false;dismissedAnswerKeys.clear();
    for(const page of pages)delete page.answerDiagnostics;
    root.PreviewTextEditor?.close();root.AnswerPanel.reset();root.HandwritingHighlighter?.reset('pdf');
    active=true;mount();
    $('answerStatus').textContent='';$('detectAnswers').textContent='⌕ ค้นหาเส้นคำตอบ';$('detectAnswers').removeAttribute('aria-busy');
    $('fillIdentity').textContent='กรอกชื่อ–สกุล ห้อง เลขที่';$('fillIdentity').removeAttribute('aria-busy');$('identityStatus').textContent='';
    clearBoxHistory();emit(true,true);options.toast('ล้างลายมือ ไฮไลต์ และกล่องคำตอบแล้ว');
  }
  // Room and number as two new boxes beside the selected box (or at the top of the page), one undo step.
  function fillRoomNumber(){
    if(!active||!glyphs()||loading)return;
    const profile=studentProfile(),parts=[['room',profile.room],['number',profile.number]].filter(p=>p[1]);
    if(!parts.length){$('identityStatus').textContent='ใส่ห้องและเลขที่ในตั้งค่า (ฟันเฟือง) ก่อน';options.toast($('identityStatus').textContent);root.GoodNotesUI?.openAISettings?.();$('student-room').focus();return;}
    const from=selected(),pageIndex=from?from.page:currentPage,page=pages[pageIndex];if(!page)return;
    rememberBoxes();let x=from?from.x+from.w+12:56,y=from?from.y:100,last=null;
    for(const [kind,text] of parts){
      const width=Math.max(70,Array.from(text).length*22+40);
      if(x+width>page.width-12){x=from?from.x:56;y+=from?from.h+8:60;}
      const box=M.clampBox({id:'box'+(++serial),page:pageIndex,x,y,w:width,h:Math.max(60,from?.h||60),text,offsets:{},config:{...(from?.config||newConfig())}},page);
      fit(box);boxes.push(box);last=box;x=box.x+box.w+12;
    }
    selectedId=last.id;selectPage(pageIndex);renderBoxes();emit(true);
    $('identityStatus').textContent='สร้างกล่องห้องและเลขที่แล้ว ลากไปวางตรงช่องได้';options.toast($('identityStatus').textContent);
  }
  async function fillIdentity(){
    if(!active||!pdf||loading||!glyphs())return;
    if(scan){if(scan.identity){scan.cancelled=true;scan.task?.cancel();}else options.toast('รอค้นหาเส้นคำตอบเสร็จ หรือกดหยุดค้นหาก่อน');return;}
    const profile=studentProfile();
    if(!PROFILE_FIELDS.some(k=>profile[k])){$('identityStatus').textContent='กรอกชื่อ นามสกุล ห้อง เลขที่ ในตั้งค่า (ฟันเฟือง) ก่อน';options.toast($('identityStatus').textContent);$('studentProfile').open=true;root.GoodNotesUI?.openAISettings?.();$('student-givenName').focus();return;}
    const box=selected();
    if(box){
      setAnswer(box.id,root.HandwritingIdentityFields.value({kind:'fullName'},profile));
      $('identityStatus').textContent='ใส่ชื่อ–นามสกุลในกล่องที่เลือกแล้ว';options.toast($('identityStatus').textContent);return;
    }
    const job={identity:true,document:pdf,cancelled:false,task:null},button=$('fillIdentity'),status=$('identityStatus'),found=[];scan=job;button.setAttribute('aria-busy','true');
    const labels={fullName:'ชื่อ–สกุล',givenName:'ชื่อ',surname:'นามสกุล',room:'ห้อง',number:'เลขที่'};
    try{
      for(const info of pages){
        if(job.cancelled||pdf!==job.document||!active)break;
        button.textContent=`หยุดกรอก (${info.index+1}/${pages.length})`;status.textContent=`กำลังหาช่องข้อมูล หน้า ${info.index+1} / ${pages.length}…`;
        let fields=info.identityFields;
        if(!fields){
          const text=info.nativeText||(info.nativeText=await info.pdfPage.getTextContent()),parts=root.HandwritingTableAnswers.textParts(text.items,info.transform);
          fields=root.HandwritingIdentityFields.detect(parts,[],info.width,info.height);
          const ratio=Math.min(2.5,8192/info.width,Math.sqrt(3000000/(info.width*info.height*.4))),viewport=info.pdfPage.getViewport({scale:info.scale*ratio}),canvas=document.createElement('canvas');
          try{
            canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height*.4);
            job.task=info.pdfPage.render({canvasContext:canvas.getContext('2d',{willReadFrequently:true}),viewport});await job.task.promise;job.task=null;if(job.cancelled)break;
            const image=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height),lines=[...root.HandwritingAnswerLines.detect(image,{scale:ratio,minimum:20,metadata:true}),...root.HandwritingIdentityFields.rules(image,ratio)];
            fields=root.HandwritingIdentityFields.detect(parts,lines,info.width,info.height);
            if(!fields.length&&parts.map(p=>p.text).join('').replace(/[^A-Za-zก-๙]/g,'').length<16){
              if(!job.ocr)job.ocr=await root.Tesseract.createWorker(['eng','tha'],1,{workerPath:new URL('./vendor/tesseract/worker.min.js',document.baseURI).href,corePath:new URL('./vendor/tesseract/core/',document.baseURI).href,langPath:new URL('./vendor/tesseract/lang',document.baseURI).href,gzip:false,workerBlobURL:false});
              if(job.cancelled)break;await job.ocr.setParameters({tessedit_pageseg_mode:'11'});
              const read=await job.ocr.recognize(canvas,{}, {blocks:true}),ocrParts=root.HandwritingIdentityFields.fromOCR(read.data.blocks,ratio);fields=root.HandwritingIdentityFields.detect(ocrParts,lines,info.width,info.height);info.identityDiagnostics={page:info.index+1,strategy:'ocr',parts:ocrParts,lines,fields};
            }
            if(!job.cancelled)info.identityFields=fields;
          }finally{canvas.width=canvas.height=1;job.task=null;}
        }
        for(const field of fields){const text=root.HandwritingIdentityFields.value(field,profile);if(text)found.push({info,field,text});}
      }
      if(job.cancelled||pdf!==job.document||!active)return;
      for(const {info,field,text}of found){
        let box=boxes.find(b=>b.page===info.index&&b.identityField?.key===field.key);
        if(box){root.HandwritingElements.reconcile(box,text);fit(box);continue;}
        const cfg=newConfig();if(Number.isFinite(field.fontHeight))cfg.size=Math.min(cfg.size,Math.max(4,field.fontHeight*1.4));let doc;
        // Keep short header fields on one line, including narrow room/number blanks.
        do{doc=root.HandwritingEngine.layout(text,{...cfg,width:Math.max(16,field.w-8)},glyphs());if(doc.pages.flatMap(p=>p.lines).length<=1||cfg.size<=4)break;cfg.size=Math.max(4,cfg.size-.5);}while(true);
        const baseline=field.y-2,y=Math.max(0,baseline+doc.inkTop-3);
        box=M.clampBox({id:'box'+(++serial),page:info.index,x:field.x,y,w:field.w,h:Math.max(16,baseline-y+doc.inkBottom+4),firstBaseline:baseline-y,contentPadding:4,text,config:cfg,offsets:{},identityField:field},info);boxes.push(box);fit(box);
      }
      if(found.length){selectPage(found[0].info.index,true);renderBoxes();emit(!!selected()?.identityField);}
      const kinds=new Set(found.map(f=>labels[f.field.kind])),missing=['ชื่อ–สกุล','ห้อง','เลขที่'].filter(k=>k==='ชื่อ–สกุล'?!kinds.has(k)&&!kinds.has('ชื่อ'):!kinds.has(k));
      status.textContent=found.length?`กรอก ${found.length} ช่องแล้ว${missing.length?' · ไม่พบช่อง '+missing.join(' / '):''} · ลากกล่องเพื่อปรับตำแหน่งได้`:'ไม่พบช่องชื่อ ห้อง หรือเลขที่ในส่วนบนของเอกสาร เพิ่มกล่องข้อความเองได้';options.toast(status.textContent);
    }catch(error){if(!job.cancelled&&pdf===job.document){console.error(error);status.textContent='อ่านช่องข้อมูลไม่สำเร็จ ลองอีกครั้ง หรือเพิ่มกล่องข้อความเอง';options.toast(status.textContent);}}
    finally{if(job.ocr)await job.ocr.terminate().catch(()=>{});if(scan===job){scan=null;button.textContent='กรอกชื่อ–สกุล ห้อง เลขที่';button.removeAttribute('aria-busy');if(job.cancelled)status.textContent='หยุดกรอกข้อมูลแล้ว';}}
  }
  function activate(value){if(value&&!pages.length)return;if(active===value)return;if(scan){scan.cancelled=true;scan.task?.cancel();}active=value;if(value)mount();else stopPreview();emit(true,true);}
  // Box history for Ctrl+Z / Ctrl+Shift+Z: whole-box changes (add, delete, paste, duplicate, AI import).
  const boxUndo=[],boxRedo=[];
  const boxState=()=>JSON.stringify({boxes,selectedId});
  function rememberBoxes(){boxUndo.push(boxState());if(boxUndo.length>60)boxUndo.shift();boxRedo.length=0;root.GoodNotesUI?.sync?.();}
  function restoreBoxes(from,to){
    if(!active||!from.length)return false;to.push(boxState());const state=JSON.parse(from.pop());
    boxes=state.boxes;selectedId=boxes.some(b=>b.id===state.selectedId)?state.selectedId:null;
    for(const b of boxes)serial=Math.max(serial,Number(String(b.id).replace(/\D/g,''))||0);
    renderBoxes();emit(true);root.GoodNotesUI?.sync?.();return true;
  }
  const undoBoxes=()=>restoreBoxes(boxUndo,boxRedo),redoBoxes=()=>restoreBoxes(boxRedo,boxUndo);
  function clearBoxHistory(){boxUndo.length=0;boxRedo.length=0;root.GoodNotesUI?.sync?.();}
  function addBox(pageIndex=currentPage,x=56,y=100,text='',width){
    if(!active||!glyphs())return null;const page=pages[pageIndex];if(!page)return null;rememberBoxes();
    const box=M.clampBox({id:'box'+(++serial),page:pageIndex,x,y,w:Math.max(80,Math.min(width??440,page.width-x-24)),h:140,text,offsets:{},config:newConfig()},page);
    if(page.blank&&paper==='ruled'){const lead=box.config.size*1.6,line=Math.max(0,Math.ceil((box.y+lead-RULE_TOP)/RULE_STEP)),baseline=RULE_TOP+line*RULE_STEP;box.firstBaseline=Math.min(lead,baseline);box.y=baseline-box.firstBaseline;box.lineSnap=RULE_STEP;}
    if(text.trim())fit(box);boxes.push(box);selectedId=box.id;selectPage(pageIndex);renderBoxes();emit(true);return box.id;
  }
  function choose(id,focus=false){if(!boxes.some(b=>b.id===id))return;selectedId=id;selectPage(selected().page);renderBoxes();emit(true);if(focus)root.AnswerPanel.focus(id);}
  function applyStyleToEmpty(style){
    const count=root.HandwritingPreferences.applyToEmpty(boxes,style);
    if(count&&active){renderBoxes();emit();}
    return count;
  }
  async function readBadges(image,ratio,job,badgeAreas){
    const badgeMarkers=[];
    await job.ocr.setParameters({tessedit_pageseg_mode:'10',tessedit_char_whitelist:'0123456789๐๑๒๓๔๕๖๗๘๙'});
    for(const [index,badge]of badgeAreas.entries()){
      if(job.cancelled)break;$('answerStatus').textContent=`กำลังอ่านเลขข้อ ${index+1} / ${badgeAreas.length}…`;
      const crop=document.createElement('canvas');crop.width=crop.height=160;const ctx=crop.getContext('2d'),pixels=ctx.createImageData(160,160);pixels.data.fill(255);
      for(let y=16;y<144;y++)for(let x=16;x<144;x++){
        const nx=(x-80)/128,ny=(y-80)/128;if(nx*nx+ny*ny>.43*.43)continue;
        const px=Math.floor((badge.x+badge.w*(.5+nx))*ratio),py=Math.floor((badge.y+badge.h*(.5+ny))*ratio),p=(py*image.width+px)*4;
        if(Math.min(image.data[p],image.data[p+1],image.data[p+2])>160){const c=(y*160+x)*4;pixels.data[c]=pixels.data[c+1]=pixels.data[c+2]=0;}
      }
      ctx.putImageData(pixels,0,0);const digit=await job.ocr.recognize(crop),number=root.HandwritingQuestions.marker(digit.data.text);
      let readNumber=number;
      if(!readNumber||badgeMarkers.some(m=>m.number===readNumber)){
        let left=160,right=0,top=160,bottom=0;for(let y=0;y<160;y++)for(let x=0;x<160;x++)if(pixels.data[(y*160+x)*4]<128){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
        if(right>=left&&bottom>=top){
          const retryCanvas=document.createElement('canvas'),factor=64/(bottom-top+1),width=Math.ceil((right-left+1)*factor);retryCanvas.width=width+32;retryCanvas.height=96;
          const dc=retryCanvas.getContext('2d');dc.fillStyle='#fff';dc.fillRect(0,0,retryCanvas.width,96);dc.drawImage(crop,left,top,right-left+1,bottom-top+1,16,16,width,64);
          await job.ocr.setParameters({tessedit_pageseg_mode:'13'});const retry=await job.ocr.recognize(retryCanvas);readNumber=root.HandwritingQuestions.marker(retry.data.text)||readNumber;retryCanvas.width=retryCanvas.height=1;await job.ocr.setParameters({tessedit_pageseg_mode:'10'});
        }
      }
      if(readNumber)badgeMarkers.push({number:readNumber,x:badge.x,y:badge.y,h:badge.h});crop.width=crop.height=1;
    }
    return badgeMarkers;
  }
  let pendingAnswerSearch=null;
  function chooseAnswerSearch(){
    if(scan){detectAnswerLines();return;}
    if(!active||!glyphs()||loading||!pages.length||documentKind==='blank')return;
    const index=Math.max(0,Math.min(pages.length-1,options.getCurrentPage?.()??currentPage));
    pendingAnswerSearch={document:pdf,revision:documentRevision,page:index};
    $('answerSearchSummary').textContent=`เอกสาร ${pages.length} หน้า · กำลังดูหน้า ${index+1}`;
    $('searchCurrentPage').textContent=`เฉพาะหน้าที่กำลังดู (หน้า ${index+1})`;
    $('answerSearchDialog').showModal();
  }
  function startAnswerSearch(scope){
    const request=pendingAnswerSearch;pendingAnswerSearch=null;$('answerSearchDialog').close();
    if(!request||request.document!==pdf||request.revision!==documentRevision)return;
    return detectAnswerLines(scope,request.page);
  }
  async function detectAnswerLines(scope='all',pageIndex=currentPage){
    if(scan){scan.cancelled=true;scan.task?.cancel();scan.ocr?.terminate();scan.ocr=null;return;}
    if(!active||!glyphs()||loading)return;
    const targets=scope==='current'?pages.filter(p=>p.index===pageIndex):[...pages];
    if(!targets.length)return;
    const job={document:pdf,cancelled:false,task:null},cfg=newConfig(),found=[];scan=job;
    const button=$('detectAnswers'),status=$('answerStatus');button.setAttribute('aria-busy','true');
    let completed=0,detected=0;
    try{
      for(const [position,info] of targets.entries()){
        if(job.cancelled||pdf!==job.document||!active)break;
        button.textContent=`หยุดค้นหา (${position+1}/${targets.length})`;status.textContent=`กำลังตรวจเส้นคำตอบ หน้า ${info.index+1} · ${position+1} / ${targets.length} หน้าที่เลือก…`;
        const ratio=Math.min(2,8192/info.width,8192/info.height,Math.sqrt(6000000/(info.width*info.height)));
        const viewport=info.pdfPage.getViewport({scale:info.scale*ratio}),canvas=document.createElement('canvas');
        try{
          canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);
          const context=canvas.getContext('2d',{willReadFrequently:true});job.task=info.pdfPage.render({canvasContext:context,viewport});await job.task.promise;job.task=null;
          if(job.cancelled)break;
          const image=context.getImageData(0,0,canvas.width,canvas.height);
          let lines=root.HandwritingAnswerLines.detect(image,{scale:ratio,metadata:true,pageEdge:true}),nativeContext=null,markers=info.questionMarkers;
          const text=info.nativeText||(info.nativeText=await info.pdfPage.getTextContent());
          const native=root.HandwritingQuestions.context(text.items,info.transform,lines,image,ratio);
          if(native.markers.length>=2||text.items.map(i=>i.str||'').join('').replace(/[^A-Za-zก-๙]/g,'').length>16||native.lines.some(l=>l.nativeBlank)){nativeContext=native;const lib=await pdfjs();let operators=null;const ops=async()=>operators||(operators=await info.pdfPage.getOperatorList());native.illustrations=info.illustrations||(info.illustrations=root.HandwritingQuestions.imageAreas(await ops(),lib.OPS,info.transform,info.width,info.height));native.pictures=info.pictures||(info.pictures=info.pdfPage.getOperatorList?root.HandwritingQuestions.imageAreas(await ops(),lib.OPS,info.transform,info.width,info.height,{all:true}):info.illustrations);lines=native.lines;markers=native.markers;}
          // Without a text layer, short rules hugging printed words are text edges, not answers.
          // The printed name / class / number row (a text layer over a scanned sheet) belongs to the name button.
          if(!nativeContext)lines=root.HandwritingQuestions.clearOfText(lines,image,ratio).filter(l=>!(native.forms||[]).some(f=>Math.abs(l.y-f.baseline)<Math.max(10,(f.h||12)*.85)&&l.x+l.w>=f.x-20&&l.x<=f.x+(f.w||info.width)+24));
          if(!nativeContext&&!markers){
            try{markers=root.HandwritingQuestions.fromText(text.items,info.transform);
            if(markers.length<2){
              status.textContent=`กำลังอ่านเลขข้อในภาพ หน้า ${info.index+1} / ${pages.length}…`;
              if(!job.ocr){job.ocr=await root.Tesseract.createWorker(['eng','tha'],1,{workerPath:new URL('./vendor/tesseract/worker.min.js',document.baseURI).href,corePath:new URL('./vendor/tesseract/core/',document.baseURI).href,langPath:new URL('./vendor/tesseract/lang',document.baseURI).href,gzip:false,workerBlobURL:false});}
              const badgeAreas=root.HandwritingQuestions.badges(image,ratio).filter(b=>lines.some(l=>l.y>b.y+b.h&&l.y-b.y<b.h*4&&l.x>=b.x-16&&l.x<b.x+160)),badgeMarkers=badgeAreas.length>=2?await readBadges(image,ratio,job,badgeAreas):[];
              if(job.cancelled)break;
              // Clear numbered badges need only digit crops and the form header.
              // Real tables still need the full-page text context for empty cells.
              const tableProbe={};if(badgeMarkers.length===badgeAreas.length&&badgeAreas.length>=2)root.HandwritingTableAnswers.detect(image,{scale:ratio,lines,diagnostics:tableProbe});
              const realTable=(tableProbe.cells||[]).some(c=>(tableProbe.cells||[]).filter(a=>a.table===c.table).length>=2);
              const fastBadges=badgeAreas.length>=2&&badgeMarkers.length===badgeAreas.length&&new Set(badgeMarkers.map(m=>m.number)).size===badgeMarkers.length&&!realTable;
              await job.ocr.setParameters({tessedit_pageseg_mode:'11',tessedit_char_whitelist:''});
              if(fastBadges){
                markers=badgeMarkers;const top=Math.min(...badgeMarkers.map(m=>m.y)),header=document.createElement('canvas');header.width=canvas.width;header.height=Math.max(1,Math.ceil(top*ratio));
                try{
                  header.getContext('2d').drawImage(canvas,0,0);const read=await job.ocr.recognize(header,{}, {blocks:true});info.imageContext={...root.HandwritingQuestions.fromOCRContext(read.data.blocks,ratio),partial:true};
                }finally{header.width=header.height=1;}
                info.scanStrategy='badge-crops';
              }else{
              info.scanStrategy='full-page';
              // Small question digits on wide image worksheets need more
              // pixels than line detection. Keep the larger OCR image bounded.
              let ocrCanvas=canvas,ocrRatio=ratio;
              const highRatio=Math.min(4,8192/info.width,8192/info.height,Math.sqrt(8000000/(info.width*info.height)));
              try{
                if(highRatio>ratio*1.1){
                  ocrRatio=highRatio;const highViewport=info.pdfPage.getViewport({scale:info.scale*ocrRatio});ocrCanvas=document.createElement('canvas');ocrCanvas.width=Math.ceil(highViewport.width);ocrCanvas.height=Math.ceil(highViewport.height);
                  job.task=info.pdfPage.render({canvasContext:ocrCanvas.getContext('2d'),viewport:highViewport});await job.task.promise;job.task=null;
                }
                if(job.cancelled)break;
                const read=await job.ocr.recognize(ocrCanvas,{}, {blocks:true});info.imageContext=root.HandwritingQuestions.fromOCRContext(read.data.blocks,ocrRatio);markers=root.HandwritingQuestions.fromOCR(read.data.blocks,ocrRatio);
                // Read narrow question columns separately. Tiny digits beside
                // dense rules are often omitted by whole-page layout analysis.
                const columns=[];
                for(const row of [...lines].sort((a,b)=>a.x-b.x)){
                  let col=columns.find(c=>Math.abs(c.x-row.x)<56);
                  if(!col){col={x:row.x,rows:[]};columns.push(col);}col.rows.push(row);
                }
                const localMarkers=[];
                for(const col of columns.filter(c=>c.rows.length>=3)){
                  if(job.cancelled)break;
                  const left=Math.max(0,col.x-160),top=Math.max(0,Math.min(...col.rows.map(r=>r.y))-28),right=Math.min(info.width,col.x+50),bottom=Math.min(info.height,Math.max(...col.rows.map(r=>r.y))+8);
                  const strip=document.createElement('canvas');strip.width=Math.ceil((right-left)*ocrRatio);strip.height=Math.ceil((bottom-top)*ocrRatio);
                  const ctx=strip.getContext('2d');ctx.drawImage(ocrCanvas,left*ocrRatio,top*ocrRatio,strip.width,strip.height,0,0,strip.width,strip.height);
                  const pixels=ctx.getImageData(0,0,strip.width,strip.height);
                  // Raise pale colored numerals to the same contrast as black text.
                  for(let i=0;i<pixels.data.length;i+=4){const d=pixels.data,v=Math.min(d[i],d[i+1],d[i+2]);d[i]=d[i+1]=d[i+2]=v<200?0:255;}ctx.putImageData(pixels,0,0);
                  const part=await job.ocr.recognize(strip,{}, {blocks:true}),reads=root.HandwritingQuestions.fromOCR(part.data.blocks,ocrRatio).map(m=>({...m,x:m.x+left,y:m.y+top}));
                  const clusters=[];for(const m of reads){let cluster=clusters.find(c=>Math.abs(c.x-m.x)<10);if(!cluster){cluster={x:m.x,items:[]};clusters.push(cluster);}cluster.items.push(m);}
                  const main=clusters.sort((a,b)=>new Set(b.items.map(m=>m.number)).size-new Set(a.items.map(m=>m.number)).size)[0];
                  if(main?.items.length>=2){
                    // Once a number column is located, recognize its individual
                    // rows. This retains small digits that page OCR skips.
                    const x0=Math.max(left,main.x-4),x1=Math.min(right,main.x+7.5),sx=Math.floor((x0-left)*ocrRatio),sw=Math.ceil((x1-x0)*ocrRatio),bands=[];
                    let start=-1,last=-1;
                    for(let y=0;y<strip.height;y++){
                      let ink=0;for(let x=sx;x<Math.min(strip.width,sx+sw);x++)if(pixels.data[(y*strip.width+x)*4]<128)ink++;
                      if(ink){if(start<0)start=y;last=y;}
                      if(start>=0&&(!ink&&y-last>ocrRatio||y===strip.height-1)){if(last-start>=2.5*ocrRatio&&last-start<14*ocrRatio)bands.push({top:start,bottom:last});start=-1;}
                    }
                    const refined=[];await job.ocr.setParameters({tessedit_pageseg_mode:'10',tessedit_char_whitelist:'0123456789๐๑๒๓๔๕๖๗๘๙'});
                    for(const band of bands){
                      if(job.cancelled)break;
                      let a=sw,b=0;for(let y=band.top;y<=band.bottom;y++)for(let x=0;x<sw;x++)if(pixels.data[(y*strip.width+sx+x)*4]<128){a=Math.min(a,x);b=Math.max(b,x);}
                      const dh=band.bottom-band.top+1,factor=64/dh,dw=Math.ceil((b-a+1)*factor),digitCanvas=document.createElement('canvas');digitCanvas.width=dw+32;digitCanvas.height=96;const dc=digitCanvas.getContext('2d');dc.fillStyle='#fff';dc.fillRect(0,0,digitCanvas.width,digitCanvas.height);dc.imageSmoothingEnabled=false;dc.drawImage(strip,sx+a,band.top,b-a+1,dh,16,16,dw,64);
                      const contextCanvas=document.createElement('canvas'),contextRight=main.x<col.x-24?col.x:Math.min(info.width,main.x+110),ch=dh+ocrRatio*2,cw=Math.ceil((contextRight-x0)*ocrRatio),cf=48/ch;
                      contextCanvas.width=Math.ceil(cw*cf)+32;contextCanvas.height=80;const cc=contextCanvas.getContext('2d');cc.fillStyle='#fff';cc.fillRect(0,0,contextCanvas.width,contextCanvas.height);cc.drawImage(ocrCanvas,x0*ocrRatio,(top*ocrRatio+band.top-ocrRatio),cw,ch,16,16,cw*cf,48);
                      await job.ocr.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:''});const contextRead=await job.ocr.recognize(contextCanvas);let number=root.HandwritingQuestions.marker(contextRead.data.text,{hierarchy:true});contextCanvas.width=contextCanvas.height=1;
                      await job.ocr.setParameters({tessedit_pageseg_mode:'10',tessedit_char_whitelist:'0123456789๐๑๒๓๔๕๖๗๘๙'});
                      const digit=number?{data:{text:contextRead.data.text}}:await job.ocr.recognize(digitCanvas);if(!number)number=root.HandwritingQuestions.marker(digit.data.text);
                      let retryText='';
                      if(!number){
                        digitCanvas.width=b-a+33;digitCanvas.height=dh+32;const small=digitCanvas.getContext('2d');small.fillStyle='#fff';small.fillRect(0,0,digitCanvas.width,digitCanvas.height);small.drawImage(strip,sx+a,band.top,b-a+1,dh,16,16,b-a+1,dh);
                        await job.ocr.setParameters({tessedit_pageseg_mode:'13'});const retry=await job.ocr.recognize(digitCanvas);retryText=retry.data.text;number=root.HandwritingQuestions.marker(retryText);await job.ocr.setParameters({tessedit_pageseg_mode:'10'});
                      }
                      if(number)refined.push({number,x:main.x,y:top+band.top/ocrRatio,h:dh/ocrRatio});digitCanvas.width=digitCanvas.height=1;
                    }
                    await job.ocr.setParameters({tessedit_pageseg_mode:'11',tessedit_char_whitelist:''});
                    localMarkers.push(...(refined.length>=main.items.length?refined:main.items));
                  }strip.width=strip.height=1;
                }
                if(localMarkers.length>=2)markers=localMarkers;
              }finally{if(ocrCanvas!==canvas)ocrCanvas.width=ocrCanvas.height=1;job.task=null;}
              if(badgeMarkers.length>=2&&new Set(badgeMarkers.map(m=>m.number)).size===badgeMarkers.length)markers=badgeMarkers;
              }
            }
            }catch(error){if(job.cancelled||error.name==='RenderingCancelledException')throw error;console.warn('Question labels unavailable; numbering answer areas automatically.',error);markers=[];}
            if(job.cancelled)break;markers=[...markers,...(info.imageContext?.letters||[])];info.questionMarkers=markers;
          }
          const ruled=root.HandwritingQuestions.lineRegions(lines,markers,image,ratio,nativeContext||info.imageContext,{start:detected+1,ocr:!nativeContext});
          const tableDiagnostics={};
          const tableFields=root.HandwritingTableAnswers.detect(image,{scale:ratio,printed:nativeContext?root.HandwritingTableAnswers.textParts(text.items,info.transform):info.imageContext?.partial?null:info.imageContext?.printed||null,forms:(nativeContext||info.imageContext)?.forms||[],images:nativeContext?.pictures||[],lines,diagnostics:tableDiagnostics});
          const answerBlocks=root.HandwritingQuestions.mainAnswerRegions(ruled,tableFields,markers,{start:detected+1});
          // Headings followed by plain white space (no rules) get one box for that space.
          // With two or more such headings, rules above the first one are the page header
          // (name/date blanks, divider lines), not answers; the name button handles those.
          if(nativeContext?.headings?.length>=2){const first=Math.min(...nativeContext.headings.map(h=>h.y));for(let i=answerBlocks.length-1;i>=0;i--)if(answerBlocks[i].kind!=='table'&&answerBlocks[i].y<first-4)answerBlocks.splice(i,1);}
          if(nativeContext?.headings?.length)answerBlocks.push(...root.HandwritingQuestions.blankRegions(nativeContext.headings,answerBlocks,image,ratio,nativeContext.printed));
          // Multiple-choice questions get one small box that becomes an X on the chosen option.
          for(const c of nativeContext?.choices||[])if(!answerBlocks.some(b=>b.y<c.y+c.h&&b.y+(b.h||0)>c.question.y))answerBlocks.push(c);
          // True/false statements get one mark spot each (✓ or ✗). A short blank detected on the
          // same spot is that mark's place, not a separate answer.
          for(const m of nativeContext?.marks||[]){
            for(let i=answerBlocks.length-1;i>=0;i--){const b=answerBlocks[i];if(b.kind!=='table'&&b.kind!=='choice'&&b.kind!=='mark'&&Math.abs((b.y??0)-(m.y+m.h))<m.h*1.2&&(m.soleBlank||b.x<m.x+m.w+6&&b.x+(b.w||0)>m.x-6&&(b.w||0)<m.w+40))answerBlocks.splice(i,1);}
            answerBlocks.push(m);}
          detected+=answerBlocks.length;
          info.answerDiagnostics={page:info.index+1,strategy:nativeContext?'native-text':info.scanStrategy||'cached-markers',lines,markers,tables:tableDiagnostics,regions:answerBlocks.map(b=>({number:b.number,group:b.group,x:b.x,y:b.y,w:b.w,rows:b.lines.length,...(b.kind==='table'?{kind:'table',row:b.row,column:b.column}:{})}))};
          for(const line of answerBlocks){
            const key=line.questionKey?`${info.index}:q:${line.questionKey}`:`${info.index}:${Math.round(line.x)}:${Math.round(line.y)}:${Math.round(line.w)}:${line.lines.length}`;
            if(dismissedAnswerKeys.has(key)||[...boxes,...found].some(b=>b.page===info.index&&(b.answerLine?.key===key||b.answerLine?.tableKey===key||(line.kind!=='table'||!b.answerLine?.tableKey)&&root.HandwritingQuestions.coveredField(line,b))))continue;
            if(line.kind==='blank'){
              const box=M.clampBox({id:'box'+(++serial),page:info.index,x:line.x,y:line.y,w:line.w,h:line.h,contentPadding:4,text:'',questionNumber:line.number,questionGroup:'',questionLabel:'',config:{...cfg},offsets:{},answerLine:{...line,key,emptyHeight:line.h}},info);found.push(box);continue;
            }
            if(line.kind==='choice'){
              const o=line.options[0],size=Math.max(6,o.h*.75),s=Math.ceil(size*1.75)+2;
              const box=M.clampBox({id:'box'+(++serial),page:info.index,x:Math.max(0,o.x-s-2),y:o.y+o.h/2-s/2,w:s,h:s,contentPadding:0,text:'',questionNumber:line.number,questionGroup:'',questionLabel:'',config:{...cfg,size,variation:cfg.variation||65},offsets:{},answerLine:{...line,key,emptyHeight:s}},info);found.push(box);continue;
            }
            if(line.kind==='mark'){
              const size=Math.max(6,line.h*.8),s=Math.ceil(size*1.75)+2;
              const box=M.clampBox({id:'box'+(++serial),page:info.index,x:Math.max(0,(line.printedSpot?line.x+line.w/2:line.question.x-9-size*.6)-size*.59),y:line.y+line.h*.62-size*.44,w:s,h:s,contentPadding:0,text:'',questionNumber:line.number,questionGroup:'',questionLabel:'',config:{...cfg,size,variation:cfg.variation||65},offsets:{},answerLine:{...line,key,emptyHeight:s}},info);found.push(box);continue;
            }
            if(line.kind==='table'){
              // One box per empty cell, so each answer is written inside its own cell.
              // The cells keep the table's question number; tableKey ties them together.
              const cells=line.cells?.length>1?line.cells:null;
              if(!cells){const box=M.clampBox({id:'box'+(++serial),page:info.index,x:line.x+4,y:line.y+4,w:line.w-8,h:line.h-8,contentPadding:4,text:'',questionNumber:line.number,questionGroup:'',questionLabel:'',config:{...cfg},offsets:{},answerLine:{...line,key,emptyHeight:line.h-8}},info);found.push(box);continue;}
              for(const [i,c]of cells.entries()){
                const cellKey=`${key}:cell:${i}`;if(dismissedAnswerKeys.has(cellKey))continue;
                const box=M.clampBox({id:'box'+(++serial),page:info.index,x:c.x+4,y:c.y+4,w:c.w-8,h:c.h-8,contentPadding:4,text:'',questionNumber:line.number,questionGroup:'',questionLabel:'',config:{...cfg},offsets:{},answerLine:{...line,x:c.x,y:c.y,w:c.w,h:c.h,row:c.row,column:c.column,cells:[c],key:cellKey,tableKey:key,emptyHeight:c.h-8}},info);found.push(box);
              }
              continue;
            }
            const spacing=lines.reduce((gap,other)=>{
              const distance=Math.abs(line.y-other.y);
              // Inline blanks share rows with printed words, even when the next
              // blank is horizontally separate. Keep their empty handles short.
              return distance>8?Math.min(gap,distance):gap;
            },27);
            const topHeight=Math.max(16,Math.min(24,spacing-3)),emptyHeight=topHeight+line.span,baseline=line.y-2;
            const box=M.clampBox({id:'box'+(++serial),page:info.index,x:line.x-12,y:baseline-topHeight+4,w:line.w+24,h:emptyHeight,text:'',questionNumber:line.number||'',questionGroup:line.group||'',questionLabel:line.label||'',config:{...cfg},offsets:{},answerLine:{...line,key,emptyHeight}},info);
            box.firstBaseline=baseline-box.y;found.push(box);
          }
          completed++;
        }finally{canvas.width=1;canvas.height=1;job.task=null;}
        await new Promise(resolve=>setTimeout(resolve,0));
      }
      if(pdf!==job.document||!active)return;
      boxes.push(...found);root.HandwritingQuestions.renumberFields(boxes,{forceSequence:sequenceAfterDelete});
      if(found.length){selectedId=found[0].id;selectPage(found[0].page,true);renderBoxes();emit(true);}
      const unknown=found.filter(b=>!b.questionNumber).length;
      status.textContent=`${job.cancelled?'หยุดแล้ว · ':''}ตรวจ ${completed} หน้า · เพิ่ม ${found.length} ช่องคำตอบ${unknown?` · ${unknown} ช่องยังอ่านเลขข้อไม่ได้ กรุณาระบุเลขข้อในรายการ`:found.length?'':detected?' · ช่องคำตอบมีกรอบอยู่แล้ว ไม่เพิ่มซ้ำ':' · ยังอ่านช่องคำตอบไม่ได้ สามารถเพิ่มกล่องเองได้'}`;
      options.toast(status.textContent);
    }catch(error){
      if(!job.cancelled&&error.name!=='RenderingCancelledException'){console.error(error);status.textContent='ตรวจเส้นคำตอบไม่สำเร็จ ลองอีกครั้ง หรือเพิ่มกล่องด้วยปุ่ม ＋';options.toast(status.textContent);}
      else if(scan===job)status.textContent='หยุดค้นหาแล้ว';
    }finally{if(job.ocr)await job.ocr.terminate();if(scan===job){scan=null;button.textContent='⌕ ค้นหาเส้นคำตอบ';button.removeAttribute('aria-busy');}}
  }
  // Multiple choice: a letter (ก ข ค ง, a–d, 1–4) or the option text moves the box onto that
  // option label and writes an X there. Anything else is kept as typed.
  function choiceAnswer(box,text){
    const line=box?.answerLine;if(line?.kind==='mark'&&typeof text==='string')return markAnswer(box,text);if(line?.kind!=='choice'||typeof text!=='string')return text;
    const t=text.trim().replace(/^(?:ตอบ|คำตอบ|answer)\s*[:：]?\s*/iu,'').replace(/^ข้อ\s*/u,''),s=line.emptyHeight;
    if(!t){const o=line.options[0];box.x=Math.max(0,o.x-s-2);box.y=o.y+o.h/2-s/2;return '';}
    if(/^[xX×✗✕]$/u.test(t))return '✗';
    const m=t.match(/^[(（]?\s*([กขคงจ]|[a-eA-E]|[1-5])(?=\s*[.)）]|\s|$)/u);
    let index=m?('กขคงจ'.includes(m[1])?'กขคงจ'.indexOf(m[1]):/\d/.test(m[1])?Number(m[1])-1:'abcde'.indexOf(m[1].toLowerCase())):-1;
    if(!(index>=0&&index<line.options.length))index=line.options.findIndex(o=>o.text&&o.text.length>2&&t.includes(o.text));
    const o=line.options[index];if(!o)return text;
    const k=box.config?.size||o.h*.75;box.x=o.x+o.h*.3-k*.59;box.y=o.y+o.h*.62-k*.44;line.chosen=o.label;box.config={...box.config,seed:Math.floor(Math.random()*1e8)};return '✗';
  }
  // True/false: ✓ for a true statement, ✗ for a false one; a new random mark each time.
  function markAnswer(box,text){
    const t=text.trim().replace(/^(?:ตอบ|คำตอบ|answer)s*[:：]?s*/iu,'');if(!t)return '';
    const mark=/^(?:[✓✔√/]|ถูก|true|t|correct|yes|ใช่)/iu.test(t)?'✓':/^(?:[✗✕×xX]|ผิด|false|f|wrong|no|ไม่)/iu.test(t)?'✗':null;
    if(!mark)return text;box.config={...box.config,seed:Math.floor(Math.random()*1e8)};return mark;
  }
  function setAnswer(id,text){
    const box=boxes.find(b=>b.id===id);if(!box||typeof text!=='string'||text.length>10000)return;
    text=choiceAnswer(box,text);if(root.HandwritingElements.reconcile(box,text))root.ElementEditor.changed(box);fit(box);selectedId=id;selectPage(box.page);renderBoxes();emit(true);
  }
  function numberAnswer(id,value){
    const box=boxes.find(b=>b.id===id),number=root.HandwritingQuestions.digits(value).trim();
    if(!box||number&&!root.HandwritingQuestions.validNumber(number))throw Error('ระบุเลขข้อ 1–999 หรือข้อย่อย เช่น 10.1');
    if(number&&boxes.some(b=>b.id!==id&&b.page===box.page&&b.questionNumber===number&&(!box.questionGroup||!b.questionGroup||b.questionGroup===box.questionGroup)))throw Error('กลุ่มนี้มีช่องคำตอบสำหรับเลขข้อนี้แล้ว');
    box.questionNumber=number;box.questionManual=true;renderBoxes();emit();
  }
  function importAnswers(changes){
    for(const change of changes){const box=boxes.find(b=>b.id===change.id);if(!box||typeof change.text!=='string'||change.text.length>10000)throw Error('คำตอบไม่ถูกต้อง');}
    if(changes.length)rememberBoxes();
    for(const change of changes){const box=boxes.find(b=>b.id===change.id);if(root.HandwritingElements.reconcile(box,choiceAnswer(box,change.text)))root.ElementEditor.changed(box);fit(box);}
    renderBoxes();emit(true);
  }
  function originalFile(){return sourceBytes?{bytes:sourceBytes.slice(),filename,type:sourceType,revision:documentRevision}:null;}
  function documentFile(){return original?{bytes:original.slice(),filename:filename.replace(/\.[^.]+$/,'')+'.pdf',type:'application/pdf',revision:documentRevision}:null;}
  function fit(box){
    if(box.answerLine?.kind==='choice'||box.answerLine?.kind==='mark'){box.h=box.w=box.answerLine.emptyHeight;return;}
    if(box.answerLine?.kind==='table'){box.h=box.answerLine.emptyHeight;return;}
    if(box.answerLine&&!box.text.trim()){
      const baseline=box.y+box.firstBaseline;
      box.h=box.answerLine.emptyHeight||24;box.y=Math.max(0,baseline-box.h+(box.answerLine.span||0)+4);box.firstBaseline=baseline-box.y;return;
    }
    if(Number.isFinite(box.firstBaseline)&&box.text.trim()){
      const doc=root.HandwritingEngine.layout(box.text,{...box.config,lineSnap:box.lineSnap,width:Math.max(25,box.w-(box.contentPadding??12)*2)},glyphs(),box.offsets),baseline=box.y+box.firstBaseline;
      box.y=Math.max(0,baseline+doc.inkTop-4);box.firstBaseline=baseline-box.y;
    }
    const layout=getLayout(box);
    const answerHeight=box.answerLine?.span?box.firstBaseline+box.answerLine.span+4:16;
    box.h=Math.min(pages[box.page].height-box.y,Math.max(box.answerLine?answerHeight:40,layout.needed));
  }
  function syncSelected(text,cfg,guides){const box=selected();if(box){text=choiceAnswer(box,text);const changed=box.text!==text,styleChanged=JSON.stringify(box.config)!==JSON.stringify(cfg);if(root.HandwritingElements.reconcile(box,text))root.ElementEditor.changed(box);box.config=box.answerLine?.kind==='choice'||box.answerLine?.kind==='mark'?{...cfg,seed:box.config.seed,size:box.config.size}:{...cfg};if(changed||Number.isFinite(box.firstBaseline)&&styleChanged)fit(box);}renderBoxes(guides);return boxes.flatMap(b=>getLayout(b).unsupported);}
  function setGeometry(values){const box=selected();if(!box)return;Object.assign(box,M.clampBox({...box,...values},pages[box.page]));renderBoxes();emit();}
  function removeSelected(){const box=selected();if(!box)return;rememberBoxes();if(box.answerLine?.key){dismissedAnswerKeys.add(box.answerLine.key);sequenceAfterDelete=true;}boxes=boxes.filter(b=>b.id!==box.id);root.HandwritingQuestions.renumberFields(boxes,{forceSequence:sequenceAfterDelete});selectedId=boxes.at(-1)?.id||null;renderBoxes();emit(true);}
  // Ctrl+C / Ctrl+V for whole text boxes. Pasted copies land on the current page, stepping down-right each time.
  const BOX_TYPE='application/x-fastnote-box';let boxClip='',boxPastes=0;
  function pasteBox(data,page=currentPage){
    const info=pages[page]||pages[data.page]||pages[0];if(!info)return null;rememberBoxes();const step=20*++boxPastes;
    const copy=M.clampBox({...data,id:'box'+(++serial),page:info.index,questionNumber:'',questionLabel:'',questionGroup:undefined,identityField:undefined,answerLine:null,x:data.x+step,y:data.y+step,config:{...data.config},offsets:JSON.parse(JSON.stringify(data.offsets||{}))},info);
    boxes.push(copy);selectedId=copy.id;renderBoxes();emit(true);return copy;
  }
  function boxShortcutAllowed(){
    if(!active||root.ElementEditor?.enabled)return false;const el=document.activeElement;
    if(!el||!el.matches('input,textarea,select,[contenteditable=true]'))return true;
    return el.classList.contains('preview-text-input')&&el.selectionStart===el.selectionEnd;
  }
  document.addEventListener?.('copy',event=>{
    const box=selected();if(!box||!boxShortcutAllowed()||!event.clipboardData)return;
    boxClip=JSON.stringify(box);boxPastes=0;event.clipboardData.setData('text/plain',box.text||'');event.clipboardData.setData(BOX_TYPE,boxClip);event.preventDefault();options.toast?.('คัดลอกกล่องแล้ว');
  },true);
  document.addEventListener?.('paste',event=>{
    if(!active||root.ElementEditor?.enabled)return;const data=event.clipboardData?.getData(BOX_TYPE)||'';
    const el=document.activeElement,field=el&&el.matches('input,textarea,select,[contenteditable=true]')&&!el.classList.contains('preview-text-input');
    if(!data||field)return;event.preventDefault();event.stopPropagation();
    if(data!==boxClip){boxClip=data;boxPastes=0;}
    try{document.activeElement?.blur?.();pasteBox(JSON.parse(data));}catch{}
  },true);
  // Delete / Backspace removes the selected box when nothing is being typed (or its text is already empty).
  // Ctrl+Z / Ctrl+Shift+Z (Ctrl+Y) undo and redo box changes; while typing inside a box the text field keeps its own undo.
  document.addEventListener?.('keydown',event=>{
    if(!active||root.ElementEditor?.enabled||document.getElementById('highlighterToggle')?.getAttribute('aria-pressed')==='true'||document.querySelector('dialog[open]'))return;
    const el=document.activeElement,typing=el&&el.matches?.('input,textarea,select,[contenteditable=true]'),preview=typing&&el.classList.contains('preview-text-input');
    const key=event.key.toLowerCase(),mod=event.ctrlKey||event.metaKey;
    if(mod&&!event.altKey&&(key==='z'||key==='y')){
      if(typing)return;const redo=key==='y'||event.shiftKey;
      if(redo?redoBoxes():undoBoxes()){event.preventDefault();event.stopPropagation();}
      return;
    }
    if((event.key==='Delete'||event.key==='Backspace')&&!mod&&selected()){
      if(typing&&!(preview&&el.value===''))return;
      event.preventDefault();event.stopPropagation();if(preview)el.blur();removeSelected();
    }
  },true);
  function duplicateSelected(){const box=selected();if(!box)return;rememberBoxes();const copy=M.clampBox({...box,id:'box'+(++serial),questionNumber:'',questionLabel:'',answerLine:null,x:box.x+20,y:box.y+20,config:{...box.config},offsets:JSON.parse(JSON.stringify(box.offsets||{}))},pages[box.page]);boxes.push(copy);selectedId=copy.id;renderBoxes();emit(true);}
  function styleBox(node,box,page){node.style.left=box.x/page.width*100+'%';node.style.top=box.y/page.height*100+'%';node.style.width=box.w/page.width*100+'%';node.style.height=box.h/page.height*100+'%';}
  function fillBox(node,box,guides=false){const content=node.querySelector('.box-content'),result=getLayout(box,guides);if(node.lastLayout!==result){content.innerHTML=box.text?result.svg:'';node.lastLayout=result;}node.classList.toggle('empty-box',!box.text);node.classList.toggle('overflow-box',!!box.text&&result.overflow);}
  // Resize from a bottom corner: the other edges stay put and the box stops at
  // the paper edge (clamping alone would push the whole box sideways).
  function resized(initial,dx,dy,corner,box){
    const page=pages[box.page],minW=box.identityField?20:box.answerLine?48:80,minH=box.answerLine||box.identityField?16:40;
    const h=Math.max(minH,Math.min(initial.h+dy,page.height-initial.y));
    if(corner==='sw'){
      const right=initial.x+initial.w,x=Math.max(0,Math.min(initial.x+dx,right-minW));
      return M.clampBox({...box,x,y:initial.y,w:right-x,h},page);
    }
    return M.clampBox({...box,x:initial.x,y:initial.y,w:Math.max(minW,Math.min(initial.w+dx,page.width-initial.x)),h},page);
  }
  function bindDrag(handle,node,box,resize,touchOnly=false){
    handle.addEventListener('pointerdown',event=>{
      if(event.button!==0||root.HandwritingHighlighter?.enabled||root.ElementEditor?.enabled||touchOnly&&(!['touch','pen'].includes(event.pointerType)||event.target.closest('button')))return;
      const focused=document.activeElement;if(focused?.matches?.('input,textarea,[contenteditable="true"]'))focused.blur();root.PreviewTextEditor?.close();event.preventDefault();event.stopPropagation();if(selectedId!==box.id)choose(box.id);
      const initial={x:box.x,y:box.y,w:box.w,h:box.h},sx=event.clientX,sy=event.clientY,ratio=794/pages[box.page].element.getBoundingClientRect().width;const pointer=event.pointerId;handle.setPointerCapture(pointer);
      const move=e=>{if(e.pointerId!==pointer)return;if(Math.hypot(e.clientX-sx,e.clientY-sy)>5)root.PreviewTextEditor?.cancelTouchTap();const dx=(e.clientX-sx)*ratio,dy=(e.clientY-sy)*ratio;Object.assign(box,resize?resized(initial,dx,dy,resize,box):M.clampBox({...box,x:initial.x+dx,y:initial.y+dy},pages[box.page]));styleBox(node,box,pages[box.page]);if(resize)fillBox(node,box,$('showTrend').checked);};
      const finish=e=>{if(e.pointerId!==pointer)return;if(e.type==='pointercancel')root.PreviewTextEditor?.cancelTouchTap();handle.removeEventListener('pointermove',move);handle.removeEventListener('pointerup',finish);handle.removeEventListener('pointercancel',finish);if(handle.hasPointerCapture(pointer))handle.releasePointerCapture(pointer);renderBoxes();emit();};
      handle.addEventListener('pointermove',move);handle.addEventListener('pointerup',finish);handle.addEventListener('pointercancel',finish);
    });
  }
  function renderBoxes(guides=$('showTrend').checked){
    if(!active||!glyphs())return;const live=new Set(boxes.map(b=>b.id));for(const [id,node]of boxNodes)if(!live.has(id)){node.remove();boxNodes.delete(id);}
    for(const [index,box]of boxes.entries()){
      const info=pages[box.page];let node=boxNodes.get(box.id);if(node){
        node.classList.toggle('selected-box',box.id===selectedId);node.setAttribute('aria-pressed',box.id===selectedId?'true':'false');node.setAttribute('aria-label',`กล่องข้อความ ${index+1} หน้า ${box.page+1}`);styleBox(node,box,info);fillBox(node,box,guides);
        const handle=node.querySelector('.box-drag'),resize=node.querySelector('.box-resize');handle.setAttribute('aria-label',`ลากย้ายกล่องข้อความ ${index+1}`);resize.setAttribute('aria-label',`ปรับขนาดกล่องข้อความ ${index+1}`);handle.textContent=box.questionNumber?`ข้อ ${box.questionNumber}${box.questionGroup?' · กลุ่ม '+box.questionGroup:''} · ลากย้าย`:'⠿ ลากย้าย';
        node.querySelector('.box-placeholder').style.top=Number.isFinite(box.firstBaseline)?Math.max(0,box.firstBaseline-(box.answerLine?12:box.config.size))+'px':'';if(node.parentNode!==info.layer)info.layer.append(node);continue;
      }
      node=document.createElement('div');boxNodes.set(box.id,node);node.className='handwriting-box';node.dataset.boxId=box.id;node.classList.toggle('answer-box',!!box.answerLine);node.classList.toggle('selected-box',box.id===selectedId);node.tabIndex=0;node.setAttribute('role','button');node.setAttribute('aria-label',`กล่องข้อความ ${index+1} หน้า ${box.page+1}`);node.setAttribute('aria-pressed',box.id===selectedId?'true':'false');styleBox(node,box,info);
      const content=document.createElement('div');content.className='box-content';content.setAttribute('aria-hidden','true');
      const placeholder=document.createElement('span');placeholder.className='box-placeholder';placeholder.textContent=box.answerLine?'พิมพ์คำตอบ':'แตะเพื่อพิมพ์';
      if(Number.isFinite(box.firstBaseline))placeholder.style.top=Math.max(0,box.firstBaseline-(box.answerLine?12:box.config.size))+'px';
      const handle=document.createElement('button');handle.className='box-drag';handle.type='button';handle.setAttribute('aria-label',`ลากย้ายกล่องข้อความ ${index+1}`);handle.textContent=box.questionNumber?`ข้อ ${box.questionNumber}${box.questionGroup?' · กลุ่ม '+box.questionGroup:''} · ลากย้าย`:'⠿ ลากย้าย';
      const resize=document.createElement('button');resize.className='box-resize';resize.type='button';resize.setAttribute('aria-label',`ปรับขนาดกล่องข้อความ ${index+1}`);resize.title='ลากเพื่อปรับขนาด';
      const resizeLeft=document.createElement('button');resizeLeft.className='box-resize box-resize-sw';resizeLeft.type='button';resizeLeft.setAttribute('aria-label',`ขยายกล่องข้อความ ${index+1} ทางซ้าย`);resizeLeft.title='ลากเพื่อปรับขนาดทางซ้าย';
      const overflow=document.createElement('span');overflow.className='box-overflow';overflow.textContent='ข้อความเกินกล่อง';
      node.append(content,placeholder,handle,resize,resizeLeft,overflow);fillBox(node,box,guides);
      node.addEventListener('click',e=>{e.stopPropagation();if(e.target.closest('button'))return;if(selectedId!==box.id)choose(box.id);});
      node.addEventListener('keydown',e=>{if(e.target!==node)return;if(e.key==='Enter'){e.preventDefault();choose(box.id,true);return;}if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Delete','Backspace'].includes(e.key))return;e.preventDefault();if(selectedId!==box.id){choose(box.id);return;}if(['Delete','Backspace'].includes(e.key)){removeSelected();return;}const d=e.shiftKey?10:1;setGeometry({x:box.x+(e.key==='ArrowLeft'?-d:e.key==='ArrowRight'?d:0),y:box.y+(e.key==='ArrowUp'?-d:e.key==='ArrowDown'?d:0)});});
      bindDrag(handle,node,box,false);bindDrag(resize,node,box,'se');bindDrag(resizeLeft,node,box,'sw');info.layer.append(node);
    }

  }
  function snapshot(){return {highlights:root.HandwritingHighlighter?.snapshot('pdf')||[],bytes:original?.slice()||null,blank:documentKind==='blank',paper:includePaper?paper:'blank',filename,pages:pages.map(p=>({width:p.width,height:p.height,scale:p.scale,transform:[...p.transform],pdfPage:p.pdfPage,source:p.source,blank:!!p.blank})),boxes:boxes.map(b=>({...b,config:{...b.config},offsets:JSON.parse(JSON.stringify(b.offsets||{}))}))};}
  async function exportFile(type,onProgress=()=>{},selection){
    const job=snapshot(),base=job.filename.replace(/\.[^.]+$/,''),indices=X.pageIndices(selection,job.pages.length),keep=new Set(indices);
    const outputName=extension=>job.filename.toLowerCase().endsWith('.'+extension)?job.filename:`${base}.${extension}`;
    const sourceOf=i=>job.blank?i:job.pages[i].source??i;
    if(type==='pdf'){
      let doc,pdfPages;
      if(job.blank){
        doc=await root.PDFLib.PDFDocument.create();pdfPages=job.pages.map(()=>doc.addPage([A4W,841.89]));
        if(job.paper!=='blank')for(const i of indices){
          const info=job.pages[i],canvas=document.createElement('canvas'),r=2;canvas.width=Math.ceil(info.width*r);canvas.height=Math.ceil(info.height*r);paintPaper(canvas.getContext('2d'),info.width,info.height,r,job.paper);
          const image=await doc.embedPng(await (await X.canvasBlob(canvas,'image/png')).arrayBuffer());pdfPages[i].drawImage(image,{x:0,y:0,width:A4W,height:841.89});canvas.width=1;canvas.height=1;
        }
      }else{doc=await root.PDFLib.PDFDocument.load(job.bytes);pdfPages=doc.getPages();}
      const selectedBoxes=job.boxes.filter(box=>keep.has(box.page));
      let done=0;for(const box of selectedBoxes){onProgress(++done,selectedBoxes.length||1);if(!box.text.trim())continue;
        const overlay=M.exportBlock(box,glyphs(),job.pages[box.page]),placement=M.pdfPlacement(overlay.box,job.pages[box.page].transform);
        await X.drawPDFInk(doc,pdfPages[sourceOf(box.page)],overlay.svg,placement);
      }
      for(const i of indices){
        if(!job.highlights.some(s=>s.page===i))continue;
        const info=job.pages[i],canvas=document.createElement('canvas'),ratio=Math.min(3,8192/info.width,8192/info.height,Math.sqrt(12000000/(info.width*info.height)));
        canvas.width=Math.ceil(info.width*ratio);canvas.height=Math.ceil(info.height*ratio);root.HandwritingHighlighter.drawCanvas(canvas.getContext('2d'),job.highlights,i,ratio);
        const blob=await X.canvasBlob(canvas,'image/png'),image=await doc.embedPng(await blob.arrayBuffer()),placement=M.pdfPlacement({x:0,y:0,w:info.width,h:info.height},info.transform);
        pdfPages[sourceOf(i)].drawImage(image,{x:placement.x,y:placement.y,width:placement.width,height:placement.height,rotate:root.PDFLib.degrees(placement.angle),blendMode:root.PDFLib.BlendMode.Multiply});canvas.width=1;canvas.height=1;
      }
      X.keepPDFPages(doc,indices.map(sourceOf));
      return {blob:new Blob([await doc.save()],{type:'application/pdf'}),name:outputName('pdf'),count:indices.length,pdfPages:doc.getPages()};
    }
    const files=[];
    for(const [position,i]of indices.entries()){
      onProgress(position+1,indices.length);const info=job.pages[i],ratio=Math.min(3,8192/info.width,8192/info.height,Math.sqrt(12000000/(info.width*info.height))),canvas=document.createElement('canvas');
      if(info.blank){canvas.width=Math.ceil(info.width*ratio);canvas.height=Math.ceil(info.height*ratio);paintPaper(canvas.getContext('2d'),info.width,info.height,ratio,job.paper);}
      else{const viewport=info.pdfPage.getViewport({scale:info.scale*ratio});canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);await info.pdfPage.render({canvasContext:canvas.getContext('2d'),viewport}).promise;}
      const ctx=canvas.getContext('2d');
      for(const box of job.boxes.filter(b=>b.page===i&&b.text.trim())){const content=M.exportBlock(box,glyphs(),info),overlay=await X.pageCanvas(content.svg,ratio,true);ctx.drawImage(overlay,content.box.x*ratio,content.box.y*ratio,content.box.w*ratio,content.box.h*ratio);overlay.width=1;overlay.height=1;}
      root.HandwritingHighlighter.drawCanvas(ctx,job.highlights,i,ratio);
      const blob=await X.canvasBlob(canvas,'image/png');files.push({name:indices.length>1?`${base}-${String(i+1).padStart(3,'0')}.png`:outputName('png'),bytes:new Uint8Array(await blob.arrayBuffer())});canvas.width=1;canvas.height=1;
    }
    return {blob:files.length===1?new Blob([files[0].bytes],{type:'image/png'}):X.zipFiles(files),name:outputName(files.length===1?'png':'zip'),count:indices.length};
  }
  async function newBlank(text='',confirmed=false){
    if(loading)return false;
    if(!confirmed&&(boxes.some(b=>b.text.trim())||root.HandwritingHighlighter?.hasInk('pdf'))){$('newBlankDialog').showModal();return false;}
    if(scan){scan.cancelled=true;scan.task?.cancel();scan=null;}
    stopPreview();if(pdf)await pdf.loadingTask.destroy().catch(()=>{});
    for(const node of boxNodes.values())node.remove();
    pdf=null;original=null;sourceBytes=null;sourceType='';documentKind='blank';filename='กระดาษเปล่า';documentRevision++;docToken=newToken();
    pages=[blankPage(0)];boxes=[];boxNodes.clear();selectedId=null;currentPage=0;serial=0;sequenceAfterDelete=false;dismissedAnswerKeys.clear();
    root.PreviewTextEditor?.close();root.AnswerPanel?.reset();root.HandwritingHighlighter?.reset('pdf');
    $('pdfFilename').textContent='';$('pdfStatus').textContent='กระดาษเปล่า · แตะกล่องเพื่อพิมพ์ หรือเพิ่มกล่องข้อความ';$('answerStatus').textContent='';$('identityStatus').textContent='';
    active=true;mount();
    if(glyphs())addBox(0,60,90,text,674);
    emit(true,true);return true;
  }
  function addPage(){
    if(!active||documentKind!=='blank')return;
    pages.push(blankPage(pages.length));documentRevision++;mount();selectPage(pages.length-1,true);emit(true);
  }
  function removePages(list){
    const drop=new Set(list.filter(i=>Number.isInteger(i)&&i>=0&&i<pages.length));
    if(!drop.size)return 0;if(drop.size>=pages.length)throw Error('ต้องเหลืออย่างน้อย 1 หน้า');
    if(scan){scan.cancelled=true;scan.task?.cancel();}
    stopPreview();root.PreviewTextEditor?.close();
    const shift=i=>[...drop].filter(d=>d<i).length;
    boxes=boxes.filter(b=>!drop.has(b.page));for(const b of boxes)b.page-=shift(b.page);
    for(const [id,node]of boxNodes)if(!boxes.some(b=>b.id===id)){node.remove();boxNodes.delete(id);}
    root.HandwritingHighlighter?.removePages('pdf',drop);
    for(const i of drop)pages[i].element?.remove();
    pages=pages.filter((_,i)=>!drop.has(i));pages.forEach((p,i)=>{p.index=i;});
    if(!boxes.some(b=>b.id===selectedId))selectedId=null;
    currentPage=Math.max(0,Math.min(currentPage-shift(currentPage),pages.length-1));documentRevision++;mount();emit(true);return drop.size;
  }
  // Saved work: everything needed to rebuild the document after a reload.
  // withSource:false leaves out the (possibly large) original file; `token`
  // names it, so a store can keep one copy per opened document.
  function saveState({withSource=true}={}){
    if(!pages.length)return null;
    return {v:1,token:docToken,kind:documentKind,filename,sourceType,source:withSource&&documentKind!=='blank'?sourceBytes?.slice()||null:null,
      sources:pages.map(p=>p.blank?null:p.source),boxes:JSON.parse(JSON.stringify(boxes)),paper,includePaper,currentPage,
      highlights:root.HandwritingHighlighter?.snapshot('pdf')||[]};
  }
  async function restoreState(state){
    if(!state||state.v!==1||loading)return false;
    if(state.kind==='blank'){
      if(!await newBlank('',true))return false;
      while(pages.length<state.sources.length)pages.push(blankPage(pages.length));
    }else{
      if(!state.source)return false;
      const file=new File([state.source],state.filename||'งานที่บันทึกไว้',{type:state.sourceType||'application/pdf'});
      if(!await loadFile(file,{confirmed:true,quiet:true}))return false;
      const keep=new Set(state.sources),drop=pages.filter(p=>!keep.has(p.source)).map(p=>p.index);
      if(drop.length&&drop.length<pages.length)removePages(drop);
    }
    setPaper(state.paper,state.includePaper);
    for(const node of boxNodes.values())node.remove();boxNodes.clear();
    boxes=JSON.parse(JSON.stringify(state.boxes||[])).filter(b=>pages[b.page]);selectedId=null;serial=0;
    for(const b of boxes)serial=Math.max(serial,Number(String(b.id).replace(/\D/g,''))||0);
    root.HandwritingHighlighter?.load?.('pdf',(state.highlights||[]).filter(h=>pages[h.page]));
    if(state.token)docToken=state.token;
    documentRevision++;clearBoxHistory();mount();selectPage(Math.min(state.currentPage||0,pages.length-1),true);emit(true,true);
    return true;
  }
  function setPaper(style,include=includePaper){
    paper=['ruled','grid','dots','blank'].includes(style)?style:'ruled';includePaper=!!include;
    for(const b of boxes)if(pages[b.page]?.blank)b.lineSnap=paper==='ruled'?RULE_STEP:undefined;renderBoxes();
    for(const p of pages)if(p.blank){p.rendered=false;p.element?.classList.remove('pdf-rendered');}
    if(active)mount();emit();
  }
  async function renderThumbnail(index,canvas,width=180){
    const info=pages[index];if(!info)return;const ratio=width/info.width;canvas.width=Math.ceil(info.width*ratio);canvas.height=Math.ceil(info.height*ratio);const ctx=canvas.getContext('2d');
    if(info.blank)paintPaper(ctx,info.width,info.height,ratio,paper);
    else{const viewport=info.pdfPage.getViewport({scale:info.scale*ratio});await info.pdfPage.render({canvasContext:ctx,viewport}).promise;}
    for(const box of boxes.filter(b=>b.page===index&&b.text.trim())){
      const content=M.exportBlock(box,glyphs(),info),overlay=await X.pageCanvas(content.svg,ratio*2,true);
      ctx.drawImage(overlay,content.box.x*ratio,content.box.y*ratio,content.box.w*ratio,content.box.h*ratio);overlay.width=1;overlay.height=1;
    }
    const H=root.HandwritingHighlighter;if(H)H.drawCanvas(ctx,H.snapshot('pdf'),index,ratio);
  }
  function init(opts){options=opts;

    $('fillIdentity').addEventListener('click',fillIdentity);$('fillRoomNumber').addEventListener('click',fillRoomNumber);
    const profile=studentProfile();for(const k of PROFILE_FIELDS){const field=$('student-'+k);field.value=profile[k];field.addEventListener('input',()=>{if(!saveStudentProfile())$('identityStatus').textContent='เก็บข้อมูลในเบราว์เซอร์นี้ไม่ได้ ใช้ได้เฉพาะหน้านี้';});}
    if(!PROFILE_FIELDS.some(k=>profile[k]))$('studentProfile').open=true;
    $('clearPdf').addEventListener('click',()=>clearDocument());$('cancelClearPdf').addEventListener('click',()=>$('clearPdfDialog').close());$('confirmClearPdf').addEventListener('click',()=>{$('clearPdfDialog').close();clearDocument(true);});
    $('uploadPdf').addEventListener('click',()=>$('pdfInput').click());$('pdfInput').addEventListener('change',()=>loadFile($('pdfInput').files[0]));
    $('cancelNewBlank').addEventListener('click',()=>$('newBlankDialog').close());$('confirmNewBlank').addEventListener('click',()=>{$('newBlankDialog').close();newBlank('',true);});
    $('addBoxToolbar').addEventListener('click',()=>addBox());
    $('detectAnswers').addEventListener('click',chooseAnswerSearch);
    $('searchAllPages').addEventListener('click',()=>startAnswerSearch('all'));
    $('searchCurrentPage').addEventListener('click',()=>startAnswerSearch('current'));
    $('cancelAnswerSearch').addEventListener('click',()=>$('answerSearchDialog').close());
    $('answerSearchDialog').addEventListener('close',()=>{pendingAnswerSearch=null;});
    $('pdfPageSelect').addEventListener('change',()=>{if(active)selectPage(Number($('pdfPageSelect').value),true);});
    $('fitBox').addEventListener('click',()=>{const box=selected();if(box){fit(box);renderBoxes();emit();}});
    $('deleteBox').addEventListener('click',removeSelected);$('duplicateBox').addEventListener('click',duplicateSelected);

  }
  root.PDFEditor={init,loadFile,saveState,restoreState,get docToken(){return docToken;},clearDocument,activate,newBlank,addPage,removePages,setPaper,renderThumbnail,get paper(){return paper;},get includePaper(){return includePaper;},addBox,choose,applyStyleToEmpty,setGeometry,removeSelected,duplicateSelected,syncSelected,getLayout,mount,exportFile,setAnswer,numberAnswer,importAnswers,originalFile,documentFile,goToPage:selectPage,get currentPage(){return currentPage;},get kind(){return documentKind;},undoBoxes,redoBoxes,get canUndoBoxes(){return boxUndo.length>0;},get canRedoBoxes(){return boxRedo.length>0;},get documentRevision(){return documentRevision;},get active(){return active;},get selected(){return selected();},get boxes(){return boxes;},get pages(){return pages;},get filename(){return filename;}};
})(window);

