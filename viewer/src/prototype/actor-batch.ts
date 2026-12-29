import {
  BatchedMesh, Color, InstancedMesh, DynamicDrawUsage, BufferGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial,
} from "three";

type Part = Mesh<BufferGeometry,MeshBasicMaterial | MeshStandardMaterial>;

// Articulated originals still own hierarchy, local transforms, reactions and
// materials. Submit opaque parts as one instanced draw per shared shape and finish.
// Each family of waterline decals has one pigment and a distinct render
// order. Its source-over blend is order independent within that family.
// Keep other transparent surfaces on Three's normal transparent sort.
export function createActorBatch(root:Group,multiDraw=false) {
  const mixed:{mesh:BatchedMesh;parts:Part[]}[]=[];
  // A character may have dozens of unique geometries in the same
  // finish. WEBGL_multi_draw submits them together while retaining
  // individual transforms, pigmentation and per-part frustum tests.
  function batchShapes(parts:Part[],material:MeshStandardMaterial|MeshBasicMaterial){
    const shapes=new Map<BufferGeometry,number>();
    let size=0,indices=0;
    for(const {geometry:g} of parts)if(!shapes.has(g)){
      shapes.set(g,-1);
      size+=g.getAttribute("position").count;
      indices+=g.index?.count??0;
    }
    if(shapes.size<2)return false;
    const mesh=new BatchedMesh(parts.length,size,indices,material);
    mesh.name="Jointed parts · "+root.name;
    mesh.frustumCulled=false;
    mesh.sortObjects=false;
    mesh.castShadow=parts[0]!.castShadow;
    mesh.receiveShadow=parts[0]!.receiveShadow;
    mesh.renderOrder=parts[0]!.renderOrder;
    for(const shape of shapes.keys())shapes.set(shape,mesh.addGeometry(shape));
    for(const p of parts){
      const index=mesh.addInstance(shapes.get(p.geometry)!);
      mesh.setColorAt(index,p.material.color);
      p.layers.disable(0);
    }
    mixed.push({mesh,parts});
    root.add(mesh);
    return true;
  }
  const batches: { mesh: InstancedMesh; parts: Part[] }[] = [];
  const opacity = new Color();
  let children = -1;
  function clear() {
    for (const {mesh,parts} of batches) {
      root.remove(mesh);
      mesh.dispose();
      (mesh.material as MeshStandardMaterial).dispose();
      for (const part of parts) part.layers.enable(0);
    }
    batches.length = 0;
    for(const {mesh,parts} of mixed){
      root.remove(mesh);
      mesh.material.dispose();
      mesh.dispose();
      for(const p of parts)p.layers.enable(0);
    }
    mixed.length=0;
  }
  function rebuild() {
    clear();
    const groups = new Map<string,Part[]>();
    root.traverse(o => {
      if (!(o instanceof Mesh) || "isInstancedMesh" in o) return;
      const m = o.material;
      const decal = m instanceof MeshBasicMaterial && m.transparent && m.map && m.polygonOffset && !m.depthWrite;
      if (!(m instanceof MeshStandardMaterial || m instanceof MeshBasicMaterial)
        || (!decal && (m.transparent || m.map)) || m.vertexColors || !o.layers.isEnabled(0)) return;
      const finish = m instanceof MeshStandardMaterial
        ? [m.roughness,m.metalness,m.emissive.getHex(),m.emissiveIntensity] : [];
      if(decal)finish.push(m.map!.id,o.renderOrder,m.color.getHex(),m.polygonOffsetFactor,m.polygonOffsetUnits);
      const g:BufferGeometry=o.geometry;
      const shape=multiDraw && !decal && g.getAttribute("position") && !g.hasAttribute("skinIndex")
        ? [!!g.index,o.renderOrder,...Object.keys(g.attributes).sort().map(key=>{
          const a=g.getAttribute(key);
          return [key,a.itemSize,a.normalized,a.array.constructor.name].join(":");
        })].join("|"):g.uuid;
      const key = [shape,m.type,m.side,m.toneMapped,o.castShadow,o.receiveShadow,...finish].join("/");
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key)!.push(o as Part);
    });
    for (const parts of groups.values()) {
      if (parts.length < 2) continue;
      const first = parts[0]!;
      const material = first.material.clone();
      if (material.transparent) {
        material.opacity=1;
        material.onBeforeCompile=shader=>{
          shader.vertexShader="varying float vWakeAlpha;\n"+shader.vertexShader.replace(
            "#include <color_vertex>","vWakeAlpha=instanceColor.r;");
          shader.fragmentShader="varying float vWakeAlpha;\n"+shader.fragmentShader.replace(
            "#include <color_fragment>","diffuseColor.a*=vWakeAlpha;");
        };
      } else material.color.setHex(0xffffff);
      if(multiDraw && !material.transparent && batchShapes(parts,material))continue;
      const mesh=new InstancedMesh(first.geometry,material,parts.length);
      mesh.name="Articulation · "+root.name;
      mesh.renderOrder=first.renderOrder;
      if(material.transparent)mesh.setColorAt(0,opacity);
      mesh.count=0;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.castShadow=first.castShadow;
      mesh.receiveShadow=first.receiveShadow;
      for (const p of parts) p.layers.disable(0);
      root.add(mesh);
      batches.push({mesh,parts});
    }
    children=root.children.length;
  }
  let stable=false;
  function sync(moving: boolean) {
    if (!root.visible) return;
    if (children!==root.children.length) rebuild();
    else if (!moving && stable) return;
    stable=!moving;
    // Both actor systems live in world coordinates with identity container.
    root.updateMatrixWorld();
    for(const {mesh,parts} of mixed){
      for(let i=0;i<parts.length;i++){
        const p=parts[i]!;
        let shown=p.visible;
        for(let o=p.parent;shown && o && o!==root;o=o.parent)shown=o.visible;
        mesh.setVisibleAt(i,shown);
        if(!shown)continue;
        mesh.setMatrixAt(i,p.matrixWorld);
        mesh.setColorAt(i,p.material.color);
      }
    }
    for (const {mesh,parts} of batches) {
      mesh.count=0;
      for (let i=0;i<parts.length;i++) {
        const p=parts[i]!;
        let shown=p.visible;
        for (let o=p.parent;shown && o && o!==root;o=o.parent) shown=o.visible;
        if (!shown) continue;
        mesh.setMatrixAt(mesh.count,p.matrixWorld);
        mesh.setColorAt(mesh.count++,p.material.transparent ? opacity.setScalar(p.material.opacity) : p.material.color);
      }
      mesh.visible = mesh.count > 0;
      if (mesh.count > 0) {
        mesh.boundingSphere = null;
        mesh.instanceMatrix.needsUpdate = true;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      }
    }
  }
  return {sync,dispose:clear};
}
