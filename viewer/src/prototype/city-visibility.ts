import {
  Box3, BufferAttribute, BufferGeometry, Camera, DynamicDrawUsage, Frustum, Group,
  InstancedMesh, Matrix4, Mesh, Object3D, Sphere, Vector3,
} from "three";

const variants=new WeakMap<Object3D,{street:BufferGeometry;valley:BufferGeometry}>();
// Swap just the surface. Both keep the same transform, gait clock,
// articulation and instance stream. Never mutate the shared source mesh.
export function distantModel(mesh:InstancedMesh,valley:BufferGeometry){
  const street=mesh.geometry;
  variants.set(mesh,{street,valley});
  street.addEventListener("dispose",()=>valley.dispose());
}

// Terrain and curbs span the map. Rejecting the whole mesh never saves a
// triangle. Partition the immutable source once, keeping a single draw and
// conservative bounds for triangles that cross tile boundaries.
export interface SurfaceTiles {
  ids:Uint16Array|Uint32Array;
  bounds:Float32Array;
}
// Transfer one index stream and six bounds plus end per tile. The first
// visible frame can then select its draw range without walking every face.
export function partition(g:BufferGeometry,span:number,transfer?:ArrayBuffer[]):SurfaceTiles {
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
  const ids=g.index?.array instanceof Uint32Array || pos.count>65535 ? new Uint32Array(length) : new Uint16Array(length);
  const bounds=new Float32Array(tiles.size*7);
  let cursor=0,k=0;
  for(const t of tiles.values()){
    t.box.min.toArray(bounds,k);
    t.box.max.toArray(bounds,k+3);
    ids.set(t.ids,cursor);
    cursor+=t.ids.length;
    bounds[k+6]=cursor;
    k+=7;
  }
  transfer?.push(ids.buffer,bounds.buffer);
  return {ids,bounds};
}
const prepared=new WeakMap<BufferGeometry,SurfaceTiles>();
export function stageTiles(g:BufferGeometry,tiles:SurfaceTiles){
  prepared.set(g,tiles);
}
export function tileSurface(g:BufferGeometry,span:number){
  const {ids,bounds}=prepared.get(g)??partition(g,span);
  prepared.delete(g);
  const length=ids.length;
  if(!g.index)g.setIndex(new BufferAttribute(new (ids instanceof Uint16Array?Uint16Array:Uint32Array)(length),1));
  const index=g.index!;
  index.setUsage(DynamicDrawUsage);
  const offsets=new Int32Array(bounds.length/7).fill(-1);
  const box=new Box3();
  let first=true;
  return (view:Frustum|null)=>{
    // A tile which stayed at its previous offset still has the right
    // indices. In particular, losing the last tile is only a draw-range
    // change. Preserve queued writes if the previous draw was skipped.
    let n=0, start=length, end=0;
    for(let i=0,k=0,from=0;i<offsets.length;i++,k+=7){
      const to=bounds[k+6]!;
      box.min.fromArray(bounds,k);
      box.max.fromArray(bounds,k+3);
      if(view && !view.intersectsBox(box)){
        offsets[i]=-1;
      }else{
        if(offsets[i]!==n){
          offsets[i]=n;
          index.array.set(ids.subarray(from,to),n);
          start=Math.min(start,n);
          end=n+to-from;
        }
        n+=to-from;
      }
      from=to;
    }
    if(first || n!==g.drawRange.count) g.setDrawRange(0,n);
    first=false;
    if(end){
      for(const range of index.updateRanges){
        start=Math.min(start,range.start);
        end=Math.max(end,range.start+range.count);
      }
      index.clearUpdateRanges();
      index.addUpdateRange(start,end-start);
      index.needsUpdate=true;
    }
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
  let far=false;
  const swapped:InstancedMesh[]=[];
  function visit(o:Object3D) {
    if(far && o instanceof InstancedMesh){
      const shape=variants.get(o);
      if(shape){o.geometry=shape.valley;swapped.push(o)}
    }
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
    if(!o.name.startsWith("Lot motion ·") && !o.name.startsWith("LeveledCart") && !o.name.startsWith("Articulation ·") && !o.name.startsWith("Promenade crew") && !o.name.startsWith("Pastoral"))return;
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
      // Only the compact prefix is submitted. The restore below must
      // invalidate that range for a subsequent unculled reflection.
      for(const attr of [o.instanceMatrix,o.instanceColor]){
        if(!attr) continue;
        attr.clearUpdateRanges();
        if(kept>0)attr.addUpdateRange(0,kept*attr.itemSize);
        attr.needsUpdate=true;
      }
    }
  }
  return (camera:Camera, compact:boolean, draw:()=>void, full=false)=>{
    far=!full && camera.position.y>(far?64:72);
    active=compact?frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse)):null;
    try {
      for(const group of groups) group.traverseVisible(visit);
      draw();
    } finally {
      for(const o of swapped)o.geometry=variants.get(o)!.street;
      swapped.length=0;
      for(const {mesh,matrices,colors,count} of changed){
        mesh.count=count;
        mesh.instanceMatrix.array.set(matrices.subarray(0,count*16));
        mesh.instanceMatrix.clearUpdateRanges();
        mesh.instanceMatrix.needsUpdate=true;
        if(mesh.instanceColor && colors) {
          mesh.instanceColor.array.set(colors.subarray(0,count*3));
          mesh.instanceColor.clearUpdateRanges();
          mesh.instanceColor.needsUpdate=true;
        }
      }
      changed.length=0;
    }
  };
}
