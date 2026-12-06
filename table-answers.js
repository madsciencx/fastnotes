(function(root){
  'use strict';
  function textParts(items,transform){
    const k=Math.hypot(transform[0],transform[1]);
    return items.filter(p=>p.str?.trim()&&p.transform).map(p=>{const m=p.transform,x=transform[0]*m[4]+transform[2]*m[5]+transform[4],baseline=transform[1]*m[4]+transform[3]*m[5]+transform[5],h=Math.max(4,Math.hypot(transform[0]*m[0]+transform[2]*m[2],transform[1]*m[0]+transform[3]*m[2]));return {text:p.str.trim(),x,y:baseline-h,w:p.width*k,h,baseline};});
  }
  function detect(image,{scale=1,printed=null,lines=[],forms=[],images=[],diagnostics=null}={}){
    const {width,height,data}=image;if(!width||!height||!data||scale<=0)return [];
    // Rule pixels: dark, or clearly darker than the pixels a few steps across the rule.
    // Coloured cell fills (pale purple, pink, green) are not rules; on their own they used
    // to merge with the grid lines into thick bands that were then discarded.
    const lum=new Float32Array(width*height);
    for(let i=0;i<lum.length;i++){const p=i*4;lum[i]=data[p+3]>32?.2126*data[p]+.7152*data[p+1]+.0722*data[p+2]:255;}
    const d=Math.max(2,Math.round(3*scale)),across=(vertical)=>{const m=new Uint8Array(width*height);
      for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=y*width+x,l=lum[i];if(l>=215)continue;if(l<110){m[i]=1;continue;}
        const a=vertical?(x>=d?lum[i-d]:255):(y>=d?lum[i-d*width]:255),b=vertical?(x+d<width?lum[i+d]:255):(y+d<height?lum[i+d*width]:255);
        if(Math.min(a,b)-l>30)m[i]=1;}
      return m;};
    const masks=[across(false),across(true)];
    function rules(vertical){
      const mask=masks[vertical?1:0];
      const outer=vertical?width:height,inner=vertical?height:width,minimum=(vertical?22:65)*scale,bands=[];
      for(let a=0;a<outer;a++)for(let b=0;b<inner;){
        if(!mask[vertical?b*width+a:a*width+b]){b++;continue;}
        const start=b;let end=b,missing=0;
        while(b<inner&&missing<=Math.ceil(scale)){if(mask[vertical?b*width+a:a*width+b]){end=b+1;missing=0;}else missing++;b++;}
        if(end-start<minimum)continue;
        const previous=bands.findLast(r=>a-r.bottom<=2*scale&&Math.abs(r.start-start)<3*scale&&Math.abs(r.end-end)<3*scale);
        if(previous){previous.bottom=a;previous.start=Math.min(start,previous.start);previous.end=Math.max(end,previous.end);}else bands.push({a,bottom:a,start,end});
      }
      return bands.filter(b=>b.bottom-b.a<5*scale).map(b=>({at:(b.a+b.bottom)/2/scale,start:b.start/scale,end:b.end/scale}));
    }
    let horizontal=rules(false),vertical=rules(true);const cells=[];
    if(diagnostics)diagnostics.raw={horizontal:[...horizontal],vertical:[...vertical]};
    // Some tables leave one outer edge undrawn (no bottom border, or a pale coloured edge).
    // When three or more rules stop at the same place without meeting a crossing rule,
    // that shared end is the table's edge.
    const implied=(along,across,end)=>{const loose=along.filter(r=>!across.some(c=>Math.abs(c.at-r[end])<3&&r.at>=c.start-3&&r.at<=c.end+3)),out=[];
      for(const r of loose){if(out.some(o=>Math.abs(o.at-r[end])<3))continue;
        // Only rules that the grid's own crossing lines reach belong to the table
        // (a picture's border beside it may end at the same place).
        const same=loose.filter(o=>Math.abs(o[end]-r[end])<3&&across.filter(c=>c.at<r[end]&&o.at>=c.start-3&&o.at<=c.end+3).length>=2);
        if(same.length>=3)out.push({at:r[end],start:Math.min(...same.map(o=>o.at)),end:Math.max(...same.map(o=>o.at)),implied:true});}
      return out;};
    horizontal.push(...implied(vertical,horizontal,'end'));vertical.push(...implied(horizontal,vertical,'end'));
    // Watermark stems inside a grid are not column dividers. A divider must
    // terminate on horizontal rules at both ends; retain the same evidence
    // for horizontal borders to exclude decorative strokes.
    for(let pass=0;pass<3;pass++){
      vertical=vertical.filter(v=>[v.start,v.end].every(y=>horizontal.some(h=>Math.abs(h.at-y)<3&&v.at>=h.start-3&&v.at<=h.end+3)));
      horizontal=horizontal.filter(h=>[h.start,h.end].every(x=>vertical.some(v=>Math.abs(v.at-x)<3&&h.at>=v.start-3&&h.at<=v.end+3)));
    }
    const covers=(r,a,b)=>r.start<=a+3&&r.end>=b-3;
    for(const top of horizontal){
      const xs=vertical.filter(v=>v.start<=top.at+3&&v.end>top.at+18&&v.at>=top.start-3&&v.at<=top.end+3).sort((a,b)=>a.at-b.at);
      for(let i=0;i<xs.length-1;i++){
        const left=xs[i],right=xs[i+1],w=right.at-left.at;if(w<40||w>650)continue;
        const bottom=horizontal.filter(h=>h.at-top.at>=18&&h.at-top.at<=260&&covers(h,left.at,right.at)&&covers(left,top.at,h.at)&&covers(right,top.at,h.at)).sort((a,b)=>a.at-b.at)[0];if(!bottom)continue;
        const h=bottom.at-top.at;if(w*h>width*height/scale/scale*.18)continue;
        if(cells.some(c=>Math.abs(c.x-left.at)<3&&Math.abs(c.y-top.at)<3))continue;
        cells.push({x:left.at,y:top.at,w,h});
      }
    }
    const inside=(p,c)=>p.x+p.w>c.x+4&&p.x<c.x+c.w-4&&p.y+p.h>c.y+4&&p.y<c.y+c.h-4;
    let group=0;
    const adjoining=(a,b)=>(Math.abs(a.y+a.h-b.y)<3||Math.abs(b.y+b.h-a.y)<3)&&Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)>10||(Math.abs(a.x+a.w-b.x)<3||Math.abs(b.x+b.w-a.x)<3)&&Math.min(a.y+a.h,b.y+b.h)-Math.max(a.y,b.y)>10;
    for(const c of cells)if(!c.table){const queue=[c];c.table=++group;for(let i=0;i<queue.length;i++)for(const other of cells)if(!other.table&&adjoining(queue[i],other)){other.table=group;queue.push(other);}}
    const words=c=>printed?.filter(p=>inside(p,c)&&p.text?.trim()&&!/^[\s._…\-–—]+$/.test(p.text))||[];
    // A table drawn inside an embedded picture has no text layer: there, ink in the cell counts too.
    const pictured=c=>images.some(a=>c.x>=a.x-4&&c.y>=a.y-4&&c.x+c.w<=a.x+a.w+4&&c.y+c.h<=a.y+a.h+4);
    const occupied=c=>{
      if(printed&&(words(c).length||!pictured(c)))return words(c).length>0;
      let ink=0,pixels=0;for(let y=Math.ceil((c.y+5)*scale);y<(c.y+c.h-5)*scale;y++)for(let x=Math.ceil((c.x+5)*scale);x<(c.x+c.w-5)*scale;x++){const p=(y*width+x)*4;pixels++;if(data[p+3]>32&&Math.max(data[p],data[p+1],data[p+2])<125)ink++;}
      return ink>Math.max(15*scale*scale,pixels*.008);
    };
    // A closed rectangle alone may be a figure frame. Require a neighbouring
    // occupied cell in its row/column and at least two rows of a real grid.
    const neighbours=c=>cells.filter(a=>a!==c&&a.table===c.table&&(Math.abs(a.y-c.y)<3||Math.abs(a.x-c.x)<3&&Math.abs(a.w-c.w)<3));
    const textOf=c=>words(c).sort((a,b)=>a.y-b.y||a.x-b.x).map(p=>p.text).join(' ').slice(0,220);
    const fields=[];
    for(const c of cells){
      if(occupied(c)||forms.some(f=>inside({x:f.x,y:f.y,w:f.w||100,h:f.h||16},c)))continue;
      const near=neighbours(c);if(near.length<2||!near.some(a=>occupied(a))||!near.some(a=>Math.abs(a.y-c.y)>8))continue;
      if(lines.some(l=>l.y>c.y+4&&l.y<c.y+c.h-3&&l.x>=c.x-3&&l.x+l.w<=c.x+c.w+3))continue;
      const row=near.filter(a=>Math.abs(a.y-c.y)<3&&a.x<c.x&&occupied(a)).sort((a,b)=>b.x-a.x)[0];
      // A header may span columns, or contain a short watermark stroke. Match
      // its horizontal coverage instead of requiring identical cell edges.
      const column=cells.filter(a=>a.table===c.table&&a.y<c.y&&occupied(a)&&Math.min(a.x+a.w,c.x+c.w)-Math.max(a.x,c.x)>.65*Math.min(a.w,c.w)).sort((a,b)=>a.y-b.y||Math.abs(a.x-c.x)-Math.abs(b.x-c.x))[0];
      if(!row||!column)continue;
      fields.push({...c,kind:'table',row:textOf(row),column:textOf(column),field:{x:c.x+4,y:c.y+4},questionKey:`table:${Math.round(c.x)}:${Math.round(c.y)}:${Math.round(c.w)}:${Math.round(c.h)}`,sourceNumber:'',parentKey:'',lines:[]});
    }
    if(diagnostics)Object.assign(diagnostics,{horizontal,vertical,cells:cells.map(c=>({...c,occupied:occupied(c),text:textOf(c)}))});
    return fields.sort((a,b)=>a.y-b.y||a.x-b.x);
  }
  const api={detect,textParts};root.HandwritingTableAnswers=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
