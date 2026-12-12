import { Group, InstancedMesh, Matrix4, Vector3 } from "three";
import type { AssetRegistry } from "./assets/types";
import type { ObservatoryMaterials } from "./materials";
import { parcelSeed } from "./masonry";

export type Planting = {species:"cypress"|"olive"; x:number; y:number; z:number; height:number};

// The market, courts and original avenues share the same bark, leaf
// cards, alpha-tested shadows and wind uniforms. Only site and scale vary.
export function createGroves(assets:AssetRegistry,mats:ObservatoryMaterials){
  const group=new Group(), matrix=new Matrix4(), scale=new Vector3();
  const trees=(type:Planting["species"])=>{
    const tall=type==="cypress";
    const tree=tall?assets.treeCypress:assets.treeBroadleaf;
    const trunk=new InstancedMesh(tree.body,mats.assetTimberMat,1536);
    const leaves=new InstancedMesh(tree.roof!,tall?mats.treeCanopyCypressMat:mats.treeCanopyBroadleafMat,1536);
    leaves.customDepthMaterial=tall?mats.treeCanopyCypressDepthMat:mats.treeCanopyBroadleafDepthMat;
    for(const mesh of [trunk,leaves]){
      mesh.name="Pastoral · "+type+(mesh===trunk?" bark":" foliage");
      mesh.frustumCulled=false;
      mesh.count=0;
      mesh.castShadow=mesh.receiveShadow=true;
      group.add(mesh);
    }
    function plant(plots:Planting[][]){
      let count=0;
      for(const row of plots)for(const p of row){
        if(p.species!==type || count>=trunk.instanceMatrix.count)continue;
        const h=p.height/tree.bounds.height;
        const w=h*(tall?.95:1.04);
        matrix.makeRotationY(parcelSeed(p.x,p.z)*6.28).scale(scale.set(w,h,w)).setPosition(p.x,p.y,p.z);
        trunk.setMatrixAt(count,matrix);
        leaves.setMatrixAt(count++,matrix);
      }
      for(const mesh of [trunk,leaves]){
        mesh.count=count;
        mesh.instanceMatrix.needsUpdate=true;
      }
    }
    return {plant,dispose(){trunk.dispose(); leaves.dispose();}};
  };
  const treesA=trees("cypress"),treesB=trees("olive");
  return {group,plant(...plots:Planting[][]){treesA.plant(plots);treesB.plant(plots);},
    dispose(){treesA.dispose();treesB.dispose();}};
}
