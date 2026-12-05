(function(root){
  'use strict';
  // Work in PDF viewport pixels (794 px wide), including image-only worksheets.
  function detect(image,{scale=1,minimum:minimumWidth=56,metadata=false,ruleThreshold=210}={}){
    const {width:w,height:h,data}=image;
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||data.length<w*h*4)return [];
    if(!Number.isFinite(scale)||scale<=0)return [];
    if(!Number.isFinite(minimumWidth)||minimumWidth<20)return [];
    const minimum=minimumWidth*scale;
    const ink=new Uint8Array(w*h),rules=new Uint8Array(w*h);
    for(let i=0;i<ink.length;i++){
      const p=i*4,r=data[p],g=data[p+1],b=data[p+2],l=.2126*r+.7152*g+.0722*b;
      // Pale yellow/orange rules can be brighter than gray page decoration.
      // Keep neutral pixels on the existing dark thresholds while including
      // chromatic strokes, without admitting near-white paper as a rule.
      const low=Math.min(r,g,b),colored=Math.max(r,g,b)-low>=40&&low<225&&l<248;
      ink[i]=data[p+3]>32&&(l<185||colored)?1:0;rules[i]=data[p+3]>32&&(l<ruleThreshold||colored)?1:0;
    }
    const rows=[];
    function candidate(runs,y){
      const x=runs[0][0],end=runs.at(-1)[1],width=end-x;
      if(width<minimum)return;
      const lengths=runs.map(r=>r[1]-r[0]),coverage=lengths.reduce((a,b)=>a+b,0)/width;
      const gaps=runs.slice(1).map((r,i)=>r[0]-runs[i][1]),mean=gaps.reduce((a,b)=>a+b,0)/(gaps.length||1);
      const regular=gaps.length&&Math.sqrt(gaps.reduce((a,b)=>a+(b-mean)**2,0)/gaps.length)/mean<.9;
      const averageStroke=lengths.reduce((a,b)=>a+b,0)/lengths.length,strokeCV=Math.sqrt(lengths.reduce((a,b)=>a+(b-averageStroke)**2,0)/lengths.length)/averageStroke;
      const gapCV=Math.sqrt(gaps.reduce((a,b)=>a+(b-mean)**2,0)/(gaps.length||1))/mean;
      const dots=runs.length>=10&&lengths.every(n=>n<=7*scale)&&mean>=.5*scale&&regular&&strokeCV<.65&&gapCV<.6;
      const underscores=runs.length>=4&&coverage>.65&&strokeCV<.35&&gapCV<.8&&lengths.every(n=>n>=6*scale)&&gaps.every(n=>n<=4*scale);
      const stroke=lengths.reduce((a,b)=>a+b,0)/lengths.length;
      const uniform=Math.sqrt(lengths.reduce((a,b)=>a+(b-stroke)**2,0)/lengths.length)/stroke<.3;
      const dashes=runs.length>=4&&coverage>.58&&coverage<.95&&stroke>=5*scale&&lengths.every(n=>n<=24*scale)&&uniform&&regular&&mean<=12*scale;
      if(dots||underscores||dashes)rows.push({x,y,w:width,dots:true,kind:dots?'dotted':underscores?'underscored':'dashed'});
      // A nearby dark panel can be separated from a solid answer line by a
      // tiny gap. Do not join those long runs as if they were dotted strokes.
      for(const run of runs)if(run[1]-run[0]>=minimum)rows.push({x:run[0],y,w:run[1]-run[0],dots:false,kind:'solid'});
    }
    for(let y=0;y<h;y++){
      let group=[],short=[];
      for(let x=0;x<w;){if(!rules[y*w+x]){x++;continue;}const start=x;while(x<w&&rules[y*w+x])x++;
        if(group.length&&start-group.at(-1)[1]>12*scale){candidate(group,y);group=[];}
        if(short.length&&(start-short.at(-1)[1]>12*scale||x-start>7*scale)){candidate(short,y);short=[];}
        group.push([start,x]);if(x-start<=7*scale)short.push([start,x]);
      }
      if(group.length)candidate(group,y);
      if(short.length)candidate(short,y);
    }
    const bands=[];
    for(const row of rows){let band=bands.find(b=>row.y-b.bottom<=2*scale&&row.y>=b.bottom&&Math.abs(b.x-row.x)<=5*scale&&Math.abs(b.w-row.w)<=10*scale&&row.dots===b.dots);
      if(band){band.bottom=row.y;band.x=Math.min(band.x,row.x);band.w=Math.max(band.w,row.w);}else bands.push({...row,bottom:row.y});
    }
    // Close-spaced empty rules are not handwritten ink. Remove only the thin
    // horizontal bands from the occupancy mask; retain stems and table edges.
    const writing=ink.slice();
    for(const band of bands)if(band.bottom-band.y<=5*scale)for(let y=band.y;y<=band.bottom;y++)for(let x=band.x;x<band.x+band.w;x++)writing[y*w+x]=0;
    const count=(x0,x1,y0,y1)=>{let n=0;for(let y=Math.max(0,Math.floor(y0));y<Math.min(h,Math.ceil(y1));y++)for(let x=Math.max(0,Math.floor(x0));x<Math.min(w,Math.ceil(x1));x++)n+=writing[y*w+x];return n;};
    // A verified short first rule can have a printed caption alongside it.
    // Stop the next rule's writing window below that earlier baseline, but
    // never use dark panel fragments or decorative strokes as empty rules.
    const clearOriginal=new Set(bands.filter(a=>!a.dots&&a.bottom-a.y<=5*scale&&count(a.x,a.x+a.w,a.y-14*scale,a.y-scale)+count(a.x,a.x+a.w,a.bottom+scale,a.bottom+8*scale)<=Math.max(12*scale*scale,a.w*scale*.04)));
    const upperLimits=new Map(bands.map(b=>{const previous=!b.dots&&bands.filter(a=>clearOriginal.has(a)&&a.bottom<b.y-3*scale&&b.y-a.bottom<=14*scale&&Math.abs(a.x+a.w-b.x-b.w)<=16*scale&&Math.min(a.w,b.w)/Math.max(a.w,b.w)>=.65&&Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x)>=b.w*.6).sort((a,c)=>c.bottom-a.bottom)[0];return [b,Math.max(b.y-14*scale,previous?previous.bottom+3*scale:0)];}));
    const occupied=(b,x0,x1)=>count(x0,x1,upperLimits.get(b),b.y-scale)+count(x0,x1,b.bottom+scale,b.bottom+8*scale);
    const clear=(b,x0,x1)=>{
      if(occupied(b,x0,x1)>Math.max(12*scale*scale,(x1-x0)*scale*.04))return false;
      // A narrow written stem can occupy a long line without much total ink.
      for(let x=Math.floor(x0);x<x1;x++)if(occupied(b,x,x+1)>6*scale)return false;
      return true;
    };
    const candidates=[];
    for(const b of bands){
      if(b.bottom-b.y>5*scale)continue;
      let border=false;
      if(!b.dots)for(const edge of [b.x,b.x+b.w-1])for(let x=Math.max(0,Math.floor(edge-2*scale));x<=Math.min(w-1,Math.ceil(edge+2*scale));x++){
        let vertical=0;for(let y=Math.max(0,Math.floor(b.y-14*scale));y<Math.min(h,Math.ceil(b.bottom+15*scale));y++)vertical+=ink[y*w+x];
        if(vertical>10*scale)border=true;
      }
      if(border)continue;
      const add=(x,end)=>{
        if(end-x<minimum||!clear(b,x,end))return;
        let light=0,dark=0;
        for(let y=b.y;y<=b.bottom;y++)for(let col=Math.floor(x);col<end;col++)if(rules[y*w+col]){const p=(y*w+col)*4,l=.2126*data[p]+.7152*data[p+1]+.0722*data[p+2];if(l>=ruleThreshold)light++;else dark++;}
        candidates.push({x,y:(b.y+b.bottom)/2,w:end-x,segmented:b.dots,kind:b.kind,...(light>dark?{pale:true}:{})});
      };
      if(clear(b,b.x,b.x+b.w)){add(b.x,b.x+b.w);continue;}
      if(!b.dots)continue;
      // Inline labels can touch the dotted run. Trim them at the edges while
      // retaining separate blanks between labels. Filled standalone lines stay skipped.
      const mask=new Uint8Array(b.w),pad=Math.ceil(2*scale);
      for(let i=0;i<mask.length;i++)if(occupied(b,b.x+i,b.x+i+1)>2*scale)for(let j=Math.max(0,i-pad);j<=Math.min(mask.length-1,i+pad);j++)mask[j]=1;
      const edge=Math.min(mask.length,Math.ceil(16*scale));
      if(!mask.slice(0,edge).some(Boolean)&&!mask.slice(-edge).some(Boolean))continue;
      let start=0;
      for(let i=0;i<=mask.length;i++)if(i===mask.length||mask[i]){add(b.x+start,b.x+i);start=i+1;}
    }
    const result=[];
    for(const line of candidates.sort((a,b)=>a.y-b.y||a.x-b.x)){
      const previous=result.find(b=>Math.abs(b.y-line.y)<=3*scale&&line.x<=b.x+b.w+12*scale&&line.x+line.w>=b.x-12*scale);
      if(previous){const end=Math.max(previous.x+previous.w,line.x+line.w);previous.x=Math.min(previous.x,line.x);previous.w=end-previous.x;previous.segmented=previous.segmented&&line.segmented;}
      else result.push({...line});
    }
    return result.map(b=>({x:b.x/scale,y:b.y/scale,w:b.w/scale,...(metadata?{segmented:b.segmented,kind:b.kind,...(b.pale?{pale:true}:{})}:{})}));
  }
  function group(lines,image,{scale=1,boundary=null,ragged=false}={}){
    const blocks=[];
    const inkBetween=(a,b,left,right)=>{
      let ink=0;
      const x0=Math.max(0,Math.floor(left*scale)),x1=Math.min(image.width,Math.ceil(right*scale));
      const y0=Math.max(0,Math.ceil((a.y+3)*scale)),y1=Math.min(image.height,Math.floor((b.y-3)*scale));
      for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){
        const p=(y*image.width+x)*4,d=image.data;
        if(d[p+3]>32&&.2126*d[p]+.7152*d[p+1]+.0722*d[p+2]<185)ink++;
      }
      return ink>Math.max(20*scale*scale,(x1-x0)*scale*.06);
    };
    for(const line of [...lines].sort((a,b)=>a.y-b.y||a.x-b.x)){
      const matching=blocks.filter(block=>{
        const previous=block.lines.at(-1),gap=line.y-previous.y,left=Math.max(previous.x,line.x),right=Math.min(previous.x+previous.w,line.x+line.w);
        if(boundary&&boundary(previous,line))return false;
        const sameEnd=ragged&&previous.owner&&previous.owner===line.owner&&Math.abs(previous.x+previous.w-line.x-line.w)<=16;
        if(gap<10||gap>70||!sameEnd&&Math.min(previous.w,line.w)/Math.max(previous.w,line.w)<.72)return false;
        if(!sameEnd&&Math.abs(previous.x-line.x)>Math.max(10,Math.min(previous.w,line.w)*.12)||right-left<Math.min(previous.w,line.w)*.8)return false;
        if(block.lines.length>1){const step=(previous.y-block.y)/(block.lines.length-1);if(Math.abs(gap-step)>Math.max(5,step*.35))return false;}
        return !inkBetween(previous,line,left,right);
      }).sort((a,b)=>b.lines.at(-1).y-a.lines.at(-1).y);
      if(matching.length){
        const block=matching[0],left=Math.max(block.x,line.x),right=Math.min(block.x+block.w,line.x+line.w);
        block.x=left;block.w=right-left;block.lines.push({...line});block.span=line.y-block.y;
      }else blocks.push({...line,span:0,lines:[{...line}]});
    }
    return blocks;
  }
  const api={detect,group};root.HandwritingAnswerLines=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
