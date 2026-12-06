(function(root){
  'use strict';
  const $=id=>document.getElementById(id),Q=root.HandwritingQuestions;
  let options,originalUrl=null,pdfUrl=null,originalName='',lastPrompt='',setInput=null;const entries=new Map();
  function prompt(){
    const boxes=root.PDFEditor.boxes.filter(b=>b.questionNumber).sort((a,b)=>a.page-b.page||Number(a.questionGroup||0)-Number(b.questionGroup||0)||Q.compareNumbers(a.questionNumber,b.questionNumber)).map(b=>({id:b.id,question:b.questionNumber,page:b.page+1,...(b.questionGroup?{group:b.questionGroup}:{}),...(b.questionLabel?{label:b.questionLabel}:{}),...(b.answerLine?.field||b.answerLine?.anchor?{at:[Math.round((b.answerLine.field||b.answerLine.anchor).x/7.94),Math.round((b.answerLine.field||b.answerLine.anchor).y/root.PDFEditor.pages[b.page].height*100)]}:{}),...(b.answerLine?.layout?{layout:b.answerLine.layout}:{}),...(b.answerLine?.kind==='mark'?{truefalse:b.answerLine.statement||true}:{}),...(b.answerLine?.kind==='choice'?{choices:b.answerLine.options.map(o=>`${o.label}. ${o.text}`)}:{}),...(b.answerLine?.tableKey?{cell:{row:b.answerLine.row||'',column:b.answerLine.column||''}}:b.answerLine?.cells?{cells:b.answerLine.cells.map(c=>({table:c.table,row:c.row,column:c.column,at:[Math.round(c.x/7.94),Math.round(c.y/root.PDFEditor.pages[b.page].height*100)]}))}:{})}));
    const example={answers:[{...(boxes[0]||{id:'box1',question:'1',page:1}),answer:'คำตอบของข้อนี้'}]};
    return String.raw`อ่านโจทย์จากใบงานที่แนบ หากมีสไลด์ให้ใช้เนื้อหาจากสไลด์ประกอบการตอบ หากไม่มีสไลด์ให้ตอบตามโจทย์ด้วยความรู้ที่ถูกต้อง
ตอบให้กระชับและครบประเด็น หนึ่งข้อหลักมีหนึ่ง answer รวมข้อย่อยทั้งหมดไว้ในคำตอบเดียว หากอ่านไม่ชัดให้ระบุว่าอ่านไม่ชัด
ข้อคำนวณ (คณิตศาสตร์ ฟิสิกส์ เคมี ฯลฯ): เขียนวิธีทำเป็นสมการทีละบรรทัดตามลำดับ สูตร → แทนค่า → จัดรูป/คำนวณ → คำตอบพร้อมหน่วย เก็บขั้นสำคัญให้ตรวจได้ ไม่เกริ่น ไม่บรรยายเป็นย่อหน้า และไม่คัดลอกโจทย์ จบบรรทัดสุดท้ายด้วยตัวแปร = ผลลัพธ์และหน่วย ถ้าเป็นการเปรียบเทียบให้สรุปสั้น ๆ เช่น เพิ่มขึ้น 5 เท่า ข้อที่ไม่ได้ให้คำนวณให้ตอบตรงคำถามตามปกติ
เมื่อโจทย์ไม่ระบุหน่วย ให้ใช้หน่วยตามบริบทหรือหน่วยมาตรฐานที่สอดคล้องกับสูตร แสดงหน่วยที่ใช้ในขั้นแทนค่า แล้วคำนวณต่อจนจบ ไม่ตอบว่าขาดหน่วยหรือยังยืนยันคำตอบไม่ได้ ไม่แต่งค่าตัวเลขที่โจทย์ไม่ได้ให้ หากขาดค่าตัวเลขให้แสดงคำตอบในรูปตัวแปร
สมการใช้ตัวอักษรธรรมดา: ตัวห้อย a_n, H_2O; ยกกำลัง x^2; หลายตัว a_{n+1}, SO_4^{2-}; รูท sqrt(x+1); เศษส่วน frac(x+1,2) ไม่ครอบสมการทั้งบรรทัดด้วยวงเล็บ ใช้วงเล็บเฉพาะจัดกลุ่มที่จำเป็น การคูณให้ใช้การวางติดกันหรือวงเล็บ เช่น (x-1)10, 2(x+1), (2)(3) ไม่ใช้ตัว x แทนเครื่องหมายคูณ โดย x ยังใช้เป็นตัวแปรได้ ลูกศรใช้ --> หรือ ⇌ เครื่องหมาย >= <= และอักษรกรีก α β θ λ μ π Ω ใช้ตามโจทย์ ไม่ใช้ LaTeX หรือ HTML
สมการแต่ละขั้นและคำตอบแบบรายการแนวตั้งให้แยกด้วย Enter โดยเขียนเป็น \n ภายในข้อความ JSON ส่วนรายการหรือบล็อกที่วางแนวนอนให้คั่นด้วยช่องว่าง ไม่ขึ้นบรรทัดระหว่างบล็อกนั้น ย่อหน้าปกติไม่ต้องบังคับขึ้นบรรทัด เว็บจะตัดตามขอบกล่องเอง
ส่ง JSON เพียงชุดเดียว ไม่มี Markdown หรือข้อความอื่น คง id, question, page และ group (ถ้ามี) ตามรายการ ใส่คำตอบใน answer หากมี " ในคำตอบให้เขียนเป็น \" ตรวจ JSON ก่อนส่ง
ตัวอย่าง: ${JSON.stringify(example)}
ไฟล์: ${root.PDFEditor.filename}
question คือเลขข้อหลักของเว็บ ไม่สร้างเลขข้อย่อยเพิ่ม; label คือป้ายเดิมในใบงาน; at คือพิกัด [ซ้าย,บน] เป็นเปอร์เซ็นต์ ใช้จับคู่กับภาพ กรอบที่ไม่มีเลขเรียงจากซ้ายไปขวาและบนลงล่าง หากเลขซ้ำให้ยึด id และ group
layout ช่วยบอกพื้นที่: list เป็นรายการแนวตั้ง, horizontal เป็นบล็อกแนวนอน, rows มีหลายแถวและหลายคอลัมน์, flow เป็นข้อความทั่วไป ให้ตรวจรูปแบบจริงจากภาพด้วย
ถ้ามี cells ให้ตอบทุกเซลล์ในข้อหลักนั้น รวมเป็น answer เดียว เรียงแต่ละแถวจากซ้ายไปขวาคั่นด้วยช่องว่าง แล้วใช้ \n ระหว่างแถว ใช้หัว row และ column พร้อมตำแหน่ง at จับคู่กับใบงาน ไม่คัดลอกหัวตารางลงในคำตอบ
ถ้ามี cell คือช่องเดียวในตาราง ให้ตอบเฉพาะช่องนั้นตามหัวแถว row และหัวคอลัมน์ column สั้นๆ พอดีช่อง ถ้า row หรือ column ว่าง (ตารางเป็นรูป) ให้ใช้ตำแหน่ง at ดูหัวแถวและหัวคอลัมน์ในไฟล์เอง
ถ้ามี truefalse เป็นข้อถูกผิด (ข้อความของข้อนั้นอยู่ใน truefalse) ให้ answer เป็น ✓ ถ้าข้อความถูก หรือ ✗ ถ้าผิด เพียงตัวเดียว
ถ้ามี choices เป็นข้อปรนัย ให้ answer เป็นตัวอักษรตัวเลือกที่ถูกเพียงตัวเดียว เช่น "ข" ไม่ต้องอธิบาย เว็บจะกากบาท X บนตัวเลือกนั้นเอง
รายการช่องคำตอบ: ${JSON.stringify(boxes)}`;
  }
  function sync(){
    const editor=root.PDFEditor,active=editor.active&&editor.kind!=='blank';
    $('questionAnswers').hidden=!active;$('aiAnswers').hidden=!active;
    if(!active)return;
    const boxes=editor.boxes.filter(b=>!b.identityField).sort((a,b)=>a.page-b.page||Number(a.questionGroup||0)-Number(b.questionGroup||0)||(a.questionNumber&&b.questionNumber?Q.compareNumbers(a.questionNumber,b.questionNumber):a.questionNumber?-1:b.questionNumber?1:0)||a.y-b.y||a.x-b.x),ids=new Set(boxes.map(b=>b.id));
    for(const [id,node]of entries)if(!ids.has(id)){node.remove();entries.delete(id);}
    for(const [i,box]of boxes.entries()){
      let node=entries.get(box.id);
      if(!node){
        node=document.createElement('article');node.className='question-answer';node.dataset.answerId=box.id;
        const row=document.createElement('div');row.className='question-label';
        const label=document.createElement('label');label.textContent='ข้อ ';const number=document.createElement('input');number.className='question-number';number.inputMode='decimal';number.maxLength=11;number.placeholder='?';number.setAttribute('aria-label',`เลขข้อของช่อง ${box.id}`);label.append(number);
        const page=document.createElement('button');page.className='text-button question-page';page.type='button';page.addEventListener('click',()=>{options.flush();editor.choose(box.id);editor.pages[box.page].element.scrollIntoView({behavior:'smooth',block:'start'});});const originalLabel=document.createElement('span');originalLabel.className='question-original-label';row.append(label,originalLabel,page);
        const answer=document.createElement('textarea');answer.className='question-text';answer.maxLength=10000;answer.spellcheck=false;answer.placeholder='พิมพ์คำตอบ';
        answer.addEventListener('focus',()=>{if(editor.selected?.id!==box.id){options.flush();editor.choose(box.id);}});
        answer.addEventListener('input',()=>editor.setAnswer(box.id,answer.value));
        number.addEventListener('change',()=>{try{editor.numberAnswer(box.id,number.value);}catch(error){number.value=box.questionNumber||'';options.toast(error.message);}});
        const cell=document.createElement('p');cell.className='question-cell-label';node.append(row,cell,answer);entries.set(box.id,node);
      }
      const number=node.querySelector('.question-number'),answer=node.querySelector('.question-text');
      const cell=node.querySelector('.question-cell-label');cell.hidden=box.answerLine?.kind!=='table'&&box.answerLine?.kind!=='mark';cell.textContent=cell.hidden?'':box.answerLine.kind==='mark'?'ถูก/ผิด · พิมพ์ ✓ หรือ ✗ (ถูก/ผิด)':box.answerLine.tableKey?`ตาราง · ${[box.answerLine.row,box.answerLine.column].filter(Boolean).join(' / ')||'ช่องในตาราง'}`:`ตาราง · รวม ${box.answerLine.cells?.length||1} ช่องในคำตอบข้อนี้`;
      if(document.activeElement!==number)number.value=box.questionNumber||'';
      if(answer.value!==box.text)answer.value=box.text;
      answer.setAttribute('aria-label',box.questionNumber?`คำตอบข้อ ${box.questionNumber}${box.questionGroup?' กลุ่ม '+box.questionGroup:''} หน้า ${box.page+1}`:`คำตอบช่องที่ยังไม่ระบุเลขข้อ ${box.id}`);
      const originalLabel=node.querySelector('.question-original-label');originalLabel.textContent=box.questionLabel&&box.questionLabel!==box.questionNumber?'ในใบงาน: '+box.questionLabel:'';originalLabel.title='เลขหรือตัวอักษรข้อเดิมที่ตรวจพบในใบงาน';
      node.querySelector('.question-page').textContent=`${box.questionGroup?'กลุ่ม '+box.questionGroup+' · ':''}หน้า ${box.page+1}`;node.classList.toggle('selected-answer',editor.selected?.id===box.id);
      const current=$('questionAnswerList').children[i];if(current!==node)$('questionAnswerList').insertBefore(node,current||null);
    }
    $('questionAnswerEmpty').hidden=!!boxes.length;
    $('questionAnswerCount').textContent=`${boxes.length} ช่อง`;
    const nextPrompt=prompt();if(nextPrompt!==lastPrompt){$('aiPrompt').value=nextPrompt;lastPrompt=nextPrompt;}
    $('copyAiPrompt').disabled=!boxes.some(b=>b.questionNumber);$('importAiAnswers').disabled=!boxes.some(b=>b.questionNumber);
    if(originalName!==editor.documentRevision||!originalUrl){
      const file=editor.originalFile();if(originalUrl)URL.revokeObjectURL(originalUrl);if(pdfUrl)URL.revokeObjectURL(pdfUrl);pdfUrl=null;
      originalUrl=URL.createObjectURL(new Blob([file.bytes],{type:file.type}));originalName=file.revision;$('aiOriginalPdf').href=originalUrl;$('aiOriginalPdf').download=file.filename;
      $('aiPdfCopy').hidden=editor.kind!=='image';
      if(editor.kind==='image'){const copy=editor.documentFile();pdfUrl=URL.createObjectURL(new Blob([copy.bytes],{type:copy.type}));$('aiPdfCopy').href=pdfUrl;$('aiPdfCopy').download=copy.filename;}
    }
  }
  function init(opts){
    options=opts;
    $('aiAnswerInput').addEventListener('input',()=>{setInput=null;$('aiAnswerSetField').hidden=true;$('aiAnswerSet').replaceChildren();});
    let copiedTimer=0;
    $('copyAiPrompt').addEventListener('click',async()=>{
      const text=$('aiPrompt').value,button=$('copyAiPrompt');let ok=false;
      try{await navigator.clipboard.writeText(text);ok=true;}catch{
        const temp=document.createElement('textarea');temp.value=text;temp.setAttribute('readonly','');temp.style.cssText='position:fixed;opacity:0;top:0;left:0';document.body.append(temp);temp.select();try{ok=document.execCommand('copy');}catch{}temp.remove();
      }
      if(!ok){options.toast('คัดลอกไม่ได้');return;}
      clearTimeout(copiedTimer);button.classList.add('copied');button.textContent='✓ คัดลอกแล้ว';
      copiedTimer=setTimeout(()=>{button.classList.remove('copied');button.textContent='คัดลอกพรอมต์';},2000);
    });
    $('importAiAnswers').addEventListener('click',()=>{
      options.flush();
      try{
        const input=$('aiAnswerInput').value,sets=Q.parseAnswerSets(input);
        if(sets.length>1){
          if(setInput!==input){
            setInput=input;const placeholder=document.createElement('option');placeholder.value='';placeholder.textContent='เลือกชุดคำตอบ';
            $('aiAnswerSet').replaceChildren(placeholder,...sets.map((set,i)=>{const option=document.createElement('option');option.value=String(i);option.textContent=`ชุด ${i+1} · ${set.entries.length} ข้อ · ${set.entries.reduce((n,e)=>n+Array.from(e.answer).length,0).toLocaleString('th-TH')} ตัวอักษร`;return option;}));
            $('aiAnswerSetField').hidden=false;
          }
          if($('aiAnswerSet').value===''){$('aiImportStatus').textContent=`พบคำตอบ ${sets.length} ชุด เลือกชุดที่ต้องการ แล้วกดนำเข้าอีกครั้ง`;options.toast('เลือกชุดคำตอบก่อนนำเข้า');$('aiAnswerSet').focus();return;}
        }else $('aiAnswerSetField').hidden=true;
        const parsed=sets[sets.length>1?Number($('aiAnswerSet').value):0],plan=Q.planImport(parsed.entries,root.PDFEditor.boxes,$('replaceAiAnswers').checked);
        root.PDFEditor.importAnswers(plan.changes);
        $('aiImportStatus').textContent=`กรอกแล้ว ${plan.changes.length} ข้อ${sets.length>1?` · ชุด ${Number($('aiAnswerSet').value)+1}`:''}${parsed.repaired?' · ปรับรูปแบบเครื่องหมายคำพูดให้แล้ว':''}${parsed.entries.some(e=>/[\r\n]/.test(e.answer))?' · เก็บการขึ้นบรรทัดของรายการแล้ว':''}${plan.skipped?` · ข้าม ${plan.skipped} ข้อที่มีคำตอบแล้ว`:''}${plan.missing.length?` · ไม่พบช่องของข้อ ${plan.missing.join(', ')}`:''}${plan.ambiguous.length?` · เลขข้อซ้ำ ต้องระบุ id หรือ page พร้อม group: ${plan.ambiguous.join(', ')}`:''}`;
        options.toast(`นำเข้าคำตอบ ${plan.changes.length} ข้อแล้ว`);
      }catch(error){$('aiImportStatus').textContent=error.message;options.toast(error.message);}
    });
  }
  function focus(id){root.WorkspaceUI?.showPanel('work',true);const entry=entries.get(id);entry?.querySelector('.question-text').focus({preventScroll:true});entry?.scrollIntoView({block:'nearest'});}
  function reset(){
    if(originalUrl)URL.revokeObjectURL(originalUrl);if(pdfUrl)URL.revokeObjectURL(pdfUrl);originalUrl=pdfUrl=null;originalName='';lastPrompt='';setInput=null;entries.clear();
    $('questionAnswerList').replaceChildren();$('questionAnswerCount').textContent='0 ช่อง';$('aiPrompt').value='';$('aiAnswerInput').value='';$('aiAnswerSet').replaceChildren();$('aiAnswerSetField').hidden=true;$('replaceAiAnswers').checked=false;
    $('aiOriginalPdf').removeAttribute('href');$('aiPdfCopy').removeAttribute('href');$('copyAiPrompt').disabled=true;$('importAiAnswers').disabled=true;$('aiImportStatus').textContent='';
  }
  root.AnswerPanel={init,sync,focus,reset};
})(window);
