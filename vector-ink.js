/* Preserve the engine's Bezier strokes in PDF. This reads only our generated
   SVG markup; imported documents are never interpreted as drawing commands. */
(function(root){
  'use strict';
  const IDENTITY=[1,0,0,1,0,0];
  const numbers=s=>(String(s).match(/[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi)||[]).map(Number);
  const attributes=tag=>Object.fromEntries(Array.from(tag.matchAll(/([\w:-]+)="([^"]*)"/g),m=>[m[1],m[2]]));
  function multiply(a,b){return [a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];}
  function transform(value=''){
    let matrix=IDENTITY;
    for(const match of value.matchAll(/(matrix|translate|scale|rotate)\(([^)]*)\)/g)){
      const n=numbers(match[2]);let next;
      if(match[1]==='matrix')next=n;
      if(match[1]==='translate')next=[1,0,0,1,n[0],n[1]||0];
      if(match[1]==='scale')next=[n[0],0,0,n[1]??n[0],0,0];
      if(match[1]==='rotate'){const a=n[0]*Math.PI/180,c=Math.cos(a),s=Math.sin(a),x=n[1]||0,y=n[2]||0;next=[c,s,-s,c,x-c*x+s*y,y-s*x-c*y];}
      if(next?.length!==6||next.some(v=>!Number.isFinite(v)))throw Error('Invalid handwriting transform');
      matrix=multiply(matrix,next);
    }
    return matrix;
  }
  function parse(svg){
    const clips=new Map();
    for(const match of svg.matchAll(/<clipPath\b([^>]*)>\s*<rect\b([^>]*)\/>\s*<\/clipPath>/g)){
      const a=attributes(match[1]),r=attributes(match[2]);clips.set(a.id,[Number(r.x||0),Number(r.y||0),Number(r.width),Number(r.height)]);
    }
    const stack=[{matrix:IDENTITY,clips:[],stroke:'none',width:0,hidden:false}],paths=[];
    let viewBox;
    for(const match of svg.matchAll(/<\/?[\w:-]+\b[^>]*>/g)){
      const tag=match[0],name=tag.match(/^<\/?([\w:-]+)/)[1];
      if(tag.startsWith('</')){if(['svg','g','defs','clipPath'].includes(name))stack.pop();continue;}
      const a=attributes(tag),parent=stack[stack.length-1];
      const state={...parent,matrix:multiply(parent.matrix,transform(a.transform)),clips:parent.clips,stroke:a.stroke??parent.stroke,width:a['stroke-width']===undefined?parent.width:Number(a['stroke-width']),hidden:parent.hidden||name==='defs'||name==='clipPath'};
      if(name==='svg'){viewBox=numbers(a.viewBox);if(viewBox.length!==4||viewBox[2]<=0||viewBox[3]<=0)throw Error('Invalid handwriting viewBox');}
      if(a['clip-path']){const id=a['clip-path'].match(/^url\(#([^)]*)\)$/)?.[1],rect=clips.get(id);if(!rect)throw Error('Invalid handwriting clip');state.clips=[...parent.clips,{rect,matrix:state.matrix}];}
      if(name==='path'&&!state.hidden&&state.stroke!=='none'&&state.width>0)paths.push({d:a.d,matrix:state.matrix,clips:state.clips,ink:state.stroke,width:state.width});
      if(['svg','g','defs','clipPath'].includes(name)&&!tag.endsWith('/>'))stack.push(state);
    }
    if(!viewBox)throw Error('Missing handwriting SVG');
    // Unsupported font glyphs retain their browser font rendering. Only these
    // text nodes need a transparent raster layer; pen strokes stay vectors.
    return {viewBox,paths,fallback:/<text\b/.test(svg)?svg.replace(/<path\b[^>]*\/>/g,''):null};
  }
  function placementMatrix(viewBox,p){
    const [x,y,w,h]=viewBox,a=p.angle*Math.PI/180,c=Math.cos(a),s=Math.sin(a),sx=p.width/w,sy=p.height/h;
    return [c*sx,s*sx,s*sy,-c*sy,p.x-c*sx*x-s*sy*(y+h),p.y-s*sx*x+c*sy*(y+h)];
  }
  function rectangleClip(page,L,rect,matrix=IDENTITY){
    const [x,y,w,h]=rect,point=(x,y)=>[matrix[0]*x+matrix[2]*y+matrix[4],matrix[1]*x+matrix[3]*y+matrix[5]];
    page.pushOperators(L.moveTo(...point(x,y)),L.lineTo(...point(x+w,y)),L.lineTo(...point(x+w,y+h)),L.lineTo(...point(x,y+h)),L.closePath(),L.clip(),L.endPath());
  }
  function draw(page,parsed,placement,L){
    page.pushOperators(L.pushGraphicsState(),L.concatTransformationMatrix(...placementMatrix(parsed.viewBox,placement)));
    try{
      rectangleClip(page,L,parsed.viewBox);
      for(const path of parsed.paths){
        const hex=path.ink.match(/^#([\da-f]{6})$/i)?.[1];if(!hex)throw Error('Invalid handwriting ink');
        page.pushOperators(L.pushGraphicsState());
        try{
          for(const clip of path.clips)rectangleClip(page,L,clip.rect,clip.matrix);
          page.pushOperators(L.concatTransformationMatrix(...path.matrix),L.setLineJoin(L.LineJoinStyle.Round),L.concatTransformationMatrix(1,0,0,-1,0,0));
          // drawSvgPath flips SVG's y axis internally. The preceding flip keeps
          // the original engine coordinates and shared stroke widths intact.
          page.drawSvgPath(path.d,{x:0,y:0,borderColor:L.rgb(parseInt(hex.slice(0,2),16)/255,parseInt(hex.slice(2,4),16)/255,parseInt(hex.slice(4,6),16)/255),borderWidth:path.width,borderLineCap:L.LineCapStyle.Round});
        }finally{page.pushOperators(L.popGraphicsState());}
      }
    }finally{page.pushOperators(L.popGraphicsState());}
  }
  const api={parse,draw,multiply,placementMatrix};root.HandwritingVectorInk=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
