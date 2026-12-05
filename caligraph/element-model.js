(function(root){
  'use strict';
  const E=()=>root.HandwritingEngine||(typeof require==='function'?require('./engine.js'):null);
  function reconcile(context,text){
    context.offsets ||= {};
    if(context.text===text)return false;
    const old=context.text||'',delta=text.length-old.length;
    let prefix=0,suffix=0;
    while(prefix<Math.min(old.length,text.length)&&old[prefix]===text[prefix])prefix++;
    while(suffix<Math.min(old.length,text.length)-prefix&&old[old.length-1-suffix]===text[text.length-1-suffix])suffix++;
    const nextTokens=new Map(E().tokenize(text).map(t=>[t.start,t.raw])),kept={};
    for(const token of E().tokenize(old)){
      const target=token.end<=prefix?token.start:token.start>=old.length-suffix?token.start+delta:null;
      if(target===null||nextTokens.get(target)!==token.raw)continue;
      for(const [id,value]of Object.entries(context.offsets))if(id.startsWith(token.start+':'))kept[target+id.slice(id.indexOf(':'))]={...value};
    }
    context.text=text;context.offsets=kept;return true;
  }
  function localDelta(matrix,dx,dy){
    const det=matrix.a*matrix.d-matrix.b*matrix.c;
    if(!Number.isFinite(det)||Math.abs(det)<1e-10)return {x:0,y:0};
    return {x:(matrix.d*dx-matrix.c*dy)/det,y:(matrix.a*dy-matrix.b*dx)/det};
  }
  const api={reconcile,localDelta};root.HandwritingElements=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
