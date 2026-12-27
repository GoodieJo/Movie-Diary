// Build the locally verified OpenNext bundle into existing Cloudflare Pages advanced mode.
// This script never deploys, reads production records, or runs migrations.
import { spawnSync } from "node:child_process";
import { promises as fs } from "node:fs";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const assets = join(root, ".open-next", "assets");
const bundle = join(root, ".pages-worker-build");
const output = join(root, ".vercel", "output", "static");
const run=(relative,args)=>{
 const result=spawnSync(process.execPath,[join(root,relative),...args],{cwd:root,stdio:"inherit",env:{...process.env,WRANGLER_SEND_METRICS:"false",NEXT_TELEMETRY_DISABLED:"1"}});
 if(result.error||result.status!==0)throw new Error("Build failed: "+relative+" ("+result.status+")");
};
function verifyPath(p,expected){if(resolve(p)!==join(root,expected))throw new Error("Unexpected build path");}
verifyPath(bundle,".pages-worker-build"); verifyPath(output,join(".vercel","output","static"));
await fs.rm(bundle,{recursive:true,force:true});
await fs.rm(output,{recursive:true,force:true});
run("node_modules/@opennextjs/cloudflare/dist/cli/index.js",["build","--config","wrangler.local.jsonc"]);
run("node_modules/wrangler/bin/wrangler.js",["deploy","--dry-run","--config","wrangler.local.jsonc","--outdir",bundle]);
await fs.mkdir(dirname(output),{recursive:true});
await fs.cp(assets,output,{recursive:true});
const filename=join(bundle,"worker.js");
let code=await fs.readFile(filename,"utf8");
code=code.split("\n").filter(line=>!line.startsWith("//# sourceMappingURL=")).join("\n");
if(!code.includes("export"))throw new Error("Expected a module worker bundle");
for(const name of ["DIARY_PASSWORD_HASH","VAPID_PRIVATE_KEY"]){const secret=process.env[name]; if(secret&&secret.length>15&&code.includes(secret))throw new Error("Refusing build: runtime secret embedded in Worker output: "+name);}
await fs.writeFile(join(output,"_worker.js"),code,"utf8");
await fs.writeFile(join(output,"_routes.json"),JSON.stringify({version:1,include:["/*"],exclude:["/_next/static/*","/manifest.json","/sw.js","/icon-192.png","/icon-512.png","/placeholder-poster.svg"]}));
async function checkAssets(dir){
 for(const entry of await fs.readdir(dir,{withFileTypes:true})){
  const path=join(dir,entry.name);
  if(entry.isDirectory())await checkAssets(path);
  else if(/\.(?:js|html|json|css|map)$/.test(entry.name)){
    const bytes=await fs.readFile(path);
    for(const name of ["DIARY_PASSWORD_HASH","VAPID_PRIVATE_KEY"]){const secret=process.env[name];if(secret&&secret.length>15&&bytes.includes(Buffer.from(secret)))throw new Error("Refusing public asset with runtime secret: "+name);}
  }
 }
}
await checkAssets(output);
console.log("Pages compatibility bundle written to .vercel/output/static. No remote action was taken.");
