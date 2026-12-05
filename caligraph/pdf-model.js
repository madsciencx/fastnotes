(function(root){
  'use strict';
  const engine=()=>root.HandwritingEngine||(typeof require==='function'?require('./engine.js'):null);
  const inkBounds=new WeakMap();
  const layouts=new WeakMap();
  function cachedBlock(box,data,guides=false){
    const key=JSON.stringify([box.id,box.text,box.config,box.lineSnap,box.w,box.h,box.offsets,box.firstBaseline,box.contentPadding??12]);
    let entry=layouts.get(box);
    if(!entry||entry.key!==key||entry.data!==data){entry={key,data,results:new Map()};layouts.set(box,entry);}
    if(!entry.results.has(guides))entry.results.set(guides,block(box.text,snapped(box),box.w,box.h,data,box.id,guides,box.offsets,box.firstBaseline,box.contentPadding??12));
    return entry.results.get(guides);
  }
  const snapped=box=>box.lineSnap?{...box.config,lineSnap:box.lineSnap}:box.config;
  function glyphBounds(g){
    if(g.native)return {left:-2,right:g.w+4,top:g.native.top,bottom:g.native.bottom};
    if(inkBounds.has(g))return inkBounds.get(g);
    // Cubic control polygons enclose curves, including their overshoots.
    let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity;
    for(const path of g.paths){const n=path.match(/-?\d+(?:\.\d+)?/g).map(Number);for(let i=0;i<n.length;i+=2){left=Math.min(left,n[i]);right=Math.max(right,n[i]);top=Math.min(top,n[i+1]);bottom=Math.max(bottom,n[i+1]);}}
    const b={left,right,top,bottom};inkBounds.set(g,b);return b;
  }
  function block(text,config,width,height,data,id='box',guides=false,offsets={},firstBaseline=null,padding=12){
    const E=engine(),doc=E.layout(text,{...config,width:Math.max(25,width-padding*2)},data,offsets);
    const top=Number.isFinite(firstBaseline)?firstBaseline:padding-doc.inkTop;
    const lines=doc.pages.flatMap(p=>p.lines).map(line=>{
      const baseY=top+line.index*doc.lineStep,dy=baseY-line.baseY,dx=padding-doc.marginX;
      return {...line,baseY,placed:line.placed.map(t=>({...t,x:t.x+dx,y:t.y+dy})),guide:line.guide.map(p=>({x:p.x+dx,y:p.y+dy}))};
    });
    let bottom=top+(lines.length-1)*doc.lineStep+doc.inkBottom,outside=false;
    let left=0,right=width,upper=0,lower=height;
    for(const line of lines)for(const t of line.placed)for(const p of t.parts){
      const b=p.g?glyphBounds(p.g):{left:-2,right:16,top:-16,bottom:4};
      const pad=doc.cfg.weight*t.scale*(t.strokeScale??1)*(p.strokeScale??1)*.35+1;
      for(const x of [p.x+b.left,p.x+b.right])for(const y of [p.y+b.top,p.y+b.bottom]){
        const sx=x-(t.shear||0)*y;
        const xx=t.x+(Math.cos(t.rotation)*sx-Math.sin(t.rotation)*y)*t.scale;
        const yy=t.y+(Math.sin(t.rotation)*sx+Math.cos(t.rotation)*y)*t.scale;
        bottom=Math.max(bottom,yy+pad);
        left=Math.min(left,xx-pad);right=Math.max(right,xx+pad);upper=Math.min(upper,yy-pad);lower=Math.max(lower,yy+pad);
        if(xx-pad<0||xx+pad>width||yy-pad<0)outside=true;
      }
    }
    const needed=Math.max(Number.isFinite(firstBaseline)||padding<12?16:48,bottom+(Number.isFinite(firstBaseline)?4:padding));
    const page={index:0,width,height,lines};
    const bounds={x:Math.floor(left),y:Math.floor(upper),w:Math.ceil(right)-Math.floor(left),h:Math.ceil(lower)-Math.floor(upper)};
    return {svg:E.pageSVG(page,doc,{paper:false,background:false,idPrefix:id+'-',guides}),bounds,needed,lines:lines.length,layoutLines:lines,unsupported:doc.unsupported,overflow:outside||needed>height+1};
  }
  function exportBlock(box,data,page=null){
    const result=block(box.text,snapped(box),box.w,box.h,data,box.id,false,box.offsets,box.firstBaseline,box.contentPadding??12);
    let b=result.bounds;
    if(page){
      // A PDF page is the final output boundary, not the editable text box.
      const x=Math.max(b.x,-box.x),y=Math.max(b.y,-box.y);
      b={x,y,w:Math.min(b.x+b.w,page.width-box.x)-x,h:Math.min(b.y+b.h,page.height-box.y)-y};
    }
    const svg=result.svg.replace(/^<svg ([^>]*?)width="[^"]*" height="[^"]*" viewBox="[^"]*"/,`<svg $1width="${b.w}" height="${b.h}" viewBox="${b.x} ${b.y} ${b.w} ${b.h}"`);
    return {svg,box:{...box,x:box.x+b.x,y:box.y+b.y,w:b.w,h:b.h}};
  }
  function clampBox(box,page){
    const w=Math.min(page.width,Math.max(box.identityField?20:box.answerLine?48:80,Number(box.w)||80));
    const minimumHeight=box.answerLine||box.identityField?16:40;
    const h=Math.min(page.height,Math.max(minimumHeight,Number(box.h)||minimumHeight));
    return {...box,w,h,x:Math.max(0,Math.min(page.width-w,Number(box.x)||0)),y:Math.max(0,Math.min(page.height-h,Number(box.y)||0))};
  }
  // PDF.js maps original PDF coordinates to the visible, cropped/rotated page.
  // Inverting that matrix keeps overlays correct for all four page rotations.
  function pdfPlacement(box,transform){
    const [a,b,c,d,e,f]=transform,det=a*d-b*c;
    if(!Number.isFinite(det)||Math.abs(det)<1e-10)throw Error('Invalid PDF page transform');
    const ia=d/det,ib=-b/det,ic=-c/det,id=a/det;
    const vx=box.x-e,vy=box.y+box.h-f;
    return {x:ia*vx+ic*vy,y:ib*vx+id*vy,width:box.w*Math.hypot(ia,ib),height:box.h*Math.hypot(ic,id),angle:Math.atan2(ib,ia)*180/Math.PI};
  }
  const api={block,cachedBlock,exportBlock,clampBox,pdfPlacement};root.HandwritingPDFModel=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
