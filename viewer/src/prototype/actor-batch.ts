import {
  Color, InstancedMesh, DynamicDrawUsage, BufferGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial,
} from "three";

type Part = Mesh<BufferGeometry,MeshBasicMaterial | MeshStandardMaterial>;

// Articulated originals still own hierarchy, local transforms, reactions and
// materials. Submit opaque parts as one instanced draw per shared shape and finish.
// Each family of waterline decals has one pigment and a distinct render
// order. Its source-over blend is order independent within that family.
// Keep other transparent surfaces on Three's normal transparent sort.
export function createActorBatch(root: Group) {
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
      const key = [o.geometry.uuid,m.type,m.side,m.toneMapped,o.castShadow,o.receiveShadow,...finish].join("/");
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
      mesh.boundingSphere=null;
      mesh.instanceMatrix.needsUpdate=true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate=true;
    }
  }
  return {sync,dispose:clear};
}
