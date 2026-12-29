/**
 * The hero of the home page, live: the golden sky photo with its clouds flowing, the Roman harbor of the social card
 * standing on the waterline, and water below it that moves and mirrors both. Raw WebGL 2, one pass, no library.
 *
 * Above the waterline: the photo flows sideways, and a procedural cloud field rolls over it in perspective: a cumulus
 * deck whose edges catch the low sun, faster cirrus above it, and rays of light through its gaps. As the visitor scrolls
 * (`setNight`), the sun sinks below the sea, the gold drains into a royal twilight and then a midnight indigo with bright
 * stars, faint stars and the Milky Way. The harbor (`hero-roman-waterfront.svg`) turns to an indigo silhouette while its
 * lamps (`hero-roman-waterfront-lights.svg`), its pennants and the sweep of the harbor light glow against it.
 * Below it: ripples in perspective, fine near the quay and broad near the viewer, break the mirror image of sky, clouds,
 * stars, city and lamps. The sun lays a glittering path on them until it sets, the lamps lay long golden trails at night,
 * and two boats (`hero-sailboat.svg`) cross with their reflections.
 *
 * The sky and the water go live as soon as the sky photo decodes. The harbor joins them when its drawing is ready.
 *
 * Without WebGL 2 the `<img>` of the harbor that `index.html` already holds stands on the waterline instead, over a
 * painted sea. The drawings come from `scripts/export-hero-waterfront.mjs`.
 */
import { BEACON, BOAT, HARBOR, HORIZON, harborScale, harborSpan } from "./walk-path";

const CITY = "./brand/hero-roman-waterfront.svg";
const LIGHTS = "./brand/hero-roman-waterfront-lights.svg";
const SAIL = "./brand/hero-sailboat.svg";
const WIDE = HARBOR.x1 - HARBOR.x0;
const TALL = HARBOR.top + HARBOR.bottom;
/** How long the live sky waits for the harbor before it shows without it, and how long the harbor then takes to fade in. */
const HARBOR_WAIT_MS = 350;
const CITY_FADE_MS = 220;
/** While the live 3D city is on the screen: the share of the pixel density, and the frames a second, of sky and water. */
const BUSY_SCALE = 0.66;
const BUSY_FPS = 30;
/** The sky photo: its horizon and its sun, as shares of its height and width (see `build-golden-sky.py`). */
const PHOTO = { ratio: 16 / 9, horizon: 0.864, sun: 0.575 };

