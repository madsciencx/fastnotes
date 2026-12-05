// GoodNotes-style chrome: tool states, tool popovers, weight presets and nav undo/redo.
// Only drives existing controls (by clicking them or dispatching input), so every
// feature keeps running through the original modules.
(function(root){
  'use strict';
  const $=id=>document.getElementById(id),body=document.body;
  const pressed=id=>$(id)?.getAttribute('aria-pressed')==='true';
  const highlighting=()=>body.classList.contains('highlighting');
  const editingElements=()=>body.classList.contains('element-editing');

  /* ---------- popovers ---------- */
  let openPopover=null,openTrigger=null;
  function placePopover(pop,trigger){
    const r=trigger.getBoundingClientRect(),vw=document.documentElement.clientWidth,vh=root.innerHeight;
    pop.style.maxHeight=`${Math.max(220,vh-r.bottom-24)}px`;
    const w=pop.offsetWidth,left=Math.max(10,Math.min(vw-w-10,r.left+r.width/2-w/2));
    pop.style.left=`${left}px`;pop.style.top=`${r.bottom+12}px`;
    pop.style.setProperty('--arrow-x',`${Math.max(22,Math.min(w-22,r.left+r.width/2-left))}px`);
  }
  function closePopover(returnFocus=false){
    if(!openPopover)return;openPopover.hidden=true;openTrigger?.setAttribute('aria-expanded','false');
    if(returnFocus)openTrigger?.focus();openPopover=null;openTrigger=null;
  }
  function togglePopover(pop,trigger){
    if(openPopover===pop){closePopover();return;}
    closePopover();pop.hidden=false;openPopover=pop;openTrigger=trigger;trigger.setAttribute('aria-expanded','true');placePopover(pop,trigger);
  }
  document.addEventListener('pointerdown',e=>{
    if(!openPopover||openPopover.contains(e.target)||openTrigger?.contains(e.target))return;
    closePopover();
  },true);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&openPopover){e.stopPropagation();closePopover(true);}},true);
  root.addEventListener('resize',()=>{if(openPopover)placePopover(openPopover,openTrigger);});

  $('shareButton').addEventListener('click',()=>togglePopover($('sharePopover'),$('shareButton')));
  $('aiSettingsButton').addEventListener('click',()=>togglePopover($('aiSettingsPopover'),$('aiSettingsButton')));
  root.GoodNotesUI={...root.GoodNotesUI,openAISettings(){if(openPopover!==$('aiSettingsPopover'))togglePopover($('aiSettingsPopover'),$('aiSettingsButton'));}};
  // Top-bar icons stand in for worksheet actions whose buttons stay in the (hidden) side setup.
  for(const [icon,proxy,label] of [['detectTop','detectAnswers','ค้นหาเส้นคำตอบ'],['clearTop','clearPdf','ล้าง PDF / ภาพ'],['aiGenerateTop','orGenerate','สร้างคำตอบด้วย AI']]){
    const sync=()=>{
      const p=$(proxy),busy=p.getAttribute('aria-busy')==='true'||proxy==='orGenerate'&&p.textContent==='ยกเลิก';
      $(icon).hidden=proxy==='orGenerate'?!root.PDFEditor?.active||root.PDFEditor?.kind==='blank':p.hidden||!!p.parentElement.closest('[hidden]');
      $(icon).disabled=p.disabled;$(icon).classList.toggle('busy',busy);
      const title=busy?p.textContent.trim():label;$(icon).title=title;$(icon).setAttribute('aria-label',title);
    };
    $(icon).addEventListener('click',()=>{if(proxy==='orGenerate'&&!$('orKey').value.trim()){root.GoodNotesUI.openAISettings();$('orKey').focus();return;}$(proxy).click();});
    new MutationObserver(sync).observe($(proxy),{attributes:true,childList:true,characterData:true,subtree:true});
    new MutationObserver(sync).observe(proxy==='orGenerate'?$('aiAnswers'):$(proxy).parentElement,{attributes:true,attributeFilter:['hidden']});
    sync();
  }
  $('sharePopover').addEventListener('click',e=>{
    const row=e.target.closest('.gn-row');if(!row||row.disabled)return;
    if(row.dataset.proxy)$(row.dataset.proxy).click();
    closePopover();
  });

  /* ---------- tools ---------- */
  // Pen = plain handwriting typing (no highlighter, no lasso). Tapping it again opens its settings.
  $('penTool').addEventListener('click',()=>{
    const wasActive=!highlighting()&&!editingElements();
    // Leave erase mode first: from the eraser, the highlighter button would
    // otherwise switch to highlighting instead of turning off.
    if(pressed('highlightErase'))$('highlightErase').click();
    if(highlighting())$('highlighterToggle').click();
    if(editingElements())$('elementToggle').click();
    if(wasActive)togglePopover($('penPopover'),$('penTool'));else closePopover();
    sync();
  });
  // Eraser = highlighter in erase mode.
  $('eraserTool').addEventListener('click',()=>{
    closePopover();
    if(!highlighting())$('highlighterToggle').click();
    if(!pressed('highlightErase'))$('highlightErase').click();
    sync();
  });
  // From the eraser, the highlighter tool switches back to drawing rather than turning off.
  $('highlighterToggle').addEventListener('click',e=>{
    closePopover();
    if(highlighting()&&pressed('highlightErase')){e.stopImmediatePropagation();$('highlightErase').click();sync();}
  },true);
  $('elementToggle').addEventListener('click',()=>closePopover(),true);

  /* ---------- weight presets ---------- */
  const weights=[...document.querySelectorAll('.gn-weight')];
  weights.forEach(button=>button.addEventListener('click',()=>{
    const weight=$('weight');weight.value=button.dataset.weight;weight.dispatchEvent(new Event('input',{bubbles:true}));sync();
  }));

  /* ---------- nav undo / redo follow the active tool ---------- */
  function history(){
    if(highlighting())return ['highlightUndo','highlightRedo'];
    if(editingElements())return ['elementUndo','elementRedo'];
    return null;
  }
  $('gnUndo').addEventListener('click',()=>{const h=history();if(h)$(h[0]).click();sync();});
  $('gnRedo').addEventListener('click',()=>{const h=history();if(h)$(h[1]).click();sync();});

  /* ---------- reflect state ---------- */
  function sync(){
    const hl=highlighting(),el=editingElements(),erase=hl&&pressed('highlightErase');
    $('penTool').setAttribute('aria-pressed',String(!hl&&!el));
    $('eraserTool').setAttribute('aria-pressed',String(erase));
    $('highlighterToggle').classList.toggle('gn-active',hl&&!erase);
    $('penOptions').hidden=hl||el;
    const h=history();
    $('gnUndo').disabled=!h||$(h[0]).disabled;$('gnRedo').disabled=!h||$(h[1]).disabled;
    const w=Number($('weight').value);
    weights.forEach(b=>b.classList.toggle('active',Math.abs(Number(b.dataset.weight)-w)<0.03));
    body.classList.toggle('gn-sidebar-open',$('sidebarToggle').getAttribute('aria-expanded')==='true');
  }
  let queued=false;
  const schedule=()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;sync();});};
  new MutationObserver(schedule).observe(body,{attributes:true,attributeFilter:['class']});
  for(const id of ['highlightUndo','highlightRedo','elementUndo','elementRedo','highlightErase','sidebarToggle'])
    new MutationObserver(schedule).observe($(id),{attributes:true,attributeFilter:['disabled','aria-pressed','aria-expanded']});
  new MutationObserver(schedule).observe($('activeDocumentTitle'),{childList:true,characterData:true,subtree:true});
  $('weight').addEventListener('input',schedule);
  document.addEventListener('pointerup',schedule);document.addEventListener('keyup',schedule);
  root.GoodNotesUI={...root.GoodNotesUI,sync,closePopover};
  sync();
})(window);
