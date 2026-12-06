// Hand-drawn tick marks (✓) for true/false answers. pdf-editor.js adds them as the variants
// of "✓"; each answer picks one at random. These are drawn as uneven pen strokes until
// ticks traced from a real sample sheet replace them.
(function(root){
  let seed=20261206;const rand=()=>((seed=(seed*1103515245+12345)%2147483648)/2147483648);
  const marks=[];
  for(let i=0;i<10;i++){
    // A short stroke down to the bottom point, then a long stroke up to the right.
    const w=13+rand()*5,h=14+rand()*5,bx=w*(.3+rand()*.12),by=h,sx=rand()*1.5,sy=h*(.45+rand()*.15);
    const ex=w-rand()*1.5,ey=rand()*2,mx=(bx+ex)/2+(rand()-.3)*1.6,my=(by+ey)/2+(rand()-.5)*1.6;
    const p=(x,y)=>`${x.toFixed(2)} ${y.toFixed(2)}`;
    marks.push({paths:[`M ${p(sx,sy)} L ${p((sx+bx)/2+(rand()-.5),(sy+by)/2+rand()*.8)} L ${p(bx,by)} L ${p(mx,my)} L ${p(ex,ey)}`],w,h,bodyBaseline:h});
  }
  root.HandwritingTickMarks=marks;
})(typeof window!=='undefined'?window:globalThis);