const VERTEX = "#version 300 es\nin vec2 p;void main(){gl_Position=vec4(p,0,1);}";
const FRAGMENT = `#version 300 es
precision highp float;
out vec4 color;
uniform vec2 uRes,uSun,uBeacon;
uniform vec4 uPhoto,uBoatA,uBoatB;
uniform float uTime,uNight,uMix,uK,uOn;
uniform sampler2D uDay,uDusk,uCity,uLights,uBoat;
const float H=${HORIZON},X0=${HARBOR.x0}.,XW=${WIDE}.,TOP=${HARBOR.top}.,TH=${TALL}.,MID=${HARBOR.middle}.,REFL=.72;
const vec3 LAMP=vec3(1.,.69,.36);
/* Midnight: the zenith and the horizon of the sky at the end of the walk. */
const vec3 ZEN=vec3(.015,.024,.075),HOR=vec3(.045,.062,.145);
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<4;i++){s+=a*noise(p);p=p*2.03+17.1;a*=.5;}return s;}
float fbm3(vec2 p){float s=0.,a=.5;for(int i=0;i<3;i++){s+=a*noise(p);p=p*2.03+17.1;a*=.5;}return s*1.143;}
float warp(vec2 p){return (2.*noise(p)+noise(p*2.03+17.1))/3.;}
float inside(vec2 u){return step(0.,u.x)*step(u.x,1.)*step(0.,u.y)*step(u.y,1.);}
vec3 photo(vec2 u){vec3 c=texture(uDay,u).rgb;return uMix>0.?mix(c,texture(uDusk,u).rgb,uMix):c;}
/* Stone at night: a deep indigo silhouette, never black, so the lamps carry the harbor. */
vec3 dusk(vec3 c,float a){return mix(c,c*vec3(.14,.16,.33)+vec3(.012,.016,.042)*a,smoothstep(.05,.9,uNight)*.93);}
/* The sun goes down behind the bridge as night falls, and is gone below the sea well before midnight. */
vec2 sunAt(){float hy=uRes.y*H;return vec2(uSun.x,mix(hy-uRes.y*.03,hy+uRes.y*.14,smoothstep(0.,.65,uNight)));}

/*
 * The cloud field: a deck of cumulus and stratus seen in perspective (it flattens and slows toward the horizon), with
 * cirrus higher and faster. Its edges facing the low sun catch gold, its bellies glow ember after sunset, and at night
 * it is a dark veil over the stars with the city glow under it. Returns color and coverage.
 */
vec4 clouds(vec2 p,float alt,vec2 sun,bool full,out float veil){
 veil=0.;
 if(alt<=0.)return vec4(0);
 float n=uNight,t=uTime;
 float z=1./(alt+.09);
 vec2 d=vec2((p.x-uRes.x*.5)/uRes.y*z,z);
 vec2 q=d*vec2(1.2,2.2)+vec2(t*.036,t*.007);
 /* Small detail lives in the cloud edges. The broader warp takes just two octaves, one in the mirror. */
 vec2 wa=q*.55+vec2(0.,t*.012),wb=q*.55+vec2(5.2,1.3)-vec2(t*.009,0.);
 vec2 w=full?vec2(warp(wa),warp(wb)):vec2(noise(wa),noise(wb))*.86+.07;
 vec2 k=q+w*1.15;
 float m=full?fbm(k):fbm3(k);
 float band=smoothstep(.02,.2,alt)*(1.-.4*smoothstep(.62,1.,alt));
 float cov=smoothstep(.5,.77,m)*band;
 vec2 toSun=normalize(vec2((sun.x-p.x)/uRes.y,.7));
 float shade=full?fbm3(k+toSun*.2)*.875:m-.02;
 float lit=clamp((m-shade)*5.+.32,0.,1.);
 float near=exp(-length((p-sun)/uRes.y*vec2(.6,1.))*2.6);
 vec3 base=mix(mix(vec3(.45,.3,.32),vec3(.17,.11,.22),smoothstep(0.,.5,n)),vec3(.03,.038,.085),smoothstep(.45,.9,n));
 vec3 edge=mix(mix(vec3(1.,.73,.43),vec3(.93,.37,.26),smoothstep(.1,.5,n)),vec3(.1,.12,.22),smoothstep(.45,.85,n));
 vec3 col=mix(base,edge,clamp(lit*(.55+1.4*near*(1.-smoothstep(.3,.7,n))),0.,1.));
 col+=vec3(.9,.6,.4)*.06*smoothstep(.5,1.,n)*exp(-alt*5.);
 float a=cov*mix(.8,.92,n);
 veil=a;
 if(full && alt>.3){
  vec2 cq=d*vec2(.5,4.6)+vec2(t*.09,0.);
  float ci=smoothstep(.56,.86,fbm3(cq+vec2(warp(cq*.5+vec2(t*.025,0.))*1.3,0.)))*smoothstep(.3,.8,alt);
  vec3 cc=mix(mix(vec3(1.,.84,.64),vec3(.86,.44,.4),smoothstep(.1,.45,n)),vec3(.07,.09,.17),smoothstep(.4,.85,n));
  float ca=ci*.38*(1.-a);
  col=(col*a+cc*ca)/max(a+ca,1e-4);
  a+=ca;
  veil=max(veil,ci*.3);
 }
 return vec4(col,a);
}

/* Stars by magnitude: a few bright ones that glare, many faint ones, and the Milky Way across the upper sky. */
vec3 stars(vec2 p,float alt,bool full){
 float show=smoothstep(.45,.88,uNight)*smoothstep(.02,.24,alt);
 if(show<=0.)return vec3(0);
 float px=uRes.y/900.,t=uTime;
 vec3 s=vec3(0);
 float cs=uRes.y/52.;
 vec2 cell=floor(p/cs);
 float h=hash(cell);
 if(h>.955){
  vec2 o=vec2(hash(cell+7.1),hash(cell+3.7))*.7+.15;
  vec2 f=(fract(p/cs)-o)*cs/px;
  float r=dot(f,f),tw=.62+.38*sin(t*(.9+h*3.1)+h*80.);
  float mag=.45+.55*hash(cell+1.3);
  s+=vec3(.9,.94,1.)*(exp(-r*.9)*1.25+exp(-sqrt(r)*.55)*.12+(exp(-abs(f.x)*.9-f.y*f.y*.6)+exp(-abs(f.y)*.9-f.x*f.x*.6))*.08*step(.985,h))*tw*mag;
 }
 vec2 u=(p-vec2(uRes.x*.5,0.))/uRes.y;
 vec2 nr=normalize(vec2(.42,1.));
 float off=dot(u-vec2(0.,.3),nr),along=dot(u,vec2(nr.y,-nr.x));
 float band=exp(-off*off*70.);
 if(full){
  float cf=uRes.y/220.;
  vec2 c2=floor(p/cf);
  float h2=hash(c2+19.7);
  if(h2>mix(.94,.82,band)){
   vec2 f2=(fract(p/cf)-vec2(hash(c2+2.3),hash(c2+5.9))*.6-.2)*cf/px;
   s+=vec3(.8,.86,1.)*exp(-dot(f2,f2)*1.6)*(.3+.4*hash(c2+8.1))*(.7+.3*sin(t*(1.3+h2*2.)+h2*40.));
  }
  float lane=fbm(vec2(along*4.,off*14.)+3.);
  s+=vec3(.1,.115,.25)*band*(.35+.65*lane)*(1.-.5*smoothstep(.55,.8,fbm3(vec2(along*9.,off*30.))));
 }else s+=vec3(.1,.115,.25)*band*.55;
 return s*show;
}

vec3 sky(vec2 p,bool full){
 vec2 u=(p-uPhoto.xy)/uPhoto.zw;
 float up=clamp((${PHOTO.horizon}-u.y)/${PHOTO.horizon},0.,1.);
 float d=.034*smoothstep(0.,.1,up)*(.22+.78*up);
 float a=fract(uTime/13.),b=fract(uTime/13.+.5);
 vec3 c=mix(photo(u-vec2(d*(a-.5),0)),photo(u-vec2(d*(b-.5),0)),abs(1.-2.*a));
 float n=uNight,alt=clamp(1.-p.y/(uRes.y*H),0.,1.);
 vec2 sun=sunAt();
 vec2 s=(p-sun)/uRes.y*vec2(.55,1.);
 float r2=dot(s,s);
 c+=(vec3(1.,.74,.42)*exp(-r2*16.)*.24+vec3(1.,.9,.72)*exp(-r2*150.)*.22)*(1.+.06*sin(uTime*.55))*(1.-smoothstep(.15,.7,n));
 /* Royal twilight: the gold drains into ember at the horizon and violet indigo above, then the ember goes too. */
 vec3 ember=mix(vec3(.72,.26,.2),vec3(.3,.15,.36),smoothstep(.3,.62,n));
 vec3 royal=mix(ember,vec3(.07,.07,.22),pow(alt,.5));
 c=mix(c,c*vec3(.4,.32,.58)+royal*.38,smoothstep(.1,.5,n)*.85);
 /* Midnight, with the faint glow of the city low over the harbor. */
 vec3 mid=mix(HOR,ZEN,pow(alt,.6))+vec3(.9,.6,.4)*.03*exp(-alt*7.);
 c=mix(c,mid,smoothstep(.38,.82,n));
 c+=stars(p,alt,full);
 float veil;
 vec4 cl=clouds(p,alt,sun,full,veil);
 c=mix(c,cl.rgb,cl.a);
 /* Crepuscular rays from the low sun, through the gaps of the deck. */
 if(full && n<.62){
  vec2 rv=(p-sun)/uRes.y;
  float ang=atan(rv.x,max(-rv.y,1e-3));
  float rays=pow(noise(vec2(ang*9.,uTime*.05))*.6+noise(vec2(ang*23.,-uTime*.07))*.4,2.2);
  c+=vec3(1.,.74,.42)*rays*exp(-length(rv)*1.7)*smoothstep(0.,.08,alt)*(1.-veil)*.17*(1.-smoothstep(.2,.62,n));
 }
 return c;
}

/* The harbor at a point of the screen. gy and blur set how sharp the sample is. Returns premultiplied color. */
vec4 city(vec2 p,float gy,float blur,out float lamp,out vec2 uv){
 uv=vec2((MID+(p.x-uRes.x*.5)/uK-X0)/XW,(TOP-(uRes.y*H-p.y)/uK)/TH);
 float on=inside(uv)*uOn;
 vec2 dx=vec2(blur/(uK*XW),0.),dy=vec2(0.,blur*gy/(uK*TH));
 lamp=textureGrad(uLights,uv,dx,dy).r*on;
 return textureGrad(uCity,uv,dx,dy)*on;
}

/* Subtle waving crimson Roman pennants perched on grounded roof/velarium masts in open sky, reflected in the water. */
vec4 pennant(vec2 cp,vec2 root,float len,float h,float ph){
 vec2 d=cp-root;
 float pole=(1.-smoothstep(.1,.6,abs(d.x)))*step(-h*4.2,d.y)*step(d.y,h*.45);
 float u=d.x/len;
 float wave=sin(uTime*3.8-u*6.2+ph)*(.95+.75*u)*u;
 float halfH=h*(1.-.42*u);
 float inX=step(0.,u)*step(u,1.);
 float notch=step(u,.82)+step(.35*halfH,abs(d.y-wave));
 float cloth=inX*(1.-smoothstep(halfH-.25,halfH+.35,abs(d.y-wave)))*clamp(notch,0.,1.);
 vec3 col=mix(vec3(.22,.16,.2),mix(vec3(.78,.22,.19),vec3(.96,.42,.28),.5+.5*cos(uTime*3.8-u*6.2+ph)),cloth);
 return vec4(col,max(pole*.86,cloth*.92));
}

vec3 above(vec2 p,float gy,float blur,bool full){
 vec3 c=sky(p,full);
 if(p.y<uRes.y*H-TOP*uK)return c;
 float lamp;vec2 uv;
 vec4 t=city(p,gy,blur,lamp,uv);
 float n=uNight;
 /* Windows share a slow change of light within each bay. Use the same coordinates in the mirror. */
 float bay=floor(uv.x*XW/14.);
 float flick=.94+.045*sin(uTime*.71+bay*2.4)+.025*sin(uTime*1.17+bay*.57);
 c=c*(1.-t.a)+mix(dusk(t.rgb,t.a),t.rgb,lamp)+lamp*LAMP*(.1+1.25*n)*flick;
 c+=textureLod(uLights,uv,3.5+blur).r*inside(uv)*uOn*LAMP*(.12+.85*n)*flick;
 vec2 cp=vec2(MID+(p.x-uRes.x*.5)/uK,(uRes.y*H-p.y)/uK);
 vec4 f1=pennant(cp,vec2(126.,93.),11.0,2.3,0.0);
 vec4 f2=pennant(cp,vec2(224.,93.),11.0,2.3,1.8);
 vec4 f3=pennant(cp,vec2(1057.,66.),10.5,2.2,3.6);
 for(int i=0;i<3;i++){
  vec4 f=i==0?f1:(i==1?f2:f3);
  c=mix(c,dusk(f.rgb,f.a),f.a*uOn);
 }
 vec2 bd=(p-uBeacon)/uK;
 float sweep=sin(uTime*.45);
 float by=bd.y/(1.2+abs(bd.x)*.05);
 float beam=exp(-by*by)*exp(-abs(bd.x)/(10.+160.*abs(sweep)))*step(0.,bd.x*sweep);
 c+=LAMP*(exp(-dot(bd,bd)/5.)*1.2+exp(-length(bd)*.16)*.35*(.6+.4*sin(uTime*1.7))+beam*.75*smoothstep(.3,.8,n))*(.35+.65*smoothstep(.15,.7,n))*uOn;
 return c;
}

/* A boat. A negative gy gives its reflection, squashed. */
vec4 boat(vec2 p,vec4 b,float gy){
 float z=max(b.z,.01);
 if(abs(p.x-b.x)>36.*z)return vec4(0);
 vec2 l=vec2((p.x-b.x)/z*b.w,(b.y-p.y)/(z*gy));
 vec2 u=vec2((l.x+${-BOAT.x0}.)/${BOAT.width}.,(${BOAT.top}.-l.y)/${BOAT.height}.);
 return textureGrad(uBoat,u,vec2(1./(z*${BOAT.width}.),0.),vec2(0.,1./(z*abs(gy)*${BOAT.height}.)))*inside(u)*step(.02,b.z);
}
/* Two diverging crests peel away from the stern, with a fainter return inside each one. */
float wake(vec2 p,vec4 b,float chop){
 vec2 v=(p-b.xy)/b.z;
 float aft=-v.x*b.w-17.;
 if(aft<0.||aft>138.)return 0.;
 float crest=abs(v.y+chop*3.)-aft*.085;
 float foam=1.-smoothstep(.4,3.8,abs(crest));
 float echo=1.-smoothstep(.2,2.4,abs(crest+aft*.04));
 return (foam+.45*echo)*(1.-smoothstep(6.,138.,aft))*(.67+.33*sin(aft*.33-uTime*2.1));
}
vec3 put(vec3 c,vec4 t,float k){return c*(1.-t.a*k)+dusk(t.rgb,t.a)*k;}

void main(){
 vec2 p=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y);
 float hy=uRes.y*H,n=uNight;
 vec3 c;
 if(p.y<=hy){
  c=above(p,1.,1.,true);
 }else{
  float d=(p.y-hy)/(uRes.y-hy);
  float z=1./(d+.035),dz=z*z/(uRes.y-hy);
  vec2 w=vec2((p.x-uRes.x*.5)/uRes.y*z,z);
  w.x+=.25*sin(w.y*1.7+uTime*.21);
  vec2 g=vec2(0);
  vec4 W[6]=vec4[6](vec4(9.,.12,.9,.22),vec4(17.,-.2,1.3,.13),vec4(31.,.35,1.9,.07),vec4(55.,-.4,2.6,.04),vec4(95.,.15,3.4,.022),vec4(160.,-.25,4.4,.012));
  for(int i=0;i<6;i++){
   vec2 k=normalize(vec2(W[i].y,1.))*W[i].x;
   g+=k*W[i].w*cos(dot(k,w)-uTime*W[i].z)*smoothstep(3.,9.,6.2832/W[i].x/dz);
  }
  g/=6.;
  vec2 cp=p/uK;
  float v=log(d+.035);
  float sx=noise(vec2(cp.x*.012+uTime*.03,v*7.-uTime*.35))-.5;
  float sx2=(noise(vec2(cp.x*.035-uTime*.04,v*16.-uTime*.7))-.5)*smoothstep(.04,.18,d);
  float ox=(sx+sx2*.5)*13.*uK*(.5+.9*d)+g.x*uRes.y*.012*(.3+d);
  float oy=g.y*uRes.y*.006*(.3+d)+sx*3.*uK*d;
  vec2 q=vec2(p.x+ox,min(hy-.5,hy-(p.y-hy)*REFL+oy));
  vec3 r=above(q,REFL,1.+2.*d,false);
  /* Deep water: rose at golden hour, obsidian indigo at midnight. */
  vec3 deep=mix(mix(vec3(.4,.24,.28),vec3(.1,.1,.17),smoothstep(0.,.8,d)),mix(vec3(.035,.04,.1),vec3(.01,.015,.04),d),smoothstep(.2,.9,n));
  float fres=mix(.9,.38,smoothstep(0.,1.,d));
  c=mix(deep,r*vec3(.9,.87,.92),fres);
  /* Lantern trails: the lamps of the quay stretch into long shimmering columns as the night deepens. */
  float streak=0.,reach=(2.+5.*d)*(1.+1.6*n)*uK;
  for(int j=1;j<=4;j++){
   vec2 s=vec2(q.x,min(hy-.5,q.y+float(j)*reach));
   vec2 su=vec2((MID+(s.x-uRes.x*.5)/uK-X0)/XW,(TOP-(hy-s.y)/uK)/TH);
   streak+=textureLod(uLights,su,1.5).r*inside(su)*(1.-.12*float(j));
  }
  c+=streak/3.*LAMP*(.25+1.7*n)*fres*uOn*(.8+.2*sin(uTime*2.3+p.y*.08));
  /* The sun path on the ripples goes out with the sun. */
  float sp=(p.x+ox*.5-uSun.x)/(uRes.y*(.018+.2*d));
  float col=exp(-sp*sp);
  float glint=pow(clamp(.5+.5*g.y+sx*1.2,0.,1.),6.);
  float sunset=1.-smoothstep(.15,.7,n);
  vec3 tint=mix(vec3(1.,.86,.58),vec3(1.,.5,.32),smoothstep(.1,.45,n));
  c+=tint*col*(glint*1.1*(1.-.5*d)+.1)*sunset;
  /* Broad swells catch cool skylight. Short capillaries pick up the last gold between wave fronts. */
  float facet=smoothstep(.35,.91,g.y+sx2*.65);
  float sparks=smoothstep(.36,.67,sx2+g.x*.52+sx*.4);
  c+=mix(vec3(.33,.37,.49),vec3(.18,.24,.46),n)*facet*(.045+.13*sparks);
  c+=tint*sparks*(.09+.65*col)*sunset*smoothstep(.08,.27,d);
  c+=mix(vec3(.95,.75,.49),vec3(.46,.52,.73),n)*.38*(wake(p,uBoatA,sx2)+wake(p,uBoatB,sx));
  c*=1.-.38*smoothstep(.3,1.,d);
  c=put(c,boat(vec2(p.x+ox*.6,p.y),uBoatA,-.5),.32);
  c=put(c,boat(vec2(p.x+ox*.6,p.y),uBoatB,-.5),.32);
 }
 c=put(c,boat(p,uBoatB,1.),1.);
 c=put(c,boat(p,uBoatA,1.),1.);
 c+=(hash(gl_FragCoord.xy+fract(uTime))-.5)/255.;
 color=vec4(c,1);
}`;

