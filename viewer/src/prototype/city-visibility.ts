import {
  Box3, BufferAttribute, BufferGeometry, Camera, DynamicDrawUsage, Frustum, Group,
  InstancedMesh, Matrix4, Mesh, Object3D, Sphere, Vector3,
} from "three";

// Terrain and curbs span the map. Rejecting the whole mesh never saves a
// triangle. Partition the immutable source once, keeping a single draw and
// conservative bounds for triangles that cross tile boundaries.
export function tileSurface(g:BufferGeometry, span:number) {
  const pos=g.getAttribute("position");
  const tiles=new Map<number,{box:Box3; ids:number[]}>();
  const point=new Vector3();
  const length=g.index?.count ?? pos.count;
  for(let i=0;i<length;i+=3) {
    const first=g.index?.getX(i) ?? i;
    const key=Math.floor(pos.getX(first)/span)*65536+Math.floor(pos.getZ(first)/span);
    let tile=tiles.get(key);
    if(!tile) {
      tile={box:new Box3(),ids:[]};
      tiles.set(key,tile);
    }
    for(let j=i;j<i+3;j++){
      const n=g.index?.getX(j) ?? j;
      tile.ids.push(n);
      tile.box.expandByPoint(point.fromBufferAttribute(pos,n));
    }
  }
  if(!g.index)g.setIndex(new BufferAttribute(pos.count>65535 ? new Uint32Array(length) : new Uint16Array(length),1));
  const index=g.index!;
  index.setUsage(DynamicDrawUsage);
  const blocks=Array.from(tiles.values(), t=>({
    box:t.box, showing:false, ids:new Uint32Array(t.ids),
  }));
  let first=true;
  return (view:Frustum|null)=>{
    let dirty=first;
    first=false;
    for(const block of blocks){
      const showing=!view || view.intersectsBox(block.box);
      if(showing!==block.showing) dirty=true;
      block.showing=showing;
    }
    if(!dirty)return;
    let n=0;
    for(const block of blocks)if(block.showing){
      index.array.set(block.ids,n);
      n+=block.ids.length;
    }
    g.setDrawRange(0,n);
    index.clearUpdateRanges();
    if(n)index.addUpdateRange(0,n);
    index.needsUpdate=true;
  };
}

// Only geometry authored in map coordinates belongs here. Scaled annexes
// and animated meshes need their own transformed bounds.
const citySurfaces = new Map([
  ["ValleyFloor", 140], ["UnifiedLimestoneCurbs", 28], ["UnifiedBrassTramRails", 28],
  ["UnifiedRoadsideAccents", 32], ["UnifiedLocalStreets", 32],
  ["CityCourts", 21], ["RiverMarkets", 21],
]);

type Backup={matrices:Float32Array; colors?:Float32Array; count:number; mesh:InstancedMesh};

// The observer indexes shipments by original instance slot. Only compact
// during the actual render. Restore CPU slots even on a failed canvas draw.
export function cityVisibility(groups:Group[]) {
  const frustum=new Frustum(), matrix=new Matrix4(), bounds=new Sphere();
  const copies=new WeakMap<InstancedMesh,Backup>();
  const surfaces=new WeakMap<BufferGeometry,ReturnType<typeof tileSurface>>();
  const changed:Backup[]=[];
  let active:Frustum|null=null;
  function visit(o:Object3D) {
    const span = citySurfaces.get(o.name);
    if(span && o instanceof Mesh && o.geometry.hasAttribute("position")) {
      let clip=surfaces.get(o.geometry);
      if(!clip) {
        clip=tileSurface(o.geometry,span);
        surfaces.set(o.geometry,clip);
      }
      clip(active);
      return;
    }
    if(!active || !(o instanceof InstancedMesh) || o.count<5 || !o.layers.isEnabled(0))return;
    if(!o.name.startsWith("LeveledCart") && !o.name.startsWith("Articulation ·") && !o.name.startsWith("Promenade crew") && !o.name.startsWith("Pastoral"))return;
    const geo=o.geometry as BufferGeometry;
    if(!geo.boundingSphere)geo.computeBoundingSphere();
    const src=o.instanceMatrix.array, tint=o.instanceColor?.array;
    let kept=0;
    for(let i=0;i<o.count;i++){
      o.getMatrixAt(i,matrix);
      bounds.copy(geo.boundingSphere!).applyMatrix4(matrix).applyMatrix4(o.matrixWorld);
      bounds.radius+=.35; // Room for billowing fabric and animated strides.
      if(!active.intersectsSphere(bounds)){
        if(kept===i){
          let copy=copies.get(o);
          if(!copy || copy.matrices.length<src.length || (tint && !copy.colors)) {
            copy={mesh:o,count:0,matrices:new Float32Array(src.length),
              colors:tint?new Float32Array(tint.length):undefined};
            copies.set(o,copy);
          }
          copy.count=o.count;
          copy.matrices.set(src.subarray(0,o.count*16));
          if(tint)copy.colors!.set(tint.subarray(0,o.count*3));
          changed.push(copy);
        }
        continue;
      }
      if(kept!==i){
        src.copyWithin(kept*16,i*16,i*16+16);
        tint?.copyWithin(kept*3,i*3,i*3+3);
      }
      kept++;
    }
    if(kept!==o.count){
      o.count=kept;
      o.instanceMatrix.needsUpdate=true;
      if(o.instanceColor)o.instanceColor.needsUpdate=true;
    }
  }
  return (camera:Camera, compact:boolean, draw:()=>void)=>{
    active=compact?frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)):null;
    try {
      for(const group of groups) group.traverseVisible(visit);
      draw();
    } finally {
      for(const {mesh,matrices,colors,count} of changed){
        mesh.count=count;
        mesh.instanceMatrix.array.set(matrices.subarray(0,count*16));
        mesh.instanceMatrix.needsUpdate=true;
        if(mesh.instanceColor && colors) {
          mesh.instanceColor.array.set(colors.subarray(0,count*3));
          mesh.instanceColor.needsUpdate=true;
        }
      }
      changed.length=0;
    }
  };
}
