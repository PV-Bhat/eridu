import {makeCourts,type CourtRequest} from "./riverfront";

self.onmessage=({data}:MessageEvent<CourtRequest>)=>{
  const batch=makeCourts(data);
  const transfer=[...Object.values(batch.court),...Object.values(batch.works)].map(a=>a.data.buffer);
  transfer.push(batch.tiles.ids.buffer,batch.tiles.bounds.buffer);
  self.postMessage(batch,{transfer});
};