export interface Waterfront {
  /** 0 is the evening of the theme, 1 deep night. The sky, the lamps and the harbor light never go out. */
  setNight(share: number): void;
  /** Fewer frames while the live 3D city has the GPU. */
  setBusy(busy: boolean): void;
  stop(): void;
}

async function picture(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.decoding = "async";
  img.src = src;
  await img.decode();
  return img;
}
function photo(name: string): Promise<HTMLImageElement> {
  return picture(`./sky/golden-${name}.webp`);
}
/** Draws an SVG at a size, so the GPU gets crisp pixels instead of a scaled bitmap. */
function raster(img: HTMLImageElement, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** `host` is the `.waterfront` layer of `index.html`. With `still` the water stands still and nothing animates. */
export function mountWaterfront(host: HTMLElement, still: boolean): Waterfront {
  const root = document.documentElement;
  const city = host.querySelector<HTMLImageElement>(".waterfront-city");
  const existingMirror = host.querySelector<HTMLImageElement>(".waterfront-mirror");
  const mirror = existingMirror ?? (city?.cloneNode() as HTMLImageElement | undefined);
  if (mirror && !existingMirror) {
    mirror.className = "waterfront-mirror";
    city!.after(mirror);
  }
  let night = 0;
  let width = 0;
  let height = 0;
  let scale = 1;

  /** The `<img>` of the harbor, on the same waterline as the shader. It shows until the canvas is ready. */
  function place(): void {
    width = host.clientWidth;
    height = host.clientHeight;
    scale = harborScale(width, height);
    for (const img of [city, mirror]) {
      if (!img) continue;
      img.style.width = `${WIDE * scale}px`;
      img.style.left = `${width / 2 + (HARBOR.x0 - HARBOR.middle) * scale}px`;
      img.style.top = `${HORIZON * height - HARBOR.top * scale}px`;
    }
  }
  let resize = () => {};
  const placed = new ResizeObserver(() => {
    place();
    resize();
  });
  const fallback: Waterfront = {
    setNight(share) {
      host.style.setProperty("--night", share.toFixed(3));
    },
    setBusy() {},
    stop() {
      placed.disconnect();
      if (!existingMirror) mirror?.remove();
    },
  };
  place();

  const canvas = document.createElement("canvas");
  canvas.className = "waterfront-gl";
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false });
  placed.observe(host);
  if (!gl) return fallback;
  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  const parallelExt = gl.getExtension("KHR_parallel_shader_compile") as { COMPLETION_STATUS_KHR: number } | null;
  let programLinked = false;
  let programReady = false;
  const finishProgramLink = (): boolean => {
    if (programReady) return true;
    if (stopped) return false;
    if (parallelExt && !gl.getProgramParameter(program, parallelExt.COMPLETION_STATUS_KHR)) return false;
    programReady = true;
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.warn("The harbor shader did not link", gl.getProgramInfoLog(program));
      stopped = true;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return false;
    }
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    for (const n of uniformNames) u[n] = at(n);
    ["uDay", "uDusk", "uCity", "uLights", "uBoat"].forEach((name, unit) => gl.uniform1i(at(name), unit));
    programLinked = true;
    // Upload any textures that arrived while the shader linked in parallel.
    for (const item of pendingUploads) {
      uploadNow(item.unit, item.source, item.cutout);
    }
    pendingUploads.length = 0;
    return true;
  };
  const uniformNames = ["uRes", "uSun", "uBeacon", "uPhoto", "uBoatA", "uBoatB", "uTime", "uNight", "uMix", "uK", "uOn"] as const;
  const at = (name: string) => gl.getUniformLocation(program, name);
  const u: Record<string, WebGLUniformLocation | null> = {};
  const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;

  const textures = [0, 1, 2, 3, 4].map(() => gl.createTexture()!);
  const pendingUploads: Array<{ unit: number; source: TexImageSource | null; cutout: boolean }> = [];
  function uploadNow(unit: number, source: TexImageSource | null, cutout: boolean): void {
    gl!.activeTexture(gl!.TEXTURE0 + unit);
    gl!.bindTexture(gl!.TEXTURE_2D, textures[unit]!);
    gl!.pixelStorei(gl!.UNPACK_PREMULTIPLY_ALPHA_WEBGL, cutout);
    if (source) gl!.texImage2D(gl!.TEXTURE_2D, 0, cutout ? gl!.RGBA : gl!.RGB, cutout ? gl!.RGBA : gl!.RGB, gl!.UNSIGNED_BYTE, source);
    else gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA, 1, 1, 0, gl!.RGBA, gl!.UNSIGNED_BYTE, new Uint8Array(cutout ? [0, 0, 0, 0] : [40, 44, 90, 255]));
    if (source && cutout) gl!.generateMipmap(gl!.TEXTURE_2D);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, source && cutout ? gl!.LINEAR_MIPMAP_LINEAR : gl!.LINEAR);
    gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.LINEAR);
    for (const wrap of [gl!.TEXTURE_WRAP_S, gl!.TEXTURE_WRAP_T]) gl!.texParameteri(gl!.TEXTURE_2D, wrap, gl!.CLAMP_TO_EDGE);
  }
  function upload(unit: number, source: TexImageSource | null, cutout: boolean): void {
    if (!programLinked) {
      const idx = pendingUploads.findIndex((p) => p.unit === unit);
      if (idx >= 0) pendingUploads[idx] = { unit, source, cutout };
      else pendingUploads.push({ unit, source, cutout });
      return;
    }
    uploadNow(unit, source, cutout);
  }
  textures.forEach((_, unit) => upload(unit, null, unit > 1));

  let stopped = false;
  let busy = false;
  let skyReady = false;
  let duskReady = false;
  let duskAsked = false;
  let cityDensity = 0;
  let cityReady = false;
  /** When the harbor reached a canvas that was already on the screen, so it fades in. 0 shows it at once. */
  let cityAt = 0;
  /** When the sky arrived. The canvas waits a moment for the harbor, never longer. */
  let skyAt = 0;
  /** The drawing is missing or broken. The canvas then shows sky and water alone. */
  let cityFailed = false;
  let frame = 0;
  let last = 0;
  let due = 0;
  let lastNight = -1;
  // Reduced motion stops the clock at a moment with ripples in the water and the sun path on them.
  let clock = still ? 14 : 0;
  /** Canvas pixels for one CSS pixel: `base` when the sky has the GPU to itself, less while the 3D city shares it. */
  let base = 1;
  let render = 1;

  const dark = () => root.dataset.theme === "dark";
  function loadSky(): void {
    const name = dark() ? "night" : "day";
    photo(name).then(
      (img) => {
        if (stopped || name !== (dark() ? "night" : "day")) return;
        upload(0, img, false);
        skyReady = true;
        if (!skyAt) {
          skyAt = performance.now();
          // The live sky and water go up at once. The harbor joins them when it is ready.
          setTimeout(wake, HARBOR_WAIT_MS + 20);
        }
        wake();
      },
      () => canvas.remove(),
    );
  }
  function loadDusk(): void {
    if (duskAsked || dark()) return;
    duskAsked = true;
    photo("night").then(
      (img) => {
        if (stopped) return;
        upload(1, img, false);
        duskReady = true;
        wake();
      },
      () => {
        duskAsked = false;
      },
    );
  }
  /** Pixels of the harbor texture for one card pixel: capped at 1.25x so SVG rasterization never stalls the hero frame. */
  const density = () => Math.min(maxTexture / WIDE, 1.25, Math.max(0.85, scale * render));
  const deferRaster = (work: () => void) => {
    const ric = (globalThis as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number }).requestIdleCallback;
    if (typeof ric === "function") ric(work, { timeout: 600 });
    else setTimeout(work, 16);
  };
  function loadCity(): void {
    const want = density();
    if (cityDensity && want < cityDensity * 1.4) return;
    cityDensity = want;
    // Defer the two SVG rasterizations onto separate idle tasks so hero frames never stall on Canvas2D + mipmaps.
    picture(LIGHTS).then(
      (lamps) => {
        if (stopped || cityDensity !== want) return;
        deferRaster(() => {
          if (stopped || cityDensity !== want) return;
          upload(3, raster(lamps, (WIDE * want) / 2, (TALL * want) / 2), true);
          wake();
        });
      },
      () => {},
    );
    picture(CITY).then(
      (drawing) => {
        if (stopped || cityDensity !== want) return;
        deferRaster(() => {
          if (stopped || cityDensity !== want) return;
          upload(2, raster(drawing, WIDE * want, TALL * want), true);
          if (!cityReady) {
            cityReady = true;
            cityAt = host.dataset.gl === "on" && !still ? performance.now() : 0;
          }
          wake();
        });
      },
      (error) => {
        // The page still has its sky and water. `node scripts/export-hero-waterfront.mjs` writes the drawings.
        console.warn("The harbor drawing did not load", error);
        cityDensity = 0;
        cityFailed = true;
        wake();
      },
    );
  }
  picture(SAIL).then((img) => {
    if (!stopped) deferRaster(() => {
      if (!stopped) upload(4, raster(img, 192, (192 * BOAT.height) / BOAT.width), true);
      wake();
    });
  }, () => {});

  // Reusable boat state buffer to avoid per-frame array/tuple allocations.
  const boatStateA: [number, number, number, number] = [0, 0, 0, 1];
  const boatStateB: [number, number, number, number] = [0, 0, 0, -1];
  const BOAT_SPECS = [
    { depth: 0.22, speed: 7, start: 0.35, way: 1, out: boatStateA },
    { depth: 0.09, speed: 4, start: 0.6, way: -1, out: boatStateB },
  ] as const;

  /** Two boats cross the harbor: a near one going east, a far one going west. Their waterline is a share of the water. */
  function updateBoats(seconds: number, horizon: number, k: number): void {
    const [west, east] = harborSpan(width, height);
    const lo = west - 90;
    const span = east - west + 180;
    const cx = canvas.width / 2;
    const waterH = canvas.height - horizon;
    for (let i = 0; i < BOAT_SPECS.length; i++) {
      const { depth, speed, start, way, out } = BOAT_SPECS[i]!;
      const tide = seconds * 0.36 + start * 19;
      const run = (seconds * speed + span * start + 1.8 * Math.sin(tide)) % span;
      const x = way > 0 ? lo + run : lo + span - run;
      const bob = (0.54 * Math.sin(tide * 2.7) + 0.24 * Math.sin(tide * 4.3) + 1.2 * Math.sin(tide * 0.54)) * k;
      out[0] = cx + (x - HARBOR.middle) * k;
      out[1] = horizon + depth * waterH + bob;
      out[2] = ((0.4 * (depth + 0.035)) / 0.315) * k;
      out[3] = way;
    }
  }

  /**
   * Sizes the canvas for the moment. While the 3D city is on the screen it takes most of the GPU, so the sky and the
   * water, which are soft, draw at a lower density behind it. Called right before a draw, so the canvas never shows
   * cleared for a frame.
   */
  function fit(): void {
    render = base * (busy ? BUSY_SCALE : 1);
    const w = Math.max(1, Math.round(width * render));
    const h = Math.max(1, Math.round(height * render));
    if (canvas.width === w && canvas.height === h) return;
    canvas.width = w;
    canvas.height = h;
    gl!.viewport(0, 0, w, h);
  }

  function draw(now: number): void {
    frame = 0;
    if (stopped || !skyReady || document.hidden) return;
    if (!programLinked && !finishProgramLink()) {
      if (!stopped) frame = requestAnimationFrame(draw);
      return;
    }
    const changing = night !== lastNight;
    // Pause harbor animation completely while the live 3D city covers the viewport and lighting is at rest.
    if (busy && !changing && host.dataset.gl === "on") return;
    if (!still && !busy) {
      frame = requestAnimationFrame(draw);
      const interval = 1000 / 60;
      if (!changing && now + 1 < due) return;
      due = Math.abs(now - due) < interval * .5 ? due + interval : now + interval;
      clock += Math.min(now - last, 100) / 1000;
    }
    lastNight = night;
    last = now;
    fit();
    const [w, h] = [canvas.width, canvas.height];
    const k = scale * render;
    const horizon = HORIZON * h;
    const sunX = w / 2 + (HARBOR.sun - HARBOR.middle) * k;
    const ph = Math.max(w / PHOTO.ratio, horizon / PHOTO.horizon);
    const pw = ph * PHOTO.ratio;
    const left = Math.min(0, Math.max(w - pw, sunX - PHOTO.sun * pw));
    gl!.uniform2f(u.uRes!, w, h);
    gl!.uniform2f(u.uSun!, sunX, horizon - 12 * k);
    gl!.uniform2f(u.uBeacon!, w / 2 + (BEACON.x - HARBOR.middle) * k, horizon - BEACON.y * k);
    gl!.uniform4f(u.uPhoto!, left, horizon - PHOTO.horizon * ph, pw, ph);
    updateBoats(clock, horizon, k);
    gl!.uniform4f(u.uBoatA!, boatStateA[0], boatStateA[1], boatStateA[2], boatStateA[3]);
    gl!.uniform4f(u.uBoatB!, boatStateB[0], boatStateB[1], boatStateB[2], boatStateB[3]);
    gl!.uniform1f(u.uTime!, clock);
    gl!.uniform1f(u.uNight!, night);
    gl!.uniform1f(u.uMix!, duskReady && !dark() ? Math.min(1, Math.max(0, (night - 0.15) / 0.55)) : 0);
    gl!.uniform1f(u.uK!, k);
    const on = !cityReady ? 0 : cityAt ? Math.min(1, (performance.now() - cityAt) / CITY_FADE_MS) : 1;
    gl!.uniform1f(u.uOn!, on);
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    if (!canvas.isConnected) host.append(canvas);
    // The canvas goes up with the sky. It holds back a moment for the harbor, so the city rarely blinks, never longer.
    if (host.dataset.gl !== "on" && (cityReady || cityFailed || performance.now() - skyAt >= HARBOR_WAIT_MS)) host.dataset.gl = "on";
    if (!still && !busy && !frame) frame = requestAnimationFrame(draw);
    else if (!still && busy && changing) wake();
  }
  function wake(): void {
    if (!frame && !stopped) frame = requestAnimationFrame(draw);
  }

  resize = () => {
    // The water is soft, so a large screen gets fewer pixels than it has. Text and the city frame stay sharp in HTML.
    base = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(1.65e6 / Math.max(1, width * height)));
    fit();
    loadCity();
    last = 0;
    wake();
  };
  resize();
  const themed = new MutationObserver(() => {
    skyReady = false;
    loadSky();
    if (night > 0.05) loadDusk();
  });
  themed.observe(root, { attributeFilter: ["data-theme"] });
  document.addEventListener("visibilitychange", wake);
  canvas.addEventListener("webglcontextlost", () => {
    stopped = true;
    canvas.remove();
    delete host.dataset.gl;
    fallback.setNight(night);
  });
  loadSky();

  return {
    setNight(share) {
      if (Math.abs(share - night) < 0.0005 && share !== 1 && share !== 0) return;
      if (share === night) return;
      if (host.dataset.gl !== "on") fallback.setNight(share);
      night = share;
      if (share > 0.05) loadDusk();
      if (still || busy) wake();
    },
    setBusy(next) {
      if (busy === next) return;
      busy = next;
      due = 0;
      wake();
    },
    stop() {
      stopped = true;
      cancelAnimationFrame(frame);
      themed.disconnect();
      fallback.stop();
      document.removeEventListener("visibilitychange", wake);
      canvas.remove();
      delete host.dataset.gl;
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
