// Conservative grid lookup for repeated clearance probes. Objects are
// registered in source order so the first collision (and hence any
// chosen relocation) stays identical to the original exhaustive scan.
export function neighborhood<T>(list: readonly T[], circle:(item:T)=>{x:number;z:number;r:number}){
  const cells=new Map<number,T[]>(), empty:T[]=[];
  const span=24,pad=12;
  let inserted=0;
  return (x:number,z:number,radius:number):readonly T[]=>{
    if(radius>pad || list.length<24)return list;
    for(;inserted<list.length;inserted++){
      const item=list[inserted]!;
      const p=circle(item), r=p.r+pad;
      const right=Math.floor((p.x+r)/span), top=Math.floor((p.z+r)/span);
      for(let u=Math.floor((p.x-r)/span);u<=right;u++){
        for(let v=Math.floor((p.z-r)/span);v<=top;v++){
          const key=u*65536+v;
          const slot=cells.get(key);
          if(slot)slot.push(item);
          else cells.set(key,[item]);
        }
      }
    }
    return cells.get(Math.floor(x/span)*65536+Math.floor(z/span))??empty;
  };
}
