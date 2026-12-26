import { createHash } from 'node:crypto';
import { readFile,writeFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
const sdk = new URL('../public/foxit.umd.min.js',import.meta.url);
const official='https://cdn-sdk.fuxinsoft.cn/plugin-sdk/download/2026.1.0/1.0.4/foxit.umd.min.js';
const expected='0a8ce43e5742c02380ff78d472bb0acf31aa056f0d000994a73594e3ea138d24';
const valid=b=>createHash('sha256').update(b).digest('hex')===expected;
let current;
try {current=await readFile(sdk)} catch(e){if(e.code!=='ENOENT')throw e}
if(current&&valid(current)) console.log('Foxit SDK 1.0.4 SHA-256 verified.');
else{
  console.log('Obtaining Foxit SDK 1.0.4 from official CDN...');
  let bytes;
  try{
    const r=await fetch(official,{redirect:'error',signal:AbortSignal.timeout(60000)});
    if(!r.ok)throw new Error('HTTP '+r.status);
    bytes=Buffer.from(await r.arrayBuffer());
  }catch(error){
    const r=spawnSync('curl.exe',['--fail','--silent','--show-error','--max-time','60',official],{maxBuffer:4*1024*1024});
    if(r.error||r.status!==0)throw new Error('Cannot download official SDK; see README.',{cause:error});
    bytes=r.stdout;
  }
  if(!valid(bytes))throw new Error('SDK integrity check failed; no replacement written.');
  await writeFile(sdk,bytes);
  console.log('Installed verified Foxit SDK.');
}
