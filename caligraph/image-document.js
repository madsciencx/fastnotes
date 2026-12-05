(function(root){
  'use strict';
  const scripts=new Map(),MAX_PIXELS=40000000,MAX_PAGES=100;
  function kind(file,bytes){
    if(bytes&&String.fromCharCode(...bytes.slice(0,5))==='%PDF-')return 'pdf';
    const ext=String(file.name||'').split('.').pop().toLowerCase(),type=String(file.type||'').toLowerCase();
    if(ext==='pdf'||type==='application/pdf')return 'pdf';
    if(['heic','heif','hif'].includes(ext)||/image\/hei[cf]/.test(type))return 'heic';
    if(['tif','tiff'].includes(ext)||type==='image/tiff'||bytes&&(bytes[0]===73&&bytes[1]===73&&bytes[2]===42||bytes[0]===77&&bytes[1]===77&&bytes[3]===42))return 'tiff';
    if(type.startsWith('image/')||['jpg','jpeg','jpe','jfif','png','webp','gif','bmp','dib','svg','avif','ico','apng'].includes(ext))return 'image';
    throw Error('ไฟล์นี้ยังเปิดไม่ได้ กรุณาเลือก PDF หรือไฟล์ภาพ');
  }
  function dimensions(width,height,orientation=1){
    if(!Number.isFinite(width)||!Number.isFinite(height)||width<1||height<1||width*height>MAX_PIXELS)throw Error('ภาพใหญ่เกิน 40 ล้านพิกเซล กรุณาลดขนาดก่อนเปิด');
    const ratio=Math.min(1,8192/width,8192/height,Math.sqrt(12000000/(width*height))),w=Math.max(1,Math.round(width*ratio)),h=Math.max(1,Math.round(height*ratio));
    return {w,h,width:orientation>=5&&orientation<=8?h:w,height:orientation>=5&&orientation<=8?w:h};
  }
  function directRaster(bytes){
    const v=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
    if(bytes.length>24&&[137,80,78,71,13,10,26,10].every((n,i)=>bytes[i]===n)){
      const width=v.getUint32(16),height=v.getUint32(20);
      for(let i=8;i+12<=bytes.length;){const length=v.getUint32(i),type=String.fromCharCode(...bytes.subarray(i+4,i+8));if(length>bytes.length-i-12)return null;if(type==='eXIf'||type==='acTL')return null;i+=length+12;}
      const size=dimensions(width,height);return size.width===width&&size.height===height?{type:'png',width,height}:null;
    }
    if(bytes.length>4&&bytes[0]===255&&bytes[1]===216){
      let width,height;
      for(let i=2;i+4<=bytes.length;){
        if(bytes[i++]!==255)return null;while(bytes[i]===255)i++;const marker=bytes[i++];if(marker===218||marker===217)break;
        if(marker===1||marker>=208&&marker<=215)continue;const length=v.getUint16(i);if(length<2||i+length>bytes.length)return null;
        if(marker===225&&String.fromCharCode(...bytes.subarray(i+2,i+8))==='Exif\0\0')return null;
        if([192,193,194].includes(marker)&&length>=8){height=v.getUint16(i+3);width=v.getUint16(i+5);}i+=length;
      }
      if(width&&height){const size=dimensions(width,height);if(size.width===width&&size.height===height)return {type:'jpg',width,height};}
    }
    return null;
  }
  function loadScript(name){
    if(!scripts.has(name))scripts.set(name,new Promise((resolve,reject)=>{
      const script=document.createElement('script');script.src=new URL('../vendor/image-decoders/'+name,document.baseURI).href;
      script.onload=resolve;script.onerror=()=>{scripts.delete(name);script.remove();reject(Error('เปิดตัวอ่านภาพไม่สำเร็จ ลองเปิดไฟล์อีกครั้ง'));};document.head.append(script);
    }));return scripts.get(name);
  }
  async function nativeImage(blob){
    if(root.createImageBitmap){try{return await root.createImageBitmap(blob,{imageOrientation:'from-image'});}catch{}}
    const url=URL.createObjectURL(blob),image=new Image();
    try{await new Promise((resolve,reject)=>{image.onload=resolve;image.onerror=()=>reject(Error('ภาพนี้เปิดไม่ได้ หรือรูปแบบนี้ยังไม่รองรับ กรุณาแปลงเป็น PNG/JPG'));image.src=url;});return image;}
    finally{URL.revokeObjectURL(url);}
  }
  function canvasImage(image,width,height,orientation=1){
    const size=dimensions(width,height,orientation),canvas=document.createElement('canvas');canvas.width=size.width;canvas.height=size.height;
    const ctx=canvas.getContext('2d');
    const transforms={2:[-1,0,0,1,size.w,0],3:[-1,0,0,-1,size.w,size.h],4:[1,0,0,-1,0,size.h],5:[0,1,1,0,0,0],6:[0,1,-1,0,size.h,0],7:[0,-1,-1,0,size.h,size.w],8:[0,-1,1,0,0,size.w]};
    if(transforms[orientation])ctx.setTransform(...transforms[orientation]);ctx.drawImage(image,0,0,size.w,size.h);return canvas;
  }
  async function* frames(file,bytes,type){
    if(type==='tiff'){
      await loadScript('pako_inflate.min.js');await loadScript('UTIF.js');
      const buffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),ifds=root.UTIF.decode(buffer).filter(ifd=>ifd.t256?.[0]&&ifd.t257?.[0]);
      if(!ifds.length||ifds.length>MAX_PAGES)throw Error('TIFF ต้องมีภาพ 1–100 หน้า กรุณาแยกไฟล์ก่อน');
      for(const ifd of ifds){
        dimensions(ifd.t256[0],ifd.t257[0]);root.UTIF.decodeImage(buffer,ifd,ifds);
        const rgba=root.UTIF.toRGBA8(ifd),source=document.createElement('canvas');source.width=ifd.width;source.height=ifd.height;
        try{source.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba),ifd.width,ifd.height),0,0);yield canvasImage(source,ifd.width,ifd.height,ifd.t274?.[0]||1);}
        finally{source.width=source.height=1;ifd.data=null;}
      }return;
    }
    let images=[file];
    if(type==='heic'){
      // Prefer the device decoder (including its orientation) when available.
      try{const image=await nativeImage(file);try{yield canvasImage(image,image.width||image.naturalWidth,image.height||image.naturalHeight);}finally{image.close?.();}return;}catch(error){if(error.message?.startsWith('ภาพใหญ่'))throw error;}
      await loadScript('heic2any.min.js');
      try{const converted=await root.heic2any({blob:file,toType:'image/png',multiple:true});images=Array.isArray(converted)?converted:[converted];}
      catch{throw Error('เปิดภาพ HEIC/HEIF นี้ไม่ได้ กรุณาส่งออกจากแอปรูปภาพเป็น JPG/PNG');}
      if(images.length>MAX_PAGES)throw Error('ภาพมีเกิน 100 หน้า กรุณาแยกไฟล์ก่อน');
    }
    for(const blob of images){const image=await nativeImage(blob);try{yield canvasImage(image,image.width||image.naturalWidth,image.height||image.naturalHeight);}finally{image.close?.();}}
  }
  async function toPDF(file,bytes,onProgress=()=>{}){
    const type=kind(file,bytes);if(type==='pdf')return {bytes,kind:'pdf',note:''};
    const doc=await root.PDFLib.PDFDocument.create();let count=0;
    // Ordinary still images already have a PDF-compatible encoding. Avoid
    // decoding and PNG-encoding them again; rotated/animated/large images use
    // the existing normalization path below.
    const direct=type==='image'&&directRaster(bytes);
    if(direct){
      let image;try{image=await doc[direct.type==='png'?'embedPng':'embedJpg'](bytes);}catch{}
      if(image){onProgress(1);const scale=Math.min(.75,14400/direct.width,14400/direct.height),page=doc.addPage([direct.width*scale,direct.height*scale]);page.drawImage(image,{x:0,y:0,width:page.getWidth(),height:page.getHeight()});return {bytes:await doc.save(),kind:'image',note:''};}
    }
    for await(const canvas of frames(file,bytes,type)){
      try{
        onProgress(++count);const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('สร้างภาพไม่สำเร็จ')),'image/png'));
        const image=await doc.embedPng(await blob.arrayBuffer()),scale=Math.min(.75,14400/canvas.width,14400/canvas.height),page=doc.addPage([canvas.width*scale,canvas.height*scale]);
        page.drawImage(image,{x:0,y:0,width:page.getWidth(),height:page.getHeight()});
      }finally{canvas.width=canvas.height=1;}
    }
    if(!count)throw Error('ไม่พบภาพในไฟล์นี้');
    return {bytes:await doc.save(),kind:'image',note:/\.(gif|apng)$/i.test(file.name)||file.type==='image/gif'?'ภาพเคลื่อนไหวใช้เฟรมแรก':''};
  }
  const api={kind,dimensions,directRaster,toPDF};root.HandwritingImageDocument=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
