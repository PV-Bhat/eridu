import { BufferGeometry, Color, Float32BufferAttribute } from "three";

export type Point=[number,number,number];
const tau=Math.PI*2;
// Decorative geometry has no economic IDs, pick targets or route nodes.
// Bake in world coordinates once per layout so the entire promenade costs
// one opaque draw, independent of how many merchants' awnings are in view.
export class Masonry {
  positions: number[] = [];
  colors: number[] = [];
  private color = new Color();
  private wind: number[]=[];
  // Record only the moving triangle ranges. Leaves and cloth share the
  // draw with their rigid surroundings, no per-tree uniforms or updates.
  flutter(from:number,amount:number){
    this.wind.push(from/3,this.positions.length/3,amount);
  }

  triangle(a: Point, b: Point, c: Point, tint: number) {
    this.positions.push(...a, ...b, ...c);
    const { r, g, b: blue } = this.color.setHex(tint);
    this.colors.push(r,g,blue, r,g,blue, r,g,blue);
  }

  panel(a: Point, b: Point, c: Point, d: Point, tint: number) {
    this.triangle(a,b,c,tint);
    this.triangle(a,c,d,tint);
  }

  // Bottoms are never visible. Every edge keeps a flat, crisp facet normal.
  box(x: number, y: number, z: number, width: number, h: number, depth: number, tint: number, yaw = 0) {
    const corners = [[-1,-1],[-1,1],[1,1],[1,-1]] as const;
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const top = corners.map(([u,v]): Point => [x + (u*width*c + v*depth*s)/2, y+h, z + (v*depth*c - u*width*s)/2]);
    this.panel(top[0]!,top[1]!,top[2]!,top[3]!,tint);
    top.forEach((a,i) => {
      const b = top[(i+1)%4]!;
      this.panel([a[0],y,a[2]], [b[0],y,b[2]], b,a,tint);
    });
  }

  taper(x: number, y: number, z: number, r: number, end: number, h: number, tint: number, n = 7) {
    for (let i=0; i<n; i++) {
      const a = i*tau/n, b = (i+1)*tau/n;
      const at = (u: number, size: number, v: number): Point => [x + Math.sin(u)*size, y+v, z+Math.cos(u)*size];
      const p = at(a,end,h), q = at(b,end,h);
      this.triangle(at(a,r,0),at(b,r,0),p,tint);
      if (end > 0) {
        this.triangle(at(b,r,0),q,p,tint);
        this.triangle(p,q,[x,y+h,z],tint);
      }
    }
  }

  geometry() {
    const g = new BufferGeometry();
    g.setAttribute("position",new Float32BufferAttribute(this.positions,3));
    g.setAttribute("color",new Float32BufferAttribute(this.colors,3));
    if(this.wind.length){
      const weights=new Float32Array(this.positions.length/3);
      for(let j=0;j<this.wind.length;j+=3)weights.fill(this.wind[j+2]!,this.wind[j]!,this.wind[j+1]!);
      g.setAttribute("windWeight",new Float32BufferAttribute(weights,1));
    }
    g.computeVertexNormals();
    return g;
  }
}

export function parcelSeed(x:number,z:number) {
  const n=Math.sin(x*41.131+z*13.72)*45681.57;
  return n-Math.floor(n);
}
