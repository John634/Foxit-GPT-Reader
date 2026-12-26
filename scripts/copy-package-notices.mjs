import { mkdir, copyFile } from 'node:fs/promises';
import { resolve } from 'node:path';
const dest = process.argv[2];
if (!dest) throw new Error('Specify destination directory.');
await mkdir(dest,{recursive:true});
await copyFile(new URL('../vendor/siwc-local/LICENSE',import.meta.url),resolve(dest,'LICENSE'));
