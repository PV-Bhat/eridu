import type { Day, District, Tower } from "./model";

export type Point = { x: number; y: number };
export const W = 1280, H = 800;
export const stream = (y: number) => 640 - (y - 400) * .32 + 28 * Math.sin((y - 400) / 99);
const width = (y: number) => 86 + 95 * Math.exp(-(((y - 403) / 135) ** 2)) + 8 * Math.cos(y / 61);
export const bank = (y: number, sign: number) => stream(y) + sign * width(y);

// Seat order, not wealth rank, anchors the geography throughout a replay.
export function plan(n: number) {
  const columns = Math.max(1, Math.ceil(Math.sqrt(n / 4)));
  const rows = Math.ceil(n / (columns * 2));
  const scale = Math.min(1.13, 2 / columns, 3 / rows);
  const lots = Array.from({ length: n }, (_, i) => {
    const row = Math.floor(i / (columns * 2)), col = Math.floor(i / 2) % columns;
    const sign = i % 2 ? 1 : -1;
    const y = 93 + (row + .5) * 655 / rows + (col % 2 ? 27 : -15) * scale + sign * 11;
    const margin = width(y) + 35;
    return { x: stream(y) + sign * (margin + (col + .5) * (558 - margin) / columns), y };
  });
  return { lots, scale };
}

