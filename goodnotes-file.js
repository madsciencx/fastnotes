// Build a .goodnotes notebook whose pages are the pages of one PDF.
// GoodNotes has no published format. This layout copies a notebook exported
// from GoodNotes 6: a ZIP of length-prefixed protobuf records (an event log)
// plus attachments/. Each page uses one PDF page as its background, the way
// GoodNotes stores an imported PDF. Handwriting goes into notes/<page> as real
// GoodNotes ink strokes, so it can be moved, recoloured or erased there.
(function(root){
  'use strict';
  const enc=new TextEncoder();
  const SCHEMA=24,UNIT=11/6; // GoodNotes page units per PDF point (834.2 ↔ 455.04 pt)
  // --- protobuf writer ---------------------------------------------------
  function varint(n){
    let v=BigInt(n);const out=[];
    do{let b=Number(v&0x7fn);v>>=7n;if(v)b|=0x80;out.push(b);}while(v);
    return out;
  }
  function concat(parts){let size=0;for(const p of parts)size+=p.length;const out=new Uint8Array(size);let o=0;for(const p of parts){out.set(p,o);o+=p.length;}return out;}
  // fields: [number, value] where value is a number/BigInt (varint), a string,
  // a Uint8Array (bytes or nested message), {f64}, or {f32}.
  function msg(fields){
    const parts=[];
    for(const [n,v]of fields){
      if(v==null)continue;
      if(typeof v==='number'||typeof v==='bigint'){parts.push(Uint8Array.from([...varint(n*8),...varint(v)]));continue;}
      if(v.f64!=null){const b=new Uint8Array(8);new DataView(b.buffer).setFloat64(0,v.f64,true);parts.push(Uint8Array.from(varint(n*8+1)),b);continue;}
      if(v.f32!=null){const b=new Uint8Array(4);new DataView(b.buffer).setFloat32(0,v.f32,true);parts.push(Uint8Array.from(varint(n*8+5)),b);continue;}
      const bytes=typeof v==='string'?enc.encode(v):v;
      parts.push(Uint8Array.from([...varint(n*8+2),...varint(bytes.length)]),bytes);
    }
    return concat(parts);
  }
  const delimited=list=>concat(list.flatMap(m=>[Uint8Array.from(varint(m.length)),m]));
  // --- ids and clocks ----------------------------------------------------
  const rand32=()=>crypto.getRandomValues(new Uint32Array(1))[0]>>>0;
  const uuid=()=>crypto.randomUUID().toUpperCase();
  // A page's notes file id is the page id plus one (seen in every sample page).
  function nextUUID(id){
    const hex=(BigInt('0x'+id.replace(/-/g,''))+1n).toString(16).toUpperCase().padStart(32,'0').slice(-32);
    return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
  }
  const register=()=>msg([[1,1],[2,rand32()]]);
  const lww=value=>msg([[1,value],[2,register()]]);
  const rgba=(r,g,b,a)=>msg([[1,{f32:r}],[2,{f32:g}],[3,{f32:b}],[4,{f32:a}]]);

  // --- ink strokes -------------------------------------------------------
  // A stroke body is Apple LZ4 ('bv41' blocks) around a "tpl" image with the
  // signature below: kind, width, segment kinds (0 move, 1 quadratic), the
  // start point, the quadratic (control, end) pairs, a flag, and no pressure.
  const TPL_FORMAT='vuA(v)A(S(uu))A(S(uuuu))vA(f)';
  function tplStroke(stroke){
    const n=stroke.curves.length,size=8+TPL_FORMAT.length+1+2+4+4+2*(n+1)+4+8+4+16*n+2+4;
    const b=new Uint8Array(size),v=new DataView(b.buffer);let o=0;
    b.set(enc.encode('tpl'),0);o=4;v.setUint32(o,size,true);o+=4;b.set(enc.encode(TPL_FORMAT),o);o+=TPL_FORMAT.length+1;
    v.setUint16(o,2,true);o+=2;v.setFloat32(o,stroke.width,true);o+=4;
    v.setUint32(o,n+1,true);o+=4;v.setUint16(o,0,true);o+=2;for(let i=0;i<n;i++){v.setUint16(o,1,true);o+=2;}
    v.setUint32(o,1,true);o+=4;v.setFloat32(o,stroke.start[0],true);v.setFloat32(o+4,stroke.start[1],true);o+=8;
    v.setUint32(o,n,true);o+=4;for(const c of stroke.curves){for(const value of c){v.setFloat32(o,value,true);o+=4;}}
    v.setUint16(o,1,true);o+=2;v.setUint32(o,0,true);o+=4;
    return b;
  }
  // One LZ4 block holding only literals: valid input for Apple's decoder.
  function bv41(raw){
    const head=[],n=raw.length;
    if(n<15)head.push(n<<4);else{head.push(0xf0);let rest=n-15;while(rest>=255){head.push(255);rest-=255;}head.push(rest);}
    const block=concat([Uint8Array.from(head),raw]),out=new Uint8Array(12+block.length+4),v=new DataView(out.buffer);
    out.set(enc.encode('bv41'),0);v.setUint32(4,n,true);v.setUint32(8,block.length,true);out.set(block,12);out.set(enc.encode('bv4$'),12+block.length);
    return out;
  }
  // SVG path data -> strokes made of quadratic curves, through `map` (x,y)->[x,y].
  function pathStrokes(d,map){
    const tokens=String(d).match(/[MmLlHhVvCcQqZz]|[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/g)||[],strokes=[];
    let i=0,cmd='',x=0,y=0,sx=0,sy=0,current=null;
    const num=()=>Number(tokens[i++]),mid=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
    const quad=(c,e)=>{current.curves.push([...map(...c),...map(...e)]);};
    const line=(p0,p1)=>quad(mid(p0,p1),p1);
    const cubic=(p0,c1,c2,p3)=>{
      // Split at t=.5 and fit one quadratic to each half.
      const m01=mid(p0,c1),m12=mid(c1,c2),m23=mid(c2,p3),a=mid(m01,m12),b=mid(m12,m23),m=mid(a,b);
      const fit=(q0,q1,q2,q3)=>[(3*(q1[0]+q2[0])-q0[0]-q3[0])/4,(3*(q1[1]+q2[1])-q0[1]-q3[1])/4];
      quad(fit(p0,m01,a,m),m);quad(fit(m,b,m23,p3),p3);
    };
    const begin=()=>{current={start:map(x,y),curves:[]};strokes.push(current);};
    while(i<tokens.length){
      if(/^[A-Za-z]$/.test(tokens[i]))cmd=tokens[i++];
      const rel=cmd===cmd.toLowerCase(),C=cmd.toUpperCase(),ox=rel?x:0,oy=rel?y:0;
      if(C==='Z'){if(current&&(x!==sx||y!==sy))line([x,y],[sx,sy]);x=sx;y=sy;continue;}
      if(C==='M'){x=ox+num();y=oy+num();sx=x;sy=y;begin();cmd=rel?'l':'L';continue;}
      if(!current)begin();
      if(C==='L'){const p=[ox+num(),oy+num()];line([x,y],p);[x,y]=p;}
      else if(C==='H'){const p=[ox+num(),y];line([x,y],p);[x,y]=p;}
      else if(C==='V'){const p=[x,oy+num()];line([x,y],p);[x,y]=p;}
      else if(C==='C'){const c1=[ox+num(),oy+num()],c2=[ox+num(),oy+num()],p=[ox+num(),oy+num()];cubic([x,y],c1,c2,p);[x,y]=p;}
      else if(C==='Q'){const c=[ox+num(),oy+num()],p=[ox+num(),oy+num()];quad(c,p);[x,y]=p;}
      else i++;
    }
    return strokes.filter(s=>s.curves.length);
  }
  const apply=(m,x,y)=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];
  // Ink captured from the PDF export (see HandwritingExport.captureInk) ->
  // strokes per output page, in GoodNotes units (top-left origin).
  function inkToStrokes(items,pdfPages){
    const vector=root.HandwritingVectorInk,perPage=new Map();
    for(const item of items){
      const index=pdfPages.indexOf(item.page);if(index<0)continue;
      const box=item.page.getMediaBox(),place=vector.placementMatrix(item.parsed.viewBox,item.placement);
      for(const path of item.parsed.paths){
        const hex=path.ink.match(/^#([\da-f]{6})$/i)?.[1];if(!hex)continue;
        const m=vector.multiply(place,path.matrix),scale=Math.sqrt(Math.abs(m[0]*m[3]-m[1]*m[2]));
        const map=(x,y)=>{const [px,py]=apply(m,x,y);return [(px-box.x)*UNIT,(box.y+box.height-py)*UNIT];};
        const color=[0,2,4].map(k=>parseInt(hex.slice(k,k+2),16)/255);
        for(const stroke of pathStrokes(path.d,map)){
          stroke.width=path.width*scale*UNIT;stroke.color=[...color,1];
          if(!perPage.has(index))perPage.set(index,[]);perPage.get(index).push(stroke);
        }
      }
    }
    return perPage;
  }
  function notesFile(strokes,replica,counter){
    const out=[];
    for(const stroke of strokes){
      const id=uuid(),version=msg([[1,2],[2,rand32()]]);
      out.push(msg([[1,id],[2,version],[8,replica],[9,counter.next++],[14,5381],[16,SCHEMA]]));
      // proto3 leaves zero colour channels out, as GoodNotes does.
      const color=msg(stroke.color.map((c,k)=>[k+1,c?{f32:c}:null]));
      out.push(msg([[7,msg([[1,id],[2,bv41(tplStroke(stroke))],[4,color],[6,new Uint8Array()],[7,msg([[1,msg([[1,1+rand32()%199],[2,rand32()]])]])],[9,new Uint8Array()],[15,version],[20,new Uint8Array()],[21,SCHEMA]])]]));
    }
    return delimited(out);
  }
  async function pageSizes(pdfBytes){
    const doc=await root.PDFLib.PDFDocument.load(pdfBytes,{ignoreEncryption:true});
    return doc.getPages().map(p=>{const {width,height}=p.getSize();return {width,height};});
  }
  // Returns a Blob holding the .goodnotes ZIP.
  async function build(pdfBytes,{title='FastNote',thumbnail=null,strokes=new Map()}={}){
    const sizes=await pageSizes(pdfBytes);
    if(!sizes.length)throw Error('PDF ไม่มีหน้า');
    const replica=BigInt.asUintN(63,(BigInt(rand32())<<32n)|BigInt(rand32()));
    let clock=Date.now();
    const stamp=()=>({time:{f64:Date.now()},event:uuid(),clock:clock++});
    const docId=uuid(),coverId=uuid(),pdfId=uuid(),events=[],notes=[],counter={next:1000};
    const event=(id,type,body)=>events.push(msg([[1,id],[type,body]]));
    let s=stamp();
    event(docId,30,msg([[1,docId],[2,lww(title)],[3,lww(coverId)],[6,lww('P')],[7,lww(coverId)],[9,'th_TH'],[10,s.time],[11,s.event],[13,replica],[14,s.clock],[17,new Uint8Array()],[18,new Uint8Array()],[19,msg([[2,register()]])],[20,SCHEMA]]));
    s=stamp();
    event(pdfId,6,msg([[1,pdfId],[2,pdfId],[5,pdfBytes.length],[6,docId],[10,s.time],[11,s.event],[12,new Uint8Array()],[14,replica],[15,s.clock],[16,SCHEMA]]));
    sizes.forEach((size,i)=>{
      const templateId=uuid(),pageId=uuid(),notesId=nextUUID(pageId);
      s=stamp();
      event(templateId,2,msg([[1,docId],[2,templateId],[4,pdfId],[5,i+1],[6,1],[8,msg([[1,{f32:size.width*UNIT}],[2,{f32:size.height*UNIT}]])],[10,s.time],[11,s.event],[13,msg([[1,1],[2,register()]])],[15,replica],[16,s.clock],[17,msg([[2,register()]])],[19,msg([[2,register()]])],[21,SCHEMA]]));
      s=stamp();
      // Pages sort by this fractional-index string.
      const order='A'+String(i+1).padStart(5,'0');
      event(pageId,54,msg([[1,docId],[2,pageId],[3,lww(templateId)],[4,lww(order)],[10,s.time],[11,s.event],[13,replica],[14,s.clock],[15,SCHEMA],[17,msg([[1,msg([[2,msg([[1,rgba(.8667,.8667,.8667,1)],[2,rgba(1,1,1,1)]])]])],[2,register()]])]]));
      s=stamp();
      event(notesId,102,msg([[1,notesId],[10,s.time],[11,s.event],[13,replica],[14,s.clock],[15,SCHEMA],[16,docId]]));
      notes.push({id:notesId,bytes:notesFile(strokes.get(i)||[],replica,counter)});
    });
    s=stamp();
    event(docId,34,msg([[1,docId],[2,msg([[1,1],[2,register()]])],[10,s.time],[11,s.event],[13,replica],[14,s.clock],[15,SCHEMA]]));
    const files=[
      {name:'schema.pb',bytes:msg([[1,SCHEMA]])},
      {name:'document.info.pb',bytes:new Uint8Array()},
      {name:'index.events.pb',bytes:delimited(events)},
      {name:'index.notes.pb',bytes:delimited(notes.map(n=>msg([[1,n.id],[2,'notes/'+n.id]])))},
      {name:'index.attachments.pb',bytes:delimited([msg([[1,pdfId],[2,'attachments/'+pdfId]])])},
      {name:'index.search.pb',bytes:new Uint8Array()},
      ...notes.map(n=>({name:'notes/'+n.id,bytes:n.bytes})),
      {name:'attachments/'+pdfId,bytes:pdfBytes},
      ...(thumbnail?[{name:'thumbnail.jpg',bytes:thumbnail}]:[])
    ];
    const zip=root.HandwritingExport.zipFiles(files);
    return new Blob([zip],{type:'application/octet-stream'});
  }
  root.HandwritingGoodNotes={build,inkToStrokes,pathStrokes,nextUUID,_msg:msg};
})(typeof window!=='undefined'?window:globalThis);
