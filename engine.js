/* A deterministic, line-aware renderer. All mark placements share the base
   glyph's transform. No native font feature support is needed by the app. */
(function(root){
  'use strict';
  const SCIENCE=root.HandwritingScience||(typeof require==='function'?require('./science.js'):null);
  const EXCLAMATIONS=new WeakMap();
  const MATH_GLYPHS=new WeakMap();
  const DELIMITERS=new Set(Array.from('()[]{}'));
  const FULL_HEIGHT_SYMBOLS=new Set(Array.from('%&@/?'));
  const UPPER=new Set(Array.from('ัิีึื็ํ๎'));
  const TONES=new Set(Array.from('่้๊๋์'));
  const LOWER=new Set(Array.from('ฺุู'));
  const MARKS=new Set([...UPPER,...TONES,...LOWER]);
  const PRE=new Set(Array.from('เแโใไ'));
  const TALL=new Set(Array.from('ปฝฟชซศสฬ'));
  const DESC=new Set(Array.from('ญฎฏฐฤฦgjpqy'));
  const BAND_CACHE=new WeakMap();
  // Calibrated against Thai size 7.5 px and numeric size 10 px. Enlarge
  // numeric outlines independently of the shared pen width.
  const DIGIT_SIZE=10/7.5;
  const SUP_RISE=1.15;
  const DEFAULTS={size:9.5,weight:.55,width:650,lineHeight:2.1,spacing:4.5,englishLetterSpacing:1.25,englishWordSpacing:3.20,trend:70,jitter:28,variation:65,markX:0,markGap:.9,wordGap:0,drift:0,slant:0,lean:0,ascender:0,narrow:0,englishMess:0,englishExtra:0,avoidTails:true,seed:7,ink:'#0000FF',paper:'ruled',includePaper:true};
  // Settings the studio starts with: closer to real pen-on-tablet writing.
  // The engine DEFAULTS keep each new effect off, matching earlier output.
  // Calibrated on a real GoodNotes worksheet: ink ≈16% of body height, letters
  // ≈0.76 body heights wide, upright on average with words leaning both ways.
  const STYLE={weight:1.7,spacing:1,englishLetterSpacing:.75,wordGap:55,drift:100,slant:0,lean:50,ascender:45,narrow:80,englishMess:100,englishExtra:0};
  const TALL_HEADS=new Set(Array.from('ไใโ')),TALL_TAILS=new Set(Array.from('ปฝฟ'));
  const STRETCHED=new WeakMap();
  // Lengthen ink above the body top (y < h-13), as people exaggerate the
  // heads of ไ ใ โ and the tails of ป ฝ ฟ. The body and baseline stay put.
  function stretchAscender(g,f){
    if(!f||!g?.paths||g.h<=14)return g;
    let cache=STRETCHED.get(g);if(!cache){cache=new Map();STRETCHED.set(g,cache);}
    if(cache.has(f))return cache.get(f);
    const top=g.h-13,delta=top*f;
    const paths=g.paths.map(path=>{let axis=0;return path.replace(/-?\d+(?:\.\d+)?/g,n=>{const v=Number(n);if(axis++%2===0)return n;return String(+((v<top?top-(top-v)*(1+f):v)+delta).toFixed(4));});});
    const out={...g,paths,h:g.h+delta};
    if(g.bodyBaseline)out.bodyBaseline=g.bodyBaseline+delta;
    if(g.upperTailBands)out.upperTailBands=g.upperTailBands.map(([lo,hi,left])=>[(lo<top?top-(top-lo)*(1+f):lo)+delta,(hi<top?top-(top-hi)*(1+f):hi)+delta,left]);
    cache.set(f,out);return out;
  }
  const NARROWED=new WeakMap();
  // Compress a glyph horizontally. Stroke width is applied later, so the pen
  // keeps its thickness while the letter gets narrower.
  function narrowGlyph(g,c){
    if(!g?.paths||g.native||c===1)return g;
    let cache=NARROWED.get(g);if(!cache){cache=new Map();NARROWED.set(g,cache);}
    if(cache.has(c))return cache.get(c);
    const x=v=>v===undefined?v:v*c,pt=a=>Array.isArray(a)?[a[0]*c,...a.slice(1)]:a;
    const paths=g.paths.map(path=>{let axis=0;return path.replace(/-?\d+(?:\.\d+)?/g,n=>axis++%2===0?String(+(Number(n)*c).toFixed(4)):n);});
    const out={...g,paths,w:g.w*c,inkLeft:x(g.inkLeft),bodyLeft:x(g.bodyLeft),upperVowelAnchor:x(g.upperVowelAnchor),toneAnchor:pt(g.toneAnchor),toneJoin:pt(g.toneJoin),bottomJoin:pt(g.bottomJoin)};
    if(g.upperTailBands)out.upperTailBands=g.upperTailBands.map(([lo,hi,left,...rest])=>[lo,hi,left*c,...rest]);
    if(g.withoutDescender)out.withoutDescender=narrowGlyph(g.withoutDescender,c);
    cache.set(c,out);return out;
  }
  function hash(a,b=0){let x=(a^Math.imul(b+1,0x9e3779b1))>>>0;x^=x>>>16;x=Math.imul(x,0x7feb352d);x^=x>>>15;x=Math.imul(x,0x846ca68b);return ((x^(x>>>16))>>>0)/4294967296;}
  function escape(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));}
  function tokenize(text){
    const chars=Array.from(text.replace(/\r\n?/g,'\n'));const out=[];let position=0;
    for(let i=0;i<chars.length;){
      const scientific=SCIENCE?.at(chars,i);
      if(scientific){const raw=chars.slice(i,i+scientific.length).join(''),start=position;i+=scientific.length;position+=raw.length;out.push({raw,start,end:position,...scientific,newline:false,space:false});continue;}
      const start=position;let raw=chars[i++];position+=raw.length;
      if(PRE.has(raw)&&i<chars.length&&/[ก-ฮ]/u.test(chars[i])){raw+=chars[i];position+=chars[i++].length;}
      if(raw!=='\n'&&!/\s/u.test(raw))while(i<chars.length&&(MARKS.has(chars[i])||chars[i]==='ำ')){raw+=chars[i];position+=chars[i++].length;}
      out.push({raw,start,end:position,newline:raw==='\n',space:/^[\s\u200b]+$/u.test(raw)&&raw!=='\n'});
    }return out;
  }
  // Each character deals its variants like a shuffled deck within one layout: every shape
  // is used once before any repeats, so the same letter close together never looks the same.
  // A new round is reshuffled and never starts with the shape that ended the previous round.
  // The shuffle is seeded, so the same text and seed always give the same shapes.
  let DECKS=null;
  function deal(char,count,seed){
    let d=DECKS.get(char);if(!d){d={order:[],at:0,round:0,last:-1};DECKS.set(char,d);}
    if(d.at>=d.order.length){
      const order=[...Array(count).keys()],key=seed+char.codePointAt(0)*7919+d.round*104729;
      for(let i=count-1;i>0;i--){const j=Math.floor(hash(key,i)*(i+1));[order[i],order[j]]=[order[j],order[i]];}
      if(count>1&&order[0]===d.last){const j=1+Math.floor(hash(key,count+3)*(count-1));[order[0],order[j]]=[order[j],order[0]];}
      d.order=order;d.at=0;d.round++;
    }
    return d.last=d.order[d.at++];
  }
  function pick(char,index,cfg,data){
    const variants=data.glyphs[char];if(!variants?.length)return SCIENCE?.glyph(char)||null;
    const n=cfg.variation===0?0:DECKS&&variants.length>1?deal(char,variants.length,cfg.seed|0):Math.floor(hash(cfg.seed+char.codePointAt(0),index)*variants.length),g=variants[n];
    if(char!=='!')return g;
    if(!EXCLAMATIONS.has(g)){const factor=20/g.h;EXCLAMATIONS.set(g,{...g,w:g.w*factor,h:20,bodyBaseline:20,paths:g.paths.map(path=>path.replace(/-?\d+(?:\.\d+)?/g,v=>String(Number(v)*factor)))});}
    return EXCLAMATIONS.get(g);
  }
  function bodyBaseline(char,g){if(char==='ๆ')return 13+(g.headTop||0);if(g.bodyBaseline)return g.bodyBaseline;if(!DESC.has(char))return g.h;if(/[ญฎฏฐฤฦ]/u.test(char))return Math.min(g.h,12);return Math.min(g.h,11.5);}
  function cluster(token,index,cfg,data){
    if(token.radical!==undefined)return radicalCluster(token,index,cfg,data);
    if(token.fraction!==undefined)return fractionCluster(token,index,cfg,data);
    const display=token.display??token.raw,digit=!token.math&&(/^[0-9๐-๙]+$/u.test(display)||token.script&&/^[0-9๐-๙+−=()\-]+$/u.test(display)),sizeFactor=digit?DIGIT_SIZE:1,scriptFactor=token.script ? .62 : 1;
    const scale=cfg.size/data.bodyHeight*sizeFactor*scriptFactor;const parts=[];let cursor=0,base=null;const unsupported=new Set();
    const chars=Array.from(display);const uppers=[],tones=[],lowers=[];let am=false;
    const add=(char,x,y,g,role='base')=>{const p={char,x,y,g,role};parts.push(p);return p;};
    if(token.space)return {...token,width:token.raw==='\u200b'?0:cfg.size*(token.math?.28:.38)*(token.raw==='\t'?4:1)*(token.englishSpace&&!token.math?(cfg.englishWordSpacing??1):1),parts,unsupported};
    for(let j=0;j<chars.length;j++){
      const char=token.math&&chars[j]==='*'?'×':chars[j];if(UPPER.has(char)){uppers.push(char);continue;}if(TONES.has(char)){tones.push(char);continue;}if(LOWER.has(char)){lowers.push(char);continue;}if(char==='ำ'){am=true;continue;}
      let g=pick(char,index+j,cfg,data);
      if(g&&cfg.ascender&&!token.math&&!token.script&&(TALL_HEADS.has(char)||TALL_TAILS.has(char)&&!chars.some(c=>UPPER.has(c)||TONES.has(c)||c==='ำ'))){
        const f=Math.round(cfg.ascender/100*(.25+hash(cfg.seed,index*7+j+431)*1.1)*20)/20;g=stretchAscender(g,f);
      }
      // Match the numeric cap height by resizing outlines, not the pen width.
      // All variants keep the same baseline in prose and mathematical text.
      if(g&&FULL_HEIGHT_SYMBOLS.has(char))g=mathGlyph(g,data.bodyHeight*DIGIT_SIZE);
      const sizedOperator='+-−=×÷<>≤≥≠±≈≡∝'.includes(char);
      if(g&&token.math&&(SCIENCE.isVariable(char)||/^[0-9]$/.test(char)||sizedOperator))g=mathGlyph(g,sizedOperator?data.bodyHeight*DIGIT_SIZE*('<>≤≥'.includes(char)?.90:.65)*g.h/Math.max(g.w,g.h):data.bodyHeight*DIGIT_SIZE);
      if(g&&DELIMITERS.has(char))g=mathGlyph(g,data.bodyHeight*DIGIT_SIZE*1.2);
      if(g){
        let y=-bodyBaseline(char,g);
        if(DELIMITERS.has(char)||token.math&&SCIENCE.isOperator(char)){
          const bands=glyphBands(g),top=Math.min(...bands.map(b=>b[0])),bottom=Math.max(...bands.map(b=>b[1]));
          y=-data.bodyHeight*DIGIT_SIZE/2-(top+bottom)/2;
        }else if(char==='-'||char===':'){
          const bands=glyphBands(g),top=Math.min(...bands.map(b=>b[0])),bottom=Math.max(...bands.map(b=>b[1]));
          y=(char==='-'?-6.5:-7)-(top+bottom)/2;
        }
        if(char==='"'||char==="'")y=-13.5-Math.max(...glyphBands(g).map(b=>b[1]));
        if(char===',')y=-g.h*.25;
        const decimal=char==='.'&&(token.numericDot||/^[0-9๐-๙]$/.test(chars[j-1]||'')&&/^[0-9๐-๙]$/.test(chars[j+1]||'')),dotGap=decimal?data.bodyHeight*.10:0;
        cursor+=dotGap;
        const p=add(char,cursor,y,g);cursor+=g.w+1.7+dotGap;if(/[ก-ฮ]/u.test(char))base=p;
      }
      else{unsupported.add(char);const width=/[\u0e50-\u0e59]/u.test(char)?10:9;add(char,cursor,0,null,'fallback');cursor+=width+1.7;}
    }
    if(!base&&(uppers.length||tones.length||lowers.length||am)){
      add('◌',cursor,0,null,'fallback');unsupported.add('◌');base={x:cursor,y:-11,g:{w:10,h:11},char:'◌'};cursor+=11.7;
    }
    if(base){
      if(cfg.avoidTails&&base.char==='ญ'&&lowers.length&&base.g.withoutDescender){
        base.g=base.g.withoutDescender;base.y=-base.g.h;base.descenderRemoved=true;
      }
      // These samples use the user's body/head alignment rather than the tail's
      // full bounding box. Keep their height and let tones follow the vowel.
      const sorSalaUpper=base.char==='ศ'&&uppers.some(c=>['ิ','ี','ึ','ื'].includes(c));
      const headAlignedUpper=['ซ','ส'].includes(base.char)&&uppers.some(c=>['ิ','ื','ึ'].includes(c))||['ศ','ส'].includes(base.char)&&uppers.includes('ั')||base.char==='ส'&&uppers.includes('ี');
      const centeredBareTone=TALL.has(base.char)&&!uppers.length&&!am;
      const centeredNikhahit=base.char==='ส'&&(am||uppers.includes('ํ'));
      const centeredUpper=sorSalaUpper||centeredNikhahit||headAlignedUpper||base.char==='ช'&&uppers.some(c=>['ั','ิ','ี','ื','ึ'].includes(c))||base.char==='ซ'&&uppers.some(c=>['ั','ิ','ี'].includes(c));
      const bodyTop=-Math.min(base.g.h,13);const anchor=base.x+(sorSalaUpper?(base.g.upperVowelAnchor??base.g.w*.32):base.g.w*(centeredNikhahit ? .5 : TALL.has(base.char)&&(!centeredUpper||headAlignedUpper) ? .37 : .55))+cfg.markX;
      // markGap is visible whitespace after allowing for both round stroke caps.
      const strokeGap=cfg.markGap+cfg.weight*.7;
      let top=bodyTop-strokeGap;
      if(am)uppers.push('ํ');
      for(const char of uppers){const g=pick(char,index+41,cfg,data);if(!g){unsupported.add(char);continue;}const p=add(char,anchor-g.w*.5,top-g.h,g,'upper');top=p.y-strokeGap;}
      for(const [toneIndex,char] of tones.entries()){
        const g=pick(char,index+57,cfg,data);if(!g){unsupported.add(char);continue;}
        const vowel=parts.findLast(p=>p.role==='upper'&&['ี','ิ','ื','ึ'].includes(p.char));
        const joins=char==='่'&&vowel?.char==='ี'&&vowel.g.toneJoin&&g.bottomJoin&&tones.length===1;
        const feature=vowel?.g.toneAnchor;
        const joinGap=strokeGap;
        const featureGap=strokeGap+(vowel?.char==='ื'&&char==='่'?.25:0);
        const karan=char==='์';
        const p=karan?add(char,base.x+base.g.w*.75+cfg.markX-g.w*.5,top-g.h,g,'tone')
          :centeredBareTone&&'่้๊๋'.includes(char)?add(char,base.x+base.g.w*.5+cfg.markX-g.w*.5,top-g.h,g,'tone')
          :joins?add(char,vowel.x+vowel.g.toneJoin[0]-g.bottomJoin[0],vowel.y+vowel.g.toneJoin[1]-g.bottomJoin[1]-joinGap,g,'tone')
          :feature?add(char,vowel.x+feature[0]-g.w*.5,(toneIndex===0?vowel.y+feature[1]-featureGap:top)-g.h,g,'tone')
          :add(char,anchor-g.w*.45,top-g.h,g,'tone');
        if(joins){p.joinedTo=vowel.char;p.joinGap=joinGap;}
        if(karan)p.anchoredTo='base-right-quarter';else if(centeredBareTone&&'่้๊๋'.includes(char))p.anchoredTo='base-center';else if(feature)p.anchoredTo=vowel.char;
        top=p.y-strokeGap;
      }
      if(TALL.has(base.char)){
        const above=parts.filter(p=>p.g&&p.char!=='์'&&p.anchoredTo!=='base-center'&&(p.role==='upper'||p.role==='tone'));
        const karans=parts.filter(p=>p.g&&p.char==='์');
        const centerMarks=parts.filter(p=>p.g&&p.anchoredTo==='base-center');
        const clearance=cfg.weight*.7+Math.max(.5,cfg.markGap);
        let shift=0;
        // Preserve requested horizontal anchors by lifting ink past the tail.
        // Recheck after each lift: a short sara i can meet a higher tail band.
        const liftStack=stack=>{
          let lift=0;
          for(let pass=0;pass<64;pass++){
            let step=0;
            for(const p of stack)for(const [low,high,left] of base.g.upperTailBands||[]){
              const y=p.y-lift;
              if(p.x+p.g.w+clearance>=base.x+left&&y+p.g.h+clearance>=low&&y-clearance<=high)
                step=Math.max(step,y+p.g.h+clearance-low+1e-6);
            }
            if(step===0)break;lift+=step;
          }
          if(lift>0)for(const p of stack){p.y-=lift;p.tailLift=lift;}
        };
        // Preserve the reference height for ิ/ื/ึ over ซ/ศ/ส and ั over ส.
        if(centeredUpper&&!headAlignedUpper)liftStack(above);
        for(const p of above)for(const [low,high,left] of base.g.upperTailBands||[]){
          if(!centeredUpper&&p.y+p.g.h+clearance>=low&&p.y-clearance<=high)
            shift=Math.max(shift,p.x+p.g.w-(base.x+left-clearance));
        }
        // Move the complete mark stack, including any connected mai ek.
        if(shift>0)for(const p of above){p.x-=shift;p.tailShift=shift;}
        for(const mark of centerMarks)liftStack([mark]);
        for(const karan of karans)liftStack([karan]);
      }
      const lowerGap=['ุ','ู'].includes(lowers[0])?strokeGap:cfg.markGap;
      let lowerTop=Math.max(0,base.y+base.g.h)+lowerGap;
      if(cfg.avoidTails&&base.char==='ฐ'&&lowers.length){base.clipBottom=.8;lowerTop=lowerGap+1;}
      if(base.descenderRemoved)lowerTop=lowerGap+1;
      if(['ุ','ู'].includes(lowers[0])){
        const inkBottom=Math.min(base.y+Math.max(base.g.h,...(base.g.paths?glyphBands(base.g).map(b=>b[1]):[])),base.clipBottom??Infinity);
        lowerTop=Math.max(lowerTop,inkBottom+strokeGap);
      }
      for(const char of lowers){
        const g=pick(char,index+67,cfg,data);if(!g){unsupported.add(char);continue;}
        // Curves can overshoot their nominal box; keep the actual ink apart.
        const bottomVowel=['ุ','ู'].includes(char),bands=bottomVowel?glyphBands(g):[];
        const y=lowerTop-(bottomVowel?Math.min(0,...bands.map(b=>b[0])):0);
        add(char,base.x+base.g.w*.55-g.w*.5,y,g,'lower');
        lowerTop=y+Math.max(g.h,...bands.map(b=>b[1]))+(bottomVowel?strokeGap:cfg.markGap);
      }
      if(am){const g=pick('า',index+71,cfg,data);if(g){add('า',cursor,-g.h,g);cursor+=g.w+1.7;}}
    }
    // Close โ's internal gap slightly, translating its following consonant and
    // all attached marks together. Actual ink bands limit movement near its cap.
    const o=parts[0];
    if(o?.char==='โ'&&o.g&&base&&parts.slice(1).every(p=>p.g)){
      let tuck=1;const clearance=cfg.weight*.7+.4;
      for(const [alo,ahi,,aright]of glyphBands(o.g))for(const p of parts.slice(1)){
        for(const [blo,bhi,bleft]of glyphBands(p.g)){
          if(o.y+alo<=p.y+bhi+clearance&&p.y+blo<=o.y+ahi+clearance)
            tuck=Math.min(tuck,p.x+bleft-o.x-aright-clearance);
        }
      }
      tuck=Math.max(0,tuck);
      for(const p of parts.slice(1))p.x-=tuck;cursor-=tuck;
    }
    // Real letters are narrower than the samples and each one differs a little.
    if(cfg.narrow&&!token.math&&!token.script&&/[ก-๙0-9]/u.test(display)){
      // Letters taken from real pen strokes are already narrow: only vary them.
      const k=cfg.narrow/100,natural=parts.some(p=>p.role==='base'&&p.g?.natural);
      const c=Math.round(((natural?1:1-.5*k)+(hash(cfg.seed,index+1201)-.5)*.24*k)*40)/40;
      for(const p of parts){p.x*=c;if(p.g)p.g=narrowGlyph(p.g,c);}
      cursor*=c;
    }
    // Hurried English print: letters keep their size but crowd together, each
    // tilts its own way, sits a little off the line and stretches its ascender.
    let messScale=1,messGap=0,messTilt=0;
    const messK=((cfg.englishMess||0)+(cfg.englishExtra||0))/100;
    if(messK&&!token.math&&!token.script&&/^[A-Za-z]$/.test(display)){
      const k=messK,r=n=>hash(cfg.seed,index*13+n);
      messTilt=(r(1)-.5)*16*k;
      const bounce=(r(2)-.5)*.36*k*data.bodyHeight;
      if('bdfhklt'.includes(display))for(const p of parts)if(p.role==='base'&&p.g){
        const f=Math.round(Math.min(1.5,k*r(3)*1.0)*20)/20,before=p.g.h;p.g=stretchAscender(p.g,f);p.y-=p.g.h-before;
      }
      for(const p of parts)p.y+=bounce/messScale;
      messGap=-(.04+r(4)*.17)*k*cfg.size;
    }
    // Reserve room for left-shifted marks so they fit at a line/box's left edge.
    if(base&&TALL.has(base.char)){
      const left=Math.min(0,...parts.map(p=>p.x));
      if(left<0){for(const p of parts)p.x-=left;cursor-=left;}
    }
    if(token.script){const dy=data.bodyHeight*(token.script==='sup'?-SUP_RISE:.28)/(sizeFactor*scriptFactor);for(const p of parts)p.y+=dy;}
    const wobble=token.math?1:1+(hash(cfg.seed,index+987)-.5)*.10*(cfg.variation/100);
    const compactLeadingVowel='ไใ'.includes(parts[0]?.char||'\0');
    const tuckedDescender='ฎฏ'.includes(parts[0]?.char||'\0');
    // A lone า is written right up against its consonant; only ink clearance keeps them apart.
    const hugsPrevious=parts.length===1&&parts[0].char==='า'&&!!parts[0].g;
    // ไ/ใ keep their original compact cap and upright stem. Their cap occupies
    // the empty upper space over the preceding body, rather than stretching it.
    const leadingInset=parts[0]?.char==='ฐ'?(parts[0].g.bodyLeft||0)*scale*wobble
      :tuckedDescender?(parts[0].g.bodyLeft||0)*.85*scale*wobble
      :compactLeadingVowel?(parts[0].g.w*.75)*scale*wobble
      :hugsPrevious?cfg.spacing+parts[0].g.w*.5*scale*wobble:0;
    const trailingBase=parts.findLast(p=>p.role==='base');
    const trailingInset=trailingBase?.char==='ญ'?Math.max(0,cursor-trailingBase.x-(trailingBase.g.withoutDescender?.w||trailingBase.g.w)-1.7)*scale*wobble:0;
    const spacing=token.math?0:token.englishLetterGap?Math.max(-cfg.size*.2,(cfg.englishLetterSpacing??cfg.spacing)+messGap):cfg.spacing;
    const before=(token.mathBefore||0)*cfg.size;for(const p of parts)p.x+=before/(scale*wobble);
    return {...token,parts,width:Math.max(0,cursor*scale*wobble*messScale+spacing+before),scale:scale*wobble*messScale,strokeScale:1/(sizeFactor*scriptFactor*messScale),messTilt,leadingInset,trailingInset,compactLeadingVowel,tuckedDescender,hugsPrevious,unsupported};
  }
  function mathGlyph(g,height){
    let cache=MATH_GLYPHS.get(g);if(!cache){cache=new Map();MATH_GLYPHS.set(g,cache);}
    if(!cache.has(height))cache.set(height,scaleGlyph(g,height/Math.max(.1,g.h)));
    return cache.get(height);
  }
  function scaleGlyph(g,factor){
    const scaled={...g,w:g.w*factor,h:g.h*factor,inkLeft:(g.inkLeft||0)*factor,bodyBaseline:(g.bodyBaseline||g.h)*factor};
    scaled.paths=g.paths.map(path=>path.replace(/-?\d+(?:\.\d+)?/g,n=>String(Number(n)*factor)));
    if(g.native)scaled.native={size:g.native.size*factor,top:g.native.top*factor,bottom:g.native.bottom*factor};
    return scaled;
  }
  function stackScripts(children,cfg,data){
    const result=[],scale=cfg.size/data.bodyHeight;
    for(let i=0;i<children.length;){
      const first=children[i];if(!first.script){result.push(first);i++;continue;}
      let end=i+1;while(end<children.length&&children[end].script&&children[end-1].end===children[end].start)end++;
      const run=children.slice(i,end);i=end;
      if(!run.some(t=>t.script==='sub')||!run.some(t=>t.script==='sup')){result.push(...run);continue;}
      const parts=[],caretStops=[],unsupported=new Set(),widths={sub:0,sup:0};
      for(const child of run){
        const factor=child.scale/scale,dx=widths[child.script],dy=cfg.size*(child.script==='sup'?-SUP_RISE:.28);
        for(const [sourcePart,p]of child.parts.entries())parts.push({...p,x:dx/scale+p.x*factor,y:p.y*factor,g:p.g?scaleGlyph(p.g,factor):null,strokeScale:factor*(p.strokeScale??1)*(child.strokeScale??1),scriptSlot:child.script,sourceStart:child.start,sourcePart});
        caretStops.push({offset:child.start,x:dx,y:dy});
        const prefix=child.raw.startsWith('^')||child.raw.startsWith('_')?(child.raw[1]==='{'?2:1):0;
        let offset=child.start+prefix;
        for(const p of child.parts){caretStops.push({offset,x:dx+p.x*child.scale,y:dy});offset+=p.char.length;}
        if(prefix)caretStops.push({offset:Math.min(offset,child.end),x:dx+child.width,y:dy});
        caretStops.push({offset:child.end,x:dx+child.width,y:dy});
        child.unsupported.forEach(c=>unsupported.add(c));widths[child.script]+=child.width;
      }
      caretStops.sort((a,b)=>a.offset-b.offset);
      result.push({...first,raw:run.map(t=>t.raw).join(''),end:run.at(-1).end,script:undefined,scriptColumn:true,parts,caretStops,unsupported,scale,strokeScale:1,width:Math.max(widths.sub,widths.sup)});
    }return result;
  }
  function radicalCluster(token,index,cfg,data){
    // A radical is one wrapping unit. Inside it all glyphs share the same
    // baseline and transform, so the bar cannot drift away from its contents.
    const scale=cfg.size/data.bodyHeight,parts=[],unsupported=new Set(),innerTokens=SCIENCE.classify(tokenize(token.radical),true);
    const children=stackScripts(innerTokens.map((t,i)=>cluster(t,index+i,{...cfg,variation:0},data)),cfg,data);
    const caretStops=[],sourceStart=token.start+token.innerStart;let width=0;
    for(const child of children){
      const factor=(child.scale||scale)/scale;
      const stops=child.caretStops||[{offset:child.start,x:0},{offset:child.end,x:child.width}];
      for(const stop of stops)caretStops.push({offset:sourceStart+stop.offset,x:width*scale+stop.x,y:stop.y||0});
      for(const p of child.parts)parts.push({...p,x:width+p.x*factor,y:p.y*factor,g:p.g?scaleGlyph(p.g,factor):null,strokeScale:factor*(p.strokeScale??1)*(child.strokeScale??1),clipBottom:p.clipBottom===undefined?undefined:p.clipBottom*factor});
      child.unsupported.forEach(c=>unsupported.add(c));width+=child.width/scale;
    }
    let top=-data.bodyHeight,bottom=0,right=width;
    for(const p of parts){
      const bands=p.g?glyphBands(p.g):[[-13,0,0,13]];
      for(const [lo,hi,left,r]of bands){top=Math.min(top,p.y+lo);bottom=Math.max(bottom,p.y+hi);right=Math.max(right,p.x+r);}
    }
    const gap=Math.max(1.2,cfg.markGap+cfg.weight*.7),barY=top-gap,rootBottom=bottom+gap;
    const sample=pick('√',index,cfg,data),rootWidth=Math.max(7,Math.min(13,sample.w));
    const xFactor=rootWidth/sample.w,yFactor=(rootBottom-barY)/sample.h;
    const paths=sample.paths.map(path=>{let axis=0;return path.replace(/-?\d+(?:\.\d+)?/g,n=>String(Number(n)*(axis++%2?yFactor:xFactor)));});
    // The sampled root ends at its upper-right corner. Continue from there
    // with a separate, round-capped stroke across the measured radicand ink.
    const inset=rootWidth+gap,end=inset+right+gap;
    for(const p of parts)p.x+=inset;
    for(const stop of caretStops)stop.x+=inset*scale;
    caretStops.unshift({offset:token.start,x:0});caretStops.push({offset:token.end,x:end*scale});
    parts.unshift({char:'√',x:0,y:barY,g:{paths,w:rootWidth,h:rootBottom-barY,bodyBaseline:rootBottom-barY},role:'radical'});
    parts.push({char:'¯',x:rootWidth,y:barY,g:{paths:[`M0 0 L${end-rootWidth} 0`],w:end-rootWidth,h:0},role:'vinculum'});
    return compositeInset({...token,parts,width:end*scale+(token.math?0:cfg.spacing),scale,strokeScale:1,unsupported,caretStops},cfg);
  }
  function compositeInset(token,cfg){
    const before=(token.mathBefore||0)*cfg.size;
    for(const p of token.parts)p.x+=before/token.scale;
    for(const p of token.caretStops)p.x+=before;
    token.width+=before;return token;
  }
  function fractionCluster(token,index,cfg,data){
    const scale=cfg.size/data.bodyHeight,parts=[],caretStops=[],unsupported=new Set(),shrink=.85;
    const build=(text,slot)=>{
      const rowCfg={...cfg,size:cfg.size*shrink,variation:0};
      const children=stackScripts(SCIENCE.classify(tokenize(text),true).map((t,i)=>cluster(t,index+i,rowCfg,data)),rowCfg,data);
      const list=[],stops=[];let width=0;
      for(const child of children){const factor=(child.scale||scale*shrink)/scale;
        for(const p of child.parts)list.push({...p,x:width+p.x*factor,y:p.y*factor,g:p.g?scaleGlyph(p.g,factor):null,strokeScale:factor*(p.strokeScale??1)*(child.strokeScale??1)/shrink,clipBottom:p.clipBottom===undefined?undefined:p.clipBottom*factor,fractionSlot:slot});
        for(const stop of child.caretStops||[{offset:child.start,x:0},{offset:child.end,x:child.width}])stops.push({offset:stop.offset,x:width+stop.x/scale,y:(stop.y||0)/scale});
        child.unsupported.forEach(c=>unsupported.add(c));width+=child.width/scale;
      }
      let left=0,right=width,top=0,bottom=0;
      for(const p of list)for(const [lo,hi,l,r]of p.g?glyphBands(p.g):[[-13,0,0,13]]){left=Math.min(left,p.x+l);right=Math.max(right,p.x+r);top=Math.min(top,p.y+lo);bottom=Math.max(bottom,p.y+hi);}
      return {list,stops,left,right,top,bottom};
    };
    const numerator=build(token.fraction[0],'numerator'),denominator=build(token.fraction[1],'denominator');
    const pad=1.5+cfg.weight*.35,gap=1.5+cfg.weight*.7,barY=-data.bodyHeight*DIGIT_SIZE/2;
    const width=Math.max(numerator.right-numerator.left,denominator.right-denominator.left)+2*pad;
    for(const [slot,row,dy]of [[0,numerator,barY-gap-numerator.bottom],[1,denominator,barY+gap-denominator.top]]){
      const dx=(width-(row.right-row.left))/2-row.left;
      for(const p of row.list)parts.push({...p,x:p.x+dx,y:p.y+dy});
      if(!token.compactFraction)for(const stop of row.stops)caretStops.push({offset:token.start+token.fractionStarts[slot]+stop.offset,x:(stop.x+dx)*scale,y:(dy+stop.y)*scale});
    }
    parts.push({char:'―',x:0,y:barY,g:{paths:[`M0 0 L${width} 0`],w:width,h:0},role:'fraction-bar'});
    caretStops.unshift({offset:token.start,x:0,y:0});caretStops.push({offset:token.end,x:width*scale,y:0});
    caretStops.sort((a,b)=>a.offset-b.offset);
    return compositeInset({...token,parts,width:width*scale,scale,strokeScale:1,unsupported,caretStops},cfg);
  }
  // Sample actual strokes into narrow horizontal bands. Separate descenders
  // can share horizontal space only where their ink does not meet the next ink.
  function glyphBands(g){
    if(g.native)return [[g.native.top,g.native.bottom,-2,g.w+4]];
    if(BAND_CACHE.has(g))return BAND_CACHE.get(g);
    const bands=new Map();
    const point=(x,y)=>{const row=Math.floor(y/.25),b=bands.get(row)||[Infinity,-Infinity];b[0]=Math.min(b[0],x);b[1]=Math.max(b[1],x);bands.set(row,b);};
    const segment=(a,b)=>{const count=Math.max(1,Math.ceil(Math.hypot(b[0]-a[0],b[1]-a[1])/.125));for(let i=0;i<=count;i++){const t=i/count;point(a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t);}};
    for(const path of g.paths){const cmds=path.match(/[MLCZ]|-?\d+(?:\.\d+)?/g);let i=0,current=[0,0],start=current;
      while(i<cmds.length){const op=cmds[i++];
        if(op==='M'||op==='L'){const next=cmds.slice(i,i+2).map(Number);i+=2;if(op==='M'){start=next;point(...next);}else segment(current,next);current=next;}
        else if(op==='C'){const n=cmds.slice(i,i+6).map(Number);i+=6;const from=current;for(let k=1;k<=64;k++){const t=k/64,u=1-t,next=[0,1].map(a=>u*u*u*from[a]+3*u*u*t*n[a]+3*u*t*t*n[a+2]+t*t*t*n[a+4]);segment(current,next);current=next;}}
        else if(op==='Z'){segment(current,start);current=start;}
      }
    }
    const result=[...bands].map(([row,[left,right]])=>[row*.25,(row+1)*.25,left,right]);BAND_CACHE.set(g,result);return result;
  }
  function breaks(text){const set=new Set();try{for(const segment of new Intl.Segmenter('th',{granularity:'word'}).segment(text))set.add(segment.index+segment.segment.length);}catch{let n=0;for(const c of text){n+=c.length;if(/[\s.,!?ฯๆ]/u.test(c))set.add(n);}}return set;}
  function wrap(tokens,width,boundaries,cfg=DEFAULTS){
    const lines=[];let buf=[],used=0,lastBreak=-1;
    const advances=new Map(tokens.map(t=>[t,t.width]));
    const profiles=new WeakMap();
    const pairTucks=new WeakMap();
    const profile=t=>{
      if(profiles.has(t))return profiles.get(t);
      const result=[];const angle=.0325*cfg.variation/100,scale=t.scale||1;
      for(const p of t.parts){if(!p.g)continue;
        const reach=Math.max(Math.hypot(p.x,p.y),Math.hypot(p.x+p.g.w,p.y+p.g.h),Math.hypot(p.x+p.g.w,p.y),Math.hypot(p.x,p.y+p.g.h));
        const rotationPad=reach*angle*scale,shear=Math.tan(((cfg.slant||0)+6*(cfg.lean||0)/100)*Math.PI/180);
        for(const [lo,hi,left,right]of glyphBands(p.g)){
          if(p.clipBottom!==undefined&&p.y+lo>p.clipBottom)continue;
          const lean=-(p.y+(lo+hi)/2)*shear*scale;
          result.push([(p.y+lo)*scale-rotationPad,(p.y+hi)*scale+rotationPad,(p.x+left)*scale-rotationPad+lean,(p.x+right)*scale+rotationPad+lean]);
        }
      }profiles.set(t,result);return result;
    };
    // Pair spacing uses ฎ/ฏ/ฐ's body edge and ไ/ใ's left cap bearing. A line start
    // or explicit space keeps the full bearing; tail/mark collisions limit tucks.
    const tuckFor=(prev,next)=>{
      if(!prev||prev.space||next.space||next.newline||!next.parts.length||next.parts.some(p=>!p.g)||!prev.parts.some(p=>p.role==='base'&&/[ก-ฮะาำๅ]/u.test(p.char)))return 0;
      let tuck=(next.leadingInset||0)+(prev.trailingInset||0);
      tuck=Math.min(tuck,Math.max(0,advances.get(prev)-(prev.scale||1)*.5));
      if(!tuck||!prev.trailingInset&&!next.compactLeadingVowel&&!next.tuckedDescender&&!next.hugsPrevious)return tuck;
      const cached=pairTucks.get(prev)?.get(next);if(cached!==undefined)return cached;
      const clearance=(cfg.weight*.35*((prev.scale||1)+(next.scale||1))+.5*Math.max(prev.scale||1,next.scale||1))*(next.hugsPrevious?.45:1);
      const dy=cfg.size*.17*cfg.jitter/100+cfg.size*.16*(cfg.drift||0)/100+cfg.size*cfg.trend/100*.34*8.7*(advances.get(prev)+advances.get(next))/Math.max(width,1);
      let minimum=0;
      for(const [alo,ahi,aleft,aright]of profile(prev))for(const [blo,bhi,bleft,bright]of profile(next)){
        if(alo<=bhi+dy+clearance&&blo<=ahi+dy+clearance)minimum=Math.max(minimum,aright-bleft+clearance);
      }
      const result=Math.min(tuck,Math.max(0,advances.get(prev)-minimum));
      if(!pairTucks.has(prev))pairTucks.set(prev,new WeakMap());pairTucks.get(prev).set(next,result);return result;
    };
    const measure=items=>{
      for(const t of items){t.width=advances.get(t);delete t.nextKerning;}
      for(let i=1;i<items.length;i++){const tuck=tuckFor(items[i-1],items[i]);if(tuck){items[i-1].width-=tuck;items[i-1].nextKerning=tuck;}}
      return items.reduce((n,t)=>n+t.width,0);
    };
    const flush=(hard=false)=>{while(buf.length&&buf.at(-1).space)buf.pop();const lineWidth=measure(buf);lines.push({tokens:buf,width:lineWidth,hard});buf=[];used=0;lastBreak=-1;};
    for(const token of tokens){
      if(token.newline){flush(true);continue;}
      if(token.space&&!buf.length)continue;
      if(buf.length&&used+token.width-tuckFor(buf.at(-1),token)>width){
        if(lastBreak>0&&lastBreak<buf.length){const rest=buf.slice(lastBreak);buf=buf.slice(0,lastBreak);flush();buf=rest;while(buf.length&&buf[0].space)buf.shift();used=measure(buf);}
        else flush();
        lastBreak=-1;
        if(buf.length&&used+token.width-tuckFor(buf.at(-1),token)>width)flush();
        if(token.space&&!buf.length)continue;
      }
      const tuck=tuckFor(buf.at(-1),token);if(tuck){buf.at(-1).width-=tuck;buf.at(-1).nextKerning=tuck;used-=tuck;}
      buf.push(token);used+=token.width;if(token.space||boundaries.has(token.end))lastBreak=buf.length;
    }
    if(buf.length||!lines.length||tokens.at(-1)?.newline)flush();return lines;
  }
  // Letters wander off the line one small step at a time: neighbours stay
  // close (0, ±1, rarely ±2 steps) and the walk drifts back towards the line.
  function driftWalk(n,lineIndex,cfg){
    const out=new Array(n).fill(0);if(!cfg.drift)return out;
    const unit=cfg.size*.08*cfg.drift/100;
    let v=Math.round((hash(cfg.seed,lineIndex*7919+4001)-.5)*2.4);
    for(let i=0;i<n;i++){
      let step=Math.round((hash(cfg.seed,lineIndex*7919+i*31+4003)-.5)*3.2);
      if(Math.abs(v)>=3&&Math.sign(step)===Math.sign(v)&&hash(cfg.seed,lineIndex*7919+i*31+4005)<.7)step=-step;
      v=Math.max(-4,Math.min(4,v+step));out[i]=v*unit;
    }
    return out;
  }
  function baselineAt(x,width,lineIndex,cfg){
    const t=x/Math.max(width,1);const phase=hash(cfg.seed,lineIndex+201)*Math.PI*2;
    const tilt=(hash(cfg.seed,lineIndex+803)-.5)*1.4;
    const wave=Math.sin(t*Math.PI*1.7+phase)-Math.sin(phase);
    const wave2=(Math.sin(t*Math.PI*3.2+phase*.7)-Math.sin(phase*.7))*.25;
    return cfg.size*(cfg.trend/100)*.34*(wave+wave2+tilt*t);
  }
  function layout(text,config,data,offsets={}){
    const outer=DECKS;DECKS=new Map();try{return layoutText(text,config,data,offsets);}finally{DECKS=outer;}
  }
  function layoutText(text,config,data,offsets={}){
    const cfg={...DEFAULTS,...config};const normalized=text.replace(/\r\n?/g,'\n');
    let precedingBodyTop=-data.bodyHeight;
    const rawTokens=SCIENCE.classify(tokenize(normalized)),runs=[];
    for(let i=1;i<rawTokens.length-1;i++)if(rawTokens[i].raw==='.'&&/^[0-9๐-๙]$/.test(rawTokens[i-1].display??rawTokens[i-1].raw)&&/^[0-9๐-๙]$/.test(rawTokens[i+1].display??rawTokens[i+1].raw))rawTokens[i].numericDot=true;
    // Classify whole English words, including apostrophes and punctuation,
    // without applying English spacing to Thai or across explicit newlines.
    for(let i=0;i<rawTokens.length;){
      const start=i,t=rawTokens[i],kind=t.newline?'newline':t.space?'space':'word';i++;
      if(kind!=='newline')while(i<rawTokens.length&&!rawTokens[i].newline&&rawTokens[i].space===(kind==='space'))i++;
      const raw=rawTokens.slice(start,i).map(t=>t.raw).join('');
      runs.push({start,end:i,kind,english:kind==='word'&&/[A-Za-z]/.test(raw)&&/^[\x21-\x7e’“”‘]+$/.test(raw)});
    }
    for(let r=0;r<runs.length;r++){
      const run=runs[r];
      if(run.english)for(let i=run.start;i<run.end-1;i++){
        if(/^[A-Za-z]$/.test(rawTokens[i].raw)&&/^[A-Za-z]$/.test(rawTokens[i+1].raw))rawTokens[i].englishLetterGap=true;
      }
      if(run.kind==='space'&&runs[r-1]?.english&&runs[r+1]?.english)for(let i=run.start;i<run.end;i++){
        if(/^[ \t]$/.test(rawTokens[i].raw))rawTokens[i].englishSpace=true;
      }
    }
    const tokens=stackScripts(rawTokens.map((t,i)=>{
      if(t.newline){precedingBodyTop=-data.bodyHeight;return {...t,width:0,parts:[],unsupported:new Set()};}
      const token=cluster(t,i,cfg,data);
      for(const part of token.parts){
        if(part.char==='ๆ'&&part.g)part.y=precedingBodyTop-(part.g.headTop||0);
        if(part.role==='base'&&/[ก-ฮ]/u.test(part.char))precedingBodyTop=Math.max(-data.bodyHeight,part.y);
      }
      return token;
    }),cfg,data);
    const boundaries=breaks(normalized),wordGap=(cfg.wordGap||0)/100,thai=t=>/[ก-๙]/u.test(t.raw);
    // People write the letters of a word close together and leave a visible
    // gap between words, even where Thai text has no space.
    let word=0;
    for(let i=0;i<tokens.length;i++){
      const t=tokens[i],n=tokens[i+1];t.word=word;
      if(t.space||t.newline||boundaries.has(t.end))word++;
      // Numbers are written in one quick run: digits huddle together.
      if(cfg.narrow&&n&&!t.math&&!n.math&&/^[0-9๐-๙]$/u.test(t.display??t.raw)&&/^[0-9๐-๙.,:/\-]$/u.test(n.display??n.raw))
        t.width-=Math.min(cfg.size*.3,t.width*.28)*cfg.narrow/100*(.2+hash(cfg.seed,t.start+1777)*1.5);
      if(!wordGap||!n||t.space||t.newline||n.space||n.newline||t.math||n.math||!thai(t)||!thai(n))continue;
      // Most word boundaries get only a little room; now and then a slightly
      // wider pause, never more than about half a letter extra.
      const r=hash(cfg.seed,t.start+947);
      if(boundaries.has(t.end))t.width+=cfg.size*wordGap*(r>.75?.4+2*(r-.75):.3*r);
      else t.width=Math.max(t.width*.5,t.width-cfg.size*wordGap*(.28+(r-.5)*.4));
    }
    const lines=wrap(tokens,cfg.width,boundaries,cfg);
    // Keep even large stacked marks inside the page at extreme slider values.
    let minInk=0,maxInk=0,measureIndex=0;
    lines.forEach((line,lineIndex)=>{let x=0;const walk=driftWalk(line.tokens.length,lineIndex,cfg);for(const [ti,token] of line.tokens.entries()){
      const dy=token.math?0:baselineAt(x,cfg.width,lineIndex,cfg)+walk[ti]+(hash(cfg.seed,measureIndex+577)-.5)*cfg.size*.17*(cfg.jitter/100);
      const angle=token.math?0:(hash(cfg.seed,measureIndex+711)-.5)*.065*(cfg.variation/100),scale=token.scale||cfg.size/data.bodyHeight;
      for(const p of token.parts){const box=p.g?.native?{w:p.g.w+4,h:p.g.native.bottom-p.g.native.top,y:p.y+p.g.native.top}:p.g?{w:p.g.w,h:p.g.h,y:p.y}:{w:13,h:13,y:-13};
        for(const xx of [p.x+(p.g?.inkLeft||0),p.x+box.w])for(const yy of [box.y,box.y+box.h]){const y=dy+(Math.sin(angle)*xx+Math.cos(angle)*yy)*scale;minInk=Math.min(minInk,y);maxInk=Math.max(maxInk,y);}}
      x+=token.width;measureIndex++;
    }});
    const edge=20+cfg.weight*cfg.size/13;
    const hasDescendingRepeat=tokens.some(t=>t.parts.some(p=>p.char==='ๆ'||p.g?.englishSizeNormalization&&p.g.h>p.g.bodyBaseline));
    const hasFraction=tokens.some(t=>t.parts.some(p=>p.role==='fraction-bar'));
    const repeatClearance=hasDescendingRepeat||hasFraction?maxInk-minInk+cfg.size*(.12+cfg.weight*.7/data.bodyHeight):0;
    const pageWidth=794,pageHeight=1123,marginX=(pageWidth-cfg.width)/2,firstBaseline=Math.max(105,edge-minInk),lineStep=(s=>cfg.lineSnap>0?Math.ceil(s/cfg.lineSnap-1e-6)*cfg.lineSnap:s)(cfg.lineHeight<1.6&&!hasFraction?cfg.size*cfg.lineHeight:Math.max(cfg.size*cfg.lineHeight,repeatClearance));
    const bottomMargin=Math.max(100,maxInk+edge);
    const perPage=Math.max(1,Math.floor((pageHeight-bottomMargin-firstBaseline)/lineStep)+1);
    const pages=[];const unsupported=new Set();let clusterIndex=0;
    lines.forEach((line,lineIndex)=>{
      const pageIndex=Math.floor(lineIndex/perPage);if(!pages[pageIndex])pages[pageIndex]={index:pageIndex,lines:[],width:pageWidth,height:pageHeight};
      const baseY=firstBaseline+(lineIndex%perPage)*lineStep;let x=marginX;
      const placed=[],walk=driftWalk(line.tokens.length,lineIndex,cfg);
      for(const [ti,token] of line.tokens.entries()){
        token.unsupported.forEach(c=>unsupported.add(c));
        const trend=token.math?0:baselineAt(x-marginX,cfg.width,lineIndex,cfg)+walk[ti];
        const jitter=token.math?0:(hash(cfg.seed,clusterIndex+577)-.5)*cfg.size*.17*(cfg.jitter/100);
        const rotation=token.math?0:(hash(cfg.seed,clusterIndex+711)-.5)*.065*(cfg.variation/100);
        // Whole words lean together, each a little differently.
        const lean=token.math?0:(cfg.slant||0)+(hash(cfg.seed,(token.word??clusterIndex)+313)-.5)*12*(cfg.lean||0)/100+(token.messTilt||0);
        const shear=Math.tan(lean*Math.PI/180);
        placed.push({...token,x,y:baseY+trend+jitter,trend,jitter,rotation,shear,index:clusterIndex++});x+=token.width;
      }
      const guide=Array.from({length:65},(_,i)=>({x:marginX+cfg.width*i/64,y:baseY+baselineAt(cfg.width*i/64,cfg.width,lineIndex,cfg)}));
      pages[pageIndex].lines.push({...line,index:lineIndex,baseY,placed,guide});
    });
    // Apply user adjustments after wrapping: moving ink must not push neighbours
    // or recenter every line. Offsets are in glyph coordinates, shared by export.
    for(const token of tokens)token.parts.forEach((p,i)=>{
      p.id=token.scriptColumn?p.sourceStart+':'+p.sourcePart:token.start+':'+i;
      const offset=offsets[p.id];
      if(offset&&Number.isFinite(offset.x)&&Number.isFinite(offset.y)){p.x+=offset.x;p.y+=offset.y;p.manualX=offset.x;p.manualY=offset.y;}
    });
    return {pages,lines,cfg,unsupported:[...unsupported],clusters:clusterIndex,marginX,lineStep,firstBaseline,inkTop:minInk,inkBottom:maxInk};
  }
  function pageSVG(page,doc,{guides=false,paper=true,background=true,idPrefix=''}={}){
    const cfg=doc.cfg;const out=[`<svg xmlns="http://www.w3.org/2000/svg" width="${page.width}" height="${page.height}" viewBox="0 0 ${page.width} ${page.height}" shape-rendering="geometricPrecision" text-rendering="geometricPrecision" role="img" aria-label="หน้ากระดาษลายมือ ${page.index+1}">`];
    if(background)out.push(`<rect width="${page.width}" height="${page.height}" fill="#fff"/>`);
    if(paper&&cfg.paper==='grid'){out.push('<defs><pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse"><path d="M24 0H0V24" fill="none" stroke="#e9edf5" stroke-width=".8"/></pattern></defs><rect width="794" height="1123" fill="url(#grid)"/>');}
    if(paper&&cfg.paper==='dots'){out.push('<defs><pattern id="dots" width="24" height="24" patternUnits="userSpaceOnUse"><circle cx="12" cy="12" r=".8" fill="#dce3ef"/></pattern></defs><rect width="794" height="1123" fill="url(#dots)"/>');}
    if(paper&&cfg.paper==='ruled')for(let y=doc.firstBaseline;y<1060;y+=doc.lineStep)out.push(`<path d="M40 ${y+3}H754" stroke="#dfe6f2" stroke-width="1"/>`);
    for(const line of page.lines){
      if(guides)out.push(`<path d="${line.guide.map((p,i)=>`${i?'L':'M'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`).join(' ')}" stroke="#f08353" stroke-width="1.5" stroke-dasharray="5 5" fill="none" opacity=".7"/>`);
      for(const token of line.placed){
        const scale=token.scale||cfg.size/13;const cos=Math.cos(token.rotation),sin=Math.sin(token.rotation),sh=token.shear||0;
        out.push(`<g data-cluster="${token.index}" transform="matrix(${cos*scale} ${sin*scale} ${(-sin-sh*cos)*scale} ${(cos-sh*sin)*scale} ${token.x} ${token.y})" fill="none" stroke="${escape(cfg.ink)}" stroke-width="${cfg.weight*.7*(token.strokeScale??1)}" stroke-linecap="round" stroke-linejoin="round">`);
        for(let pi=0;pi<token.parts.length;pi++){
          const part=token.parts[pi];
          const elementId=escape(part.id||token.start+':'+pi);
          if(!part.g){out.push(`<g data-element="${elementId}" data-char="${escape(part.char)}" transform="translate(${part.x} ${part.y})"><text fill="${escape(cfg.ink)}" stroke="none" font-family="Tahoma,sans-serif" font-size="13">${escape(part.char)}</text></g>`);continue;}
          const clipId=`${escape(idPrefix)}tail-${page.index}-${token.index}-${pi}`;
          if(part.clipBottom!==undefined)out.push(`<defs><clipPath id="${clipId}"><rect x="${-50+(part.manualX||0)}" y="${-80+(part.manualY||0)}" width="150" height="${80+part.clipBottom}"/></clipPath></defs>`);
          if(part.clipBottom!==undefined)out.push(`<g clip-path="url(#${clipId})">`);
          out.push(`<g data-element="${elementId}" data-char="${escape(part.char)}" transform="translate(${part.x} ${part.y})"${part.strokeScale!==undefined?` stroke-width="${cfg.weight*.7*(token.strokeScale??1)*part.strokeScale}"`:''}>`);
          if(part.g.native)out.push(`<text y="${part.g.bodyBaseline||part.g.h}" fill="${escape(cfg.ink)}" stroke="none" font-family="Arial,DejaVu Sans,sans-serif" font-size="${part.g.native.size}" font-weight="${Math.round(Math.min(900,400+Math.max(0,cfg.weight-1)*180))}">${escape(part.char)}</text>`);
          else part.g.paths.forEach(d=>out.push(`<path d="${d}"/>`));out.push('</g>');
          if(part.clipBottom!==undefined)out.push('</g>');
        }out.push('</g>');
      }
    }out.push('</svg>');return out.join('');
  }
  const api={DEFAULTS,STYLE,APP_DEFAULTS:{...DEFAULTS,...STYLE},hash,tokenize,cluster,wrap,baselineAt,layout,pageSVG};root.HandwritingEngine=api;
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
