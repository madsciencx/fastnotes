(function(root){
  'use strict';
  // Work in PDF viewport pixels (794 px wide), including image-only worksheets.
  function detect(image,{scale=1,minimum:minimumWidth=56,metadata=false,ruleThreshold=210,pageEdge=false}={}){
    const {width:w,height:h,data}=image;
    if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||data.length<w*h*4)return [];
    if(!Number.isFinite(scale)||scale<=0)return [];
    if(!Number.isFinite(minimumWidth)||minimumWidth<20)return [];
    const minimum=minimumWidth*scale;
    const ink=new Uint8Array(w*h),rules=new Uint8Array(w*h),tint=new Uint8Array(w*h),lum=new Float64Array(w*h);
    for(let i=0;i<ink.length;i++){
      const p=i*4,r=data[p],g=data[p+1],b=data[p+2],low=Math.min(r,g,b);lum[i]=.2126*r+.7152*g+.0722*b;
      tint[i]=data[p+3]>32&&Math.max(r,g,b)-low>=40&&low<225&&lum[i]<248?1:0;
    }
    // Pale yellow/orange rules can be brighter than gray page decoration.
    // Keep neutral pixels on the existing dark thresholds while including
    // chromatic strokes, without admitting near-white paper as a rule. A
    // coloured pixel counts only as part of a stroke: inside a coloured panel
    // fill (coloured or dark on all four sides) it is background, not a rule or ink.
    const d=Math.max(2,Math.round(4*scale)),filled=j=>tint[j]||lum[j]<185;
    for(let i=0;i<ink.length;i++){
      const y=(i/w)|0,x=i-y*w,l=lum[i],alpha=data[i*4+3]>32;
      const colored=tint[i]&&!(y>=d&&filled(i-d*w)&&y+d<h&&filled(i+d*w)&&x>=d&&filled(i-d)&&x+d<w&&filled(i+d));
      ink[i]=alpha&&(l<185||colored)?1:0;rules[i]=alpha&&(l<ruleThreshold||colored)?1:0;
    }
    const rows=[];
    function candidate(runs,y,split){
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
      else if(runs.length>=20&&split!==false){
        // Side-by-side cards put several dot leaders on one row, a little
        // apart. Their wider gaps make the whole row look irregular, so test
        // each piece between unusually wide gaps on its own.
        const sorted=[...gaps].sort((a,b)=>a-b),median=sorted[sorted.length>>1],cut=Math.max(4*scale,median*3),pieces=[[runs[0]]];
        gaps.forEach((gap,i)=>{if(gap>cut)pieces.push([]);pieces.at(-1).push(runs[i+1]);});
        if(pieces.length>1)for(const piece of pieces)if(piece.length>=10)candidate(piece,y,false);
      }
      // A nearby dark panel can be separated from a solid answer line by a
      // tiny gap. Do not join those long runs as if they were dotted strokes.
      if(split!==false)for(const run of runs)if(run[1]-run[0]>=minimum)rows.push({x:run[0],y,w:run[1]-run[0],dots:false,kind:'solid'});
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
    // Scanned dot leaders are several pixels tall. Their middle rows blur into
    // long solid runs and their edge rows split into pieces, so one printed
    // line arrives as several thin bands. Join stacked dotted pieces (and the
    // solid blur rows they contain) into one band before checking for ink.
    for(let joined=true;joined;){
      joined=false;
      for(const a of bands)for(const b of bands){
        if(a===b||a.merged||b.merged)continue;
        if(b.y<a.y-2*scale||b.y>a.bottom+2*scale)continue;
        const top=Math.min(a.y,b.y),bottom=Math.max(a.bottom,b.bottom);if(bottom-top>5*scale)continue;
        const overlap=Math.min(a.x+a.w,b.x+b.w)-Math.max(a.x,b.x),[narrow,wide]=a.w<b.w?[a,b]:[b,a];
        const inside=narrow.x>=wide.x-6*scale&&narrow.x+narrow.w<=wide.x+wide.w+6*scale;
        const solid=!a.dots?a:!b.dots?b:null,dotted=solid===a?b:a;
        // Dotted pieces join when they overlap or nearly touch. A solid piece
        // joins a dotted row only from inside it; two solid rows join when one
        // lies inside the other or they mostly overlap (a soft, blurred rule).
        if(a.dots&&b.dots?overlap<-12*scale:solid&&dotted.dots?solid.x<dotted.x-6*scale||solid.x+solid.w>dotted.x+dotted.w+6*scale:!inside&&overlap<narrow.w*.8)continue;
        const end=Math.max(a.x+a.w,b.x+b.w),dots=a.dots||b.dots;a.x=Math.min(a.x,b.x);a.w=end-a.x;a.y=top;a.bottom=bottom;a.dots=dots;a.kind=dots?'dotted':'solid';b.merged=true;joined=true;
      }
      if(joined)for(let i=bands.length-1;i>=0;i--)if(bands[i].merged)bands.splice(i,1);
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
    // Printed text sits close to tight answer lines: a vowel tail from the
    // question above or a tone mark from the next question below dips into the
    // window. Ignore ink whose connected shape lies mostly outside the window.
    const label=new Int32Array(w*h),tops=[0],bottoms=[0],lefts=[0],rights=[0];
    for(let start=0,stack=[];start<label.length;start++){
      if(!writing[start]||label[start])continue;
      const id=tops.length;let top=h,bottom=0,left=w,right=0;label[start]=id;stack.push(start);
      while(stack.length){const i=stack.pop(),y=(i/w)|0,x=i-y*w;if(y<top)top=y;if(y>bottom)bottom=y;if(x<left)left=x;if(x>right)right=x;
        for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){const yy=y+dy,xx=x+dx;if(yy<0||yy>=h||xx<0||xx>=w)continue;const j=yy*w+xx;if(writing[j]&&!label[j]){label[j]=id;stack.push(j);}}}
      tops.push(top);bottoms.push(bottom);lefts.push(left);rights.push(right);
    }
    // A detached Thai vowel or tone mark (ุ ู ่ ้) hangs just below or sits
    // just above its printed word. It belongs to that word, not to an answer.
    const attached=(id,y0,y1)=>{if(bottoms[id]-tops[id]>6*scale)return false;
      const near=(from,to)=>{for(let y=Math.max(0,Math.floor(from));y<Math.min(h,Math.ceil(to));y++)for(let x=Math.max(0,lefts[id]-Math.ceil(3*scale));x<=Math.min(w-1,rights[id]+Math.ceil(3*scale));x++){const other=label[y*w+x];if(other&&other!==id&&(tops[other]<y0||bottoms[other]>=y1))return true;}return false;};
      return tops[id]<=y0+3*scale&&near(tops[id]-4*scale,tops[id])||bottoms[id]>=y1-3*scale&&near(bottoms[id]+1,bottoms[id]+4*scale);};
    const countOwn=(x0,x1,y0,y1)=>{let n=0;const a=Math.max(0,Math.floor(y0)),z=Math.min(h,Math.ceil(y1));
      for(let y=a;y<z;y++)for(let x=Math.max(0,Math.floor(x0));x<Math.min(w,Math.ceil(x1));x++){const id=label[y*w+x];if(!id)continue;
        const inside=Math.min(bottoms[id],z-1)-Math.max(tops[id],a)+1,outside=Math.max(0,a-tops[id])+Math.max(0,bottoms[id]-z+1);
        if(outside<=inside&&!attached(id,a,z))n++;}
      return n;};
    const occupied=(b,x0,x1)=>countOwn(x0,x1,upperLimits.get(b),b.y-scale)+countOwn(x0,x1,b.bottom+scale,b.bottom+8*scale);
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
      // Rounded panels: the side rises a little way in from where the
      // straight bottom (or top) edge ends. A side is much taller than a
      // printed letter beside a short underline.
      // A rule just inside the panel, with the panel's own straight edge as a
      // separate band right beside it, is a writing line, not that edge.
      const insidePanel=!b.dots&&bands.some(c=>c!==b&&!c.dots&&c.bottom-c.y<=5*scale&&(c.y>b.bottom+2*scale&&c.y-b.bottom<=24*scale||c.bottom<b.y-2*scale&&b.y-c.bottom<=24*scale)&&c.x<=b.x+4*scale&&c.x+c.w>=b.x+b.w-4*scale&&c.w>b.w+8*scale);
      if(!b.dots&&!border&&!insidePanel)for(const edge of [b.x,b.x+b.w-1]){
        for(let x=Math.max(0,Math.floor(edge-16*scale));x<=Math.min(w-1,Math.ceil(edge+16*scale))&&!border;x++){
          // Only a side that ends (bottom corner) or begins (top corner) at
          // this rule; a side running past a rule inside the panel is fine.
          const y0=Math.max(0,Math.floor(b.y-48*scale)),y1=Math.min(h,Math.ceil(b.bottom+48*scale));
          for(let y=y0,start=-1;y<=y1;y++){
            if(y<y1&&ink[y*w+x]){if(start<0)start=y;continue;}
            if(start>=0&&y-start>=28*scale){const end=y-1,corner=end>=b.y-14*scale&&end<=b.bottom+3*scale||start>=b.y-3*scale&&start<=b.bottom+14*scale;
              // The corner's curve joins the side to the rule; a picture or
              // panel beside the rule's end leaves a white gap instead.
              let joined=true;for(let c=Math.min(x,Math.round(edge));c<=Math.max(x,Math.round(edge))&&joined;c++){let any=false;for(let r=Math.max(0,Math.floor(b.y-16*scale));r<Math.min(h,Math.ceil(b.bottom+16*scale))&&!any;r++)any=!!ink[r*w+c];joined=any;}
              if(corner&&joined){border=true;break;}}
            start=-1;
          }
        }
        if(border)break;
      }
      // The flat bottom (or top) of a circle or ellipse: past both ends the outline
      // keeps rising (or falling) just above (below) the row, where a printed rule stops.
      if(!border&&!b.dots&&b.w<160*scale){
        const rises=(edge,step,up)=>{let hits=0;const n=Math.ceil(10*scale);
          for(let k=1;k<=n;k++){const x=edge+step*k;if(x<0||x>=w)break;let any=false;
            for(let r=1;r<=k+Math.ceil(scale)&&!any;r++){const y=up?b.y-r:b.bottom+r;if(y>=0&&y<h)any=!!ink[y*w+x];}
            if(any)hits++;}
          return hits>=n*.7;};
        if(rises(b.x,-1,true)&&rises(b.x+b.w-1,1,true)||rises(b.x,-1,false)&&rises(b.x+b.w-1,1,false))border=true;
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
      // A rule hugging the page edge has no room for writing above it: it is
      // a page frame or crop border, not an answer line.
      if(pageEdge&&(line.y<20*scale||line.y>h-8*scale))continue;
      const previous=result.find(b=>Math.abs(b.y-line.y)<=3*scale&&line.x<=b.x+b.w+12*scale&&line.x+line.w>=b.x-12*scale);
      if(previous){const end=Math.max(previous.x+previous.w,line.x+line.w);previous.x=Math.min(previous.x,line.x);previous.w=end-previous.x;previous.segmented=previous.segmented&&line.segmented;}
      else result.push({...line});
    }
    return result.map(b=>({x:b.x/scale,y:b.y/scale,w:b.w/scale,...(metadata?{segmented:b.segmented,kind:b.kind,...(b.pale?{pale:true}:{})}:{})}));
  }
  // An item label printed just left of an answer rule: a number badge, "2.",
  // a bullet or a short caption such as "สาเหตุ:". It sits on the rule's own
  // text band and is clear of ink above and below, unlike a panel border,
  // a question line above, or a neighbouring blank on the same row.
  function itemMarker(line,image,{scale=1}={}){
    const {width:w,height:h,data}=image;if(!w||!h)return null;
    const dark=(x,y)=>{if(x<0||y<0||x>=w||y>=h)return 0;const p=(y*w+x)*4,r=data[p],g=data[p+1],b=data[p+2],l=.2126*r+.7152*g+.0722*b,low=Math.min(r,g,b);
      return data[p+3]>32&&(l<185||Math.max(r,g,b)-low>=40&&low<225&&l<248)?1:0;};
    const px=v=>Math.round(v*scale),x0=px(line.x-64),x1=px(line.x-1),y0=px(line.y-16),y1=px(line.y+3);
    const columns=[];for(let x=Math.max(0,x0);x<=x1;x++){let n=0;for(let y=y0;y<=y1;y++)n+=dark(x,y);columns.push({x,n});}
    // Take the ink cluster closest to the rule, allowing the gap inside "1."
    let right=-1,left=-1;
    for(let i=columns.length-1;i>=0;i--){
      if(columns[i].n>=Math.max(2,scale*1.2)){if(right<0)right=i;left=i;}
      else if(right>=0&&(left-i)>3*scale)break;
    }
    if(right<0)return null;
    const cx0=columns[left].x,cx1=columns[right].x,width=(cx1-cx0+1)/scale;
    if(width<3||width>52||px(line.x)-cx1>30*scale)return null;
    // Grow the label to its own height: a badge may be centred on the rule.
    const rowInk=y=>{let n=0;for(let x=cx0;x<=cx1;x++)n+=dark(x,y);return n;};
    // Start from the inked row nearest the usual label centre, just above the
    // rule, so the previous label's bottom edge inside the band is not taken
    // for this one.
    const ruleY=px(line.y-6);let seed=-1;
    for(let d=0;d<=Math.max(ruleY-y0,y1-ruleY)&&seed<0;d++){if(ruleY-d>=y0&&rowInk(ruleY-d))seed=ruleY-d;else if(ruleY+d<=y1&&rowInk(ruleY+d))seed=ruleY+d;}
    if(seed<0)return null;
    const gap=Math.max(1,Math.round(scale)),grow=(from,step,limit)=>{let edge=from;for(let y=from+step,blank=0;step<0?y>=limit:y<=limit;y+=step){if(rowInk(y)){edge=y;blank=0;}else if(++blank>gap)break;}return edge;};
    const top=grow(seed,-1,y0-px(16)),bottom=grow(seed,1,y1+px(18));
    const height=(bottom-top+1)/scale;
    if(height<6||height>32||top<=y0-px(16)||bottom>=y1+px(18))return null;
    // A border, a picture or a column of text continues past the label;
    // stacked item labels leave a clear gap between them.
    let around=0,inside=0;for(let y=top;y<=bottom;y++)inside+=rowInk(y);
    for(let y=top-px(5);y<top;y++)around+=rowInk(y);
    for(let y=bottom+1;y<=bottom+px(5);y++)around+=rowInk(y);
    if(around>inside*.1)return null;
    // A curved outline (a circle's side) also runs on past the label's left edge,
    // or slants off to the left just above or below it.
    let beside=0;for(let y=top-px(5);y<=bottom+px(5);y++)for(let x=cx0-px(10);x<cx0;x++)beside+=dark(x,y);
    if(beside>inside*.1)return null;
    return {x:cx0/scale,w:width,y:top/scale,h:height};
  }
  function group(lines,image,{scale=1,boundary=null,ragged=false,items=false}={}){
    const blocks=[];
    // Lines with their own item label start a new answer, even when the
    // rules are evenly spaced like one paragraph.
    if(items)lines=lines.map(l=>({...l,item:l.item===undefined?itemMarker(l,image,{scale}):l.item}));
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
        if(items&&line.item)return false;
        // Rules inside a circle (a Venn diagram) keep one end and shorten step by step
        // at the other; once two rules set the spacing, follow that taper.
        const taper=ragged&&block.lines.length>=2&&(Math.abs(previous.x+previous.w-line.x-line.w)<=8&&Math.abs(previous.x-line.x)<=40||Math.abs(previous.x-line.x)<=8&&Math.abs(previous.x+previous.w-line.x-line.w)<=40
          ||Math.abs(line.x-previous.x-(previous.x+previous.w-line.x-line.w))<=10&&Math.abs(line.x-previous.x)<=24);
        const sameEnd=taper||ragged&&previous.owner&&previous.owner===line.owner&&Math.abs(previous.x+previous.w-line.x-line.w)<=16;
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
  const api={detect,group,itemMarker};root.HandwritingAnswerLines=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
