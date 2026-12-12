import { paintFlock } from "./swarm-art";

// Keep painting during synchronous asset extraction and shader warm-up.
let view:ReturnType<typeof paintFlock>|undefined;
let timer=0;
function animate(){
  view?.draw(performance.now()/1000);
  timer=self.setTimeout(animate,1000/30);
}
self.onmessage=({data})=>{
  if(data.surface)view=paintFlock(data.surface,(w,h)=>new OffscreenCanvas(w,h));
  clearTimeout(timer);
  view?.resize(data.width,data.height,data.scale);
  if(data.still)view?.draw(0);
  else animate();
};
