// Build the real Three.js replay for an ordinary static HTTP server.
// No publication or changes to the archive, engine or journal.
import { build } from "vite";
import { mkdir, mkdtemp } from "node:fs/promises";
import { resolve } from "node:path";

const names = [...new Set(process.argv.slice(2))];
if (!names.length || !names.every(s=>/^[\w-][\w.-]*$/.test(s))) {
  throw new Error("Usage: npm run pack:city -- RUN_ID [RUN_ID ...]");
}
const root=resolve("output/replays");
await mkdir(root,{recursive:true});
const outDir=await mkdtemp(resolve(root,"city-"));
process.env.ERIDU_PACK_RUNS=JSON.stringify(names);
console.log("Packing public observer data, including agent messages and policies. Review before sharing.");
await build({base:"./", build:{outDir,emptyOutDir:false}});
console.log("Serve this directory over HTTP on a static host",outDir);
for (const name of names) console.log("./?run="+encodeURIComponent(name)+"&play=0");
