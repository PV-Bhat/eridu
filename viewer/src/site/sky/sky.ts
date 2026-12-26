/**
 * The living sky of the home page: the sky photo set in motion with a small WebGL 2 shader and no library.
 *
 * Two currents of cloud cross the photo. High wisps move fast overhead, and a deeper layer of evening stratus drifts
 * more slowly above the skyline. Both stop exactly at the horizon, so the sea and the city in front of it stand still.
 * Each current is two copies of the photo half a cycle apart that fade into each other, so the flow goes on without a
 * jump. Low in the sky the warm light of the sun breathes, and as night falls stars come out between the clouds.
 *
 * It runs on the clock and has no link to the scroll. Without WebGL the clouds drift with CSS (see `sky.css`).
 */

const VERTEX = "#version 300 es\nin vec2 p;out vec2 q;void main(){q=vec2(p.x+1.,1.-p.y)*.5;gl_Position=vec4(p,0,1);}";
/**
 * `time` runs from 0 to PERIOD in cycles. Every motion below repeats a whole number of times in PERIOD, so nothing jumps
 * when the clock wraps: the wisps once per cycle, the stratus 3 times in 5, the breath 4 times and each star 3 to 6 times.
 */
const FRAGMENT = `#version 300 es
precision highp float;
in vec2 q;out vec4 color;uniform sampler2D dusk,night;uniform float time,dark,stars,aspect;
const float H=.862,TAU=6.2831853;
vec3 sky(vec2 u){vec3 c=texture(dusk,u).rgb;return dark>0.?mix(c,texture(night,u).rgb,dark):c;}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
void main(){
 vec2 f=vec2(min(1.,aspect*.5625),min(1.,1.7778/aspect));
 vec2 u=vec2((1.-f.x)*.56,1.-f.y)+q*f;
 float up=clamp((H-u.y)/H,0.,1.);
 float hi=.068*smoothstep(.16,1.,up);
 float lo=.038*smoothstep(0.,.1,up)*(1.-.45*smoothstep(.5,1.,up));
 float a=fract(time),c=fract(time*.6+.25);
 vec2 A=vec2(hi*(a-.5),0),B=vec2(hi*(fract(a+.5)-.5),0);
 vec2 C=vec2(lo*(c-.5),0),D=vec2(lo*(fract(c+.5)-.5),0);
 float wa=abs(1.-2.*a),wc=abs(1.-2.*c);
 vec3 col=mix(mix(sky(u-A-C),sky(u-A-D),wc),mix(sky(u-B-C),sky(u-B-D),wc),wa);
 float band=smoothstep(0.,.05,up)*(1.-smoothstep(.08,.45,up));
 float breath=.5+.5*sin(TAU*time*.8);
 col*=1.+band*(.035+.05*breath)*(1.-dark)*vec3(.95,.5,.14);
 if(stars>0.){
  vec2 g=vec2(q.x*aspect,q.y)*260.;
  vec2 cell=floor(g);
  float h=hash(cell);
  if(h>.991){
   vec2 at=vec2(hash(cell+17.),hash(cell+43.))*.6+.2;
   float point=1.-smoothstep(0.,.42,length(fract(g)-at));
   float twinkle=.55+.45*sin(TAU*(time*floor(3.+(h-.991)*444.)+h*91.));
   float clear=1.-smoothstep(.1,.32,dot(col,vec3(.299,.587,.114)));
   col+=vec3(1.,.95,.86)*point*twinkle*clear*stars*smoothstep(.3,.75,up)*.9;
  }
 }
 col+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.;
 color=vec4(col,1);
}`;
/** Seconds for one cycle of the high wisps. They then cross a laptop screen at about seven pixels a second. */
const CYCLE = 16;
/** Cycles after which every motion of the shader repeats. */
const PERIOD = 5;
const FRAME_MS = 1000 / 30;

export interface Sky {
  /** 0 is the evening of the theme, 1 the night. */
  setNight(share: number): void;
  /** Saves power while something opaque covers the whole sky. Leave it false whenever any of the sky shows. */
  setHidden(hidden: boolean): void;
  stop(): void;
}

const NOTHING: Sky = { setNight() {}, setHidden() {}, stop() {} };

async function photo(name: string): Promise<HTMLImageElement> {
  for (const type of ["avif", "webp"]) {
    const img = new Image();
    img.src = `./sky/golden-${name}.${type}`;
    try {
      await img.decode();
      return img;
    } catch {
      // An old browser has no AVIF. WebP is next.
    }
  }
  throw new Error("The sky photo did not load");
}

