// Page overview (grid button): every page as a thumbnail. Tap a page to select
// it (tap again to unselect), tap its number to open it, then export or delete the selection.
// Also wires the AI tool and "new blank paper", which only open existing UI.
(function(root){
  'use strict';
  const $=id=>document.getElementById(id);
  const editor=()=>root.PDFEditor;
  let open=false,selected=new Set(),renderJob=0,pendingDelete=null;

  function updateTools(){
    const ed=editor(),count=selected.size,total=ed.pages.length,blank=ed.kind==='blank';
    $('pageSelectionCount').textContent=count?`เลือก ${count} จาก ${total} หน้า`:`${total} หน้า · แตะหน้าเพื่อเลือก · แตะเลขหน้าเพื่อเปิด`;
    $('selectAllPages').textContent=count===total&&total?'ไม่เลือก':'เลือกทั้งหมด';
    $('exportSelectedPdf').disabled=!count;$('exportSelectedPng').disabled=!count;
    $('deleteSelectedPages').disabled=!count||count>=total;
    $('deleteSelectedPages').title=count>=total?'ต้องเหลืออย่างน้อย 1 หน้า':'';
    $('addPageButton').hidden=!blank;$('pagePaperField').hidden=!blank;$('pageIncludePaperField').hidden=!blank;
    $('pagePaper').value=ed.paper;$('pageIncludePaper').checked=ed.includePaper;
    for(const item of $('pageGrid').children){const on=selected.has(Number(item.dataset.page));item.classList.toggle('selected',on);item.querySelector('.page-view').setAttribute('aria-pressed',String(on));}
  }
  function build(){
    const ed=editor(),job=++renderJob;
    selected=new Set([...selected].filter(i=>i<ed.pages.length));
    const items=ed.pages.map((page,index)=>{
      const item=document.createElement('div');item.className='page-thumb';item.dataset.page=index;item.setAttribute('role','listitem');
      if(index===ed.currentPage)item.classList.add('current');
      const view=document.createElement('button');view.type='button';view.className='page-view';view.setAttribute('aria-label',`เลือกหน้า ${index+1}`);
      const canvas=document.createElement('canvas');canvas.style.aspectRatio=`794 / ${page.height}`;view.append(canvas);
      const check=document.createElement('span');check.className='page-check';check.setAttribute('aria-hidden','true');view.append(check);
      const label=document.createElement('button');label.type='button';label.className='page-thumb-number';label.textContent=`หน้า ${index+1}`;label.setAttribute('aria-label',`เปิดหน้า ${index+1}`);
      item.append(view,label);
      view.addEventListener('click',()=>{if(selected.has(index))selected.delete(index);else selected.add(index);updateTools();});
      label.addEventListener('click',()=>{close();root.WorkspaceUI?.scrollToPage(index);ed.goToPage(index,false);});
      return item;
    });
    $('pageGrid').replaceChildren(...items);updateTools();
    // Thumbnails draw one at a time so a long PDF stays responsive.
    (async()=>{for(const [index,item]of items.entries()){if(job!==renderJob||!open)return;try{await ed.renderThumbnail(index,item.querySelector('canvas'),220);}catch(error){console.error(error);}}})();
  }
  // The panel sits just under the top bar and tool row, so the page stays visible beside it.
  function place(){const bars=[...document.querySelectorAll('.topbar,[role=toolbar]')].filter(n=>n.offsetParent!==null);const top=Math.max(56,...bars.map(n=>n.getBoundingClientRect().bottom));const panel=$('pageOverview');panel.style.setProperty('--overview-top',Math.round(top+10)+'px');
    const foot=[...document.querySelectorAll('footer')].filter(n=>n.offsetParent!==null).map(n=>n.getBoundingClientRect().top).filter(t=>t>top+200);panel.style.setProperty('--overview-bottom',Math.round(foot.length?root.innerHeight-Math.min(...foot)+10:12)+'px');}
  root.addEventListener('resize',()=>{if(open)place();});
  function show(){
    if(!editor()?.active)return;root.GoodNotesUI?.closePopover();
    place();open=true;$('pageOverview').hidden=false;$('pagesButton').setAttribute('aria-expanded','true');document.body.classList.add('pages-open');build();$('closePageOverview').focus();
  }
  function close(){
    if(!open)return;open=false;renderJob++;$('pageOverview').hidden=true;$('pagesButton').setAttribute('aria-expanded','false');document.body.classList.remove('pages-open');
    for(const canvas of $('pageGrid').querySelectorAll('canvas')){canvas.width=1;canvas.height=1;}$('pageGrid').replaceChildren();
  }
  $('pagesButton').addEventListener('click',()=>open?close():show());
  $('closePageOverview').addEventListener('click',()=>{close();$('pagesButton').focus();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&open&&!document.querySelector('dialog[open]')){e.preventDefault();close();$('pagesButton').focus();}});
  $('selectAllPages').addEventListener('click',()=>{const total=editor().pages.length;selected=selected.size===total?new Set():new Set(editor().pages.map((_,i)=>i));updateTools();});
  const exportSelection=type=>{const indices=[...selected].sort((a,b)=>a-b);if(!indices.length)return;close();root.HandwritingStudio.exportPages(type,indices);};
  $('exportSelectedPdf').addEventListener('click',()=>exportSelection('pdf'));
  $('exportSelectedPng').addEventListener('click',()=>exportSelection('png'));
  $('deleteSelectedPages').addEventListener('click',()=>{
    const indices=[...selected].sort((a,b)=>a-b);if(!indices.length||indices.length>=editor().pages.length)return;
    pendingDelete={indices,revision:editor().documentRevision};
    const boxes=editor().boxes.filter(b=>indices.includes(b.page)&&b.text.trim()).length;
    $('deletePagesTitle').textContent=`ลบ ${indices.length} หน้า?`;
    $('deletePagesSummary').textContent=`หน้า ${indices.map(i=>i+1).join(', ')}${boxes?` และข้อความ ${boxes} กล่องบนหน้านั้น`:''} จะถูกลบออกจากเอกสารนี้ ไฟล์ต้นฉบับในเครื่องไม่เปลี่ยน`;
    $('deletePagesDialog').showModal();
  });
  $('cancelDeletePages').addEventListener('click',()=>$('deletePagesDialog').close());
  $('deletePagesDialog').addEventListener('close',()=>{pendingDelete=null;});
  $('confirmDeletePages').addEventListener('click',()=>{
    const request=pendingDelete;$('deletePagesDialog').close();
    if(!request||request.revision!==editor().documentRevision){root.HandwritingStudio.toast('เอกสารเปลี่ยนแล้ว กรุณาเลือกหน้าใหม่');return;}
    try{const count=editor().removePages(request.indices);selected.clear();if(open)build();root.HandwritingStudio.toast(`ลบ ${count} หน้าแล้ว`);}
    catch(error){root.HandwritingStudio.toast(error.message);}
  });
  $('addPageButton').addEventListener('click',()=>{editor().addPage();build();});
  const paperChanged=()=>{editor().setPaper($('pagePaper').value,$('pageIncludePaper').checked);if(open)build();};
  $('pagePaper').addEventListener('change',paperChanged);$('pageIncludePaper').addEventListener('change',paperChanged);

  /* AI tool: opens the side panel on the AI tab; tapping again closes it. */
  const sidebarOpen=()=>$('sidebarToggle').getAttribute('aria-expanded')==='true';
  const aiShown=()=>sidebarOpen()&&$('aiTab').getAttribute('aria-selected')==='true';
  function syncAI(){$('aiTool').setAttribute('aria-pressed',String(aiShown()));}
  $('aiTool').addEventListener('click',()=>{if(aiShown())root.WorkspaceUI.showSidebar(false);else root.WorkspaceUI.showPanel('ai',true);syncAI();});
  for(const id of ['sidebarToggle','aiTab'])new MutationObserver(syncAI).observe($(id),{attributes:true,attributeFilter:['aria-expanded','aria-selected']});
  syncAI();

  $('newBlankRow').addEventListener('click',()=>{root.GoodNotesUI?.closePopover();editor().newBlank('');});
  document.addEventListener('pdf-editor-change',()=>{if(open&&editor().pages.length!==$('pageGrid').children.length)build();});
  root.PageOverview={show,close,get open(){return open;}};
})(window);
