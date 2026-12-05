(function(root){
  'use strict';
  const lower='αβγδεζηθικλμνξοπρστυφχψω',upper='ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ';
  const greek=new Set([...lower,...upper,...'ςϕϑϵϱ']);
  const scripts=new Map();
  [...'⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁿⁱ'].forEach((c,i)=>scripts.set(c,{display:[...'0123456789+-=()ni'][i],script:'sup'}));
  [...'₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₕᵢⱼₖₗₘₙₒₚᵣₛₜᵤᵥₓ'].forEach((c,i)=>scripts.set(c,{display:[...'0123456789+-=()aehijklmnoprstuvx'][i],script:'sub'}));
  scripts.set('ᵢ',{display:'i',script:'sub'});
  const operators=[['<-->','↔'],['<=>','⇌'],['<->','↔'],['-->','→'],['<--','←'],['->','→'],['<-','←'],['>=','≥'],['<=','≤'],['!=','≠']];
  function group(chars,open){
    if(!'({['.includes(chars[open]||'\0'))return null;
    const stack=[chars[open]];
    for(let end=open+1;end<chars.length&&end-open<2048;end++){
      const c=chars[end];if(c==='\n'||stack.length>32)return null;
      if('({['.includes(c))stack.push(c);
      else if(')}]'.includes(c)){
        if(c!==({'(':')','{':'}','[':']'})[stack.pop()])return null;
        if(!stack.length)return {start:open+1,end,text:chars.slice(open+1,end).join('')};
      }
    }return null;
  }
  const fractions={'½':['1','2'],'⅓':['1','3'],'⅔':['2','3'],'¼':['1','4'],'¾':['3','4'],'⅕':['1','5'],'⅖':['2','5'],'⅗':['3','5'],'⅘':['4','5'],'⅙':['1','6'],'⅚':['5','6'],'⅛':['1','8'],'⅜':['3','8'],'⅝':['5','8'],'⅞':['7','8']};
  function at(chars,index){
    const c=chars[index];if(scripts.has(c))return {length:1,...scripts.get(c)};
    if(fractions[c])return {length:1,fraction:fractions[c],fractionStarts:[0,0],compactFraction:true};
    const frac=chars.slice(index,index+5).join('')==='frac('&&(index===0||!/[A-Za-z]/.test(chars[index-1]));
    if(frac){
      const g=group(chars,index+4);if(g){let depth=0,comma=-1;
        for(let j=g.start;j<g.end;j++){if('({['.includes(chars[j]))depth++;else if(')}]'.includes(chars[j]))depth--;else if(chars[j]===','&&!depth){if(comma>=0){comma=-1;break;}comma=j;}}
        if(comma>=0){const a=chars.slice(g.start,comma).join(''),b=chars.slice(comma+1,g.end).join('');if(a.trim()&&b.trim())return {length:g.end-index+1,fraction:[a,b],fractionStarts:[chars.slice(index,g.start).join('').length,chars.slice(index,comma+1).join('').length]};}
      }
    }
    if(chars.slice(index,index+6).join('')==='\\frac{'){
      const a=group(chars,index+5),b=a&&group(chars,a.end+1);
      if(a?.text.trim()&&b?.text.trim())return {length:b.end-index+1,fraction:[a.text,b.text],fractionStarts:[chars.slice(index,a.start).join('').length,chars.slice(index,b.start).join('').length]};
    }
    const named=chars.slice(index,index+5).join('')==='sqrt('&&(index===0||!/[A-Za-z]/.test(chars[index-1]));
    const open=named?index+4:c==='√'&&'({'.includes(chars[index+1]||'\0')?index+1:-1;
    if(open>=0){
      const stack=[chars[open]];let end=open+1;
      for(;end<chars.length&&end-open<2048;end++){
        const char=chars[end];if(char==='\n'||stack.length>32)break;
        if('({'.includes(char))stack.push(char);
        else if(')}'.includes(char)){
          if(char!==({'(':')','{':'}'})[stack.pop()])break;
          if(!stack.length){const radical=chars.slice(open+1,end).join('');if(radical.trim())return {length:end-index+1,radical,innerStart:open-index+1};break;}
        }
      }
    }
    if(c==='√'&&(/[A-Za-z0-9]/.test(chars[index+1]||'')||greek.has(chars[index+1]))){
      let end=index+2;
      if(/[0-9]/.test(chars[index+1]))while(/[0-9.]/.test(chars[end]||''))end++;
      while(chars[end]==='^'||chars[end]==='_'||scripts.has(chars[end])){const next=at(chars,end);if(!next?.script)break;end+=next.length;}
      return {length:end-index,radical:chars.slice(index+1,end).join(''),innerStart:1};
    }
    if(c==='µ'||c==='Ω'||c==='∆'||c==='−')return {length:1,display:({'µ':'μ','Ω':'Ω','∆':'Δ','−':'-'})[c]};
    if('<>!=-'.includes(c))for(const [raw,display] of operators)if(chars.slice(index,index+raw.length).join('')===raw)return {length:raw.length,display};
    if(c!=='^'&&c!=='_')return null;
    let end=index+1,display='';
    if(chars[end]==='{'){
      const close=chars.indexOf('}',end+1);if(close<0||close-end>128)return null;
      display=chars.slice(end+1,close).join('');
      if(!display||!Array.from(display).every(x=>/[A-Za-z0-9+−\-=()]/u.test(x)||greek.has(x)))return null;
      end=close+1;
    }else{
      // A single letter may be an index (a_n, x_i, a_α). Keep ordinary
      // underscore-separated words such as file_name and file_n literal.
      if(c==='_'&&(/[A-Za-z]/.test(chars[end]||'')||greek.has(chars[end]))){
        if(/[A-Za-z]/.test(chars[end+1]||'')||greek.has(chars[end+1]))return null;
        let start=index;while(start>0&&/[A-Za-z]/.test(chars[start-1]))start--;
        if(index-start>1)return null;
      }
      if((chars[end]==='+'||chars[end]==='-')&&/[0-9]/.test(chars[end+1]||''))display+=chars[end++];
      if(/[0-9]/.test(chars[end]||''))while(/[0-9]/.test(chars[end]||''))display+=chars[end++];
      else if(/[A-Za-z]/.test(chars[end]||'')||greek.has(chars[end]))display+=chars[end++];
      else return null;
    }
    return {length:end-index,display,script:c==='^'?'sup':'sub'};
  }
  const paths={
    '>':['M1 1 L11 6.5 L1 12'],'<':['M11 1 L1 6.5 L11 12'],
    '≥':['M1 0 L11 5 L1 10','M1 13 L11 13'],'≤':['M11 0 L1 5 L11 10','M1 13 L11 13'],
    '≠':['M1 4 L12 4','M1 9 L12 9','M10 0 L3 13'],
    '→':['M0 6.5 L20 6.5','M14 1 L20 6.5 L14 12'],
    '←':['M0 6.5 L20 6.5','M6 1 L0 6.5 L6 12'],
    '↔':['M0 6.5 L20 6.5','M6 1 L0 6.5 L6 12','M14 1 L20 6.5 L14 12'],
    '⇌':['M0 3 L20 3 L15 0','M20 10 L0 10 L5 13'],
    '↑':['M6 13 L6 0','M1 6 L6 0 L11 6'],'↓':['M6 0 L6 13','M1 7 L6 13 L11 7'],
    '±':['M1 5 L12 5','M6.5 0 L6.5 10','M1 13 L12 13'],
    '×':['M1 1 L12 12','M12 1 L1 12'],'÷':['M0 6.5 L13 6.5','M6.5 1 L6.5 1.15','M6.5 12 L6.5 12.15'],
    '·':['M3 6.5 L3 6.65'],'⋅':['M3 6.5 L3 6.65'],
    '√':['M0 9 L3 11 L6 13 L11 0'],
    '+':['M0 6.5 L13 6.5','M6.5 0 L6.5 13'],'=':['M0 4 L13 4','M0 9 L13 9']
  };
  const glyphs=new Map(Object.entries(paths).map(([char,paths])=>[char,{paths,w:'→←↔⇌'.includes(char)?20:'·⋅'.includes(char)?6:13,h:13,bodyBaseline:13,scientific:true}]));
  const native=new Set([...'∞√∑∫∂∇∝≈≡∈∉∪∩∅∠⊥∥°ℏℓÅ′″^_{}[]|~*']);
  function glyph(char){
    if(glyphs.has(char))return glyphs.get(char);
    if(!greek.has(char)&&!native.has(char))return null;
    const cap=upper.includes(char)||'√∑∫∂∇ℏÅ{}[]|'.includes(char),desc=!cap&&'βγζημξρφχψ'.includes(char);
    const baseline=cap?20:13,size=cap?27:25;
    const g={paths:[],w:cap?21:char==='°'?9:17,h:cap?20:desc?18:13,bodyBaseline:baseline,inkLeft:-2,native:{size,top:baseline-size*.85,bottom:baseline+size*.3},scientific:true};
    glyphs.set(char,g);return g;
  }
  const isVariable=c=>/^[A-Za-z]$/.test(c)||greek.has(c);
  const isOperator=c=>/^[+\-−=×÷*<>≤≥≠±≈≡∝→←↔⇌⋅·]$/.test(c);
  function classify(tokens,force=false){
    const runs=[];
    for(let i=0;i<tokens.length;){const start=i,space=tokens[i].space,newline=tokens[i].newline;i++;
      while(!newline&&i<tokens.length&&!tokens[i].newline&&tokens[i].space===space)i++;
      const list=tokens.slice(start,i),text=list.map(t=>t.display??t.raw).join('');
      const special=list.some(t=>t.script||t.radical!==undefined||t.fraction!==undefined);
      const compatible=!space&&!newline&&(special||Array.from(text).every(c=>isVariable(c)||/[0-9.,(){}[\]]/.test(c)||isOperator(c)))&&(force||special||!/^[A-Za-z]{3,}$/.test(text)&&!/[a-z]{3,}/.test(text));
      const trigger=force||special||Array.from(text).some(c=>greek.has(c)||isOperator(c))||/[0-9]/.test(text)&&/[A-Za-z]/.test(text);
      runs.push({start,end:i,space,newline,compatible,math:compatible&&trigger});
    }
    // Grow equations through adjacent variables/numbers and explicit spaces,
    // stopping at ordinary prose. English word and capital sizing stays intact.
    for(let i=0;i<runs.length;){
      if(!runs[i].compatible){i++;continue;}
      let end=i,math=false;
      while(end<runs.length&&(runs[end].compatible||runs[end].space)){math ||= runs[end].math;end++;}
      if(!math){
        const words=runs.slice(i,end).filter(r=>r.compatible).map(r=>tokens.slice(r.start,r.end).map(t=>t.display??t.raw).join(''));
        math=words.some(w=>/^[A-Za-z]$/.test(w))&&words.some(w=>/^[0-9.,]+$/.test(w))&&words.every(w=>/^[A-Za-z]$/.test(w)||/^[0-9.,]+$/.test(w));
      }
      if(math)for(let j=i;j<end;j++)if(runs[j].compatible)runs[j].math=true;
      i=end;
    }
    for(let i=0;i<runs.length;i++){
      const run=runs[i],math=run.math||run.space&&runs[i-1]?.math&&runs[i+1]?.math;
      for(let j=run.start;j<run.end;j++){tokens[j].math=!!math;if(math)tokens[j].mathOperator=isOperator(tokens[j].display??tokens[j].raw);}
    }
    for(let i=1;i<tokens.length;i++){
      const t=tokens[i],prev=tokens[i-1];
      if(!t.math||!prev.math||t.space||prev.space||t.newline||prev.newline||t.script)continue;
      const a=prev.display??prev.raw,b=t.display??t.raw;
      if(/^[0-9.,]+$/.test(a)&&/^[0-9.,]+$/.test(b))continue;
      t.mathBefore=t.mathOperator||prev.mathOperator ? .18 : .12;
    }return tokens;
  }
  const api={at,glyph,lower,upper,isVariable,isOperator,classify};root.HandwritingScience=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
