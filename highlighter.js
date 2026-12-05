(function(root){
  'use strict';
  const copy=v=>JSON.parse(JSON.stringify(v));
  function point(x,y,rect,width,height){return {x:Math.max(0,Math.min(width,(x-rect.left)*width/rect.width)),y:Math.max(0,Math.min(height,(y-rect.top)*height/rect.height))};}
  function path(points){
    if(!points.length)return '';const p=points[0];
    if(points.length===1)return `M${p.x},${p.y}l.01,0`;
    let d=`M${p.x},${p.y}`;
    for(let i=1;i<points.length-1;i++){const a=points[i],b=points[i+1];d+=` Q${a.x},${a.y} ${(a.x+b.x)/2},${(a.y+b.y)/2}`;}
    const last=points.at(-1);return d+` L${last.x},${last.y}`;
  }
  function distance(p,a,b){const dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1)));return Math.hypot(p.x-a.x-t*dx,p.y-a.y-t*dy);}
  function segmentDistance(a,b,c,d){
    const cross=(p,q,r)=>(q.x-p.x)*(r.y-p.y)-(q.y-p.y)*(r.x-p.x),u=cross(a,b,c),v=cross(a,b,d),s=cross(c,d,a),t=cross(c,d,b);
    if(u*v<0&&s*t<0)return 0;
    return Math.min(distance(a,c,d),distance(b,c,d),distance(c,a,b),distance(d,a,b));
  }
  function touches(stroke,a,b,radius){return stroke.points.some((p,i)=>segmentDistance(a,b,stroke.points[Math.max(0,i-1)],p)<=radius+stroke.width/2);}
  function create(){
    let strokes=[],undo=[],redo=[];
    function remember(){undo.push(strokes.slice());if(undo.length>80)undo.shift();redo=[];}
    return {get strokes(){return strokes;},get canUndo(){return !!undo.length;},get canRedo(){return !!redo.length;},snapshot(){return copy(strokes);},add(stroke){if(!stroke.points.length)return;remember();strokes=[...strokes,copy(stroke)];},erase(page,points,radius){const next=strokes.filter(s=>s.page!==page||!points.some((p,i)=>touches(s,points[Math.max(0,i-1)],p,radius)));if(next.length===strokes.length)return false;remember();strokes=next;return true;},undo(){if(!undo.length)return;redo.push(strokes);strokes=undo.pop();},redo(){if(!redo.length)return;undo.push(strokes);strokes=redo.pop();},clear(){strokes=[];undo=[];redo=[];},load(list){strokes=copy(list);undo=[];redo=[];},removePages(drop){strokes=strokes.filter(s=>!drop.has(s.page)).map(s=>({...s,page:s.page-[...drop].filter(d=>d<s.page).length}));undo=[];redo=[];}};
  }
  function drawCanvas(ctx,strokes,page,scale=1){
    ctx.save();ctx.scale(scale,scale);ctx.globalCompositeOperation='multiply';ctx.lineCap='round';ctx.lineJoin='round';
    for(const s of strokes.filter(s=>s.page===page)){ctx.globalAlpha=s.opacity;ctx.strokeStyle=s.color;ctx.lineWidth=s.width;ctx.stroke(new root.Path2D(path(s.points)));}ctx.restore();
  }
  const api={create,point,path,touches,drawCanvas};root.HandwritingHighlighter=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  if(!root.document)return;
  const $=id=>document.getElementById(id),NS='http://www.w3.org/2000/svg',stores={blank:create(),pdf:create()};
  let enabled=false,eraser=false,draft=null,layers=[],frame=0;
  const mode=()=>root.PDFEditor?.active?'pdf':'blank',store=()=>stores[mode()];
  function svg(tag,attrs){const node=document.createElementNS(NS,tag);for(const [k,v]of Object.entries(attrs))node.setAttribute(k,v);return node;}
  function strokeNode(s){return svg('path',{d:path(s.points),fill:'none',stroke:s.color,'stroke-width':s.width,'stroke-opacity':s.opacity,'stroke-linecap':'round','stroke-linejoin':'round',style:'mix-blend-mode:multiply'});}
  function update(){
    $('highlighterToggle').setAttribute('aria-pressed',String(enabled));$('highlighterControls').hidden=!enabled;document.body.classList.toggle('highlighting',enabled);
    $('highlightErase').setAttribute('aria-pressed',String(eraser));$('highlightUndo').disabled=!store().canUndo;$('highlightRedo').disabled=!store().canRedo;
    $('highlightStatus').textContent=eraser?'ลากเพื่อลบเส้นไฮไลต์ · ย้อนกลับได้':'ลากเพื่อไฮไลต์ · กด Esc เพื่อกลับไปพิมพ์';
    $('highlightSizeOut').textContent=$('highlightSize').value+' px';$('highlightOpacityOut').textContent=$('highlightOpacity').value+'%';
    for(const button of document.querySelectorAll('[data-highlight-color]'))button.setAttribute('aria-pressed',String(button.dataset.highlightColor===$('highlightColor').value));
    for(const l of layers)l.node.style.pointerEvents=enabled?'auto':'none';root.HandwritingStudio?.refreshExportButtons();
  }
  function paint(){
    frame=0;
    if(draft){
      if(!draft.erase){if(!draft.node){draft.node=strokeNode(draft.stroke);draft.layer.node.append(draft.node);}else draft.node.setAttribute('d',path(draft.stroke.points));}
      return;
    }
    for(const l of layers)l.node.replaceChildren(...store().strokes.filter(s=>s.page===l.index).map(strokeNode));update();
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(paint);}
  function cancel(){if(draft){const {node}=draft.layer,pointer=draft.pointer;draft=null;if(node.hasPointerCapture(pointer))node.releasePointerCapture(pointer);}schedule();}
  function mount(){
    cancel();layers=[];
    document.querySelectorAll('#pages .paper-page').forEach((page,index)=>{
      page.querySelector('.highlight-layer')?.remove();const info=root.PDFEditor?.active?root.PDFEditor.pages[index]:root.HandwritingStudio?.document?.pages[index];
      if(!info)return;const node=svg('svg',{class:'highlight-layer',viewBox:`0 0 ${info.width} ${info.height}`,'aria-hidden':'true'}),layer={node,index,width:info.width,height:info.height};
      node.addEventListener('pointerdown',e=>start(e,layer));node.addEventListener('pointermove',move);node.addEventListener('pointerup',finish);node.addEventListener('pointercancel',e=>{if(draft?.pointer===e.pointerId)cancel();});node.addEventListener('lostpointercapture',()=>{if(draft?.layer===layer)cancel();});node.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();});page.append(node);layers.push(layer);
    });paint();
  }
  function setEnabled(value){cancel();if(value){root.PreviewTextEditor?.close();document.activeElement?.blur();if(root.ElementEditor?.enabled)$('elementToggle').click();}enabled=value;update();}
  function start(e,layer){
    if(!enabled||draft||e.button!==0||!e.isPrimary)return;e.preventDefault();e.stopPropagation();
    const p=point(e.clientX,e.clientY,layer.node.getBoundingClientRect(),layer.width,layer.height);
    draft={pointer:e.pointerId,layer,erase:eraser,stroke:{page:layer.index,width:Number($('highlightSize').value),opacity:Number($('highlightOpacity').value)/100,color:$('highlightColor').value,points:[p]},straight:$('highlightStraight').checked};layer.node.setPointerCapture(e.pointerId);schedule();
  }
  function addPoints(e){const d=draft,events=e.getCoalescedEvents?.()||[];for(const ev of events.length?events:[e]){const p=point(ev.clientX,ev.clientY,d.layer.node.getBoundingClientRect(),d.layer.width,d.layer.height),ps=d.stroke.points;if(d.straight&&!d.erase)ps.splice(1,ps.length,p);else if(Math.hypot(p.x-ps.at(-1).x,p.y-ps.at(-1).y)>=.5)ps.push(p);}}
  function move(e){if(!draft||e.pointerId!==draft.pointer)return;e.preventDefault();e.stopPropagation();addPoints(e);schedule();}
  function finish(e){
    if(!draft||e.pointerId!==draft.pointer)return;e.preventDefault();e.stopPropagation();addPoints(e);const d=draft;draft=null;
    if(d.erase)store().erase(d.layer.index,d.stroke.points,d.stroke.width/2);else store().add(d.stroke);
    if(d.layer.node.hasPointerCapture(e.pointerId))d.layer.node.releasePointerCapture(e.pointerId);paint();
  }
  $('highlighterToggle').addEventListener('click',()=>setEnabled(!enabled));$('elementToggle').addEventListener('click',()=>{if(enabled)setEnabled(false);});
  $('highlightErase').addEventListener('click',()=>{eraser=!eraser;update();});
  $('highlightUndo').addEventListener('click',()=>{cancel();store().undo();paint();});$('highlightRedo').addEventListener('click',()=>{cancel();store().redo();paint();});
  for(const id of ['highlightColor','highlightSize','highlightOpacity'])$(id).addEventListener('input',()=>{if(id==='highlightColor')eraser=false;update();});
  document.querySelectorAll('[data-highlight-color]').forEach(b=>b.addEventListener('click',()=>{$('highlightColor').value=b.dataset.highlightColor;eraser=false;update();}));
  document.addEventListener('keydown',e=>{if(!enabled)return;if(e.key==='Escape'){setEnabled(false);return;}if(e.target.closest('input,textarea,select,[contenteditable=true]'))return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();cancel();e.shiftKey?store().redo():store().undo();paint();}});
  Object.assign(api,{mount,setEnabled,snapshot:(kind=mode())=>stores[kind].snapshot(),hasInk:(kind=mode())=>!!stores[kind].strokes.length,reset(kind='pdf'){cancel();stores[kind].clear();mount();},load(kind,list){cancel();stores[kind].load(list);mount();},removePages(kind,drop){cancel();stores[kind].removePages(drop);mount();}});
  Object.defineProperty(api,'enabled',{get:()=>enabled});
})(typeof window!=='undefined'?window:globalThis);
