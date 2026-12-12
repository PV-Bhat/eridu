// An engraved river elevation behind an animated murmuration. The
// illustration is independent of the run and never encodes results.
type Surface=OffscreenCanvas|HTMLCanvasElement;
type Ink=OffscreenCanvasRenderingContext2D|CanvasRenderingContext2D;
const pi=Math.PI;
const tau=pi*2;
const charcoal="#1e3749",paper="#f6f0e2",brass="#b28240",vermilion="#b64d28";
function randomSource(seed:number) {
  return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
}

function plate(c:Ink,w:number){
  const rand=randomSource(2187);
  const line=(x:number,y:number,u:number,v:number,tint:string,l=.55)=>{
    c.strokeStyle=tint;c.lineWidth=l;c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.stroke();
  };
  const arc=(r:number,tint:string,l=.64)=>{
    c.strokeStyle=tint;c.lineWidth=l;c.beginPath();c.arc(0,0,r,pi*.89,pi*2.11);c.stroke();
  };
  const fill=(x:number,y:number,u:number,v:number,color:string)=>{
    c.fillStyle=color;c.fillRect(x,y,u,v);
  };
  // Solar altitude scale and engraved azimuths.
  for(const r of [132,141,203,209])arc(r,"#a07e484f");
  for(let i=0;i<=144;i++){
    const a=pi+i*pi/144,co=Math.cos(a),si=Math.sin(a);
    const outer= i%12===0?226:i%4===0?216:209;
    line(199*co,199*si,outer*co,outer*si,i%12===0?brass:"#b997616e",i%12===0?1.15:.66);
    if(i%12===0)line(136*co,136*si,196*co,196*si,"#b6905c59");
  }
  for(const d of [-1,1]){
    for(let i=0;i<8;i++){
      c.beginPath();c.moveTo(d*(230+i*5),53);c.bezierCurveTo(d*(405+i*18),-80,d*(612-i*13),-105-i*10,d*(w+80),-130-i*19);
      c.lineWidth=.52;c.strokeStyle="#ac885642";c.stroke();
    }
  }
  c.save();
  c.beginPath();c.arc(0,0,124,0,tau);c.clip();
  const day=c.createLinearGradient(0,-124,0,90);
  day.addColorStop(0,"#cf5127");day.addColorStop(.52,"#ed8842");day.addColorStop(1,"#e3b962");
  c.fillStyle=day;c.fillRect(-125,-125,250,250);
  for(let i=0;i<72;i++)fill(-125,i*3-121,250,.32+i*.022,paper);
  for(let i=0;i<65;i++)fill(-123+rand()*200,rand()*158-115,8+rand()*74,.6,"#fff2be9c");
  c.restore();

  // Successive ranges drawn with the same ridgeline at different depths.
  for(let layer=0;layer<3;layer++){
    const tint=["#d9cdb7","#b7b6ac","#98a4a4"][layer]!;
    const ridge=(x:number)=>43+layer*24-62*Math.exp(-(((Math.abs(x)-360)/192)**2))
      +14*Math.sin(x*.024+layer*2)+7*Math.cos(x*.054-layer)+4*Math.cos(x*.16);
    c.beginPath();c.moveTo(-w,104);
    for(let x=-w;x<=w;x+=3)c.lineTo(x,ridge(x)+rand()*3);
    c.lineTo(w,104);c.fillStyle=tint;c.fill();
    for(let i=0;i<520;i++){
      const x=rand()*w*2-w, y=ridge(x)+rand()*19;
      if(y<90)line(x,y,x-5,y+7,paper+"80");
    }
  }
  const building=(x:number,base:number,width:number,h:number,tint:string,roof:string,dome=false)=>{
    const l=x-width/2,r=x+width/2,t=base-h;
    fill(l,t,width,h,tint);fill(x+width*.13,t,width*.37,h,"#15253663");
    fill(l-1,t+1,width+2,1.3,brass);
    fill(l-1,t-1,width+2,1.8,charcoal);
    const rise=width*(dome?.5:.4);
    c.fillStyle=roof;c.beginPath();c.moveTo(l-1,t-1);
    if(dome)c.arc(x,t-1,width/2+1,pi,tau);
    else {c.lineTo(x,t-rise);c.lineTo(r+1,t-1);}
    c.fill();
    line(x,t-rise-1,x,t-rise-7,brass,1);
    if(width>17){
      for(let u=l+3;u<r-1;u+=4.5){
        for(let v=t+5;v<base-4;v+=10)fill(u,v,1.6,4.7,rand()<.8?"#efd398":"#102739");
      }
    }
  };
  for(let band=0;band<3;band++) {
    for(let x=-486;x<486;){
      const size=9+rand()*22;
      const h=(.3+rand()*.7)*(116-band*25)*Math.pow(1-Math.abs(x)/490,.65);
      building(x,104,size,h,["#899698","#506978",charcoal][band]!,rand()<.28?vermilion:charcoal);
      x+=size*.81;
    }
  }
  for(const side of [-1,1]){
    for(const [x,h] of [[85,84],[161,66],[230,51],[306,35]] as const){
      building(side*x,104,17,h,charcoal,vermilion);
      building(side*x,110-h,12,16,charcoal,brass,true);
    }
    for(let k=0;k<65;k++){
      const x=side*(65+rand()*485),y=100-(1-Math.abs(x)/590)*(10+rand()*36);
      c.fillStyle=charcoal;c.beginPath();c.ellipse(x,(104+y)/2,1+rand()*2,(104-y)/2,0,0,tau);c.fill();
    }
    for(let k=0;k<5;k++)building(side*(25+k*16),104,17,75-k*9,charcoal,brass);
  }
  building(0,102,72,48,charcoal,brass);
  building(0,54,49,22,charcoal,"#8d5126");
  building(0,30,30,26,charcoal,charcoal,true);
  building(0,4,10,9,charcoal,brass,true);
  line(0,-10,0,-39,charcoal,1.3);
  c.beginPath();c.arc(0,-26,7,0,tau);c.strokeStyle=charcoal;c.lineWidth=1.5;c.stroke();
  for(let k=-2;k<=2;k++){
    const y=78+Math.abs(k)*2;
    fill(k*11-3,y,6,104-y,paper);
    c.beginPath();c.arc(k*11,y,3,pi,tau);c.fillStyle=paper;c.fill();
  }
  // Reflected copper, rowing skiffs and rippled ink along the levee.
  line(-w,104,w,104,charcoal,1.3);
  for(let i=0;i<1200;i++){
    const t=rand(),x=(rand()-.5)*(1-t*.58)*1150,y=105+Math.pow(t,1.8)*87;
    const color=Math.abs(x)<60*(1+t)?(rand()<.5?brass:vermilion):charcoal;
    c.globalAlpha=(1-t)*.66;
    fill(x,y,rand()*38+3,rand()+.32,color);
  }
  c.globalAlpha=1;
  for(const x of [-221,128,298]){
    const y=119+rand()*17;
    c.fillStyle=charcoal;c.beginPath();c.moveTo(x-15,y);c.lineTo(x+17,y);c.lineTo(x+10,y+5);c.lineTo(x-9,y+5);c.fill();
    line(x,y,x,y-34,charcoal,1);
    c.beginPath();c.moveTo(x-2,y-31);c.lineTo(x-2,y-4);c.lineTo(x-16,y-4);c.fillStyle=x<0?vermilion:brass;c.fill();
  }
}

