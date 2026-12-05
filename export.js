/* Export the visible layout without guides. PDF pen strokes remain vectors;
   PNG renders SVG directly at the requested pixel dimensions. */
(function(root){
  'use strict';
  const enc=new TextEncoder();
  function pageIndices(selection,total){
    if(!Number.isInteger(total)||total<1)throw Error('ไม่มีหน้าสำหรับส่งออก');
    const indices=selection===undefined?Array.from({length:total},(_,i)=>i):selection;
    if(!Array.isArray(indices)||!indices.length||indices.some(i=>!Number.isInteger(i)||i<0||i>=total))throw Error(`เลือกหน้าได้ตั้งแต่ 1 ถึง ${total}`);
    return [...new Set(indices)].sort((a,b)=>a-b);
  }
  function parsePages(text,total){
    const input=String(text).trim().replace(/[๐-๙]/g,c=>String(c.charCodeAt(0)-0x0e50)).replace(/[–—]/g,'-');
    if(!input)throw Error('ระบุเลขหน้าที่ต้องการ เช่น 1, 3-5');
    const indices=[];
    for(const part of input.split(/[,，]/)){
      const match=part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
      if(!match)throw Error('ใช้เลขหน้าและช่วงหน้า เช่น 1, 3-5');
      const first=Number(match[1]),last=Number(match[2]||match[1]);
      if(first<1||last<first||last>total)throw Error(`เลือกหน้าได้ตั้งแต่ 1 ถึง ${total} โดยเรียงช่วงจากน้อยไปมาก`);
      for(let n=first;n<=last;n++)indices.push(n-1);
    }
    return pageIndices(indices,total);
  }
  function keepPDFPages(doc,selection){
    const indices=pageIndices(selection,doc.getPageCount()),keep=new Set(indices);
    for(let i=doc.getPageCount()-1;i>=0;i--)if(!keep.has(i))doc.removePage(i);
    return doc;
  }
  const join=chunks=>{const bytes=new Uint8Array(chunks.reduce((n,b)=>n+b.length,0));let p=0;for(const b of chunks){bytes.set(b,p);p+=b.length;}return bytes;};
  async function pageCanvas(svg,scale=3,transparent=false){
    const tag=svg.match(/^<svg\b[^>]*>/)?.[0],width=Number(tag?.match(/\bwidth="([\d.]+)"/)?.[1]),height=Number(tag?.match(/\bheight="([\d.]+)"/)?.[1]);
    const target=width>0&&height>0?{width:Math.ceil(width*scale),height:Math.ceil(height*scale)}:null;
    // Set the SVG image's own rasterization viewport before decoding, rather
    // than stretching a small decoded image onto a larger export canvas.
    const raster=target?svg.replace(tag,tag.replace(/\bwidth="[^"]*"/,`width="${target.width}"`).replace(/\bheight="[^"]*"/,`height="${target.height}"`)):svg;
    const url=URL.createObjectURL(new Blob([raster],{type:'image/svg+xml;charset=utf-8'}));
    const image=new Image();try{await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(Error('ไม่สามารถเตรียมภาพหน้ากระดาษ'));image.src=url;});const canvas=document.createElement('canvas');canvas.width=target?.width??Math.ceil(image.naturalWidth*scale);canvas.height=target?.height??Math.ceil(image.naturalHeight*scale);const ctx=canvas.getContext('2d');ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';if(!transparent){ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);}ctx.drawImage(image,0,0,canvas.width,canvas.height);return canvas;}finally{URL.revokeObjectURL(url);}
  }
  // While a sink is set, vector pen strokes are handed to it instead of being
  // drawn (the GoodNotes export turns them into ink). Rotated pages keep them.
  let inkSink=null;
  const captureInk=sink=>{inkSink=sink||null;};
  async function drawPDFInk(doc,page,svg,placement){
    const vector=root.HandwritingVectorInk,parsed=vector?.parse(svg);
    if(parsed&&inkSink&&!(page.getRotation?.().angle%360))inkSink.push({page,parsed,placement});
    else if(parsed)vector.draw(page,parsed,placement,root.PDFLib);
    const fallback=parsed?parsed.fallback:svg;
    if(fallback){const canvas=await pageCanvas(fallback,3,true);try{const blob=await canvasBlob(canvas,'image/png'),image=await doc.embedPng(await blob.arrayBuffer());page.drawImage(image,{...placement,rotate:root.PDFLib.degrees(placement.angle)});}finally{canvas.width=canvas.height=1;}}
  }
  const canvasBlob=(canvas,type,quality)=>new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('บันทึกภาพไม่สำเร็จ')),type,quality));
  function pdfDocument(images){
    const chunks=[enc.encode('%PDF-1.4\n% handwriting studio\n')],offsets=[0];let length=chunks[0].length;
    const append=b=>{chunks.push(b);length+=b.length;};
    const object=(id,body)=>{offsets[id]=length;append(enc.encode(`${id} 0 obj\n${body}\nendobj\n`));};
    const stream=(id,dictionary,bytes)=>{offsets[id]=length;append(enc.encode(`${id} 0 obj\n<< ${dictionary} /Length ${bytes.length} >>\nstream\n`));append(bytes);append(enc.encode('\nendstream\nendobj\n'));};
    object(1,'<< /Type /Catalog /Pages 2 0 R >>');
    object(2,`<< /Type /Pages /Count ${images.length} /Kids [${images.map((_,i)=>`${3+i*3} 0 R`).join(' ')}] >>`);
    images.forEach((image,i)=>{const id=3+i*3;object(id,`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im0 ${id+1} 0 R >> >> /Contents ${id+2} 0 R >>`);stream(id+1,`/Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode`,image.bytes);stream(id+2,'',enc.encode('q\n595.28 0 0 841.89 0 0 cm\n/Im0 Do\nQ'));});
    const xref=length,count=3+images.length*3;
    append(enc.encode(`xref\n0 ${count}\n0000000000 65535 f \n${offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`));
    return new Blob(chunks,{type:'application/pdf'});
  }
  const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
  function crc32(bytes){let crc=0xffffffff;for(const n of bytes)crc=crcTable[(crc^n)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;}
  function zipFiles(files){
    const chunks=[],central=[];let offset=0,centralSize=0;const now=new Date();const time=(now.getHours()<<11)|(now.getMinutes()<<5)|(now.getSeconds()>>1);const date=((now.getFullYear()-1980)<<9)|((now.getMonth()+1)<<5)|now.getDate();
    for(const file of files){const name=enc.encode(file.name),crc=crc32(file.bytes);const local=new Uint8Array(30+name.length),lv=new DataView(local.buffer);lv.setUint32(0,0x04034b50,true);lv.setUint16(4,20,true);lv.setUint16(6,0x800,true);lv.setUint16(10,time,true);lv.setUint16(12,date,true);lv.setUint32(14,crc,true);lv.setUint32(18,file.bytes.length,true);lv.setUint32(22,file.bytes.length,true);lv.setUint16(26,name.length,true);local.set(name,30);chunks.push(local,file.bytes);
      const header=new Uint8Array(46+name.length),v=new DataView(header.buffer);v.setUint32(0,0x02014b50,true);v.setUint16(4,20,true);v.setUint16(6,20,true);v.setUint16(8,0x800,true);v.setUint16(12,time,true);v.setUint16(14,date,true);v.setUint32(16,crc,true);v.setUint32(20,file.bytes.length,true);v.setUint32(24,file.bytes.length,true);v.setUint16(28,name.length,true);v.setUint32(42,offset,true);header.set(name,46);central.push(header);centralSize+=header.length;offset+=local.length+file.bytes.length;
    }
    const end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,files.length,true);v.setUint16(10,files.length,true);v.setUint32(12,centralSize,true);v.setUint32(16,offset,true);return new Blob([...chunks,...central,end],{type:'application/zip'});
  }
  async function exportDocument(doc,type,onProgress=()=>{},selection){
    const images=[],files=[],indices=pageIndices(selection,doc.pages.length),highlights=root.HandwritingHighlighter?.snapshot('blank')||[];
    if(type==='pdf'&&root.HandwritingVectorInk&&root.PDFLib){
      const pdf=await root.PDFLib.PDFDocument.create();
      for(const [position,i]of indices.entries()){
        onProgress(position+1,indices.length);
        const source=doc.pages[i],page=pdf.addPage([595.28,841.89]),placement={x:0,y:0,width:595.28,height:841.89,angle:0};
        if(doc.cfg.includePaper){
          const svg=root.HandwritingEngine.pageSVG({...source,lines:[]},doc,{paper:true}),canvas=await pageCanvas(svg);
          try{const blob=await canvasBlob(canvas,'image/png'),image=await pdf.embedPng(await blob.arrayBuffer());page.drawImage(image,{x:0,y:0,width:595.28,height:841.89});}finally{canvas.width=canvas.height=1;}
        }
        await drawPDFInk(pdf,page,root.HandwritingEngine.pageSVG(source,doc,{paper:false,background:false}),placement);
        if(highlights.some(s=>s.page===i)){
          const canvas=document.createElement('canvas');canvas.width=Math.ceil(source.width*3);canvas.height=Math.ceil(source.height*3);
          try{root.HandwritingHighlighter.drawCanvas(canvas.getContext('2d'),highlights,i,3);const blob=await canvasBlob(canvas,'image/png'),image=await pdf.embedPng(await blob.arrayBuffer());page.drawImage(image,{x:0,y:0,width:595.28,height:841.89,blendMode:root.PDFLib.BlendMode.Multiply});}finally{canvas.width=canvas.height=1;}
        }
      }
      return {blob:new Blob([await pdf.save()],{type:'application/pdf'}),name:`handwriting-${new Date().toISOString().slice(0,10)}.pdf`,count:indices.length,pdfPages:pdf.getPages()};
    }
    for(const [position,i]of indices.entries()){
      onProgress(position+1,indices.length);
      const svg=root.HandwritingEngine.pageSVG(doc.pages[i],doc,{paper:doc.cfg.includePaper});const canvas=await pageCanvas(svg);root.HandwritingHighlighter?.drawCanvas(canvas.getContext('2d'),highlights,i,3);
      if(type==='pdf'){const blob=await canvasBlob(canvas,'image/jpeg',.96);images.push({width:canvas.width,height:canvas.height,bytes:new Uint8Array(await blob.arrayBuffer())});}
      else{const blob=await canvasBlob(canvas,'image/png');files.push({name:`handwriting-${String(i+1).padStart(2,'0')}.png`,bytes:new Uint8Array(await blob.arrayBuffer())});}
      canvas.width=1;canvas.height=1;
    }
    const date=new Date().toISOString().slice(0,10);
    if(type==='pdf')return {blob:pdfDocument(images),name:`handwriting-${date}.pdf`,count:indices.length};
    if(files.length===1)return {blob:new Blob([files[0].bytes],{type:'image/png'}),name:`handwriting-${date}.png`,count:1};
    return {blob:zipFiles(files),name:`handwriting-${date}.zip`,count:indices.length};
  }
  function createShareFile(output,FileType=root.File){
    if(typeof FileType!=='function')return null;
    try{return new FileType([output.blob],output.name,{type:output.blob.type||({'pdf':'application/pdf','png':'image/png','zip':'application/zip'}[output.name.split('.').pop().toLowerCase()]||'application/octet-stream')});}catch{return null;}
  }
  function canShareFile(file,nav=root.navigator){
    try{return !!file&&typeof nav?.share==='function'&&typeof nav?.canShare==='function'&&nav.canShare({files:[file]});}catch{return false;}
  }
  const api={exportDocument,pdfDocument,zipFiles,pageCanvas,canvasBlob,pageIndices,parsePages,keepPDFPages,createShareFile,canShareFile,drawPDFInk,captureInk};
  root.HandwritingExport=api;
  if(typeof module!=='undefined'&&module.exports)module.exports={...api,crc32};
})(typeof window!=='undefined'?window:globalThis);
