(function(root){
  'use strict';
  const KEY='handwriting-studio.text-style.caligraph.v1';
  const DEFAULT_KEYS=['weight','size','trend','englishLetterSpacing','englishWordSpacing','drift','narrow','wordGap','slant','lean','ascender','englishExtra'];
  const limits={size:[4,64],weight:[.5,3.5],lineHeight:[.8,10],spacing:[0,10],englishLetterSpacing:[0,20],englishWordSpacing:[.5,5],trend:[0,100],drift:[0,100],jitter:[0,100],variation:[0,100],markX:[-3,3],markGap:[.3,3],narrow:[0,100],wordGap:[0,100],slant:[-10,20],lean:[0,100],ascender:[0,100],englishExtra:[0,100],seed:[0,1e9]};
  function sanitize(value){
    if(!value||typeof value!=='object'||Array.isArray(value))return null;
    const result={};
    for(const [key,[min,max]]of Object.entries(limits))if(typeof value[key]==='number'&&Number.isFinite(value[key]))result[key]=Math.max(min,Math.min(max,value[key]));
    if(typeof value.ink==='string'&&/^#[0-9a-fA-F]{6}$/.test(value.ink))result.ink=value.ink;
    if(typeof value.avoidTails==='boolean')result.avoidTails=value.avoidTails;
    return Object.keys(result).length?result:null;
  }
  function create(storage,defaults){
    let saved=null,stored=null;
    const baseline=defaults?sanitize(Object.fromEntries(DEFAULT_KEYS.map(key=>[key,defaults[key]]))):null;
    const signature=baseline?JSON.stringify(baseline):null;
    try{stored=JSON.parse(storage.getItem(KEY));saved=sanitize(stored?.version===2?stored.style:stored);}catch{}
    const persist=()=>{try{storage.setItem(KEY,JSON.stringify(signature?{version:2,defaults:signature,style:saved}:saved));return true;}catch{return false;}};
    // Replace legacy defaults once. An explicit save after this update still
    // persists the user's chosen style across reloads and new text boxes.
    if(saved&&baseline&&stored?.defaults!==signature){saved={...saved,...baseline};persist();}
    return {read:()=>saved?{...saved}:null,save(value){saved=sanitize(value);return !!saved&&persist();}};
  }
  function applyToEmpty(boxes,value){
    const style=sanitize(value);if(!style||!Array.isArray(boxes))return 0;
    let count=0;
    for(const box of boxes){
      if(typeof box.text!=='string'||box.text.trim())continue;
      box.config={...box.config,...style};count++;
    }
    return count;
  }
  const api={create,sanitize,applyToEmpty};root.HandwritingPreferences=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
