(function(root){
  'use strict';
  const M=root.HandwritingElements,NS='http://www.w3.org/2000/svg';
  const $=id=>document.getElementById(id),clone=v=>JSON.parse(JSON.stringify(v));
  let options,enabled=false,context=null,selection=new Set(),layers=[],dragging=false,freehand=true;
  // Even–odd ray test: is the point inside the drawn lasso loop?
  function inside(p,loop){let hit=false;for(let i=0,j=loop.length-1;i<loop.length;j=i++){const a=loop[i],b=loop[j];if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)hit=!hit;}return hit;}
  const histories=new WeakMap();
  function history(){if(!context)return null;if(!histories.has(context))histories.set(context,{undo:[],redo:[]});return histories.get(context);}
  function remember(before){const h=history();if(!h||JSON.stringify(before)===JSON.stringify(context.offsets))return;h.undo.push(before);if(h.undo.length>40)h.undo.shift();h.redo=[];}
  function update(){
    $('elementToggle').setAttribute('aria-pressed',String(enabled));$('elementControls').hidden=!enabled;
    const none=!layers.length?(root.PDFEditor?.active?'เพิ่มหรือพิมพ์ข้อความในกล่องก่อน แล้วค่อยครอบเลือก':'พิมพ์ข้อความก่อน แล้วค่อยครอบเลือก'):null;
    $('elementStatus').textContent=selection.size?`เลือก ${selection.size} ชิ้น · ลากเพื่อเลื่อน`:none||(freehand?'แตะตัวอักษร หรือวาดวงรอบเพื่อเลือก':'แตะตัวอักษร หรือลากกรอบเพื่อเลือก');
    const h=history();$('elementUndo').disabled=!h?.undo.length;$('elementRedo').disabled=!h?.redo.length;
    $('elementReset').disabled=!selection.size;$('elementResetAll').disabled=!context||!Object.keys(context.offsets||{}).length;
    document.body.classList.toggle('element-editing',enabled);
    paint();
  }
  // Marks selected letters and draws one frame around them. Only touches nodes whose state changed.
  function paint(){
    for(const layer of layers){
      let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
      for(const hit of layer.hits){
        const on=selection.has(hit.id);if(hit.on!==on){hit.on=on;hit.node.classList.toggle('element-selected',on);}
        if(on){left=Math.min(left,hit.x);top=Math.min(top,hit.y);right=Math.max(right,hit.x+hit.w);bottom=Math.max(bottom,hit.y+hit.h);}
      }
      if(left===Infinity){layer.frame?.remove();layer.frame=null;continue;}
      layer.frame ||= svgNode('rect',{class:'element-group'});if(!layer.frame.isConnected)layer.group.append(layer.frame);
      layer.frame.setAttribute('x',left-3);layer.frame.setAttribute('y',top-3);layer.frame.setAttribute('width',right-left+6);layer.frame.setAttribute('height',bottom-top+6);
    }
  }
  function svgNode(tag,attrs){const n=document.createElementNS(NS,tag);for(const [k,v]of Object.entries(attrs))n.setAttribute(k,v);return n;}
  function redraw(){options.render();layers[0]?.overlay.focus({preventScroll:true});}
  function bounds(node,svg){
    const b=node.getBBox(),matrix=svg.getScreenCTM().inverse().multiply(node.getScreenCTM());
    const points=[[b.x,b.y],[b.x+b.width,b.y],[b.x,b.y+b.height],[b.x+b.width,b.y+b.height]].map(([x,y])=>new DOMPoint(x,y).matrixTransform(matrix));
    const x=Math.min(...points.map(p=>p.x)),y=Math.min(...points.map(p=>p.y));
    return {x,y,w:Math.max(...points.map(p=>p.x))-x,h:Math.max(...points.map(p=>p.y))-y};
  }
  function mount(){
    if(dragging)return;
    const next=options.getContext();
    if(context!==next){context=next;selection.clear();}
    if(enabled&&context)context.offsets ||= {};
    document.querySelectorAll('.element-overlay').forEach(n=>n.remove());layers=[];const idle=[];
    if(enabled&&(context||root.PDFEditor.active)){
      const pdfMode=root.PDFEditor.active,selector=pdfMode?'.handwriting-box .box-content > svg':'.paper-page > svg';
      for(const source of document.querySelectorAll(selector)){
        const boxId=pdfMode?source.closest('.handwriting-box')?.dataset.boxId:null,live=!pdfMode||!!context&&boxId===context.id;
        const overlay=svgNode('svg',{viewBox:source.getAttribute('viewBox'),class:'element-overlay'+(live?'':' element-overlay-idle'),'aria-label':live?'จัดตำแหน่งตัวอักษร':'แตะเพื่อเลือกกล่องนี้','tabindex':live?'0':'-1',role:'group'});
        const layer={source,overlay,hits:[],group:svgNode('g',{}),boxId,live,frame:null};
        const hitGroup=svgNode('g',{});overlay.append(layer.group,hitGroup);
        if(live)for(const node of source.querySelectorAll('[data-element]')){
          const b=bounds(node,source),id=node.dataset.element;
          const min=10/(source.getScreenCTM()?.a||1),w=Math.max(min,b.w+4),h=Math.max(min,b.h+4);
          const hit=svgNode('rect',{x:b.x-(w-b.w)/2,y:b.y-(h-b.h)/2,width:w,height:h,class:'element-hit','data-hit':id,'aria-label':'เลื่อน '+node.dataset.char,role:'button',tabindex:'0'});
          layer.hits.push({id,node:hit,ink:node,source,x:Number(hit.getAttribute('x')),y:Number(hit.getAttribute('y')),w,h});hitGroup.append(hit);
        }
        source.parentElement.append(overlay);if(live)layers.push(layer);else idle.push(layer);
        overlay.addEventListener('pointerdown',event=>start(event,layer));
        // iPad: touch-action alone does not always stop Safari from scrolling under a finger on SVG, which cancels the lasso.
        overlay.addEventListener('touchstart',blockTouch,{passive:false});overlay.addEventListener('touchmove',blockTouch,{passive:false});
        overlay.addEventListener('click',e=>e.stopPropagation());overlay.addEventListener('dblclick',e=>e.stopPropagation());
        overlay.addEventListener('keydown',event=>key(event,layer));
      }
      const available=new Set(layers.flatMap(l=>l.hits.map(h=>h.id)));selection=new Set([...selection].filter(id=>available.has(id)));
    }
    update();
  }
  function blockTouch(event){if(event.touches.length===1&&event.cancelable)event.preventDefault();}
  function start(event,layer){
    if(event.button!==0||dragging||!event.isPrimary)return;
    if(!layer.live){
      event.preventDefault();event.stopPropagation();
      root.PDFEditor.choose(layer.boxId);mount();
      const next=layers.find(l=>l.boxId===layer.boxId);if(next)start(event,next);return;
    }
    if(!context)return;
    event.preventDefault();event.stopPropagation();layer.overlay.focus({preventScroll:true});
    const target=event.target.closest('[data-hit]'),id=target?.dataset.hit,group=event.target.classList.contains('element-group');
    const moving=group||Boolean(id);
    if(moving&&id){if(event.shiftKey){if(selection.has(id))selection.delete(id);else selection.add(id);}else if(!selection.has(id)){selection=new Set([id]);}update();}
    const before=clone(context.offsets),sx=event.clientX,sy=event.clientY,pointer=event.pointerId;
    const inverse=layer.overlay.getScreenCTM().inverse(),origin=new DOMPoint(sx,sy).matrixTransform(inverse);
    const selectedHits=layers.flatMap(l=>l.hits.filter(h=>selection.has(h.id))),matrices=new Map(selectedHits.map(h=>[h.id,h.ink.parentElement.getScreenCTM()]));
    let moved=false;dragging=true;layer.overlay.setPointerCapture(pointer);
    let range=null;
    const loop=[origin],base=new Set(selection);
    if(!moving){if(!event.shiftKey)selection.clear();range=freehand?svgNode('path',{d:`M${origin.x} ${origin.y}`,class:'element-marquee element-lasso'}):svgNode('rect',{x:origin.x,y:origin.y,width:0,height:0,class:'element-marquee'});layer.overlay.append(range);}
    for(const h of selectedHits){const t=h.ink.transform.baseVal.numberOfItems?h.ink.transform.baseVal.getItem(0).matrix:{e:0,f:0};h.initial={x:t.e,y:t.f};h.start={x:h.x,y:h.y};}
    let latest=null,frame=0;
    const move=e=>{if(e.pointerId!==pointer)return;latest=e;if(!frame)frame=requestAnimationFrame(apply);};
    const apply=()=>{
      frame=0;const e=latest;if(!e||!dragging)return;const dx=e.clientX-sx,dy=e.clientY-sy;moved ||= Math.hypot(dx,dy)>2;
      if(moving){
        const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(inverse),ox=p.x-origin.x,oy=p.y-origin.y;
        for(const h of selectedHits){const d=M.localDelta(matrices.get(h.id),dx,dy),old=before[h.id]||{x:0,y:0};context.offsets[h.id]={x:old.x+d.x,y:old.y+d.y};
          h.ink.setAttribute('transform',`translate(${h.initial.x+d.x} ${h.initial.y+d.y})`);
          h.x=h.start.x+ox;h.y=h.start.y+oy;h.node.setAttribute('x',h.x);h.node.setAttribute('y',h.y);
        }
        paint();
      }else if(freehand){
        const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(inverse),last=loop.at(-1);
        if(Math.hypot(p.x-last.x,p.y-last.y)>=1)loop.push({x:p.x,y:p.y});
        range.setAttribute('d','M'+loop.map(q=>q.x+' '+q.y).join('L')+'Z');
        for(const hit of layer.hits){const c={x:hit.x+hit.w/2,y:hit.y+hit.h/2};if(loop.length>2&&inside(c,loop))selection.add(hit.id);else if(!event.shiftKey||!base.has(hit.id))selection.delete(hit.id);}
        paint();
      }else{
        const p=new DOMPoint(e.clientX,e.clientY).matrixTransform(inverse),x=Math.min(origin.x,p.x),y=Math.min(origin.y,p.y),w=Math.abs(p.x-origin.x),h=Math.abs(p.y-origin.y);
        for(const [k,v]of Object.entries({x,y,width:w,height:h}))range.setAttribute(k,v);
        for(const hit of layer.hits)if(hit.x<=x+w&&hit.x+hit.w>=x&&hit.y<=y+h&&hit.y+hit.h>=y)selection.add(hit.id);else if(!event.shiftKey)selection.delete(hit.id);
        paint();
      }
    };
    const finish=e=>{
      if(e.pointerId!==pointer)return;if(frame){cancelAnimationFrame(frame);frame=0;}if(e.type!=='pointercancel'&&latest)apply();
      layer.overlay.removeEventListener('pointermove',move);layer.overlay.removeEventListener('pointerup',finish);layer.overlay.removeEventListener('pointercancel',finish);
      if(layer.overlay.hasPointerCapture(pointer))layer.overlay.releasePointerCapture(pointer);
      if(e.type==='pointercancel'||moving&&!moved)context.offsets=before;else if(moving)remember(before);
      else if(!moved&&id)selection=new Set([id]);
      dragging=false;redraw();
    };
    layer.overlay.addEventListener('pointermove',move);layer.overlay.addEventListener('pointerup',finish);layer.overlay.addEventListener('pointercancel',finish);
  }
  function key(event,layer){
    event.stopPropagation();const id=event.target.dataset.hit;
    if(['Enter',' '].includes(event.key)&&id){event.preventDefault();selection=new Set([id]);update();return;}
    if(event.key==='Escape'){selection.clear();update();return;}
    if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='z'){event.preventDefault();undo(event.shiftKey);return;}
    if(!selection.size||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
    event.preventDefault();const amount=event.shiftKey?10:1,dx=event.key==='ArrowLeft'?-amount:event.key==='ArrowRight'?amount:0,dy=event.key==='ArrowUp'?-amount:event.key==='ArrowDown'?amount:0;
    const before=clone(context.offsets);
    for(const l of layers)for(const h of l.hits)if(selection.has(h.id)){
      const matrix=l.source.getScreenCTM().inverse().multiply(h.ink.parentElement.getScreenCTM()),d=M.localDelta(matrix,dx,dy),old=context.offsets[h.id]||{x:0,y:0};context.offsets[h.id]={x:old.x+d.x,y:old.y+d.y};
    }
    remember(before);redraw();
  }
  function undo(redo=false){const h=history(),from=redo?h?.redo:h?.undo,to=redo?h?.undo:h?.redo;if(!from?.length)return;to.push(clone(context.offsets));context.offsets=from.pop();redraw();}
  function reset(all){if(!context)return;const before=clone(context.offsets);if(all)context.offsets={};else for(const id of selection)delete context.offsets[id];remember(before);redraw();}
  function changed(ctx){histories.delete(ctx);if(context===ctx)selection.clear();}
  function init(opts){options=opts;
    $('elementToggle').addEventListener('click',()=>{enabled=!enabled;mount();});
    $('lassoShape')?.addEventListener('click',()=>{freehand=!freehand;$('lassoShape').textContent=freehand?'วาดอิสระ':'สี่เหลี่ยม';$('lassoShape').setAttribute('aria-pressed',String(freehand));});
    $('elementUndo').addEventListener('click',()=>undo());$('elementRedo').addEventListener('click',()=>undo(true));
    $('elementReset').addEventListener('click',()=>reset(false));$('elementResetAll').addEventListener('click',()=>reset(true));
    window.addEventListener('resize',()=>{if(enabled&&!dragging)mount();});
  }
  root.ElementEditor={init,mount,changed,get enabled(){return enabled;}};
})(window);
