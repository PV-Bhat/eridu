import { createRequire } from "node:module";
import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";

// Optional dependency. No browser binary is needed to install or build the viewer.
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || "playwright");
const [url, mode] = process.argv.slice(2);
const replay = mode==="--playback";
const shots = replay ? undefined : mode;
const target = new URL(url);
const run = target.searchParams.get("run");
const day = Number(target.searchParams.get("day"));
assert(run && day > 0, "Pass a viewer URL containing an exported run and day");
target.searchParams.set("play","0");
const browser = await chromium.launch({
  executablePath: process.env.BROWSER_PATH || undefined,
  args:["--ignore-gpu-blocklist","--enable-unsafe-swiftshader","--disable-background-networking"],
});
try {
  const page = await browser.newPage({viewport:{width:1440,height:900},deviceScaleFactor:1});
  const errors = [];
  page.on("pageerror", e=>errors.push(e.message));
  page.on("console", m=>{
    if (m.type()==="error" && /shader|webgl/i.test(m.text())) errors.push(m.text());
  });
  await page.route("https://**", route=>{
    const host=new URL(route.request().url()).hostname;
    return host === "fonts.gstatic.com" || host === "fonts.googleapis.com" ? route.abort() : route.continue();
  });
  await page.goto(target.toString(), {waitUntil:"domcontentloaded",timeout:120000});
  await page.waitForFunction(([r,d])=>{
    const frame=window.__ERIDU_PROTO__?.getFrame();
    return frame && !frame.isSynthetic && frame.runName===r && frame.day===d;
  },[run,day],{timeout:150000});
  await page.waitForTimeout(1500);
  const data = await page.evaluate(async (replay) => {
    const api=window.__ERIDU_PROTO__;
    const frame=api.getFrame();
    const result={
      run:frame.runName, day:frame.day, score:frame.score, buildings:frame.totalBuildings,
      policies:frame.totalPolicies, routes:frame.carts.length, settings:api.getRenderSettings(),
      gpu:api.getDebugSceneInfo().gpuRenderer, viewport:[innerWidth,innerHeight], views:[],
    };
    if(replay)return result;
    for(let pass=0; pass<3; pass++) {
      for (const [height,radius] of [[145,201],[39,100]]) {
        const times=[];
        let last, start, draws=0, triangles=0;
        const samples=54;
        // Hold the experiment still. Use identical input poses at identical
        // sample indices, independent of the speed of the graphics device.
        for (let i=-16; i<=samples; i++) {
          const a=0.36+0.36*Math.sin(2*Math.PI*i/samples);
          api.setCameraPose([radius*Math.sin(a),height,radius*Math.cos(a)],[0,4,0]);
          const now=await new Promise(requestAnimationFrame);
          if (i===0) start=api.getDebugSceneInfo().renderCount;
          if (i>0) {
            times.push(now-last);
            const stats=api.getTelemetry();
            draws+=stats.drawCalls;
            triangles+=stats.triangles;
          }
          last=now;
        }
        const rendered=api.getDebugSceneInfo().renderCount-start;
        if(api.getState().playing || api.getFrame().day!==frame.day || rendered!==samples) {
          throw new Error("Day drift or missing frames during camera sweep");
        }
        times.sort((a,b)=>a-b);
        const mean=times.reduce((a,b)=>a+b)/samples;
        result.views.push({pass,height,rendered,meanMs:+mean.toFixed(2),fps:+(1000/mean).toFixed(2),
          p50Ms:+times[27].toFixed(2),p95Ms:+times[51].toFixed(2),
          draws:Math.round(draws/samples),triangles:Math.round(triangles/samples)});
      }
    }
    return result;
  },replay);
  if(replay)data.playback=await measurePlayback(page);
  if (shots) {
    await mkdir(shots,{recursive:true});
    const capture = async name => {
      await page.waitForTimeout(1000);
      await page.screenshot({path:join(shots,name+".png")});
    };
    for (const preset of ["overview","street","harbor"]) {
      await page.evaluate(p=>window.__ERIDU_PROTO__.setCameraPreset(p),preset);
      await capture(preset);
    }
    await page.evaluate(()=>window.__ERIDU_PROTO__.setAtmospherePreset("cyber_dusk"));
    await capture("dusk");
    await page.getByRole("button",{name:"Study day",exact:true}).click();
    await page.getByRole("button",{name:"Pin day "+day,exact:true}).click();
    if (day>1) {
      await page.getByRole("button",{name:"Previous day",exact:true}).click();
      await page.waitForFunction(d=>window.__ERIDU_PROTO__.getFrame().day===d,day-1);
      const [download]=await Promise.all([
        page.waitForEvent("download"),
        page.getByRole("button",{name:/Export JSON/}).click(),
      ]);
      const file=await download.path();
      const { readFile }=await import("node:fs/promises");
      const study=JSON.parse(await readFile(file,"utf8"));
      assert.deepEqual([study.run,study.baselineDay,study.day],[run,day,day-1]);
      await capture("change");
    }
  }
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({...data,browser:browser.version()},null,2));
} finally {
  await browser.close();
}

// Sample the animation driver on a journey through the actual archive.
// Count presented frames separately from RAF callbacks so a stopped
// renderer cannot claim high FPS. Camera and observation stay user-set.
async function measurePlayback(page) {
  return page.evaluate(async () => {
    const api=window.__ERIDU_PROTO__;
    const initial=api.getFrame();
    if(initial.totalDays-initial.day<24)throw Error("Select a day with at least 24 days remaining");
    const rows=[];
    for(const speed of [1,2,4,8]){
      const day=api.getFrame().day;
      const start=performance.now(), before=api.getDebugSceneInfo().renderCount;
      const dayMs=[],frames=[];
      let last=start,current=day;
      api.setState({playing:true,speed});
      try{
        while(current<day+6){
          await new Promise(requestAnimationFrame);
          const f=api.getFrame(), now=performance.now();
          if(!f || f.isSynthetic || f.sourceId!==initial.sourceId || f.eventsUnavailable)
            throw Error("Run changed or events unavailable during replay");
          if(now-start>45000)throw Error("Playback stalled");
          frames.push(now-last);
          if(f.day!==current){
            current=f.day;
            dayMs.push({day:current,atMs:Math.round(now-start)});
          }
          last=now;
        }
      }finally{api.setState({playing:false})}
      const count=api.getDebugSceneInfo().renderCount-before;
      if(count<dayMs.length)throw Error("No rendered frame for a recorded day");
      const elapsed=last-start;
      frames.sort((a,b)=>a-b);
      rows.push({speed,day,dayMs,rendered:count,elapsedMs:Math.round(elapsed),
        daysPerSecond:+((current-day)*1000/elapsed).toFixed(2),
        fps:+(count*1000/elapsed).toFixed(2),
        p95Ms:+frames[Math.floor(frames.length*.95)].toFixed(1),worstMs:+frames.at(-1).toFixed(1),
        over100ms:frames.filter(dt=>dt>100).length});
      await new Promise(resolve=>setTimeout(resolve,750));
    }
    return rows;
  });
}
