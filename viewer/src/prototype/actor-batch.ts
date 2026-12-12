import {
  BatchedMesh, BufferGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial,
} from "three";

type Part = Mesh<BufferGeometry,MeshBasicMaterial | MeshStandardMaterial>;

// Articulated originals still own hierarchy, local transforms, reactions and
// materials. Submit opaque parts as indexed ranges of one mesh per finish.
// Keep blended sails, wisps and wakes on Three's normal transparent sort.
export function createActorBatch(root: Group) {
  const batches: { mesh: BatchedMesh; parts: Part[] }[] = [];
  let children = -1;
  function clear() {
    for (const {mesh,parts} of batches) {
      root.remove(mesh);
      mesh.dispose();
      (mesh.material as MeshStandardMaterial).dispose();
      for (const part of parts) part.layers.enable(0);
    }
    batches.length = 0;
  }
  function rebuild() {
    clear();
    const groups = new Map<string,Part[]>();
    root.traverse(o => {
      if (!(o instanceof Mesh) || "isInstancedMesh" in o) return;
      const m = o.material;
      if (!(m instanceof MeshStandardMaterial || m instanceof MeshBasicMaterial)
        || m.transparent || m.map || m.vertexColors || !o.layers.isEnabled(0)) return;
      const finish = m instanceof MeshStandardMaterial
        ? [m.roughness,m.metalness,m.emissive.getHex(),m.emissiveIntensity] : [];
      const key = [m.type,m.side,m.toneMapped,o.castShadow,o.receiveShadow,...finish].join("/");
      if (!groups.has(key)) groups.set(key,[]);
      groups.get(key)!.push(o as Part);
    });
    for (const parts of groups.values()) {
      if (parts.length < 2) continue;
      const first = parts[0]!;
      const material = first.material.clone();
      material.color.setHex(0xffffff);
      const ids = new Map<BufferGeometry,number>();
      let vertices=0, indices=0;
      for (const p of parts) {
        const g=p.geometry;
        if (ids.has(g)) continue;
        ids.set(g,-1);
        vertices+=g.attributes.position!.count;
        indices+=g.index?.count ?? g.attributes.position!.count;
      }
      const mesh=new BatchedMesh(parts.length,vertices,indices,material);
      mesh.name="Articulation · "+root.name;
      mesh.sortObjects=false;
      mesh.frustumCulled=false; // BatchedMesh culls each animated part independently.
      mesh.castShadow=first.castShadow;
      mesh.receiveShadow=first.receiveShadow;
      for (const g of ids.keys()) {
        // Only position and normal are consumed by these untextured finishes.
        const surface=new BufferGeometry();
        surface.setAttribute("position",g.attributes.position!);
        if (g.attributes.normal) surface.setAttribute("normal",g.attributes.normal);
        else surface.computeVertexNormals();
        surface.setIndex(g.index ?? Array.from({length:g.attributes.position!.count},(_,i)=>i));
        ids.set(g,mesh.addGeometry(surface));
      }
      for (const p of parts) {
        mesh.addInstance(ids.get(p.geometry)!);
        p.layers.disable(0);
      }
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
    for (const {mesh,parts} of batches) {
      for (let i=0;i<parts.length;i++) {
        const p=parts[i]!;
        let shown=p.visible;
        for (let o=p.parent;shown && o && o!==root;o=o.parent) shown=o.visible;
        mesh.setVisibleAt(i,shown);
        if (!shown) continue;
        mesh.setMatrixAt(i,p.matrixWorld);
        mesh.setColorAt(i,p.material.color);
      }
    }
  }
  return {sync,dispose:clear};
}