function random(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

type Context = CanvasRenderingContext2D;
function brush(c: Context) {
  function stroke(col: string, w: number, ...coords: number[]) {
    c.beginPath();
    for (let i = 0; i < coords.length; i += 2) c.lineTo(coords[i]!, coords[i+1]!);
    c.strokeStyle = col; c.lineWidth = w; c.stroke();
  }
  function poly(col: string, ...coords: number[]) {
    c.beginPath();
    for (let i = 0; i < coords.length; i += 2) c.lineTo(coords[i]!, coords[i+1]!);
    c.closePath(); c.fillStyle = col; c.fill();
  }
  function oval(col: string, x: number, y: number, w: number, h: number) {
    c.beginPath(); c.ellipse(x,y,w,h,0,0,2*Math.PI); c.fillStyle = col; c.fill();
  }
  function diamond(col: string, x: number, y: number, w: number, h = .46*w) {
    poly(col, x-w,y, x,y-h, x+w,y, x,y+h);
  }
  function tree(x: number, y: number, s: number, palm = false) {
    oval("#243f3060",x+s*.39,y,s*.7,s*.18);
    stroke("#684632",s*.09,x,y,x,y-s*.72);
    if (!palm) {
      poly("#164934",x-s*.25,y-s*.21,x,y-s*1.35,x+s*.23,y-s*.24,x,y-s*.11);
      poly("#648340",x-s*.25,y-s*.21,x,y-s*1.35,x-s*.04,y-s*.21);
      return;
    }
    for (let j = 0; j < 8; j++) {
      const a = j * Math.PI / 4, u = Math.cos(a) * s, v = Math.sin(a) * s;
      const t = y - s*.77;
      poly(["#194a36","#578441","#236044","#80a442"][j%4]!, x,t, x+u*.36+v*.17,t+v*.22-s*.23,
        x+u*.71,t+v*.46, x+u*.3-v*.12,t+v*.23-s*.08);
    }
  }
  return { stroke, poly, oval, diamond, tree };
}

// Draw once at map resolution. Panning, selecting and animating routes never rebuild the terrain.
export function landscape(c: Context, n: number) {
  const { stroke, poly, oval, diamond, tree } = brush(c);
  const rand = random(328);
  const { lots, scale } = plan(n);
  c.fillStyle = "#e7c783"; c.fillRect(-1200,-1000,3800,2900);
  // Alluvium, cultivated strips, fallow land and wind breaks.
  for (let i=0; i<1500; i++) {
    const x = rand()*2600-650, y = rand()*1800-500, r = 30+rand()*130;
    oval(["#d1904a27","#fff4ad35","#d4964d20","#ffeb9b40"][i%4]!, x,y,r,r*.44);
  }
  for (let row=-10;row<25;row++) for (let col=-5;col<14;col++) {
    const x = col*166 + (row%2)*83, y=row*39;
    const near = Math.abs(x-stream(y)) < width(y)+475;
    if (rand() > (near ? .84 : .22)) continue;
    const paint = ["#c89440","#a3ad54","#c7bc5d","#809746","#dcb555","#d79348","#aab058","#8b9b41","#d8aa4f"];
    diamond("#b08c43",x,y,83,39);
    diamond(paint[Math.floor(rand()*paint.length)]!,x,y,80,37);
    const step = 5+rand()*5;
    for (let u=-71;u<72;u+=step) {
      stroke("#634a2430",2,x-38+u*.5,y+18+u*.229,x+38+u*.5,y-18+u*.229);
      stroke("#fff39c66",1,x-36+u*.5,y+18+u*.229,x+40+u*.5,y-18+u*.229);
    }
    if (rand()<.4) for(let j=0;j<7;j++) tree(x-71+10*j,y+4.7+4.65*j,7+rand()*10);
  }
  for (let i=0;i<13000;i++) {
    c.fillStyle = i%2 ? "#70442720" : "#fff3c04a";
    c.fillRect(rand()*2300-500,rand()*1700-450,1+rand()*5,1.3);
  }
  for (const sign of [-1,1]) {
    const shore: number[] = [];
    for (let y=-950;y<1800;y+=6) shore.push(bank(y, sign),y);
    stroke("#677d43",90,...shore);
    stroke("#9aa84a",67,...shore);
    stroke("#786039",30,...shore);
    stroke("#edc687",25,...shore);
    stroke("#fff0b0",8,...shore);
    for (let i=0;i<160;i++) {
      const y=rand()*1440-320;
      tree(bank(y,sign)+sign*(20+rand()*28),y,10+rand()*19,i%3===0);
    }
    const inland = lots.filter(p => (p.x-stream(p.y))*sign > 0);
    for (const p of inland) {
      const y = p.y + (p.x>640 ? 40 : -36) * scale;
      const nearest = inland.filter(t => t.y > p.y+70*scale)
        .sort((a,b) => Math.hypot(a.x-p.x,a.y-p.y)-Math.hypot(b.x-p.x,b.y-p.y))[0];
      const links = [[p.x,p.y,bank(y,sign),y]];
      if (nearest) links.push([p.x,p.y,nearest.x,nearest.y]);
      for (const link of links) {
        stroke("#8a703a99",18*scale,...link);
        stroke("#f6d794",14*scale,...link);
        stroke("#ffeab3",4*scale,...link);
      }
    }
  }
  const water = (inset: number, color: string) => {
    const ps: number[]=[];
    for (let y=-950;y<1800;y+=5) ps.push(bank(y,-1)+inset,y);
    for (let y=1800;y>=-950;y-=5) ps.push(bank(y,1)-inset,y);
    poly(color,...ps);
  };
  water(0,"#785a38"); water(4,"#9dede0"); water(7,"#46c9ba"); water(14,"#17b4b1");
  water(27,"#119fa7"); water(46,"#118e9c"); water(65,"#108593");
  for(let i=0;i<2500;i++){
    const y=rand()*1700-450, x=stream(y)+(rand()*2-1)*(width(y)-13);
    stroke(i%3 ? "#c0ffea66" : "#16657755",rand()*1.7,x,y,x+2+rand()*12,y-.6);
  }
  for(let y=-180;y<1050;y+=20) for(const side of [-1,1]) {
    const x=bank(y,side);
    diamond("#926138",x,y,6); diamond("#ffe6a5",x,y-3,6);
  }
  // Arched bridges with voussoirs, parapets, cutwaters and standards.
  for(const y of [122,404,697]){
    const x1=bank(y,-1)-18, x2=bank(y,1)+18;
    const spans=Math.round((x2-x1)/42), w=(x2-x1)/spans;
    for(let i=0;i<spans;i++){
      const x=x1+i*w;
      oval("#15465277",x+w*.31,y+10,w*.59,8);
      c.fillStyle="#956139"; c.beginPath(); c.moveTo(x,y+10);c.lineTo(x+6,y+10);
      c.bezierCurveTo(x+6,y-11,x+w-6,y-11,x+w-6,y+10);
      c.lineTo(x+w,y+10);c.lineTo(x+w,y-10);c.lineTo(x,y-10);c.fill();
      diamond("#f9ce87",x,y+8,8);
      stroke("#c68948",9,x,y+7,x,y-10);
    }
    for(const [dy,col,w] of [[-13,"#936038",17],[-14,"#ffe7a4",14],[-14,"#deaa68",8],[-7,"#fff1c1",3]] as const)
      stroke(col,w,x1,y+dy,x2,y+dy);
    for(let x=x1;x<x2;x+=w) for(const dy of [-21,-7]) {
      c.fillStyle="#825031"; c.fillRect(x-3,y+dy-5,6,7);
      diamond("#fff4b7",x,y+dy-6,5);
    }
  }
  for(const y of [255,554,758,35]){
    const x = stream(y) + (y%2 ? -27 : 26);
    c.save();c.translate(x,y);c.rotate(-.97);
    oval("#06496388",0,5,39,9);
    poly("#593429",-38,0,-15,11,18,9,38,0,15,-9,-18,-9);
    poly("#cb7836",-32,0,-16,6,15,6,32,0,14,-6,-16,-6);
    stroke("#a6f5dd",2,-27,8,-55,13);stroke("#a6f5dd",2,-27,-8,-55,-13);
    c.restore();
    stroke("#562e1a",2,x,y,x,y-52);
    poly("#fff3cd",x+1,y-51,x+23,y-13,x+2,y-9);
    poly("#ecad65",x-3,y-43,x-16,y-10,x-3,y-11);
    poly("#b4462a",x,y-54,x+16,y-51,x,y-47);
  }
}

const roofs = ["#b75129","#ca6830","#146073","#dd8b3a","#215880","#26847a"];
function masonry(c: Context) {
  const { stroke, poly, oval, diamond } = brush(c);
  function stack(x:number, y:number, w:number, h:number, roof:string, windows=true, dark=false) {
    const d=w*.46, t=y-h;
    poly(dark ? "#176278":"#ffdc9c",x-w,y,x,y+d,x,t+d,x-w,t);
    poly(dark ? "#10374f":"#b97042",x+w,y,x,y+d,x,t+d,x+w,t);
    if(windows) for(const s of [-1,1]){
      const slots=Math.max(2,Math.round(w/8));
      for(let j=0;j<slots;j++){
        const a=(j+.5)/slots;
        const u=x+w*s*a, v=t+d*(1-a)+h*.28;
        stroke(s<0 ? "#70452c" : "#452f2c",Math.max(1,w/slots*.42),u,v,u,v+h*.52);
        stroke("#ffecad",1,u-2,v-1,u+2,v-1);
      }
    }
    diamond("#69372688",x,t+2,w+2);
    diamond(roof,x,t,w+2);
    stroke("#ffe7a6",1.3,x-w-2,t,x,t+d+1,x+w+2,t);
    return t;
  }
  function crown(x:number,y:number,r:number,roof:string){
    oval("#62382b88",x+2,y+2,r*1.2,r*.46);
    const g=c.createLinearGradient(x-r,y-r,x+r,y);
    g.addColorStop(0,"#fff6b8");g.addColorStop(.24,"#ffcf55");g.addColorStop(.6,roof);g.addColorStop(1,"#65381d");
    c.fillStyle=g;c.beginPath();c.arc(x,y,r,Math.PI,0);c.ellipse(x,y,r,r*.35,0,0,Math.PI);c.fill();
    stroke("#f9d074",1.3,x,y-r,x,y-r-9); oval("#ffea85",x,y-r-6,2.2,2.2);
  }
  function tower(x:number,y:number,tier:number,style:number,citadel=false){
    const base=citadel ? 66 : 22+tier*1.55, layers=citadel ? 5 : tier;
    const roof=roofs[style%roofs.length]!;
    let top=y;
    for(let i=0;i<layers;i++){
      const size=base*(1-i*.61/layers);
      top=stack(x,top,size,citadel?16:10, i%2 ? "#ffd078":roof,true,i%2===0);
      if (i===0 || citadel) for(const s of [-1,1]){
        const a=x+s*size*.76;
        stack(a,top+size*.095,size*.12,7,"#ffd278",false);
      }
    }
    const r=base*.29;
    top=stack(x,top,r*1.16,citadel?22:14,roof,true,true);
    if(style%3 || citadel) crown(x,top,r,citadel?"#de8024":roof);
    else poly(roof,x-r*1.24,top,x,top-r*2,x+r*1.24,top,x,top+r*.52);
    stroke("#633e25",1.5,x,top-r,x,top-r-19);
    poly("#b73019",x,top-r-19,x+19,top-r-15,x,top-r-10);
  }
  return { stack, tower, crown };
}

function quarter(c: Context, district: District, index: number, towers: Tower[]) {
  const { tree, diamond, oval, poly, stroke } = brush(c);
  const { stack, tower, crown } = masonry(c);
  const rand=random(72+index);
  oval("#68412b44",9,12,120,52);
  diamond("#855635",0,6,127);diamond("#fed188",0,0,127);
  diamond("#e8a962",0,0,120);diamond("#ffdd99",0,-1,113);
  for(const sign of [-1,1]){
    for (let j=0;j<12;j++){
      const x=(j-5.5)*18, y=sign*(55-Math.abs(x)*.46);
      if(j%4===0) tree(x,y,17+rand()*17,j%8===0);
      else if(j%3===0) stack(x,y,7,10,"#ffe8ac",false);
    }
  }
  const sites = [
    [-34,-25],[17,-27],[58,-14],[-72,-6],[-34,-3],[25,-4],[79,7],[-58,14],[43,15],[-14,21],[14,34],[-8,-11],
  ] as const;
  const types = Object.entries(district.buildings).flatMap(([k,v])=>Array<string>(Math.min(12,v)).fill(k));
  for (let j=0;j<sites.length;j++) {
    const [x,y]=sites[j]!;
    if (j===7) {
      for (const [k,t] of towers.slice(0,3).entries()) {
        const u=[-9,38,-53][k]!;
        const color=Array.from(t.design).reduce((a,ch)=>a+ch.charCodeAt(0),0);
        tower(u,k===0?7:15,t.tier,color);
      }
    }
    const kind=types[j];
    if(!kind || (j===11 && towers.length)) continue;
    const h=12+rand()*10+(kind.includes("hall")?9:0), w=14+rand()*6;
    const roof=roofs[(index+j%3)%roofs.length]!;
    diamond("#6e3f2a66",x+6,y+2,w+3);
    const top=stack(x,y,w,h,"#fff0bd");
    if (kind.includes("hall") || kind==="great house") crown(x,top,w*.59,roof);
    else if ((index+j)%3) {
      poly(roof,x-w-1,top,x,top-w*.72,x+w+1,top,x,top+w*.46);
      poly("#58212755",x,top-w*.72,x+w+1,top,x,top+w*.46);
      stroke("#ffba62",1.3,x-w-1,top,x,top-w*.72,x,top+w*.46);
    } else {
      diamond("#c28b56",x,top,w*.77);
      stack(x-2,top,9,7,roof,false);
    }
    if (j%3===0) tree(x-w,y+6,21+rand()*10,j===3);
  }
}

export function settlement(c: Context, day: Day) {
  const { lots, scale } = plan(day.districts.length);
  for (const [i,p] of lots.entries()) {
    c.save(); c.translate(p.x,p.y); c.scale(scale,scale);
    quarter(c,day.districts[i]!,i,day.towers.filter(t=>t.to===i).sort((a,b)=>b.tier-a.tier));
    c.restore();
  }
  if (day.castle) {
    const { stack, tower } = masonry(c);
    c.save();c.translate(640,411);
    const s=.68+Math.min(day.castle,3)*.14; c.scale(s,s);
    stack(0,0,100,14,"#ffe7a3");
    stack(0,-14,86,8,"#cc8642");
    tower(0,-22,5,4,true);
    for(const x of [-65,65]) tower(x,-4,2,2);
    c.restore();
  }
}
