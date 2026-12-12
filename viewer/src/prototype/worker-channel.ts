// A failed worker (including CSP or a stale chunk on reload) must never
// leave an awaited day pending. The caller retains the synchronous path.
export function workerChannel<Request,Response>(create:()=>Worker){
  let worker:Worker|undefined,serial=0,disabled=false;
  const waiting=new Map<number,(value:Response|null)=>void>();
  function dispose(){
    disabled=true;
    worker?.terminate();
    worker=undefined;
    for(const settle of waiting.values())settle(null);
    waiting.clear();
  }
  function submit(input:Request):Promise<Response|null>{
    if(disabled || typeof Worker==="undefined")return Promise.resolve(null);
    return new Promise(resolve=>{
      const id=++serial;
      waiting.set(id,resolve);
      try {
        if(!worker){
          worker=create();
          worker.onmessage=({data}:{data:{id:number;result:Response|null}})=>{
            waiting.get(data.id)?.(data.result);
            waiting.delete(data.id);
          };
          worker.onerror=event=>{event.preventDefault();dispose()};
          worker.onmessageerror=dispose;
        }
        worker.postMessage({id,input});
      }catch{dispose()}
    });
  }
  return {submit,dispose};
}
