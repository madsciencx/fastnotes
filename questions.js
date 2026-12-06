(function(root){
  'use strict';
  const digits=s=>String(s).replace(/[๐-๙]/g,c=>String(c.charCodeAt(0)-0xe50));
  const validNumber=s=>/^[1-9]\d{0,2}(?:\.[1-9]\d{0,2}){0,2}$/.test(s);
  const normalizeNumber=s=>digits(s).trim().split('.').map(n=>String(Number(n))).join('.');
  const compareNumbers=(a,b)=>{const x=String(a).split('.').map(Number),y=String(b).split('.').map(Number);for(let i=0;i<Math.max(x.length,y.length);i++){const d=(x[i]??-1)-(y[i]??-1);if(d)return d;}return 0;};
  function marker(text,{hierarchy=false}={}){
    const value=digits(text).trim();
    if(hierarchy){const sub=value.match(/^(?:ข้อ\s*)?(\d{1,3}(?:\.\d{1,3}){1,2})(?=[.)、:]|\s|$)/u);if(sub){const number=normalizeNumber(sub[1]);return validNumber(number)?number:null;}}
    const m=value.match(/^(?:ข้อ\s*)?(\d{1,3})(?:[.)、:]|\s|$)/u);
    return m&&Number(m[1])>0?String(Number(m[1])):null;
  }
  function fromText(items,transform,{hierarchy=false}={}){
    const out=[];
    for(const item of items){if(!item.str||!item.transform||!(/^(?:ข้อ\s*)?[0-9๐-๙]{1,3}\s*[.)、:](?![0-9๐-๙])/u.test(item.str.trim())||hierarchy&&/^(?:ข้อ\s*)?[0-9๐-๙]{1,3}(?:\.[0-9๐-๙]{1,3}){1,2}(?=[.)、:]|\s|$)/u.test(item.str.trim())))continue;const number=marker(item.str,{hierarchy});if(!number)continue;
      const m=item.transform,x=transform[0]*m[4]+transform[2]*m[5]+transform[4],baseline=transform[1]*m[4]+transform[3]*m[5]+transform[5];
      const h=Math.max(6,Math.hypot(transform[2]*m[2]+transform[0]*m[0],transform[3]*m[2]+transform[1]*m[0]));
      out.push({number,x,y:baseline-h,h});
    }return out;
  }
  function fromOCR(blocks,scale){
    const out=[];
    for(const block of blocks||[])for(const paragraph of block.paragraphs||[])for(const line of paragraph.lines||[])for(const [index,word]of (line.words||[]).entries()){
      const number=marker(word.text,{hierarchy:true}),b=word.bbox;
      if(number&&b&&(index===0||/[.)、:]/.test(word.text))&&((word.confidence??100)>=35||/^[0-9๐-๙]{1,3}[.)]/.test(word.text)))out.push({number,x:b.x0/scale,y:b.y0/scale,h:(b.y1-b.y0)/scale});
    }return out;
  }
  function context(items,transform,lines=[],image=null,scale=1){
    const k=Math.hypot(transform[0],transform[1]),parts=[];
    for(const item of items){if(!item.str?.trim()||!item.transform)continue;const m=item.transform;
      const ax=transform[0]*m[0]+transform[2]*m[1],ay=transform[1]*m[0]+transform[3]*m[1];
      // Diagonal watermarks do not occupy the horizontal writing area. Their
      // text bounding boxes otherwise cut genuine rules into short pieces.
      if(Math.abs(ay)>Math.abs(ax)*.27)continue;
      const x=transform[0]*m[4]+transform[2]*m[5]+transform[4],baseline=transform[1]*m[4]+transform[3]*m[5]+transform[5],h=Math.max(4,Math.hypot(transform[2]*m[2]+transform[0]*m[0],transform[3]*m[2]+transform[1]*m[0]));
      parts.push({item,text:item.str.trim(),x,baseline,y:baseline-h,h,w:item.width*k});
    }
    const rows=[];
    for(const p of parts.sort((a,b)=>a.baseline-b.baseline||a.x-b.x)){let row=rows.find(r=>Math.abs(r.baseline-p.baseline)<6);if(!row){row={baseline:p.baseline,parts:[]};rows.push(row);}row.parts.push(p);}
    const headers=[],forms=[];
    for(const row of rows){row.parts.sort((a,b)=>a.x-b.x);row.text=row.parts.map(p=>p.text).join(' ');row.x=row.parts[0].x;row.h=Math.max(...row.parts.map(p=>p.h));row.y=row.baseline-row.h;
      if(/^(?:Part|Task|Section|ตอนที่|ส่วนที่)\s*[0-9IVXABก-ฮ]/i.test(row.text))headers.push(row);
      if(/(?:Name.*Class|Class\s+No\.?|ชื่อ.*(?:นามสกุล|ชั้น|เลขที่)|นามสกุล.*เลขที่)/i.test(row.text)||/^(?:Name|Class|No\.?|ชื่อ|เลขที่|ชั้น)\s*[:._…]/i.test(row.text)||/^(?:Name|Class|No\.?|ชื่อ|เลขที่)\s*[:._\s]*$/i.test(row.text))forms.push(row);
    }
    // Spelled-out question headings ("หัวข้อที่ 3", "ข้อที่ 2", "Question 4") often head
    // an empty writing space with no printed rule at all.
    // Some Thai fonts export tone marks as stray Latin letters or digits
    // ("หัวข6อที่"), so compare without marks or characters wedged between Thai letters.
    const headingPattern=/^(?:หวขอ\s*(?:ท)?|ขอ\s*ท|คำถาม\s*(?:ขอ)?\s*(?:ท)?|โจทย\s*(?:ขอ)?\s*(?:ท)?|Question|Q\.)\s*([0-9๐-๙]{1,3})(?![0-9๐-๙])/iu;
    const headingKey=s=>s.replace(/(?<=[ก-ฮ])[^\s฀-๿](?=[ก-๎])/gu,'').replace(/[ัิ-ฺ็-๎]/gu,'');
    const headings=rows.filter(r=>!forms.includes(r)).map(r=>{const m=headingKey(r.text).match(headingPattern);return m&&Number(digits(m[1]))>0?{number:String(Number(digits(m[1]))),x:r.x,y:r.y,h:r.h,baseline:r.baseline}:null;}).filter(Boolean);
    // Multiple choice: option labels "ก." "ข." "ค." "ง." (or a) b) c) d)) in order under a
    // numbered question. The answer is an X placed on the chosen label.
    const choiceLabel=/^[(（]?\s*([กขคงจ]|[a-eA-E])\s*[.)）](?![0-9])/u,choiceParts=new Set(),choices=[];
    {const opts=[];
      for(const row of rows)for(const [i,p]of row.parts.entries()){const m=p.text.match(choiceLabel);if(!m)continue;const prev=row.parts[i-1];if(prev&&p.x-prev.x-prev.w<Math.max(12,row.h*.8))continue;
        const rest=p.text.slice(m[0].length).trim(),index='กขคงจ'.includes(m[1])?'กขคงจ'.indexOf(m[1]):'abcde'.indexOf(m[1].toLowerCase());
        opts.push({part:p,label:m[1],index,x:p.x,y:p.y,h:p.h,baseline:p.baseline,w:rest?Math.min(p.w,p.h*1.1):p.w,text:(rest||row.parts[i+1]?.text||'').slice(0,80)});}
      opts.sort((a,b)=>a.baseline-b.baseline||a.x-b.x);let group=null;const groups=[];
      for(const o of opts){
        if(o.index===0){group={options:[o]};groups.push(group);continue;}
        const last=group?.options.at(-1);
        if(last&&o.index===group.options.length&&o.baseline-last.baseline<60&&(/[a-e]/i.test(o.label)===/[a-e]/i.test(last.label)))group.options.push(o);else group=null;
      }
      for(const g of groups){if(g.options.length<3)continue;const first=g.options[0];
        const head=rows.filter(r=>r.baseline<first.baseline-2&&first.baseline-r.baseline<160&&r.x<=first.x+4&&/^[0-9๐-๙]{1,3}\s*[.)]/.test(r.text)).sort((a,b)=>b.baseline-a.baseline)[0];
        if(!head||rows.some(r=>r.baseline>head.baseline&&r.baseline<first.baseline&&choices.some(c=>c.options.some(o=>Math.abs(o.baseline-r.baseline)<1))))continue;
        const number=String(Number(digits(head.text.match(/^([0-9๐-๙]{1,3})/)[1])));if(number==='0')continue;
        for(const o of g.options)choiceParts.add(o.part);
        const options=g.options.map(({part,index,baseline,...o})=>o),x=Math.min(...options.map(o=>o.x)),y=Math.min(...options.map(o=>o.y)),bottom=Math.max(...g.options.map(o=>o.baseline));
        choices.push({kind:'choice',number,sourceNumber:number,x,y,w:Math.max(...g.options.map(o=>o.part.x+o.part.w))-x,h:bottom-y,lines:[],options,question:{x:head.x,y:head.y},questionKey:`choice:${number}:${Math.round(y)}`});}
    }
    // True/false statements: the instructions ask for a mark (✓ / ✗, ถูก / ผิด) in front of
    // each numbered statement. Each statement gets one small spot: the short blank printed
    // just before or after its number, or else the space in front of the number.
    const marks=[];
    {const directive=s=>/(?:ถูก[\s\S]{0,120}ผิด|ผิด[\s\S]{0,120}ถูก|\btrue\b[\s\S]{0,60}\bfalse\b|\bT\s*(?:\/|or)\s*F\b)/i.test(s)&&/(?:เครื่องหมาย|ติ๊ก|ติก|กากบาท|[✓✔✗✕×/]|\bx\b|\bmark\b|\btick\b|\bcircle\b|\bwrite\b)/i.test(s);
      const blankish=s=>/^[(（\[]?[\s._…\-–—]*[)）\]]?$/.test(s)&&/[._…\-–—()（）\[\]]/.test(s);
      const numbered=/^((?:[(（\[]?[\s._…\-–—]{2,}[)）\]]?|[(（\[]\s*[)）\]])\s*)?([0-9๐-๙]{1,3})\s*[.)](?![0-9])/u;
      const item=row=>{for(const [j,p]of row.parts.entries()){const m=p.text.match(numbered);
          if(m){if(!row.parts.slice(0,j).every(q=>blankish(q.text)))return null;
            const len=Math.max(1,p.text.length),pre=m[1]?p.w*m[1].length/len:0,before=row.parts.slice(0,j).filter(q=>p.x-(q.x+q.w)<30).at(-1);
            let spot=m[1]&&pre>row.h*.6?{x:p.x,w:pre}:before?{x:before.x,w:before.w}:null;
            if(!spot){const rest=p.text.slice(m[0].length),after=row.parts[j+1],lead=rest.match(/^\s*((?:[(（\[]?[\s._…\-–—]{3,}[)）\]]?)|[(（\[]\s*[)）\]])/u);
              if(lead&&lead[1].trim()){const x=p.x+p.w*(m[0].length+lead[0].length-lead[1].length)/len;spot={x,w:p.w*lead[1].length/len};}
              else if(!rest.trim()&&after&&blankish(after.text)&&after.x-(p.x+p.w)<30)spot={x:after.x,w:after.w};}
            return {number:String(Number(digits(m[2]))),x:p.x+pre,spot};}
          if(!blankish(p.text))return null;}
        return null;};
      for(const [ri,row]of rows.entries()){
        if(item(row)||!directive(row.text+' '+(rows[ri+1]?.text||'')))continue;
        const found=[];let last=row,column=null;
        for(const r of rows.slice(ri+1)){
          if(r.baseline-last.baseline>Math.max(60,r.h*4))break;
          const it=item(r);
          if(!it){if(found.length&&(directive(r.text)||headers.includes(r)))break;continue;}
          if(column!==null&&Math.abs(it.x-column)>12){if(it.x<column-12)break;continue;}
          if(found.length&&Number(it.number)!==Number(found.at(-1).number)+1)break;
          if(choices.some(c=>c.number===it.number&&Math.abs(c.question.y-r.y)<4))break;
          column=it.x;found.push({...it,row:r});last=r;
        }
        if(found.length<3)continue;
        for(const f of found){const r=f.row,s=Math.max(10,r.h*1.15),spot=f.spot&&f.spot.w>=s*.6?{x:f.spot.x,w:f.spot.w}:{x:Math.max(0,f.x-s-6),w:s};
          if(marks.some(m=>m.number===f.number&&Math.abs(m.y-r.y)<4))continue;
          marks.push({kind:'mark',number:f.number,sourceNumber:f.number,x:spot.x,y:r.y,w:spot.w,h:r.h,printedSpot:spot.w!==s,soleBlank:spot.w!==s&&(r.text.match(/[._…\-–—]{3,}|[(（]\s*[)）]/gu)||[]).length<=1,lines:[],question:{x:f.x,y:r.y},statement:r.text.slice(0,160),questionKey:`mark:${f.number}:${Math.round(r.y)}`});}
      }
    }
    const blankText=s=>/^(?:[._…\-–—]\s*){2,}$/.test(s);
    const hasBlanks=s=>/[._]\s*[._]\s*[._]\s*[._]|…\s*…/.test(s);
    const printedParts=parts.filter(p=>!blankText(p.text)&&!hasBlanks(p.text));
    const hints=parts.filter(p=>hasBlanks(p.text));
    // PDF text runs often join an underline to the next label or comma. Use
    // measured underscore advances to separate those runs before inspecting
    // pixels, rather than treating the entire text item as one answer field.
    const advances=new Map();
    for(const p of hints)if(/^_{4,}$/.test(p.text)){const key=p.item.fontName||'',values=advances.get(key)||[];values.push(p.w/p.text.length);advances.set(key,values);}
    const blankRuns=[],inlineMarkers=[];
    for(const p of hints){
      if(!/^[\d๐-๙_.,\s]+$/.test(p.text)||!p.text.includes('_'))continue;
      const chars=p.text.replace(/\s/g,''),count=(chars.match(/_/g)||[]).length,other=chars.length-count;
      const values=(advances.get(p.item.fontName||'')||[]).sort((a,b)=>a-b),advance=other?values[Math.floor(values.length/2)]||p.h*.46:p.w/count;
      const letter=other?Math.max(1,(p.w-count*advance)/other):0;
      const at=i=>p.x+[...chars.slice(0,i)].reduce((x,c)=>x+(c==='_'?advance:letter),0);
      for(const run of chars.matchAll(/_{4,}/g))blankRuns.push({...p,text:run[0],x:at(run.index),w:run[0].length*advance});
      for(const match of chars.matchAll(/(?<=_)(\d{1,3}(?:\.\d{1,3}){1,2}|\d{1,3}\.(?!\d))(?=_|$)/g)){
        const number=normalizeNumber(match[1].replace(/\.$/,''));if(validNumber(number))inlineMarkers.push({number,x:at(match.index),y:p.y,h:p.h,inlineBlank:true,blankBefore:match.index+match[0].length===chars.length});
      }
    }
    // Where the dots of a mixed text run are drawn: columns with ink only at the
    // baseline (dots) and none in the letter-body band above it. Measured from the
    // page image; null when there is no image or the dots cannot be seen.
    const spanCache=new Map(),dotSpans=p=>{
      if(!image||blankText(p.text)||!/[.…]{4,}/.test(p.text))return null;
      if(spanCache.has(p))return spanCache.get(p);
      const W=image.width,H=image.height,d=image.data,dark=(x,y)=>{const i=(y*W+x)*4;return d[i+3]>32&&d[i]*.299+d[i+1]*.587+d[i+2]*.114<160;};
      const x0=Math.max(0,Math.floor(p.x*scale)),x1=Math.min(W,Math.ceil((p.x+p.w)*scale)),top=Math.max(0,Math.floor((p.baseline-p.h*.7)*scale)),mid=Math.round((p.baseline-p.h*.25)*scale),bot=Math.min(H-1,Math.ceil((p.baseline+2)*scale));
      const printedDots=Math.max(...[...p.text.matchAll(/[.…]{4,}/g)].map(r=>r[0].length)),out=[];let run=null;
      for(let x=x0;x<=x1;x++){
        let up=false,low=false;
        if(x<x1){for(let y=top;y<mid&&!up;y++)up=dark(x,y);for(let y=mid;y<=bot&&!low;y++)low=dark(x,y);}
        if(x<x1&&!up){if(!run)run={a:x,b:x,blobs:0,prev:false};run.b=x;if(low&&!run.prev)run.blobs++;run.prev=low;continue;}
        if(run&&run.blobs>=Math.max(3,Math.min(printedDots*.5,8))&&(run.b-run.a)/scale>=Math.max(10,p.h*.6))out.push({x:run.a/scale,w:(run.b-run.a+1)/scale,y:p.baseline});
        run=null;
      }
      const result=out.length?out:null;spanCache.set(p,result);return result;
    };
    const compatible=(p,l)=>{
      const runs=[...p.text.matchAll(/[._…]{4,}/g)];
      const expected=blankText(p.text)?p.w:Math.min(...runs.map(r=>r[0].length*p.h*(r[0][0]==='_'?.46:r[0][0]==='…'?.48:.16)));
      if(!(Math.abs(l.y-p.baseline)<4&&l.w>=expected*.45&&Math.min(l.x+l.w,p.x+p.w)-Math.max(l.x,p.x)>Math.min(l.w,p.w)*.65))return false;
      if(blankText(p.text))return true;
      // A text run with words and dots ("…คือหมายเลข......"): the rule must lie where the
      // dots are, not under the words (their lower edge can look like a short dotted rule).
      const measured=dotSpans(p);
      if(measured)return measured.some(s=>Math.min(l.x+l.w,s.x+s.w+4)-Math.max(l.x,s.x-4)>=Math.min(20,s.w*.5));
      const advance=c=>c==='_'?p.h*.46:c==='…'?p.h*.48:c==='.'?p.h*.16:0,chars=[...p.text];
      const dots=chars.reduce((s,c)=>s+advance(c),0),letters=chars.filter(c=>!advance(c)&&!/[ัิ-ฺ็-๎]/u.test(c)).length;
      const letter=letters?Math.max(0,p.w-dots)/letters:0,at=i=>p.x+chars.slice(0,i).reduce((x,c)=>x+(advance(c)||(/[ัิ-ฺ็-๎]/u.test(c)?0:letter)),0);
      const slack=Math.max(12,p.h);
      return [...p.text.matchAll(/[._…]{4,}/g)].some(r=>{const i=[...p.text.slice(0,r.index)].length,x0=at(i)-slack,x1=at(i+[...r[0]].length)+slack;return Math.min(l.x+l.w,x1)-Math.max(l.x,x0)>=l.w*.6;});
    };
    const matchesHint=l=>hints.some(p=>compatible(p,l));
    let candidatesLines=[...lines],shortCandidates=[];
    // Short printed blanks need evidence from the PDF text layer, as ordinary
    // small image strokes may be diagram labels or watermark fragments.
    if(image&&hints.length){
      shortCandidates=root.HandwritingAnswerLines.detect(image,{scale,minimum:20,metadata:true,ruleThreshold:160}).filter(l=>matchesHint(l)).map(l=>({...l,...(l.w<56?{verified:true}:{})}));
      // Adjacent Thai stems can touch the ends of a solid underline. Inspect
      // only the native blank's interior, with the same filled-line rejection
      // as the full-page detector. Text metadata alone never creates a box.
      const recovered=[];
      for(const p of blankRuns){
        const x0=Math.max(0,Math.ceil((p.x+2)*scale)),x1=Math.min(image.width,Math.floor((p.x+p.w-2)*scale)),y0=Math.max(0,Math.floor((p.baseline-18)*scale)),y1=Math.min(image.height,Math.ceil((p.baseline+12)*scale)),w=x1-x0,h=y1-y0;
        if(w<20*scale||h<1)continue;
        const data=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)data.set(image.data.subarray(((y0+y)*image.width+x0)*4,((y0+y)*image.width+x1)*4),y*w*4);
        const found=root.HandwritingAnswerLines.detect({width:w,height:h,data},{scale,minimum:20,metadata:true,ruleThreshold:160}).map(l=>({...l,x:l.x+x0/scale,y:l.y+y0/scale,verified:true,nativeBlank:true})).filter(l=>Math.abs(l.y-p.baseline)<7&&l.w>=p.w*.65);
        if(found.length)recovered.push(found.sort((a,b)=>b.w-a.w)[0]);
      }
      // Retain separate native fields even when the raster underline appears
      // continuous across a comma or an embedded subquestion label.
      const covers=l=>recovered.some(r=>Math.abs(r.y-l.y)<4&&Math.min(r.x+r.w,l.x+l.w)-Math.max(r.x,l.x)>Math.min(r.w,l.w)*.65);
      candidatesLines=candidatesLines.filter(l=>!covers(l));shortCandidates=shortCandidates.filter(l=>!covers(l)).concat(recovered);
    }
    candidatesLines=candidatesLines.flatMap(l=>{
      if(!l.segmented||!hints.length)return [l];
      const nearby=hints.filter(p=>compatible(p,l));
      if(!nearby.length)return [];
      const left=Math.max(l.x,Math.min(...nearby.map(p=>p.x))),right=Math.min(l.x+l.w,Math.max(...nearby.map(p=>p.x+p.w)));
      return right-left>=20?[{...l,x:left,w:right-left,...(right-left<56?{verified:true}:{})}]:[];
    });
    if(image){
      // The text-backed pass excludes neutral watermark pixels from its rule
      // mask. Prefer its complete rule over a shorter fragment from the image
      // pass when they describe the same empty native field.
      const overlaps=(a,l)=>Math.abs(a.y-l.y)<4&&Math.min(a.x+a.w,l.x+l.w)-Math.max(a.x,l.x)>Math.min(a.w,l.w)*.8;
      candidatesLines=candidatesLines.filter(l=>!l.verified&&!shortCandidates.some(a=>a.w>=l.w&&overlaps(a,l))).concat(shortCandidates.filter(l=>l.verified||!candidatesLines.some(a=>a.w>l.w&&overlaps(a,l))));
    }
    if(image){
      // On a row whose text has words and dots, writing belongs over the dots only:
      // cut each line back to the measured dot spans inside that text run, and add
      // a line for a dot run no detected line covers.
      const mixed=hints.map(p=>({p,spans:dotSpans(p)})).filter(m=>m.spans);
      candidatesLines=candidatesLines.flatMap(l=>{
        let pieces=[{a:l.x,b:l.x+l.w}];
        for(const {p,spans} of mixed){
          if(Math.abs(l.y-p.baseline)>=4||Math.min(l.x+l.w,p.x+p.w)<=Math.max(l.x,p.x))continue;
          const keep=[{a:-Infinity,b:p.x},...spans.map(s=>({a:s.x-2,b:s.x+s.w+2})),{a:p.x+p.w,b:Infinity}];
          pieces=pieces.flatMap(q=>keep.map(k=>({a:Math.max(q.a,k.a),b:Math.min(q.b,k.b)})).filter(q=>q.b-q.a>0));
        }
        if(pieces.length===1&&pieces[0].a===l.x&&pieces[0].b===l.x+l.w)return [l];
        return pieces.filter(q=>q.b-q.a>=20).map(q=>({...l,x:q.a,w:q.b-q.a,...(q.b-q.a<56?{verified:true}:{})}));
      });
      for(const {p,spans} of mixed)for(const s of spans){
        if(s.w<20||candidatesLines.some(l=>Math.abs(l.y-p.baseline)<4&&Math.min(l.x+l.w,s.x+s.w)-Math.max(l.x,s.x)>=s.w*.5))continue;
        candidatesLines.push({x:s.x,y:p.baseline-1,w:s.w,segmented:true,kind:'dotted',verified:true,nativeBlank:true});
      }
    }
    const footer=l=>image&&l.pale&&!matchesHint(l)&&(l.y>image.height/scale*.93||l.y>image.height/scale*.9&&l.w>image.width/scale*.8)&&printedParts.some(p=>p.baseline>l.y&&p.baseline-l.y<80);
    const usable=candidatesLines.filter(l=>!footer(l)&&(!l.pale||!hints.length||l.verified||matchesHint(l))&&(!l.segmented||!hints.length||matchesHint(l))&&!forms.some(r=>Math.abs(l.y-r.baseline)<Math.max(8,r.h*.8))&&!printedParts.some(p=>l.y>=p.baseline-p.h*.85&&l.y<=p.baseline+2&&Math.min(l.x+l.w,p.x+p.w)-Math.max(l.x,p.x)>Math.max(6,Math.min(l.w,p.w)*.1)));
    const candidates=[],textMarkers=fromText(items,transform,{hierarchy:true});
    for(const row of rows){
      if(forms.includes(row)||headers.includes(row))continue;
      const section=String(headers.filter(h=>h.baseline<row.baseline).length||0);
      const n=fromText(row.parts.map(p=>p.item),transform,{hierarchy:true}).filter(m=>{
        const index=row.parts.findIndex(p=>Math.abs(p.x-m.x)<1);
        // Text in the left column may end close to the right question label.
        // Repeated label alignment supplies column evidence without requiring
        // an arbitrary gap between the two independent questions.
        const column=textMarkers.some(a=>Math.abs(a.x-m.x)<8&&Math.abs(a.y-m.y)>30&&a.number!==m.number);
        return m.h>=row.h*.72&&(index<=0||column||m.x-row.parts[index-1].x-row.parts[index-1].w>Math.max(24,row.h*1.5));
      });
      for(const [i,p]of row.parts.entries()){
        const following=row.parts[i+1];
        if(/^ข้อ\s*$/u.test(p.text)&&following&&/^[0-9๐-๙]{1,3}$/.test(following.text)&&following.x-p.x-p.w<16&&!n.some(m=>Math.abs(m.x-p.x)<24))n.push({number:digits(following.text),x:p.x,y:p.y,h:p.h});
        const example=p.text.match(/^(?:ตัวอย่าง\s*ที่|Example)\s*([0-9๐-๙]{1,3})?$/iu);
        if(!example)continue;
        const next=row.parts[i+1],value=example[1]||next&&next.x-p.x-p.w<16&&/^[0-9๐-๙]{1,3}$/.test(next.text)&&next.text;
        if(value&&validNumber(digits(value)))n.push({number:digits(value),x:p.x,y:p.y,h:p.h,example:true});
      }
      for(const m of inlineMarkers.filter(m=>Math.abs(m.y+m.h-row.baseline)<6))n.push(m);
      for(const hd of headings)if(Math.abs(hd.baseline-row.baseline)<1&&!n.some(m=>m.number===hd.number))n.push({number:hd.number,x:hd.x,y:hd.y,h:hd.h,heading:true});
      // A numbered list can join its digit directly to the dotted answer run.
      // Require an actual writing rule on that baseline, not a score or value.
      for(const p of row.parts){const list=digits(p.text).match(/^(\d{1,3})\s*[._…]{4,}/u);if(list&&Number(list[1])>0&&usable.some(l=>Math.abs(l.y-p.baseline)<7&&l.x>=p.x-3&&l.x<p.x+30)&&!n.some(m=>Math.abs(m.x-p.x)<3))n.push({number:String(Number(list[1])),x:p.x,y:p.y,h:p.h,answerList:true});}
      for(const p of row.parts){const sub=digits(p.text).match(/(?:^|\s)(\d{1,3}(?:\.\d{1,3}){1,2})$/);if(sub&&row.parts.some(b=>b!==p&&hasBlanks(b.text)&&Math.abs(b.x-p.x-p.w)<6)&&!n.some(m=>m.number===sub[1]))n.push({number:normalizeNumber(sub[1]),x:p.x+p.w-sub[1].length*p.h*.3,y:p.y,h:p.h,inlineBlank:true});}
      for(const [i,p]of row.parts.entries())if(p.h>=row.h*.72&&(i===0||p.x-row.parts[i-1].x-row.parts[i-1].w>Math.max(24,row.h*1.5))&&/^[0-9๐-๙]{1,3}$/.test(p.text)&&/^[.)、:](?![0-9๐-๙])/.test(row.parts[i+1]?.text||'')&&row.parts[i+1].x-p.x-p.w<6&&!n.some(m=>Math.abs(m.x-p.x)<1))n.push({number:marker(p.text),x:p.x,y:p.y,h:p.h});
      // Numeric superscripts and formula subscripts cannot start questions.
      for(const m of n)if(!candidates.some(a=>a.kind==='number'&&Math.abs(a.x-m.x)<Math.max(12,m.h*.7)&&Math.abs(a.y-m.y)<8))candidates.push({...m,section,kind:'number'});
      const letters=row.parts.filter((p,i)=>!choiceParts.has(p)&&(/^[A-Za-z][.)]/u.test(p.text)||/^[A-Za-zก-ฮ]\s*(?:คือ|=)/u.test(p.text)||/^[A-Za-zก-ฮ]$/u.test(p.text)&&/^(?:คือ|=)/u.test(row.parts[i+1]?.text||''))&&(i===0||blankText(row.parts[i-1].text)||p.x-row.parts[i-1].x-row.parts[i-1].w>Math.max(24,row.h*1.5)));
      for(const p of letters){const label=p.text.match(/^([A-Za-zก-ฮ])/u)[1];candidates.push({x:p.x,y:p.y,h:p.h,number:String(/[A-Za-z]/.test(label)?label.toUpperCase().charCodeAt(0)-64:label.charCodeAt(0)-0xe00),label,section,kind:'letter'});}
      if(n.length||letters.length)continue;
      const leading=row.parts.filter((p,i)=>blankText(p.text)&&row.parts[i+1]&&/^[-•●▪‣]/u.test(row.parts[i+1].text)&&row.parts[i+1].x-p.x-p.w<24);
      if(leading.length){
        for(const p of leading)if(usable.some(l=>Math.abs(l.y-p.baseline)<8&&Math.abs(l.x-p.x)<8))candidates.push({x:p.x,y:p.y,h:p.h,section,kind:'automatic',number:'',label:''});
        continue;
      }
      const near=usable.filter(l=>Math.abs(l.y-row.baseline)<Math.max(8,row.h*.65));
      const blanks=hasBlanks(row.text);
      const printed=row.parts.filter(p=>!blankText(p.text));
      const end=Math.max(row.x,...printed.map(p=>p.x+p.w));
      const bullet=/^[-•●▪‣]\s*/u.test(row.text),below=usable.some(l=>l.y>=row.baseline-2&&l.y-row.baseline<100);
      const caption=/[?？]|^(?:Explain|Describe|What|Why|How|Which|Name|ระบุ|จง|อธิบาย)\b/iu.test(row.text)&&usable.some(l=>l.y>row.baseline&&l.y-row.baseline<=35&&!rows.some(r=>r.baseline>row.baseline+6&&r.baseline<l.y-5&&r.parts.some(p=>!blankText(p.text))));
      if(printed.some(p=>/[A-Za-zก-๙]/u.test(p.text))&&(bullet&&below||caption||near.length&&(blanks||/[→⟶⇒]/u.test(row.text)||near.some(l=>l.x>=end-12&&l.x-row.x>25)))){
        candidates.push({x:row.x,y:row.y,h:row.h,section,kind:'automatic',number:'',label:''});
      }
    }
    for(const m of candidates.filter(m=>m.kind==='number'&&!m.example)){
      const example=candidates.filter(e=>e.example&&(e.section||'')===(m.section||'')&&e.y<m.y).sort((a,b)=>b.y-a.y)[0];
      const first=example&&usable.filter(l=>l.nativeBlank&&l.y>example.y).sort((a,b)=>a.y-b.y)[0];
      if(first&&m.y<first.y-4){m.number=`${example.number}.${m.number}`;m.answerList=true;}
    }
    const numbered=new Set(candidates.filter(m=>m.kind==='number').map(m=>m.section)),counts=new Map();
    const kept=confirmedMarkers(candidates).filter(m=>m.kind!=='automatic'||!numbered.has(m.section));
    for(const m of kept.filter(m=>m.kind!=='number').sort((a,b)=>a.y-b.y||a.x-b.x)){const next=(counts.get(m.section)||0)+1;counts.set(m.section,next);m.number=String(next);}
    return {markers:kept,lines:usable.filter((l,i)=>!usable.slice(0,i).some(a=>Math.abs(l.y-a.y)<3&&Math.min(l.x+l.w,a.x+a.w)-Math.max(l.x,a.x)>Math.min(l.w,a.w)*.8)).map(l=>({...l,...(matchesHint(l)?{nativeBlank:true}:{})})),headings,choices,marks,headers:headers.map(r=>({x:r.x,y:r.y,baseline:r.baseline})),printed:printedParts.map(p=>({x:p.x,y:p.y,w:p.w,h:p.h,baseline:p.baseline})),forms:forms.map(r=>({x:r.x,y:r.y,baseline:r.baseline,h:r.h,w:Math.max(...r.parts.map(p=>p.x+p.w))-r.x}))};
  }
  function badges(image,scale=1){
    const w=Math.floor(image.width/scale),h=Math.floor(image.height/scale),mask=new Uint8Array(w*h),queue=new Int32Array(w*h),out=[];
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){const p=(Math.floor(y*scale)*image.width+Math.floor(x*scale))*4,d=image.data;mask[y*w+x]=d[p+3]>32&&.2126*d[p]+.7152*d[p+1]+.0722*d[p+2]<110?1:0;}
    for(let start=0;start<mask.length;start++){
      if(!mask[start])continue;let head=0,tail=1;queue[0]=start;mask[start]=0;let left=w,right=0,top=h,bottom=0;
      while(head<tail){const p=queue[head++],x=p%w,y=Math.floor(p/w);left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        for(const n of [x?p-1:-1,x<w-1?p+1:-1,y?p-w:-1,y<h-1?p+w:-1])if(n>=0&&mask[n]){mask[n]=0;queue[tail++]=n;}
      }
      const bw=right-left+1,bh=bottom-top+1;
      if(bw<24||bw>76||bh<24||bh>76||bw/bh<.78||bw/bh>1.22||tail/(bw*bh)<.5)continue;
      let white=0,total=0;const cx=(left+right)/2,cy=(top+bottom)/2,r=Math.min(bw,bh)*.35;
      for(let y=Math.ceil(cy-r);y<=cy+r;y++)for(let x=Math.ceil(cx-r);x<=cx+r;x++)if((x-cx)**2+(y-cy)**2<=r*r){const p=(Math.floor(y*scale)*image.width+Math.floor(x*scale))*4,d=image.data;total++;if(Math.min(d[p],d[p+1],d[p+2])>160)white++;}
      if(white/total>=.04&&white/total<.45)out.push({x:left,y:top,w:bw,h:bh});
    }return out.sort((a,b)=>a.y-b.y||a.x-b.x);
  }
  function regions(lines,markers,image,scale=1,context=null){
    const anchors=[];
    for(const m of [...markers].sort((a,b)=>b.h-a.h||a.y-b.y||a.x-b.x)){
      if(m.h<4||m.h>90||m.x<0||m.y<0)continue;
      if(!anchors.some(a=>a.number===m.number&&(a.section||'')===(m.section||'')&&Math.abs(a.x-m.x)<Math.max(48,image.width/scale*.15)))anchors.push({...m});
    }
    if(!anchors.length)return root.HandwritingAnswerLines.group(lines,image,{scale}).map(b=>({...b,number:'',anchor:null}));
    // Separate vertical columns before assigning rows; horizontal questions
    // on the same row must never share an answer box.
    const columns=[];
    for(const q of [...anchors].sort((a,b)=>a.x-b.x)){
      let col=columns.find(c=>c.section===(q.section||'')&&Math.abs(c.x-q.x)<Math.max(48,image.width/scale*.15));
      if(!col){col={x:q.x,section:q.section||'',questions:[]};columns.push(col);}col.questions.push(q);q.column=col;
    }
    columns.sort((a,b)=>Number(a.section)-Number(b.section)||a.x-b.x);
    for(const col of columns)col.questions.sort((a,b)=>a.y-b.y);
    const repeatedNumbers=anchors.some((a,i)=>anchors.slice(i+1).some(b=>a.number===b.number));
    const assigned=new Map(anchors.map(a=>[a,[]]));
    for(const row of lines){
      const section=context?String(context.headers.filter(h=>h.baseline<row.y+2).length||0):null;
      const activeColumns=columns.filter(c=>section===null||c.section===section).sort((a,b)=>a.x-b.x);
      for(let i=0;i<activeColumns.length;i++){
      const col=activeColumns[i],left=col.x-16,right=activeColumns[i+1]?.x-16||image.width/scale-12;
      const x=Math.max(row.x,left),end=Math.min(row.x+row.w,right);if(end-x<(row.verified?20:56))continue;
      // Side-by-side question labels may begin level with the first answer
      // rule, rather than above its baseline. Allow small raster rounding.
      const q=col.questions.findLast(a=>row.y>=a.y-2);if(!q)continue;
      assigned.get(q).push({...row,x,w:end-x});
    }}
    const result=[];
    for(const q of anchors){
      const ownLines=assigned.get(q);
      // When a question has text-backed blanks, prefer those to a decorative
      // panel border that happens to sit below its last answer line.
      const blocks=root.HandwritingAnswerLines.group(context&&ownLines.some(l=>l.nativeBlank)?ownLines.filter(l=>l.nativeBlank):ownLines,image,{scale});
      // Multiple inline blanks still belong to one question. Use its largest
      // continuous writable area instead of covering intervening printed text.
      const b=blocks.sort((a,b)=>b.w*b.lines.length-a.w*a.lines.length||a.y-b.y)[0];
      if(b)result.push({...b,number:q.number,label:q.label||'',group:repeatedNumbers||context&&new Set(anchors.map(a=>a.section)).size>1?String(columns.indexOf(q.column)+1):'',anchor:{x:q.x,y:q.y},questionKey:`${q.number}:${Math.round(q.x)}:${Math.round(q.y)}`});
    }
    return result.sort((a,b)=>Number(a.number)-Number(b.number)||a.y-b.y||a.x-b.x);
  }
  function fromOCRContext(blocks,scale){
    const forms=[],letters=[],printed=[];
    for(const block of blocks||[])for(const paragraph of block.paragraphs||[])for(const line of paragraph.lines||[]){
      const words=(line.words||[]).filter(w=>w.bbox),text=words.map(w=>w.text||'').join(' '),first=words[0];if(!first)continue;
      const x=Math.min(...words.map(w=>w.bbox.x0))/scale,y=Math.min(...words.map(w=>w.bbox.y0))/scale,right=Math.max(...words.map(w=>w.bbox.x1))/scale,bottom=Math.max(...words.map(w=>w.bbox.y1))/scale;
      if(/Name.*Class|ชื่อ.*นามสกุล|นามสกุล.*เลขที่|Class\s*[:._]|\b(?:student\s*(?:number|no\b)|nick\s*name)\b/i.test(text)||/^(?:Name|Class|No\.?|ชื่อ|เลขที่)\s*[:._\s]*$/i.test(text))forms.push({x,y,w:right-x,h:bottom-y,baseline:bottom,padding:18});
      for(const w of words)if((w.confidence??100)>=40&&/[A-Za-zก-๙]{2}/u.test(w.text||''))printed.push({text:w.text,x:w.bbox.x0/scale,y:w.bbox.y0/scale,w:(w.bbox.x1-w.bbox.x0)/scale,h:(w.bbox.y1-w.bbox.y0)/scale,baseline:w.bbox.y1/scale});
      const m=first.text?.trim().match(/^([A-Za-z])[.)]/);if(m&&(first.confidence??100)>=45)letters.push({x:first.bbox.x0/scale,y:first.bbox.y0/scale,h:(first.bbox.y1-first.bbox.y0)/scale,label:m[1],kind:'letter',number:''});
    }
    return {forms,letters,headers:[],printed};
  }
  // On a page without a text layer, the lower edge of a printed word (or an underline
  // touching it) looks like a short rule. A writing rule has clear paper right above and
  // below it; a text edge has glyph strokes within a few pixels.
  function clearOfText(lines,image,scale){
    const {width,height,data}=image||{};if(!width||!data)return lines;
    // The edge of a coloured shape (a title pill) has colour on one side and paper on
    // the other; a rule drawn on a coloured panel has the same colour on both sides.
    const band=(l,from,to,tinted)=>{let ink=0,n=0;const y0=Math.max(0,Math.round((l.y+from)*scale)),y1=Math.min(height,Math.round((l.y+to)*scale)),x0=Math.max(0,Math.round(l.x*scale)),x1=Math.min(width,Math.round((l.x+l.w)*scale));
      for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const p=(y*width+x)*4,r=data[p],g=data[p+1],b=data[p+2];n++;if(data[p+3]<=32)continue;
        if(tinted?Math.max(r,g,b)-Math.min(r,g,b)>=40&&Math.min(r,g,b)<225:Math.max(r,g,b)<140)ink++;}return n?ink/n:0;};
    // A short dark stroke with picture colour on both sides is part of a photo or drawing.
    return lines.filter(l=>{const above=band(l,-7,-2,true),below=band(l,2,7,true);
      return Math.max(band(l,-7,-2),band(l,2,7))<=.12&&Math.abs(above-below)<=.3&&!(l.w<120&&Math.min(above,below)>.8);});
  }
  function imageAreas(list,ops,transform,width,height,{all=false}={}){
    const multiply=(a,b)=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
    let matrix=[1,0,0,1,0,0];const stack=[],areas=[];
    const add=m=>{const t=multiply(transform,m),points=[[0,0],[0,1],[1,0],[1,1]].map(([x,y])=>({x:t[0]*x+t[2]*y+t[4],y:t[1]*x+t[3]*y+t[5]})),x=Math.min(...points.map(p=>p.x)),y=Math.min(...points.map(p=>p.y)),w=Math.max(...points.map(p=>p.x))-x,h=Math.max(...points.map(p=>p.y))-y;
      // Whole-page scans and large image panels contain real answer rules.
      if(w>=16&&h>=16&&(all||w*h<width*height*.3&&w<width*.9)&&x+w>0&&y+h>0)areas.push({x,y,w,h});
    };
    for(let i=0;i<(list?.fnArray||[]).length;i++){
      const op=list.fnArray[i],args=list.argsArray[i]||[];
      if(op===ops.save)stack.push([...matrix]);else if(op===ops.restore)matrix=stack.pop()||[1,0,0,1,0,0];
      else if(op===ops.transform)matrix=multiply(matrix,args);
      else if(op===ops.paintFormXObjectBegin){stack.push([...matrix]);if(args[0])matrix=multiply(matrix,args[0]);}
      else if(op===ops.paintFormXObjectEnd)matrix=stack.pop()||[1,0,0,1,0,0];
      else if(op===ops.paintImageXObject||op===ops.paintInlineImageXObject)add(matrix);
      else if(op===ops.paintImageXObjectRepeat)for(let j=0;j<(args[3]?.length||0);j+=2)add(multiply(matrix,[args[1],0,0,args[2],args[3][j],args[3][j+1]]));
    }
    return areas;
  }
  function answerPanels(image,scale=1){
    const width=Math.floor(image.width/scale),height=Math.floor(image.height/scale),mask=new Uint8Array(width*height),queue=new Int32Array(width*height),panels=[];
    for(let y=0;y<height;y++)for(let x=0;x<width;x++){
      let dark=false;for(let dy=0;dy<Math.ceil(scale);dy++)for(let dx=0;dx<Math.ceil(scale);dx++){const px=Math.min(image.width-1,Math.floor(x*scale)+dx),py=Math.min(image.height-1,Math.floor(y*scale)+dy),p=(py*image.width+px)*4,d=image.data;if(d[p+3]>32&&.2126*d[p]+.7152*d[p+1]+.0722*d[p+2]<185)dark=true;}
      mask[y*width+x]=dark?1:0;
    }
    for(let start=0;start<mask.length;start++){
      if(!mask[start])continue;let head=0,tail=1,left=width,right=0,top=height,bottom=0;queue[0]=start;mask[start]=0;
      while(head<tail){const p=queue[head++],x=p%width,y=Math.floor(p/width);left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
        for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++){if(x+dx<0||x+dx>=width||y+dy<0||y+dy>=height)continue;const n=p+dy*width+dx;if(mask[n]){mask[n]=0;queue[tail++]=n;}}
      }
      const w=right-left+1,h=bottom-top+1;if(w<width*.2||h<70||w*h<width*height*.03||tail>(w+h)*5)continue;
      let internal=0;const edges=[0,0,0,0];for(let i=0;i<tail;i++){const x=queue[i]%width,y=Math.floor(queue[i]/width);if(x>left+w*.12&&x<right-w*.12&&y>top+h*.12&&y<bottom-h*.12)internal++;if(x<left+4)edges[0]++;if(x>right-4)edges[1]++;if(y<top+4)edges[2]++;if(y>bottom-4)edges[3]++;}
      if(internal>tail*.08||edges[0]<h*.3||edges[1]<h*.3||edges[2]<w*.3||edges[3]<w*.3)continue;
      panels.push({x:left,y:top,w,h});
    }
    return panels;
  }
  function lineRegions(lines,markers,image,scale=1,ctx=null,{start=1,ocr=false}={}){
    // On OCR-read pages, a full printed row (a question's text) between two rules separates them.
    const textRow=(y0,y1,x0,x1)=>{const words=(ctx?.printed||[]).filter(p=>p.baseline>y0&&p.baseline<y1&&p.x<=x1&&p.x+p.w>=x0);
      return words.some(p=>words.filter(o=>Math.abs(o.baseline-p.baseline)<7).reduce((s,o)=>s+o.w,0)>=Math.min(140,(x1-x0)*.3));};
    const contains=(p,l)=>l.x>=p.x+4&&l.x+l.w<=p.x+p.w-4&&l.y>p.y+10&&l.y<p.y+p.h-10;
    const panels=answerPanels(image,scale).filter(p=>lines.filter(l=>contains(p,l)).length>=2);
    // Several framed questions without main labels still have a hierarchy.
    // Read panels by rows; local labels identify parts of one main answer.
    if(panels.length>=2&&lines.filter(l=>l.nativeBlank).every(l=>panels.some(p=>contains(p,l)))){
      const rows=[];for(const p of panels.sort((a,b)=>a.y-b.y)){let row=rows.find(r=>Math.abs(r.y-p.y)<Math.min(r.h,p.h)*.12);if(!row){row={y:p.y,h:p.h,panels:[]};rows.push(row);}row.panels.push(p);}
      const ordered=rows.flatMap(r=>r.panels.sort((a,b)=>a.x-b.x)),replacement=[];let next=start;
      for(const [panelOrder,p]of ordered.entries()){
        const own=lines.filter(l=>contains(p,l)),first=Math.min(...own.map(l=>l.y)),local=markers.filter(m=>m.x>=p.x&&m.x<p.x+p.w&&m.y>=p.y&&m.y<p.y+p.h);
        const main=local.find(m=>!m.answerList&&m.y<first-25&&m.x<p.x+p.w*.35&&(!m.kind||m.kind==='number'));
        const number=main?.number||String(next++),section=main?.section||'0';
        replacement.push({number,x:p.x+8,y:p.y+8,h:12,kind:'number',section,panelOrder});
        const list=local.filter(m=>m.answerList||m.y>=first-25&&own.some(l=>Math.abs(l.y-m.y-m.h)<8)).sort((a,b)=>a.y-b.y);
        if(list.length>=2&&new Set(list.map(m=>m.number)).size===list.length)for(const m of list)replacement.push({...m,number:m.number.includes('.')?m.number:`${number}.${m.number}`,kind:'number',section,panelOrder});
      }
      markers=replacement;lines=ordered.flatMap(p=>{const own=lines.filter(l=>contains(p,l));return own.some(l=>l.nativeBlank)?own.filter(l=>l.nativeBlank):own;});
    }
    const anchors=[];
    for(const m of confirmedMarkers(markers).sort((a,b)=>b.h-a.h||a.y-b.y||a.x-b.x)){
      if(m.h<4||m.h>90||m.x<0||m.y<0)continue;
      if(!anchors.some(a=>a.number===m.number&&(a.label||'')===(m.label||'')&&(a.section||'')===(m.section||'')&&Math.abs(a.x-m.x)<48&&Math.abs(a.y-m.y)<8))anchors.push({...m});
    }
    const columns=[];
    for(const q of [...anchors].sort((a,b)=>Number(a.number.includes('.'))-Number(b.number.includes('.'))||a.x-b.x)){
      const parent=q.number.includes('.')&&anchors.find(p=>p.number===q.number.split('.')[0]&&(p.section||'')===(q.section||'')&&p.y<=q.y+2&&q.y-p.y<260&&Math.abs(q.x-p.x)<Math.max(48,image.width/scale*.15));
      let col=parent&&columns.find(c=>c.questions.includes(parent));
      col=col||columns.find(c=>c.section===(q.section||'')&&Math.abs(c.x-q.x)<Math.max(48,image.width/scale*.15));
      if(!col){col={x:q.x,section:q.section||'',questions:[]};columns.push(col);}col.questions.push(q);
    }
    columns.sort((a,b)=>Number(a.section)-Number(b.section)||a.x-b.x);
    for(const col of columns)col.questions.sort((a,b)=>a.y-b.y);
    const owners=new Map(anchors.map((q,i)=>[String(i+1),q]));
    const idOf=q=>q?String(anchors.indexOf(q)+1):'';
    const illustrations=(ctx?.illustrations||[]).filter(a=>!lines.some(l=>l.nativeBlank&&l.y>=a.y&&l.y<=a.y+a.h&&l.x+l.w>a.x&&l.x<a.x+a.w));
    let usable=lines.filter(l=>!illustrations.some(a=>l.y>=a.y-2&&l.y<=a.y+a.h+2&&l.x>=a.x-2&&l.x+l.w<=a.x+a.w+2)&&!(ctx?.forms||[]).some(f=>Math.abs(l.y-f.baseline)<Math.max(10,(f.h||12)*.85,f.padding||0)&&l.x+l.w>=f.x-20&&l.x<=f.x+(f.w||image.width/scale)+24)).map(l=>{
      const section=ctx?.headers?.length?String(ctx.headers.filter(h=>h.baseline<l.y+2).length||0):null;
      const active=columns.filter(c=>(section===null||c.section===section)&&c.questions.some(q=>q.y<=l.y+2)).sort((a,b)=>a.x-b.x),center=l.x+l.w/2;
      const col=active.find((c,i)=>center>=c.x-24&&center<(active[i+1]?.x-24||image.width/scale));
      const inline=anchors.filter(q=>(section===null||(q.section||'')===section)&&Math.abs(q.y+q.h-l.y)<7&&(q.blankBefore?Math.abs(l.x+l.w-q.x)<10:q.x<=l.x+3)).sort((a,b)=>Number(b.blankBefore)-Number(a.blankBefore)||b.x-a.x);
      const owner=inline[0]||col?.questions.findLast(q=>l.y>=q.y-2&&(l.y-q.y<320||l.nativeBlank&&(!q.kind||q.kind==='number')));
      return {...l,owner:idOf(owner),section:section??''};
    });
    // Text-backed blanks suppress nearby ornamental borders; finding a number
    // is never a prerequisite for retaining a genuine writable line.
    const backed=new Set(usable.filter(l=>l.nativeBlank&&l.owner).map(l=>l.owner));
    usable=usable.filter(l=>!ctx||!backed.has(l.owner)||l.nativeBlank);
    const boundary=(a,b)=>{
      if(a.section!==b.section||a.owner!==b.owner&&(a.owner||b.owner))return true;
      // A full printed line in a wide gap between two rules is the next question's
      // text, even when both rules fall under the same label further up.
      if(a.owner)return ocr&&b.y-a.y>48&&textRow(a.y+8,b.y-8,b.x,b.x+b.w);
      return (ctx?.printed||[]).some(p=>p.baseline>a.y+4&&p.baseline<=b.y+2&&p.x<=b.x+b.w+20&&p.x+p.w>=b.x-140);
    };
    const grouped=root.HandwritingAnswerLines.group(usable,image,{scale,boundary,ragged:true,items:true});
    // Answer rules that each carry their own printed label (a badge, "2.",
    // "ก.") are sub-items. Two or more aligned labels in one question form a
    // list; each item keeps its own box instead of merging into one answer.
    const itemRuns=new Map();
    for(const b of [...grouped].filter(b=>b.item).sort((a,b)=>a.y-b.y)){
      const run=[...itemRuns.values()].find(r=>{const last=r.at(-1);return last.owner===b.owner&&last.section===b.section&&Math.abs(last.item.x-b.item.x)<=10&&b.y-last.y<=Math.max(60,last.span+40);});
      if(run)run.push(b);else itemRuns.set(itemRuns.size,[b]);
    }
    const itemOf=new Map();for(const [id,run] of itemRuns)if(run.length>=2)run.forEach((b,k)=>itemOf.set(b,{run:id,index:k+1}));
    // A top-to-bottom row sweep also preserves adjacent columns. Minor raster
    // baseline differences must not reorder left and right blanks on one row.
    const order=[];
    for(const b of grouped.sort((a,b)=>a.y-b.y||a.x-b.x)){let row=order.find(r=>Math.abs(r.y-b.y)<5);if(!row){row={y:b.y,blocks:[]};order.push(row);}row.blocks.push(b);}
    const blocks=order.flatMap(row=>row.blocks.sort((a,b)=>a.x-b.x));
    const ownerCounts=new Map();for(const b of blocks)if(b.owner)ownerCounts.set(b.owner,(ownerCounts.get(b.owner)||0)+1);
    const numeric=q=>q&&q.number&&(!q.kind||q.kind==='number')&&!q.label;
    const keepNumbers=blocks.length&&blocks.every(b=>numeric(owners.get(b.owner)));
    const repeated=keepNumbers&&blocks.some((b,i)=>blocks.slice(i+1).some(a=>!owners.get(a.owner).number.includes('.')&&owners.get(a.owner).number===owners.get(b.owner).number&&columns.find(c=>c.questions.includes(owners.get(a.owner)))!==columns.find(c=>c.questions.includes(owners.get(b.owner)))));
    const result=blocks.map((b,i)=>{
      const q=owners.get(b.owner),col=columns.find(c=>c.questions.includes(q)),label=q?.label||(!keepNumbers&&numeric(q)?q.number:'');
      const anchor=q?{x:q.x,y:q.y}:{x:b.x,y:Math.max(0,b.y-20)};
      const clean=(({owner,section,item,...rest})=>rest)(b),sub=itemOf.get(b);
      if(sub){
        const parent=numeric(q)&&!q.number.includes('.')?q.number:'',sourceNumber=parent?`${parent}.${sub.index}`:'';
        return {...clean,lines:b.lines.map(({owner,section,item,...l})=>l),number:keepNumbers&&parent?parent:String(start+i),label:sourceNumber,sourceNumber,parentKey:'',ownerKey:`item:${sub.run}:${sub.index}`,generated:!(keepNumbers&&parent),group:'',anchor:{x:b.item.x,y:b.item.y},field:{x:b.x,y:b.y},item:{run:sub.run,index:sub.index},layout:'item',questionKey:`item:${Math.round(b.x)}:${Math.round(b.y)}:${Math.round(b.w)}`};
      }
      const main=q?.number.includes('.')&&anchors.findLast(p=>p.number===q.number.split('.')[0]&&(p.section||'')===(q.section||'')&&p.y<=q.y+2),parentCol=main&&columns.find(c=>c.questions.includes(main));
      return {...clean,...(Number.isFinite(q?.panelOrder)?{panelOrder:q.panelOrder}:{}),lines:b.lines.map(({owner,section,item,...l})=>l),number:keepNumbers?q.number:String(start+i),label,sourceNumber:numeric(q)?q.number:'',parentKey:numeric(q)?`${columns.indexOf(parentCol||col)}:${q.number.split('.')[0]}`:'',ownerKey:q?idOf(q):'',generated:!keepNumbers,group:repeated?String(columns.indexOf(parentCol||col)+1):'',anchor,field:{x:b.x,y:b.y},questionKey:`line:${Math.round(b.x)}:${Math.round(b.y)}:${Math.round(b.w)}:${b.lines.length}`};
    });
    // A large printed heading (section title, big badge) between two parts
    // starts a new question even when OCR missed its number.
    const separated=(y0,y1,x0,x1)=>{
      const {width:w,height:h,data}=image,step=Math.max(1,Math.round(scale));let run=0,best=0;
      for(let y=Math.max(0,Math.floor(y0*scale));y<Math.min(h,Math.ceil(y1*scale));y++){
        let n=0;for(let x=Math.max(0,Math.floor(x0*scale));x<Math.min(w,Math.ceil(x1*scale));x+=step){const q=(y*w+x)*4;if(data[q+3]>32&&.2126*data[q]+.7152*data[q+1]+.0722*data[q+2]<150)n++;}
        run=n>2?run+1:0;best=Math.max(best,run);
      }
      return best/scale>=26||ocr&&textRow(y0+5,y1-5,x0,x1);};
    // On OCR pages, two blanks of one question on the same row ("ดอกชนิด…… ประเภทผลคือ……")
    // have printed words between them: each blank keeps its own box.
    if(ocr)for(const r of result.filter(r=>r.ownerKey&&result.some(s=>s!==r&&s.ownerKey===r.ownerKey&&Math.abs(s.y-r.y)<5))){
      const at=Math.round(r.x);r.keepSub=true;r.ownerKey+='@'+at;if(r.parentKey)r.parentKey+='@'+at;}
    const merged=mergeMainRegions(result,{separated});
    const fields=merged.map((r,i)=>({id:String(i),page:0,questionNumber:r.number,questionLabel:r.label,questionGroup:r.group,answerLine:r}));renumberFields(fields,{start});fields.forEach((f,i)=>{merged[i].number=f.questionNumber;merged[i].label=f.questionLabel;});return merged;
  }
  function mergeMainRegions(regions,{separated=null}={}){
    const groups=new Map();
    for(const [i,r]of regions.entries()){
      const key=r.parentKey?`${r.group||''}:${r.parentKey}`:r.ownerKey||`area:${i}`;
      if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);
    }
    // One main answer is a contiguous run of parts. A part separated by
    // another question's blank, or by a wide empty gap, belongs elsewhere
    // (e.g. a misread label pulling page borders into one giant box).
    const bottomOf=p=>p.y+(p.kind==='table'?p.h:p.span||0);
    const split=[];
    for(const parts of groups.values()){
      const start=split.length;
      const sorted=[...parts].sort((a,b)=>a.y-b.y||a.x-b.x),foreign=regions.filter(r=>!parts.includes(r));let run=[];
      for(const p of sorted){
        if(run.length){
          const top=Math.max(...run.map(bottomOf)),left=Math.min(p.x,...run.map(r=>r.x)),right=Math.max(p.x+p.w,...run.map(r=>r.x+r.w));
          const between=foreign.some(f=>f.y>top-2&&f.y<p.y-2&&f.x<right&&f.x+f.w>left);
          if(between||p.y-top>90||p.y-top>20&&separated?.(top+3,p.y-3,left,right)){split.push(run);run=[];}
        }
        run.push(p);
      }
      if(run.length)split.push(run);
      // Later passes regroup by parentKey; keep split runs apart.
      split.slice(start).forEach((r,k)=>{if(k&&r[0].parentKey)r.forEach((p,i)=>{r[i]={...p,parentKey:`${p.parentKey}#${k}`};});});
    }
    return split.map(parts=>{
      parts.sort((a,b)=>a.y-b.y||a.x-b.x);const first=parts[0],sourceNumber=first.keepSub&&parts.length===1?first.sourceNumber||'':(first.sourceNumber||'').split('.')[0];
      const lines=parts.flatMap(p=>p.lines||[]).sort((a,b)=>a.y-b.y||a.x-b.x),cells=parts.flatMap(p=>p.cells|| (p.kind==='table'?[{table:p.table,row:p.row,column:p.column,x:p.x,y:p.y,w:p.w,h:p.h}]:[]));
      // Preserve a continuous region's common empty width. Only separate parts
      // need a union, such as side-by-side blanks or vertically listed items.
      const x=Math.min(...parts.map(p=>p.x)),right=Math.max(...parts.map(p=>p.x+p.w)),y=first.y;
      const bottom=Math.max(...parts.map(p=>p.y+(p.kind==='table'?p.h:p.span||0)));
      const horizontal=parts.some((p,i)=>parts.slice(i+1).some(a=>Math.abs(p.y-a.y)<8));
      const list=parts.some(p=>(p.sourceNumber||'').includes('.'));
      const layout=parts.length===1?first.layout||'flow':horizontal?(bottom-y>8?'rows':'horizontal'):cells.length?'rows':list?'list':'flow';
      return {...first,x,y,w:right-x,...(cells.length?{h:bottom-y,cells,kind:'table'}:{span:bottom-y}),lines,sourceNumber,number:sourceNumber||first.number,
        ...(parts.length>1?{field:{x,y},questionKey:`main:${first.parentKey||first.questionKey}:${Math.round(x)}:${Math.round(y)}`} : {}),layout};
    });
  }
  function mainAnswerRegions(ruled,cells,markers,{start=1}={}){
    const mains=confirmedMarkers(markers).filter(m=>validNumber(m.number)&&!m.number.includes('.')&&!m.answerList);
    const tableRegions=cells.map(c=>{
      const above=mains.filter(m=>m.y<=c.y&&c.y-m.y<320&&m.x<c.x+c.w/2+24);
      const columns=above.filter(m=>!above.some(a=>a!==m&&Math.abs(a.x-m.x)<48&&a.y>m.y)).sort((a,b)=>a.x-b.x);
      const q=columns.at(-1),rule=q&&ruled.find(r=>r.sourceNumber===q.number&&Math.abs((r.anchor?.x??q.x)-q.x)<160);
      return {...c,sourceNumber:q?.number||'',parentKey:rule?.parentKey||(q?`question:${q.section||''}:${Math.round(q.x)}:${q.number}`:`table:${c.table}`),group:rule?.group||'',number:q?.number||'',layout:'rows'};
    });
    const result=mergeMainRegions([...ruled,...tableRegions]).sort((a,b)=>a.y-b.y||a.x-b.x);
    const fields=result.map((r,i)=>({id:String(i),page:0,questionNumber:r.number,questionGroup:r.group,answerLine:r}));renumberFields(fields,{start});fields.forEach((f,i)=>{result[i].number=f.questionNumber;});return result;
  }
  // Worksheets that leave plain white space under each heading instead of rules.
  // A heading that already owns ruled or table answers is left alone, so dotted
  // worksheets keep their existing boxes. The writing area starts after the
  // heading's own text (including a pale hint line) and ends before the next
  // printed content, the next heading, or the page margin.
  function blankRegions(headings,blocks,image,scale=1,printed=[]){
    if(!headings?.length||!image)return [];
    const W=image.width/scale,H=image.height/scale,{data}=image,out=[];
    const left=Math.min(...headings.map(h=>h.x)),right=Math.min(W-24,Math.max(W*.6,W-left,...printed.map(p=>p.x+p.w)));
    const inkRow=(y,x0,x1)=>{const py=Math.round(y*scale);if(py<0||py>=image.height)return 0;let n=0;
      for(let x=Math.max(0,Math.floor(x0*scale));x<Math.min(image.width,Math.ceil(x1*scale));x++){const p=(py*image.width+x)*4,l=.2126*data[p]+.7152*data[p+1]+.0722*data[p+2];if(data[p+3]>32&&l<215)n++;}
      return n;};
    const sorted=[...headings].sort((a,b)=>a.y-b.y);
    for(const [i,h] of sorted.entries()){
      const next=sorted[i+1],limit=Math.min(next?next.y-8:H-30,H-30);
      if(limit-h.baseline<60)continue;
      if(blocks.some(b=>b.y>h.y-2&&b.y<limit))continue;
      const x0=Math.max(8,h.x),x1=right;if(x1-x0<120)continue;
      // Skip the heading's text lines: find the first clear stretch below it.
      let y=h.baseline+2,start=-1,run=0;
      for(;y<limit;y+=1){if(inkRow(y,x0,x1)>1){run=0;start=-1;}else{if(start<0)start=y;if(++run>=18)break;}}
      if(start<0||run<18)continue;
      let end=start;for(y=start;y<limit&&inkRow(y,x0,x1)<=1;y+=1)end=y;
      const top=start+4,bottom=end-6;if(bottom-top<40)continue;
      out.push({kind:'blank',number:h.number,sourceNumber:h.number,group:'',label:'',x:x0,y:top,w:x1-x0,h:bottom-top,span:0,lines:[],layout:'flow',questionKey:`blank:${h.number}:${Math.round(h.y)}`});
    }
    return out;
  }
  function confirmedMarkers(markers){
    return [...markers].filter(m=>!m.number?.includes('.')||markers.some(p=>p!==m&&p.number===m.number.split('.')[0]&&(p.section||'')===(m.section||'')&&p.y<=m.y+(m.inlineBlank?2:0)&&m.y-p.y<260&&(m.inlineBlank||Math.abs(m.x-p.x)<160||markers.some(s=>s!==m&&s.number?.startsWith(`${p.number}.`)&&(s.section||'')===(m.section||'')&&Math.abs(s.y-m.y)<8&&Math.abs(s.x-p.x)<160)))||new Set(markers.filter(p=>p.number?.includes('.')&&p.number.split('.')[0]===m.number.split('.')[0]&&(p.section||'')===(m.section||'')&&(m.inlineBlank||Math.abs(p.x-m.x)<80)).map(p=>p.number)).size>=2);
  }
  function coveredField(line,box){
    if(line.kind==='table'){const b=box.answerLine?.kind==='table'?box.answerLine:box;return Math.max(0,Math.min(line.x+line.w,b.x+b.w)-Math.max(line.x,b.x))*Math.max(0,Math.min(line.y+line.h,b.y+(b.h||box.h))-Math.max(line.y,b.y))>Math.min(line.w*line.h,b.w*(b.h||box.h))*.8;}
    const rules=box.answerLine?.lines;
    // Auto boxes include editing padding. That padding may overlap the next
    // separate blank; compare the actual rules to avoid suppressing it.
    return line.lines.some(row=>rules?.length?rules.some(other=>Math.abs(other.y-row.y)<4&&Math.min(other.x+other.w,row.x+row.w)-Math.max(other.x,row.x)>Math.min(other.w,row.w)*.8):box.x<row.x+row.w&&box.x+box.w>row.x&&box.y<=row.y+4&&box.y+box.h>=row.y-4);
  }
  function renumberFields(boxes,{start=1,forceSequence=false}={}){
    const auto=boxes.filter(b=>b.answerLine&&!b.questionManual),groups=new Map();
    for(const b of auto){const key=b.questionGroup||'';if(!groups.has(key))groups.set(key,[]);groups.get(key).push(b);}
    let counter=start;
    for(const fields of groups.values()){
      fields.sort((a,b)=>a.page-b.page||(Number.isFinite(a.answerLine.panelOrder)&&Number.isFinite(b.answerLine.panelOrder)?a.answerLine.panelOrder-b.answerLine.panelOrder:0)||a.answerLine.y-b.answerLine.y||a.answerLine.x-b.answerLine.x);
      const reserved=new Set(boxes.filter(b=>b.questionManual&&(b.questionGroup||'')===(fields[0]?.questionGroup||'')).map(b=>b.questionNumber?.split('.')[0]).filter(Boolean));
      const nextNumber=()=>{while(reserved.has(String(counter)))counter++;return counter++;};
      const source=b=>b.answerLine.sourceNumber||'',numeric=!forceSequence&&fields.every(b=>validNumber(source(b)));
      const tables=new Map();// cells of one table are one question
      for(const b of fields){const s=source(b),table=b.answerLine.tableKey;
        if(numeric){b.questionNumber=s.split('.')[0];}
        else if(table&&tables.has(table))b.questionNumber=tables.get(table);
        else {b.questionNumber=String(nextNumber());if(table)tables.set(table,b.questionNumber);}
        if(s&&b.questionNumber!==s)b.questionLabel=s;
        b.answerLine.generated=!numeric;
      }
    }
    return boxes;
  }
  function repairAnswerStrings(text){
    const fields=/"answer"\s*:\s*"/g,changed=[];let result='',offset=0,quotes=0,controls=0,match;
    while((match=fields.exec(text))){
      const start=fields.lastIndex,before=quotes+controls;let value='',closed=false,i=start;
      for(;i<text.length;i++){
        const c=text[i];
        if(c==='\\'){
          const escape=text.slice(i).match(/^\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4})/);if(!escape)throw Error('Invalid escape');
          value+=escape[0];i+=escape[0].length-1;continue;
        }
        if(c==='"'){
          const rest=text.slice(i+1);
          if(/^\s*(?:,\s*"[^"\\]+"\s*:|}\s*(?:,\s*{|]\s*(?:}|$)|$))/.test(rest)){closed=true;break;}
          // A missing comma between fields is a structural error, not a quote
          // within an answer. Never absorb metadata into answer text.
          if(/^\s*}/.test(rest)||/^\s*"(?:id|question|number|page|group|answer)"\s*:/.test(rest)||/^"(?:id|question|number|page|group|answer)"\s*:/.test(text.slice(i)))throw Error('Ambiguous fields');
          value+='\\"';quotes++;
        }else if(c.charCodeAt(0)<32){value+=JSON.stringify(c).slice(1,-1);controls++;}
        else value+=c;
      }
      if(!closed)throw Error('Unclosed answer');
      result+=text.slice(offset,start)+value+'"';
      if(quotes+controls>before)changed.push({start:result.length-value.length-1,end:result.length});
      offset=i+1;fields.lastIndex=offset;
    }
    return {text:result+text.slice(offset),quotes,controls,changed};
  }
  function jsonError(text,error){
    const pos=Number(error.message?.match(/position (\d+)/)?.[1]);
    if(!Number.isFinite(pos))return Error('อ่านรูปแบบคำตอบไม่ได้ ตรวจเครื่องหมายคำพูด วงเล็บ และส่วนท้ายของ JSON ว่าครบ');
    const prefix=text.slice(0,pos),questions=[...prefix.matchAll(/"(?:question|number)"\s*:\s*"?([0-9๐-๙]+(?:\.[0-9๐-๙]+){0,2})/g)],number=questions.at(-1)?.[1];
    const near=text.slice(Math.max(0,pos-18),pos+24).replace(/[\r\n]/g,' ');
    return Error(`อ่านรูปแบบไม่ได้${number?`บริเวณข้อ ${number}`:''} · ตัวอักษรที่ ${pos+1} ใกล้ «${near}» ตรวจเครื่องหมายคำพูดและวงเล็บให้ครบ`);
  }
  function answerDocuments(text){
    // Separate complete JSON responses without merging their answers. Only
    // recognize response roots at the start of a line, outside other roots.
    const roots=/^[ \t]*(?:\{\s*"answers"\s*:|\[\s*\{\s*"(?:id|question|number|answer)"\s*:)/gm,documents=[];let match;
    while((match=roots.exec(text))){
      const start=match.index+match[0].search(/[\[{]/),stack=[];let quoted=false,end=null;
      for(let i=start;i<text.length;i++){
        const c=text[i];
        if(quoted){if(c==='\\')i++;else if(c==='"')quoted=false;continue;}
        if(c==='"')quoted=true;
        else if(c==='{'||c==='[')stack.push(c);
        else if(c==='}'||c===']'){
          if(stack.pop()!==(c==='}'?'{':'['))throw Error('วงเล็บของชุดคำตอบไม่ครบ');
          if(!stack.length){end=i+1;break;}
        }
      }
      if(end===null)throw Error('ชุดคำตอบมีข้อความหรือวงเล็บที่ยังปิดไม่ครบ');
      documents.push({text:text.slice(start,end),start,end});roots.lastIndex=end;
    }
    return documents;
  }
  function validateAnswers(parsed,repaired){
    const entries=Array.isArray(parsed)?parsed:Array.isArray(parsed?.answers)?parsed.answers:parsed&&typeof parsed==='object'?Object.entries(parsed).map(([question,answer])=>({question,answer})):null;
    if(!entries?.length||entries.length>1000)throw Error('ไม่พบรายการคำตอบ หรือมีเกิน 1,000 ข้อ');
    const answers=entries.map(e=>{
      if(!e||typeof e.answer!=='string'||e.answer.length>10000||!e.answer.trim())throw Error('แต่ละข้อต้องมี answer เป็นข้อความไม่เกิน 10,000 ตัวอักษร');
      const question=digits(e.question??e.number??'').trim(),id=typeof e.id==='string'?e.id:null,page=e.page==null?null:Number(e.page);
      const group=e.group==null?null:digits(e.group).trim();if(group!==null&&!/^[1-9]\d{0,2}$/.test(group))throw Error('กลุ่มคำถามไม่ถูกต้อง');
      const canonical=question&&/^\d{1,3}(?:\.\d{1,3}){0,2}$/.test(question)?normalizeNumber(question):'';
      if(((!id||question)&&!validNumber(canonical))||(page!==null&&(!Number.isInteger(page)||page<1)))throw Error('เลขข้อหรือเลขหน้าไม่ถูกต้อง ระบุข้อย่อยเช่น 10.1 เป็นข้อความ');
      return {id,question:canonical,page,answer:e.answer,...(group!==null?{group}:{})};
    });
    return {entries:answers,repaired};
  }
  function parseAnswerSets(text){
    if(String(text).length>200000)throw Error('คำตอบยาวเกิน 200,000 ตัวอักษร กรุณาแบ่งนำเข้า');
    const clean=String(text).trim().replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'');
    let parsed,repair={text:clean,quotes:0,controls:0,changed:[]},failure;
    try{parsed=JSON.parse(clean);}catch(error){
      try{repair=repairAnswerStrings(clean);}catch{throw jsonError(clean,error);}
      try{parsed=JSON.parse(repair.text);}catch(error){failure=error;}
      if(failure){
        let documents;try{documents=answerDocuments(repair.text);}catch(error){throw error;}
        if(documents.length>1)return documents.map(doc=>{
          let value;try{value=JSON.parse(doc.text);}catch(error){throw jsonError(doc.text,error);}
          return validateAnswers(value,repair.changed.some(r=>r.start<doc.end&&r.end>doc.start));
        });
        throw jsonError(repair.text,failure);
      }
    }
    return [validateAnswers(parsed,!!(repair.quotes||repair.controls))];
  }
  function parseAnswerResponse(text){
    const sets=parseAnswerSets(text);
    if(sets.length!==1)throw Error(`พบคำตอบ ${sets.length} ชุด กรุณาเลือกชุดที่จะนำเข้า`);
    return sets[0];
  }
  function parseAnswers(text){return parseAnswerResponse(text).entries;}
  function planImport(entries,boxes,replace=false){
    const changes=[],missing=[],ambiguous=[],seen=new Set();let skipped=0;
    for(const e of entries){
      const matches=boxes.filter(b=>e.id?b.id===e.id:b.questionNumber===e.question&&(e.page===null||b.page+1===e.page)&&(e.group==null||b.questionGroup===e.group));
      if(matches.length!==1){(matches.length?ambiguous:missing).push(e.question||e.id);continue;}
      const box=matches[0];if(e.id&&(e.question&&box.questionNumber!==e.question||e.page!==null&&box.page+1!==e.page||e.group!=null&&box.questionGroup!==e.group))throw Error('id ไม่ตรงกับเลขข้อ กลุ่ม หรือเลขหน้า ตรวจคำตอบก่อนนำเข้า');
      if(seen.has(box.id))throw Error('มีคำตอบซ้ำสำหรับข้อเดียวกัน');seen.add(box.id);
      if(box.text.trim()&&!replace){skipped++;continue;}
      changes.push({id:box.id,text:e.answer.replace(/\r\n?/g,'\n')});
    }return {changes,missing,ambiguous,skipped};
  }
  const api={clearOfText,digits,validNumber,normalizeNumber,compareNumbers,marker,fromText,fromOCR,fromOCRContext,context,badges,regions,lineRegions,mainAnswerRegions,blankRegions,imageAreas,coveredField,renumberFields,parseAnswers,parseAnswerResponse,parseAnswerSets,planImport};root.HandwritingQuestions=api;
  if(typeof module!=='undefined'&&module.exports){root.HandwritingAnswerLines=require('./answer-lines.js');module.exports=api;}
})(typeof window!=='undefined'?window:globalThis);
