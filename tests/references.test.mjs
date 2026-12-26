import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const realm=vm.createContext({TextEncoder});vm.runInContext(readFileSync(new URL('../public/reader-core.js',import.meta.url),'utf8'),realm);const C=realm.ReaderCore;
test('document identity separates full paths and accounts, normalizes Windows separators',()=>{
 const a=C.docIdentity('D:\\course\\same.pdf'),b=C.docIdentity('D:/other/same.pdf');
 assert.notEqual(a.id,b.id);assert.equal(a.id,C.docIdentity('d:/COURSE/same.pdf').id);
 assert.notEqual(C.key('profile1',a),C.key('profile2',a));assert.equal(a.name,'same.pdf');
});
test('multiple references preserve ordered page metadata and images',()=>{
 const refs=[{kind:'text',text:'definition',name:'a.pdf',page:0},{kind:'image',image:'data:image/png;base64,AAAA',name:'a.pdf',page:2},{kind:'text',text:'proof',name:'a.pdf',page:4}];
 const m=C.userMessage('compare',refs);assert.equal(m.content.length,2);
 assert.match(m.content[0].text,/PDF 第 1 页/);assert.match(m.content[0].text,/PDF 第 3 页/);
 assert.match(m.content[0].text,/PDF 第 5 页/);assert.equal(m.content[1].image_url,refs[1].image);
 assert.equal(m.refs.length,3);
});
test('rejects too many or overlong references; context bounded',()=>{
 assert.throws(()=>C.userMessage('q',Array.from({length:5},()=>({kind:'image',image:'data:image/png;base64,AAAA'}))));
 assert.throws(()=>C.userMessage('q',[{kind:'text',text:'a'.repeat(79000)}]));
 const turns=Array.from({length:30},(_,i)=>({role:i%2?'assistant':'user',content:'x'.repeat(20000)}));
 turns.push({role:'user',content:'question'});const c=C.boundContext(turns);
 assert.equal(c[0].role,'user');assert.equal(c.at(-1).content,'question');assert.ok(c.reduce((n,m)=>n+m.content.length,0)<=230000);
});


test('history stats account for copies of image data and cleanup preserves textual reference and page metadata',()=>{
 const image='data:image/png;base64,'+'A'.repeat(8192);
 const refs=[{kind:'text',text:'definition',name:'a.pdf',docId:'pdf:a.pdf',page:0},{kind:'image',image,name:'a.pdf',docId:'pdf:a.pdf',page:2}];
 const user=C.userMessage('compare',refs),answer={role:'assistant',content:'answer',display:'answer'};
 const history=[user,answer],before=C.historyStats(history),after=C.cleanScreenshots(history),stats=C.historyStats(after);
 assert.equal(before.images,1);assert.equal(before.imageBytes,2*image.length);
 assert.equal(stats.images,0);assert.equal(stats.imageBytes,0);assert.ok(stats.bytes<before.bytes);
 assert.equal(after[0].display,user.display);assert.equal(after[0].refs[0].text,'definition');assert.equal(after[0].refs[1].page,2);assert.equal(after[0].refs[1].docId,'pdf:a.pdf');
 assert.equal(after[0].refs[1].removed,true);assert.ok(!JSON.stringify(after).includes(image));assert.equal(after[1],answer);
 assert.match(after[0].content,/definition/);assert.match(after[0].content,/截图已在本机清理/);
 assert.equal(C.historyStats([user]).images,1);assert.equal(C.cleanScreenshots(after)[0],after[0]);assert.ok(!JSON.stringify(C.boundContext(after)).includes(image));
});
test('cleanup leaves other document histories and image-free messages unchanged; names are recoverable',()=>{
 const a=C.docIdentity('D:/A/same.pdf'),b=C.docIdentity('D:/B/same.pdf');
 const q=C.userMessage('q',[{kind:'image',image:'data:image/png;base64,AAAA',name:b.name,docId:b.id,page:1}]);
 const records=new Map([[C.key('p',a),[{role:'user',display:'text',content:'text'}]],[C.key('p',b),[q]]]);
 const target=C.key('p',b);records.set(target,C.cleanScreenshots(records.get(target)));
 assert.equal(records.get(C.key('p',a))[0].display,'text');assert.equal(C.historyStats(records.get(target)).images,0);
 assert.equal(C.historyDocument(target,records.get(target)).name,'same.pdf');assert.equal(C.historyDocument(target,records.get(target)).path,'d:/b/same.pdf');
});