// Keep the engraved plate and all its little wing paths in the same CPU
// raster backend. Otherwise the loading screen competes with the first
// WebGL uploads, particularly on machines with software graphics.
export const inkOptions = { alpha: false, willReadFrequently: true } as const;

export function paintFlock(canvas:Surface,createLayer:(w:number,h:number)=>Surface){
  const c=canvas.getContext("2d",inkOptions) as Ink;
  const rand=randomSource(731);
  const flock=Array.from({length:680},(_,i)=>({
    side:i<410?1:-1,offset:rand(),size:rand()**3*3.1+1.15,
    a:rand()*tau,b:rand()*tau,r:rand()**.62,
  }));
  let back:Surface,scale=1,center=0,half=0;
  function resize(w:number,h:number,ratio:number) {
    canvas.width=Math.max(1,Math.floor(w*ratio));canvas.height=Math.max(1,Math.floor(h*ratio));
    half=canvas.width/2;center=canvas.height*.49;
    scale=Math.min(canvas.height/800,Math.max(canvas.width/1060,Math.min(canvas.width/650,canvas.height/1080)));
    back=createLayer(canvas.width,canvas.height);
    const ctx=back.getContext("2d",inkOptions) as Ink;
    ctx.fillStyle=paper;ctx.fillRect(0,0,canvas.width,canvas.height);
    ctx.translate(half,center);ctx.scale(scale,scale);
    plate(ctx,Math.ceil(half/scale)+4);
  }
  function draw(t:number) {
    c.setTransform(1,0,0,1,0,0);c.drawImage(back,0,0);
    c.setTransform(scale,0,0,scale,half,center);
    // Each group follows a moving front. Neighbours share its heading
    // and updraft, with independent spacing and wingbeats.
    for(const bird of flock){
      const {a,b,r,offset,side,size}=bird;
      const front=(t*.071+(side>0?.27:.64)+(b<1.6?.5:0)+offset*.355)%1;
      const spread=Math.sin(pi*offset);
      const x=(front-.5)*side*1680+Math.cos(a+t*.51)*r*54;
      const y=-82+37*Math.sin(x*.009+t*.72+side)+18*Math.cos(t*1.1+x*.017)
        +side*29+Math.sin(b+t*.62)*r*(9+spread*54);
      const wing=size*(.35+.77*Math.sin(t*7+a));
      const pitch=size*(.22*Math.cos(x*.009+t*.72+side)-.24*Math.sin(t*1.1+x*.017));
      c.fillStyle=a<.37?vermilion:side>0?charcoal:"#445f6e";
      c.beginPath();c.moveTo(x-size,y-wing-pitch);c.lineTo(x,y-.47);
      c.lineTo(x+size,y-wing+pitch);c.lineTo(x,y+size*.5);c.fill();
    }
  }
  return {resize,draw};
}

// Schedule only one frame at a time. If the compositor stalls while the
// city is being built, resume at the current wing phase without catch-up.
export function startFlock(view: ReturnType<typeof paintFlock>, still: boolean) {
  if (still) {
    view.draw(0);
    return () => {};
  }
  let last = performance.now();
  view.draw(last / 1000);
  const tick = (now: number) => {
    if (now - last >= 1000 / 30 - 1) {
      last = now;
      view.draw(now / 1000);
    }
    frame = requestAnimationFrame(tick);
  };
  let frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
}
