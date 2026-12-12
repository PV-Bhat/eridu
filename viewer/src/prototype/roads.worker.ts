import {buildUnifiedRoadGeometries} from "./road-mesh";
import {packRoads,type RoadJob} from "./road-stream";

onmessage=({data}:{data:{id:number;input:RoadJob}})=>{
  const {id,input:{nodes,streets,arteries}}=data;
  const transfer:ArrayBuffer[]=[];
  const result=[streets,arteries].map(edges=>packRoads(buildUnifiedRoadGeometries(nodes,edges),transfer));
  postMessage({id,result},{transfer});
};
