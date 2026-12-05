(function(root){
  'use strict';
  function rows(lines,text,size){
    let previous=-1;
    return lines.map((line,i)=>{
      const tokens=line.placed||[],start=tokens[0]?.start??Math.min(text.length,previous+1);let end=tokens.at(-1)?.end??start;
      const points=tokens.flatMap(t=>t.caretStops?t.caretStops.map(p=>({offset:p.offset,x:t.x+p.x,y:t.y+(p.y||0)})):[{offset:t.start,x:t.x,y:t.y},{offset:t.end,x:t.x+t.width,y:t.y}]);
      if(!points.length)points.push({offset:start,x:line.guide?.[0]?.x??12,y:line.baseY});
      // Wrapping removes trailing whitespace from the ink layout. Keep its
      // insertion positions, including a line containing only spaces.
      const limit=lines[i+1]?.placed?.[0]?.start??text.length;
      let x=points.at(-1).x;
      while(end<limit&&/^[ \t\u200b]$/.test(text[end])){x+=text[end]==='\u200b'?0:size*.38*(text[end]==='\t'?4:1);points.push({offset:++end,x,y:line.baseY});}
      previous=end;
      const top=Math.min(line.baseY-size,...tokens.flatMap(t=>t.parts.map(p=>t.y+p.y*(t.scale||size/13)))),bottom=Math.max(line.baseY+size*.2,...tokens.flatMap(t=>t.parts.map(p=>t.y+(p.y+(p.g?.h||13))*(t.scale||size/13))));
      return {i,start,end,points,top,bottom,y:line.baseY};
    });
  }
  function hit(list,x,y){
    const distance=r=>Math.max(r.top-y,0,y-r.bottom);
    const row=[...list].sort((a,b)=>distance(a)-distance(b)||Math.abs(a.y-y)-Math.abs(b.y-y))[0];if(!row)return {offset:0,row:0};
    let point=row.points[0],best=Infinity;for(const p of row.points){const d=Math.hypot(p.x-x,p.y-y);if(d<best||d===best&&p.offset>point.offset){best=d;point=p;}}return {offset:point.offset,row:row.i};
  }
  function caret(list,offset,preferred=null){
    const matches=list.filter(r=>offset>=r.start&&offset<=r.end),row=matches.find(r=>r.i===preferred)||matches.at(-1)||list.find(r=>r.start>offset)||list.at(-1);if(!row)return {x:12,y:26,row:0};
    const before=[...row.points].filter(p=>p.offset<=offset).at(-1)||row.points[0],after=row.points.find(p=>p.offset>=offset)||row.points.at(-1),fraction=after.offset>before.offset?(offset-before.offset)/(after.offset-before.offset):0;
    return {x:before.x+(after.x-before.x)*fraction,y:before.y+(after.y-before.y)*fraction,row:row.i};
  }
  const segmenter=typeof Intl!=='undefined'&&Intl.Segmenter?new Intl.Segmenter('th',{granularity:'word'}):null;
  function wordAt(text,offset){
    if(segmenter){let best=null;for(const seg of segmenter.segment(text)){const a=seg.index,b=a+seg.segment.length;if(offset>=a&&offset<=b&&(!best||seg.isWordLike&&!best.word||offset<b&&best.end===offset))best={start:a,end:b,word:seg.isWordLike};if(a>offset)break;}if(best)return best;}
    const left=text.slice(0,offset).search(/\S+$/),right=text.slice(offset).search(/\s/);return {start:left<0?offset:left,end:right<0?text.length:offset+right};
  }
  function lineAt(text,offset){const a=text.lastIndexOf('\n',offset-1)+1,b=text.indexOf('\n',offset);return {start:a,end:b<0?text.length:b};}
  let lastTap=null;
  // Counts quick repeated taps/clicks at the same spot: 1 caret, 2 word, 3 line.
  function tapCount(key,x,y){const now=Date.now(),n=lastTap&&lastTap.key===key&&now-lastTap.time<450&&Math.hypot(x-lastTap.x,y-lastTap.y)<14?lastTap.n%3+1:1;lastTap={key,x,y,time:now,n};return n;}
  let options,input,target=null,preferred=null,composing=false,overlay=null,drag=null,touchTap=null;
  const NS='http://www.w3.org/2000/svg';
  function svg(tag,attrs){const node=document.createElementNS(NS,tag);for(const [k,v]of Object.entries(attrs))node.setAttribute(k,v);return node;}
  const activeOffset=()=>input.selectionDirection==='backward'?input.selectionStart:input.selectionEnd;
  function surface(){return target&&options.surface(target,activeOffset());}
  // Safety net while typing: some keyboards (iPad) skip selection events. Four times a second compare
  // what the caret shows with the field, and redraw only when they differ.
  let watch=0,shown='';
  const fieldState=()=>`${input.value.length}|${input.selectionStart}|${input.selectionEnd}|${input.selectionDirection}|${composing}|${target?.key}`;
  function watchField(){if(!watch&&root.setInterval)watch=root.setInterval(()=>{if(!target||document.activeElement!==input){root.clearInterval(watch);watch=0;if(target||overlay)close();return;}if(fieldState()!==shown)refresh(true);},250);}
  function close(){drag=null;target=null;if(watch){root.clearInterval?.(watch);watch=0;}overlay?.remove();overlay=null;input?.classList.remove('preview-input-active');if(input&&document.activeElement===input)input.blur();}
  let queued=0,revealNext=false;
  function schedule(reveal=true){revealNext ||= reveal;if(!queued){queued=1;queueMicrotask(()=>{queued=0;const r=revealNext;revealNext=false;refresh(r);});}}
  // Keep the caret on screen while typing, above the iPad keyboard.
  function reveal(line){
    const scroll=document.getElementById('paperScroll'),box=scroll.getBoundingClientRect(),view=root.visualViewport,bottom=Math.min(box.bottom,view?view.offsetTop+view.height:box.bottom)-24,top=box.top+24,r=line.getBoundingClientRect();
    if(r.bottom>bottom)scroll.scrollTop+=r.bottom-bottom;else if(r.top<top)scroll.scrollTop-=top-r.top;
  }
  function refresh(revealCaret=false){
    if(!target||document.activeElement!==input)return;
    const s=surface();if(!s||root.ElementEditor.enabled){input.blur();return;}
    if(!composing&&input.value!==s.text){const a=input.selectionStart,b=input.selectionEnd;input.value=s.text;input.setSelectionRange(Math.min(a,s.text.length),Math.min(b,s.text.length));}
    overlay?.remove();overlay=svg('svg',{viewBox:`0 0 ${s.pageWidth} ${s.pageHeight}`,class:'preview-text-overlay','aria-hidden':'true'});
    // While a keyboard holds a word as marked (composing) text — the iPad Thai keyboard does this for every
    // word — the textarea reports that word as a selection. It is not one: the caret is at its end, and the
    // word gets a thin underline like a normal text field.
    const marked=composing&&input.selectionStart!==input.selectionEnd,a=marked?input.selectionEnd:input.selectionStart,b=input.selectionEnd;
    const list=rows(s.lines,s.text,s.size),position=caret(list,marked?b:activeOffset(),preferred);
    if(marked)for(const row of list){const left=Math.max(input.selectionStart,row.start),right=Math.min(b,row.end);if(left>=right)continue;const p=caret([row],left,row.i),q=caret([row],right,row.i);overlay.append(svg('line',{x1:s.x+p.x,x2:s.x+q.x,y1:s.y+row.bottom+1,y2:s.y+row.bottom+1,class:'preview-text-marked',stroke:s.ink||'#0000FF','stroke-width':1,'stroke-dasharray':'2 2'}));}
    if(a!==b)for(const row of list){const left=Math.max(a,row.start),right=Math.min(b,row.end);if(left>=right)continue;const p=caret([row],left,row.i),q=caret([row],right,row.i);overlay.append(svg('rect',{x:s.x+p.x,y:s.y+row.top,width:Math.max(3,q.x-p.x),height:Math.max(s.size,row.bottom-row.top),class:'preview-text-selection'}));}
    const line=svg('line',{x1:s.x+position.x,x2:s.x+position.x,y1:s.y+position.y-s.size*1.6,y2:s.y+position.y+s.size*.25,class:'preview-text-caret',stroke:s.ink||'#0000FF','stroke-width':1.8});
    if(a!==b)line.setAttribute('opacity','0');overlay.append(line);s.page.append(overlay);shown=fieldState();watchField();if(revealCaret&&!drag)reveal(line);
    const ratio=s.page.getBoundingClientRect().width/s.pageWidth,pageRect=s.page.getBoundingClientRect(),scroll=document.getElementById('paperScroll'),scrollRect=scroll.getBoundingClientRect();
    input.style.left=pageRect.left-scrollRect.left+scroll.scrollLeft+(s.x+position.x)*ratio+'px';input.style.top=pageRect.top-scrollRect.top+scroll.scrollTop+(s.y+position.y-s.size)*ratio+'px';input.style.height=Math.max(18,s.size*ratio)+'px';input.style.fontSize=Math.max(16,s.size*ratio)+'px';
  }
  function start(event){
    if(root.HandwritingHighlighter?.enabled||event.button!==0||event.target.closest('button,.element-overlay')||root.ElementEditor.enabled)return;
    const next=options.resolve(event.target);if(!next)return;
    // Finger/Pencil: decide on the tap itself (click), so a swipe still scrolls
    // the page and the iPad keyboard opens from a real tap. A finger tap starts
    // typing at once; Pencil first selects the box, a later Pencil tap types.
    if(next.key!=='blank'&&['touch','pen'].includes(event.pointerType)){touchTap={key:next.key,pointer:event.pointerId,time:Date.now(),x:event.clientX,y:event.clientY,selected:event.pointerType==='touch'||options.isSelected?.(next)};return;}
    touchTap=null;
    begin(event,next,true);
  }
  function tap(event){
    const t=touchTap;touchTap=null;
    if(!t||Date.now()-t.time>1200||Math.hypot(event.clientX-t.x,event.clientY-t.y)>12||event.target.closest('button,.element-overlay'))return false;
    const next={key:t.key};
    if(!t.selected){const focused=document.activeElement;if(focused===input||focused?.matches?.('input,textarea,[contenteditable="true"]'))focused.blur();options.choose(next);return true;}
    begin(event,next,false);return true;
  }
  function begin(event,next,dragSelect){
    event.preventDefault();event.stopPropagation();const extend=event.shiftKey&&target?.key===next.key;
    options.choose(next);target=next;const s=options.surface(target);if(!s)return;
    const rect=s.page.getBoundingClientRect(),ratio=s.pageWidth/rect.width,list=rows(s.lines,s.text,s.size),point=hit(list,(event.clientX-rect.left)*ratio-s.x,(event.clientY-rect.top)*ratio-s.y);preferred=point.row;
    if(input.value!==s.text)input.value=s.text;
    const count=extend?1:tapCount(next.key,event.clientX,event.clientY),unit=count===2?wordAt(s.text,point.offset):count===3?lineAt(s.text,point.offset):null;
    const from=extend?(input.selectionDirection==='backward'?input.selectionEnd:input.selectionStart):point.offset;input.classList.add('preview-input-active');input.setAttribute('aria-label',s.label||'แก้ข้อความบนหน้ากระดาษ');input.focus({preventScroll:true});
    if(unit)selectRange(unit.start,unit.end);else selectRange(from,point.offset);
    if(dragSelect){drag={pointer:event.pointerId,anchor:unit?unit.start:from,anchorEnd:unit?unit.end:from};document.getElementById('pages').setPointerCapture(event.pointerId);}refresh();
  }
  function selectRange(anchor,offset){input.setSelectionRange(Math.min(anchor,offset),Math.max(anchor,offset),offset<anchor?'backward':'forward');}
  function move(event){
    if(!drag||event.pointerId!==drag.pointer)return;
    // A mouse with no button held is hovering, not dragging: a missed pointerup must never let the caret follow the pointer.
    if(event.pointerType==='mouse'&&!(event.buttons&1)){drag=null;return;}
    const s=surface();if(!s)return;
    event.preventDefault();const rect=s.page.getBoundingClientRect(),ratio=s.pageWidth/rect.width,point=hit(rows(s.lines,s.text,s.size),(event.clientX-rect.left)*ratio-s.x,(event.clientY-rect.top)*ratio-s.y);
    preferred=point.row;if(point.offset<drag.anchor)selectRange(drag.anchorEnd,point.offset);else selectRange(drag.anchor,Math.max(point.offset,drag.anchorEnd));refresh();
  }
  // iPad: press and hold on the text being edited selects a word, then sliding the finger extends the selection.
  let hold=null;
  function holdStart(event){
    suppressClick=false;
    if(!target||document.activeElement!==input||event.pointerType!=='touch'||root.ElementEditor.enabled)return;
    const next=options.resolve(event.target);if(!next||next.key!==target.key)return;
    clearTimeout(hold?.timer);const h={pointer:event.pointerId,x:event.clientX,y:event.clientY,target:event.target};
    h.timer=setTimeout(()=>{if(hold!==h)return;hold=null;touchTap=null;
      const s=surface();if(!s)return;const rect=s.page.getBoundingClientRect(),ratio=s.pageWidth/rect.width,point=hit(rows(s.lines,s.text,s.size),(h.x-rect.left)*ratio-s.x,(h.y-rect.top)*ratio-s.y),w=wordAt(s.text,point.offset);
      preferred=point.row;selectRange(w.start,w.end);drag={pointer:h.pointer,anchor:w.start,anchorEnd:w.end,touch:true};try{document.getElementById('pages').setPointerCapture(h.pointer);}catch{}refresh();
    },450);hold=h;
  }
  function holdMove(event){if(hold&&event.pointerId===hold.pointer&&Math.hypot(event.clientX-hold.x,event.clientY-hold.y)>8){clearTimeout(hold.timer);hold=null;}}
  function holdEnd(event){if(hold&&event.pointerId===hold.pointer){clearTimeout(hold.timer);hold=null;}if(drag?.touch&&event.pointerId===drag.pointer)suppressClick=true;}
  let suppressClick=false;
  function finish(event){if(!drag||event.pointerId!==drag.pointer)return;if(drag.touch)suppressClick=true;const pages=document.getElementById('pages');drag=null;if(pages.hasPointerCapture(event.pointerId))pages.releasePointerCapture(event.pointerId);}
  // A drag ends wherever the button is released, even outside the page or the window.
  function release(event){if(drag&&event.pointerId===drag.pointer)finish(event);}
  function init(opts){
    root.addEventListener?.('pointerup',release,true);root.addEventListener?.('pointercancel',release,true);root.addEventListener?.('blur',()=>{drag=null;});
    options=opts;input=document.createElement('textarea');input.className='preview-text-input';input.maxLength=10000;input.spellcheck=false;input.wrap='off';input.autocomplete='off';input.setAttribute('autocapitalize','off');input.setAttribute('aria-label','แก้ข้อความบนหน้ากระดาษ');input.tabIndex=-1;document.getElementById('paperScroll').append(input);
    const pages=document.getElementById('pages');pages.addEventListener('pointerdown',holdStart,true);pages.addEventListener('pointermove',holdMove,true);pages.addEventListener('pointerup',holdEnd,true);pages.addEventListener('pointercancel',holdEnd,true);pages.addEventListener('pointerdown',start,true);
    // While a held finger selects text, the page must not scroll under it.
    pages.addEventListener('touchmove',event=>{if(drag?.touch&&event.cancelable)event.preventDefault();},{passive:false});pages.addEventListener('pointermove',move);pages.addEventListener('pointerup',finish);pages.addEventListener('pointercancel',finish);pages.addEventListener('pointercancel',()=>{touchTap=null;},true);
    pages.addEventListener('click',event=>{if(suppressClick){suppressClick=false;touchTap=null;event.preventDefault();event.stopPropagation();return;}if(touchTap&&!root.HandwritingHighlighter?.enabled&&!root.ElementEditor.enabled&&tap(event))return;if(target&&!event.target.closest('button,.element-overlay'))event.preventDefault();},true);
    // iPad sometimes never sends compositionend; any input that is not marked text ends composing.
    input.addEventListener('input',event=>{if(!event.isComposing&&event.inputType!=='insertCompositionText')composing=false;drag=null;preferred=null;if(target)options.setText(target,input.value);refresh(true);});
    const follow=()=>{if(document.activeElement===input&&target)schedule(!drag);};
    input.addEventListener('select',follow);input.addEventListener('keyup',follow);input.addEventListener('keydown',()=>setTimeout(follow),true);input.addEventListener('selectionchange',follow);document.addEventListener?.('selectionchange',follow);
    input.addEventListener('compositionstart',()=>composing=true);input.addEventListener('compositionend',()=>{composing=false;refresh(true);setTimeout(()=>refresh(true));});input.addEventListener('blur',()=>{composing=false;close();});
    input.addEventListener('keydown',event=>{
      event.stopPropagation();if(event.key==='Escape'){event.preventDefault();input.blur();return;}if(composing||event.ctrlKey||event.metaKey||!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
      const s=surface();if(!s)return;const list=rows(s.lines,s.text,s.size),p=caret(list,activeOffset(),preferred),row=list[p.row];let point;
      if(event.key==='Home'||event.key==='End')point={offset:event.key==='Home'?row.start:row.end,row:p.row};else {const next=list[Math.max(0,Math.min(list.length-1,p.row+(event.key==='ArrowUp'?-1:1)))];point=hit([next],p.x,next.y);}
      event.preventDefault();preferred=point.row;const from=event.shiftKey?(input.selectionDirection==='backward'?input.selectionEnd:input.selectionStart):point.offset;selectRange(from,point.offset);refresh(true);
    });
    const plain=()=>refresh();window.addEventListener('resize',plain);document.getElementById('paperScroll').addEventListener('scroll',plain);window.visualViewport?.addEventListener('resize',()=>refresh(true));
  }
  const api={rows,hit,caret,init,refresh,close,cancelTouchTap(){touchTap=null;}};root.PreviewTextEditor=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
