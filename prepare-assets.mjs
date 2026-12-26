import {mkdir,cp} from 'node:fs/promises';
await mkdir('public/math',{recursive:true});
await cp('node_modules/katex/dist','public/math',{recursive:true});
await cp('node_modules/markdown-it/dist/markdown-it.min.js','public/markdown-it.min.js');
