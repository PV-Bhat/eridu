// A failed worker (including CSP or a stale chunk on reload) must never
// leave an awaited day pending. The caller retains the synchronous path.
export function workerChannel<Request,Response,Progress=unknown>(create:()=>Worker){
  let worker:Worker|undefined,serial=0,disabled=false;
  const waiting=new Map<number,(value:Response|null)=>void>();
  const progressListeners=new Map<number,(event:Progress)=>void>();
  function dispose(){
    disabled=true;
    worker?.terminate();
    worker=undefined;
    for(const settle of waiting.values())settle(null);
    waiting.clear();
    progressListeners.clear();
  }
  function submit(input:Request,onProgress?:(event:Progress)=>void):Promise<Response|null>{
    if(disabled || typeof Worker==="undefined")return Promise.resolve(null);
    return new Promise(resolve=>{
      const id=++serial;
      waiting.set(id,resolve);
      if(onProgress)progressListeners.set(id,onProgress);
      try {
        if(!worker){
          worker=create();
          worker.onmessage=({data}:{data:{id:number;result?:Response|null;progress?:Progress}})=>{
            if(data && "progress" in data && data.progress!==undefined){
              try{progressListeners.get(data.id)?.(data.progress)}catch{/* ignore progress listener error */}
              return;
            }
            waiting.get(data.id)?.((data?.result ?? null) as Response|null);
            waiting.delete(data.id);
            progressListeners.delete(data.id);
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
