import test from 'node:test';
import assert from 'node:assert/strict';
import {createReaderServer,validateInput} from '../server.mjs';
import {credentialEncryption} from '../dpapi.mjs';
test('DPAPI protects and decrypts test string',()=>{assert.equal(credentialEncryption.isAvailable(),true);const ct=credentialEncryption.encrypt('测试密文');assert.notEqual(Buffer.from(ct).toString(),'测试密文');assert.equal(credentialEncryption.decrypt(ct),'测试密文')});
test('validation rejects arbitrary roles and untrusted image URLs',()=>{
 assert.throws(()=>validateInput([{role:'developer',content:'x'}]));
 assert.throws(()=>validateInput([{role:'user',content:[{type:'input_image',image_url:'https://example.com/x.jpg'}]}]));
 assert.deepEqual(validateInput([{role:'user',content:[{type:'input_text',text:'公式'}, {type:'input_image',image_url:'data:image/png;base64,AAAA'}]}])[0].content[1].detail,'auto');
});
test('local service CSRF, model catalog, and text/image streaming (mock, no live quota)',async()=>{
 const mock={getSession:async()=>({status:'connected',sharing:true,profileId:'test',identity:{email:'test@example.invalid'}}),listModels:async()=>[{slug:'mock',displayName:'Test model'}],streamResponse:async({model,input,onDelta})=>{assert.equal(model,'mock');assert.equal(input[0].content,'测试');onDelta('公式');onDelta(' $x^2$');return {text:'公式 $x^2$'}},signIn:async()=>{},cancelSignIn(){},disconnect:async()=>{}};
 const {server,listen}=createReaderServer({client:mock,port:0,launchBrowser:async()=>{}});const port=await listen();const base='http://127.0.0.1:'+port;
 try{
  let r=await fetch(base+'/api/session');assert.equal(r.status,403);
  r=await fetch(base+'/');assert.equal(r.status,200);const html=await r.text();const token=html.match(/name="csrf-token" content="([^"]+)"/)[1];
  const h={'x-reader-csrf':token,'Content-Type':'application/json'};
  r=await fetch(base+'/api/session',{headers:h});assert.equal((await r.json()).sharing,true);
  r=await fetch(base+'/api/models',{headers:h});assert.equal((await r.json()).models[0].slug,'mock');
  r=await fetch(base+'/api/chat',{method:'POST',headers:{...h,Origin:'https://evil.invalid'},body:'{}'});assert.equal(r.status,403);
  r=await fetch(base+'/api/chat',{method:'POST',headers:h,body:JSON.stringify({model:'mock',input:[{role:'user',content:'测试'}]})});assert.equal(r.status,200);const events=(await r.text()).trim().split('\n').map(JSON.parse);assert.deepEqual(events.map(e=>e.type),['delta','delta','done']);assert.equal(events[2].text,'公式 $x^2$');
 }finally{server.close()}
});
