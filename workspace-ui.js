(function(root){
  'use strict';
  const $=id=>document.getElementById(id),sidebar=$('workspaceSidebar');
  const tabs=[...document.querySelectorAll('.workspace-tabs [role="tab"]')];
  const mobile=root.matchMedia('(max-width: 760px)');
  const scrollPositions=new Map();
  let panel='work',open=!mobile.matches,answerSignature='',pageSignature='',currentPage=0,scrollQueued=false,lastDocument=null,lastFile=null;
  const answers=()=>{const boxes=new Map((root.PDFEditor?.boxes||[]).map(box=>[box.id,box]));return [...$('questionAnswerList').children].map(node=>boxes.get(node.dataset.answerId)).filter(Boolean);};
  function showSidebar(value=true,returnFocus=false){
    open=value;document.body.classList.toggle('panel-collapsed',!open);
    sidebar.inert=!open;$('sidebarToggle').setAttribute('aria-expanded',String(open));
    $('sidebarToggle').setAttribute('aria-label',open?'ซ่อนแผงคำตอบและ AI':'เปิดแผงคำตอบและ AI');
    $('sidebarBackdrop').hidden=!mobile.matches||!open;
    document.querySelector('.preview-area').inert=mobile.matches&&open;
    if(mobile.matches&&open)tabs.find(tab=>tab.dataset.panel===panel)?.focus();
    if(returnFocus)$('sidebarToggle').focus();
  }
  function showPanel(name,expand=false){
    if(!tabs.some(tab=>tab.dataset.panel===name))return;
    scrollPositions.set(panel,sidebar.scrollTop);panel=name;
    for(const tab of tabs){const selected=tab.dataset.panel===panel;tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;$(tab.getAttribute('aria-controls')).hidden=!selected;}
    sidebar.scrollTop=scrollPositions.get(panel)||0;
    if(expand)showSidebar(true);
  }
  tabs.forEach((tab,index)=>{
    tab.addEventListener('click',()=>showPanel(tab.dataset.panel));
    tab.addEventListener('keydown',event=>{
      const next=event.key==='ArrowRight'?(index+1)%tabs.length:event.key==='ArrowLeft'?(index+tabs.length-1)%tabs.length:event.key==='Home'?0:event.key==='End'?tabs.length-1:-1;
      if(next<0)return;event.preventDefault();showPanel(tabs[next].dataset.panel);tabs[next].focus();
    });
  });
  $('sidebarToggle').addEventListener('click',()=>showSidebar(!open));
  $('sidebarClose').addEventListener('click',()=>showSidebar(false,true));
  $('sidebarBackdrop').addEventListener('click',()=>showSidebar(false,true));
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&mobile.matches&&open&&!document.querySelector('dialog[open]'))showSidebar(false,true);
  });
  mobile.addEventListener('change',()=>showSidebar(!mobile.matches));
  const quickFields=[['quickSize','size'],['quickWeight','weight'],['quickLineHeight','lineHeight']];
  for(const [id,sourceId] of quickFields){
    const quick=$(id),source=$(sourceId);
    const apply=()=>{
      if(quick.value.trim()===''||!Number.isFinite(Number(quick.value)))return;
      source.value=String(Math.max(Number(source.min),Math.min(Number(source.max),Number(quick.value))));
      source.dispatchEvent(new Event('input',{bubbles:true}));
    };
    quick.addEventListener('input',apply);
    quick.addEventListener('change',()=>{apply();quick.value=source.value;});
    quick.addEventListener('blur',()=>{quick.value=source.value;});
  }
  $('zoomLabel').addEventListener('click',()=>root.HandwritingStudio?.resetZoom());
  $('elementToggle').addEventListener('click',()=>{document.querySelector('.element-toolbar').hidden=$('elementControls').hidden;});
  function updatePageButtons(){
    const count=$('pages').children.length;
    $('previousPage').disabled=currentPage<=0||!count;
    $('nextPage').disabled=currentPage>=count-1||!count;
    $('pdfPageSelect').disabled=!count;
    $('pdfPageSelect').value=String(currentPage);
  }
  function goToPage(index){
    const pages=[...$('pages').children];if(!pages.length)return;
    currentPage=Math.max(0,Math.min(pages.length-1,index));
    if(root.PDFEditor?.active)root.PDFEditor.goToPage(currentPage,false);
    scrollToPage(currentPage);
    updatePageButtons();
  }
  function scrollToPage(index){
    const page=$('pages').children[index],scroll=$('paperScroll');if(!page)return;
    currentPage=index;
    scroll.scrollTo({top:scroll.scrollTop+page.getBoundingClientRect().top-scroll.getBoundingClientRect().top,left:0,behavior:'instant'});
    updatePageButtons();
  }
  $('previousPage').addEventListener('click',()=>goToPage(currentPage-1));
  $('nextPage').addEventListener('click',()=>goToPage(currentPage+1));
  $('pdfPageSelect').addEventListener('change',()=>{
    currentPage=Number($('pdfPageSelect').value);
    if(!root.PDFEditor?.active)goToPage(currentPage);
    else updatePageButtons();
  });
  // Track the page in view without rerendering handwriting while scrolling.
  $('paperScroll').addEventListener('scroll',()=>{
    if(scrollQueued)return;scrollQueued=true;
    requestAnimationFrame(()=>{
      scrollQueued=false;const viewport=$('paperScroll').getBoundingClientRect();let best=-1,visiblePage=0;
      [...$('pages').children].forEach((page,index)=>{
        const rect=page.getBoundingClientRect(),visible=Math.max(0,Math.min(rect.bottom,viewport.bottom)-Math.max(rect.top,viewport.top));
        if(visible>best){best=visible;visiblePage=index;}
      });
      if(best<=0)return;currentPage=visiblePage;
      if(root.PDFEditor?.active)root.PDFEditor.goToPage(currentPage,false);
      updatePageButtons();
    });
  },{passive:true});
  function focusAnswer(id){
    const box=root.PDFEditor?.boxes.find(b=>b.id===id);if(!box)return;
    root.PDFEditor.choose(id);goToPage(box.page);root.AnswerPanel.focus(id);
  }
  $('answerJump').addEventListener('change',()=>focusAnswer($('answerJump').value));
  function stepAnswer(direction){
    const list=answers();if(!list.length)return;
    const index=list.findIndex(b=>b.id===root.PDFEditor.selected?.id);
    focusAnswer(list[Math.max(0,Math.min(list.length-1,index<0?0:index+direction))].id);
  }
  $('previousAnswer').addEventListener('click',()=>stepAnswer(-1));
  $('nextAnswer').addEventListener('click',()=>stepAnswer(1));
  function sync(){
    const editor=root.PDFEditor,active=!!editor?.active,selected=editor?.selected;
    if(!$('fillIdentity').hasAttribute('aria-busy'))$('fillIdentity').textContent=selected?'กรอกชื่อ–สกุลในกล่องนี้':'กรอกชื่อ–สกุล ห้อง เลขที่';
    const list=active?answers():[],completed=list.filter(b=>b.text.trim()).length;
    if(active&&lastDocument!==editor.documentRevision){
      const opened=lastDocument===null||editor.kind!=='blank'&&editor.filename!==lastFile;lastDocument=editor.documentRevision;
      if(opened&&editor.kind!=='blank')showPanel('work',true);lastFile=editor.kind==='blank'?null:editor.filename;
    }
    $('activeDocumentTitle').textContent=active?editor.filename:'กระดาษเปล่า';
    $('activeDocumentTitle').title=$('activeDocumentTitle').textContent;
    $('workflowProgress').textContent=active&&editor.kind!=='blank'?(list.length?`กรอกแล้ว ${completed} / ${list.length} ข้อ`:'ค้นหาเส้นคำตอบ หรือเพิ่มกล่องเพื่อเริ่มเขียน'):'เขียนและแก้ข้อความบนหน้ากระดาษได้เลย';
    $('quickFormat').hidden=active&&!selected;
    $('quickBoxActions').hidden=!active||!selected;
    $('selectionContext').textContent=active&&selected?(selected.identityField?'ข้อมูลผู้เรียน':selected.questionNumber?`ข้อ ${selected.questionNumber}`:'กล่องข้อความ'):'ข้อความบนกระดาษ';
    document.querySelector('.blank-writing').hidden=active;
    $('aiEmpty').hidden=active&&editor.kind!=='blank';
    document.querySelector('.element-toolbar').hidden=$('elementControls').hidden;
    for(const [id,sourceId] of quickFields)if(document.activeElement!==$(id))$(id).value=$(sourceId).value;
    const signature=JSON.stringify(list.map(b=>[b.id,b.questionNumber,b.questionGroup,b.page]));
    if(signature!==answerSignature){
      answerSignature=signature;const options=list.map((box,index)=>{
        const option=document.createElement('option');option.value=box.id;option.textContent=`ข้อ ${box.questionNumber||index+1}${box.questionGroup?' · กลุ่ม '+box.questionGroup:''} · หน้า ${box.page+1}`;return option;
      });
      if(!options.length){const option=document.createElement('option');option.value='';option.textContent='ยังไม่มีช่องคำตอบ';options.push(option);}
      $('answerJump').replaceChildren(...options);
    }
    $('answerJump').disabled=!list.length;
    $('answerJump').value=selected?.id||'';
    $('answerNavigation').hidden=!active||!list.length;
    const answerIndex=list.findIndex(b=>b.id===selected?.id);
    $('previousAnswer').disabled=answerIndex===0;
    $('nextAnswer').disabled=answerIndex===list.length-1;
    const count=$('pages').children.length,signaturePages=`${active}:${active?editor.documentRevision:''}:${count}`;
    if(signaturePages!==pageSignature){
      pageSignature=signaturePages;const options=Array.from({length:count},(_,index)=>{
        const option=document.createElement('option');option.value=String(index);option.textContent=`${index+1} / ${count}`;return option;
      });$('pdfPageSelect').replaceChildren(...options);currentPage=0;
    }
    currentPage=Math.min(count-1,active?editor.currentPage:currentPage);updatePageButtons();
  }
  root.WorkspaceUI={sync,showPanel,showSidebar,focusAnswer,scrollToPage};
  showSidebar(open);sync();
})(window);