export function mountSky(sky: HTMLElement): Sky {
  const root = document.documentElement;
  const canvas = document.createElement("canvas");
  // No `failIfMajorPerformanceCaveat`: some browsers report a caveat on GPUs that draw this shader with ease, and the
  // sky would then stand still. Four texture reads at 30 frames a second suit any GPU.
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false });
  if (!gl) return NOTHING;

  const program = gl.createProgram()!;
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return NOTHING;
  }
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); // The only attribute, so it is number 0.
  const at = (name: string) => gl.getUniformLocation(program, name);
  const [time, dark, stars, aspect] = [at("time"), at("dark"), at("stars"), at("aspect")];
  gl.uniform1i(at("night"), 1);

  let stopped = false;
  let hidden = false;
  /** The sky element is in or near the viewport. */
  let inView = true;
  let night = 0;
  let nightReady = false;
  let nightAsked = false;
  let ready = false;
  let frame = 0;
  let last = 0;
  let clock = 0;
  // One texture for each unit, reused by every theme switch, so the switch never leaks video memory.
  const textures: (WebGLTexture | null)[] = [null, null];

  function texture(unit: number, img: HTMLImageElement): void {
    const tex = textures[unit] ?? (textures[unit] = gl!.createTexture());
    gl!.activeTexture(gl!.TEXTURE0 + unit);
    gl!.bindTexture(gl!.TEXTURE_2D, tex);
    for (const wrap of [gl!.TEXTURE_WRAP_S, gl!.TEXTURE_WRAP_T]) gl!.texParameteri(gl!.TEXTURE_2D, wrap, gl!.CLAMP_TO_EDGE);
    for (const filter of [gl!.TEXTURE_MIN_FILTER, gl!.TEXTURE_MAG_FILTER]) gl!.texParameteri(gl!.TEXTURE_2D, filter, gl!.LINEAR);
    gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGB, gl!.RGB, gl!.UNSIGNED_BYTE, img);
  }
  function loadDusk(): void {
    const theme = root.dataset.theme === "dark" ? "night" : "day";
    photo(theme).then(
      (img) => {
        if (stopped || theme !== (root.dataset.theme === "dark" ? "night" : "day")) return;
        texture(0, img);
        ready = true;
        run();
      },
      () => {
        // The first photo failed: the CSS sky stays. A later theme photo that fails keeps the last one on the canvas.
        if (!ready) canvas.remove();
      },
    );
  }
  function loadNight(): void {
    if (nightAsked) return;
    nightAsked = true;
    photo("night").then(
      (img) => {
        if (stopped) return;
        texture(1, img);
        nightReady = true;
      },
      () => {
        nightAsked = false;
      },
    );
  }

  function draw(now: number): void {
    frame = 0;
    if (stopped || !ready || hidden || !inView || document.hidden) return;
    frame = requestAnimationFrame(draw);
    if (now - last < FRAME_MS - 4) return;
    // A tab that was in the background goes on where it stopped.
    clock = (clock + (last ? Math.min(now - last, 100) : 0) / 1000 / CYCLE) % PERIOD;
    last = now;
    gl!.uniform1f(time, clock);
    gl!.uniform1f(dark, nightReady ? night : 0);
    // Stars only in the second half of the night, so the evening keeps its clean gold.
    gl!.uniform1f(stars, Math.min(1, Math.max(0, (night - 0.5) / 0.5)));
    gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    if (!canvas.isConnected) sky.append(canvas);
  }
  function run(): void {
    if (!frame && !stopped) {
      last = 0;
      frame = requestAnimationFrame(draw);
    }
  }

  const resized = new ResizeObserver(() => {
    // The photo has 1,600 pixels, so a larger canvas would only cost power.
    const { clientWidth: w, clientHeight: h } = sky;
    const scale = Math.min(devicePixelRatio || 1, 1600 / Math.max(w, h, 1));
    canvas.width = Math.max(1, Math.round(w * 1.04 * scale));
    canvas.height = Math.max(1, Math.round(h * 1.04 * scale));
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1f(aspect, canvas.width / canvas.height);
    // A new size clears the canvas, so the next frame draws at once.
    last = 0;
    run();
  });
  resized.observe(sky);
  // The sky pauses by itself only when it has left the screen entirely, never while any of it shows.
  const seen = new IntersectionObserver(
    ([entry]) => {
      inView = entry?.isIntersecting ?? true;
      run();
    },
    { rootMargin: "25%" },
  );
  seen.observe(sky);
  const themed = new MutationObserver(loadDusk);
  themed.observe(root, { attributeFilter: ["data-theme"] });
  document.addEventListener("visibilitychange", run);
  canvas.addEventListener("webglcontextlost", () => canvas.remove());
  loadDusk();

  return {
    setNight(share) {
      night = Math.min(1, Math.max(0, Number.isFinite(share) ? share : 0));
      if (night > 0) loadNight();
    },
    setHidden(next) {
      if (hidden === next) return;
      hidden = next;
      run();
    },
    stop() {
      stopped = true;
      cancelAnimationFrame(frame);
      resized.disconnect();
      seen.disconnect();
      themed.disconnect();
      document.removeEventListener("visibilitychange", run);
      canvas.remove();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
