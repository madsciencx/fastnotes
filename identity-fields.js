(function(root){
  'use strict';
  const labels=/(?:ชื่อ\s*[-–/]?\s*(?:นาม)?สกุล|ชื่อ\s*และ\s*นามสกุล|นามสกุล|ชื่อ|ห้อง|ชั้น(?:เรียน)?|เลข\s*ที่|full\s*name|first\s*name|last\s*name|surname|name|class|room|(?:student\s*)?(?:number|no\.?))\s*[:：]?/giu;
  const blank=/[._…]{2,}|[–—-]{3,}/gu;
  const weight=c=>/[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e]/u.test(c)?0:/[. …]/u.test(c)?.35:/[ilI:]/.test(c)?.45:1;
  const span=(part,a,b)=>{const chars=[...part.text],before=chars.slice(0,a).reduce((n,c)=>n+weight(c),0),size=chars.slice(a,b).reduce((n,c)=>n+weight(c),0),total=chars.reduce((n,c)=>n+weight(c),0);return total?{x:part.x+part.w*before/total,w:part.w*size/total}:{x:part.x+part.w*a/chars.length,w:part.w*(b-a)/chars.length};};
  function fromOCR(blocks,scale){
    const parts=[];
    for(const block of blocks||[])for(const paragraph of block.paragraphs||[])for(const line of paragraph.lines||[])for(const word of line.words||[]){
      const b=word.bbox;if(!b||!word.text?.trim())continue;
      parts.push({text:word.text.trim(),x:b.x0/scale,y:b.y0/scale,w:(b.x1-b.x0)/scale,h:(b.y1-b.y0)/scale,baseline:b.y1/scale});
    }return parts;
  }
  function rules(image,scale){
    const {width,height,data}=image,found=[];
    for(let y=0;y<height;y++){
      const runs=[];let start=-1;
      for(let x=0;x<=width;x++){const n=(y*width+x)*4,dark=x<width&&Math.min(data[n],data[n+1],data[n+2])<160;if(dark&&start<0)start=x;if(!dark&&start>=0){runs.push({x:start,w:x-start});start=-1;}}
      let group=[];
      const flush=()=>{if(group.length>=5&&group.at(-1).x+group.at(-1).w-group[0].x>=20*scale){const x=group[0].x/scale,w=(group.at(-1).x+group.at(-1).w)/scale-x;const last=found.find(f=>Math.abs(f.x-x)<3&&Math.abs(f.w-w)<6&&Math.abs(f.y-y/scale)<3);if(!last)found.push({x,y:y/scale,w,kind:'dotted'});}group=[];};
      for(const r of runs){if(r.w>6*scale){flush();continue;}if(group.length&&r.x-group.at(-1).x-group.at(-1).w>7*scale)flush();group.push(r);}flush();
    }return found;
  }
  function detect(parts,lines,width,height){
    const rows=[];
    for(const part of [...parts].filter(p=>p.text&&p.y<height*.4).sort((a,b)=>a.baseline-b.baseline||a.x-b.x)){
      let row=rows.find(r=>r.parts.some(p=>Math.abs(p.baseline-part.baseline)<Math.max(5,Math.min(10,part.h*.35))&&(Math.abs(p.baseline-part.baseline)<=2||Math.max(p.x-part.x-part.w,part.x-p.x-p.w)<150)));
      if(!row){row={baseline:part.baseline,parts:[]};rows.push(row);}row.parts.push(part);
    }
    const fields=[];
    for(const row of rows){
      row.parts.sort((a,b)=>a.x-b.x);let text='',ranges=[];
      let previous=null;
      for(const p of row.parts){if(text&&!(previous&&/[ก-๙]$/u.test(previous.text)&&/^[ก-๙]/u.test(p.text)&&p.x-previous.x-previous.w<4))text+=' ';ranges.push({p,start:text.length,end:text.length+p.text.length});text+=p.text;previous=p;}
      const matches=[...text.matchAll(labels)].filter(m=>m.index===0||/[\s._…:：/-]/u.test(text[m.index-1]));
      if(!matches.length)continue;
      const bounds=(a,b)=>{const hits=ranges.filter(r=>r.end>a&&r.start<b).map(r=>span(r.p,Math.max(0,a-r.start),Math.min(r.p.text.length,b-r.start)));return hits.length?{x:hits[0].x,w:hits.at(-1).x+hits.at(-1).w-hits[0].x}:null;};
      for(const [i,m]of matches.entries()){
        const label=bounds(m.index,m.index+m[0].length),next=i+1<matches.length?bounds(matches[i+1].index,matches[i+1].index+matches[i+1][0].length).x:width-20;
        const end=i+1<matches.length?matches[i+1].index:text.length,tail=text.slice(m.index+m[0].length,end);
        let kind=/นามสกุล|surname|last\s*name/i.test(m[0])&&!/ชื่อ/.test(m[0])?'surname':/ห้อง|ชั้น|class|room/i.test(m[0])?'room':/เลข|number|\bno\b/i.test(m[0])?'number':'name';
        const labelParts=ranges.filter(r=>r.end>m.index&&r.start<m.index+m[0].length),baseline=Math.min(...labelParts.map(r=>r.p.baseline));
        const grade=kind==='room'?tail.match(/^\s*(?:ม|ป)\s*\.?\s*\d+\s*\/\s*/u):null,gradeArea=grade?bounds(m.index+m[0].length,m.index+m[0].length+grade[0].length):null;
        const left=gradeArea?gradeArea.x+gradeArea.w:label.x+label.w;
        const runs=[...tail.matchAll(blank)],run=runs[0];let area=null;
        // Grade prefixes such as ม.5/ remain printed; only the following blank is filled.
        if(run&&/^[\s:：/-]*(?:(?:ม|ป)\.?\s*\d+\s*[/.-])?[\s:：/-]*$/u.test(tail.slice(0,run.index))){area=bounds(m.index+m[0].length+run.index,m.index+m[0].length+run.index+run[0].length);}
        const rule=lines.filter(l=>Math.abs(l.y-baseline)<12&&l.x+l.w>left+20&&l.x<next-12).sort((a,b)=>Math.abs(a.y-baseline)-Math.abs(b.y-baseline))[0];
        if(area){area={...area,y:rule?.y||row.baseline};}
        else if(rule&&!(kind==='name'&&ranges.some(r=>r.start<m.index+m[0].length&&r.end>m.index+m[0].length&&/[A-Za-zก-๙]/u.test(r.p.text.slice(m.index+m[0].length-r.start))))){
          const after=row.parts.filter(p=>p.x>=left-1&&p.x<next-5);
          const ink=after.filter(p=>p.h>4&&p.y<rule.y-5&&p.x>rule.x+3&&!/^[๐๑01._…\s-]+$/u.test(p.text));
          const prefix=tail.trim().replace(/[:：]/g,'');
          if(!ink.length&&(!prefix||/^(?:(?:ม|ป)\s*\.?\s*\d+\s*\/)?[\s๐๑01._…-]*$/u.test(prefix)||kind==='name'&&rule.x-label.x-label.w<50)){
            const x=Math.max(rule.x,left+3);area={x,y:rule.y,w:Math.min(rule.x+rule.w,next-5)-x};
          }
        }
        if(!area||area.w<20)continue;
        const printed=row.parts.filter(p=>p.x>=area.x+2&&p.x<area.x+area.w-2&&p.h>4&&p.y<area.y-5&&!/^[๐๑01._…\s–—-]+$/u.test(p.text));
        if(printed.some(p=>p.text&&!/^\d+$/.test(p.text)))continue;
        fields.push({...area,kind,fontHeight:Math.min(...labelParts.filter(r=>r.p.h>4).map(r=>r.p.h)),label:m[0].trim(),key:`${kind}:${Math.round(area.x)}:${Math.round(area.y)}`});
      }
    }
    // Separate surname fields use just the given name; combined name fields use both.
    for(const f of fields)if(f.kind==='name')f.kind=!/ชื่อ.*สกุล|full\s*name/i.test(f.label)&&fields.some(s=>s.kind==='surname'&&Math.abs(s.y-f.y)<100)?'givenName':'fullName';
    return fields;
  }
  function value(field,profile){return field.kind==='fullName'?`${profile.givenName}    ${profile.surname}`.trim():profile[field.kind]||'';}
  const api={detect,fromOCR,rules,value};root.HandwritingIdentityFields=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window==='undefined'?globalThis:window);
