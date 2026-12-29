// The terrain is two banks of trapezoids. Use the same a-c-b / b-c-d
// diagonal as the index buffer. Evaluating the noise function at a trunk
// would sample fine detail between vertices that never reaches the GPU.
export function valleySurface(pos:Float32Array,cols:number,rows:number){
  const pitch=3*cols, bank=pitch*rows;
  return (x:number,z:number)=>{
    let low=0,high=rows-1;
    while(high-low>1){
      const mid=(low+high)>>1;
      if(pos[mid*pitch+2]!<=z)low=mid;
      else high=mid;
    }
    const a=low*pitch;
    const t=(z-pos[a+2]!)/(pos[a+pitch+2]!-pos[a+2]!);
    if(t<0 || t>1)return 0;
    const at=(i:number)=>pos[i]!*(1-t)+pos[i+pitch]!*t;
    const row=x<=at(a+pitch-3)?a:a+bank;
    if(x<at(row) || x>at(row+pitch-3))return 0;
    low=0;high=cols-1;
    while(high-low>1){
      const mid=(low+high)>>1;
      if(at(row+mid*3)<=x)low=mid;
      else high=mid;
    }
    const i=row+3*low,j=i+pitch;
    const diagonal=pos[i+3]!*(1-t)+pos[j]!*t;
    const y=pos[i+4]!*(1-t)+pos[j+1]!*t;
    const k=x<diagonal?i:j;
    return y+(x-diagonal)*(pos[k+4]!-pos[k+1]!)/(pos[k+3]!-pos[k]!);
  };
}
