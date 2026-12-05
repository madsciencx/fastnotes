// Build a .goodnotes notebook whose pages are the pages of one PDF.
// GoodNotes has no published format. This layout copies a notebook exported
// from GoodNotes 6: a ZIP of length-prefixed protobuf records (an event log)
// plus attachments/. Each page uses one PDF page as its background, the way
// GoodNotes stores an imported PDF, so the handwriting shows but is not ink.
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

  async function pageSizes(pdfBytes){
    const doc=await root.PDFLib.PDFDocument.load(pdfBytes,{ignoreEncryption:true});
    return doc.getPages().map(p=>{const {width,height}=p.getSize();return {width,height};});
  }
  // Returns a Blob holding the .goodnotes ZIP.
  async function build(pdfBytes,{title='FastNote',thumbnail=null}={}){
    const sizes=await pageSizes(pdfBytes);
    if(!sizes.length)throw Error('PDF ไม่มีหน้า');
    const replica=BigInt.asUintN(63,(BigInt(rand32())<<32n)|BigInt(rand32()));
    let clock=Date.now();
    const stamp=()=>({time:{f64:Date.now()},event:uuid(),clock:clock++});
    const docId=uuid(),coverId=uuid(),pdfId=uuid(),events=[],notes=[];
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
      notes.push(notesId);
    });
    s=stamp();
    event(docId,34,msg([[1,docId],[2,msg([[1,1],[2,register()]])],[10,s.time],[11,s.event],[13,replica],[14,s.clock],[15,SCHEMA]]));
    const files=[
      {name:'schema.pb',bytes:msg([[1,SCHEMA]])},
      {name:'document.info.pb',bytes:new Uint8Array()},
      {name:'index.events.pb',bytes:delimited(events)},
      {name:'index.notes.pb',bytes:delimited(notes.map(id=>msg([[1,id],[2,'notes/'+id]])))},
      {name:'index.attachments.pb',bytes:delimited([msg([[1,pdfId],[2,'attachments/'+pdfId]])])},
      {name:'index.search.pb',bytes:new Uint8Array()},
      ...notes.map(id=>({name:'notes/'+id,bytes:new Uint8Array()})),
      {name:'attachments/'+pdfId,bytes:pdfBytes},
      ...(thumbnail?[{name:'thumbnail.jpg',bytes:thumbnail}]:[])
    ];
    const zip=root.HandwritingExport.zipFiles(files);
    return new Blob([zip],{type:'application/octet-stream'});
  }
  root.HandwritingGoodNotes={build,nextUUID,_msg:msg};
})(typeof window!=='undefined'?window:globalThis);
