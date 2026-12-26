// Pure reference/document helpers plus IndexedDB storage for local conversations.
(function(root){
 const MAX_REFS=12, MAX_IMAGES=4, MAX_BODY=14*1024*1024, MAX_TEXT=78000;
 function docIdentity(filename){
  const name=String(filename||'').trim();
  if(!name)return {id:'manual',name:'独立对话（无 PDF）',path:''};
  const normalized=name.replace(/\\/g,'/').replace(/\/+/g,'/');
  return {id:'pdf:'+normalized.toLowerCase(),name:normalized.split('/').pop(),path:name};
 }
 function key(profile,doc){return JSON.stringify([profile,doc.id])}
 function label(r){return (r.name||'手动引用')+(Number.isInteger(r.page)?' · PDF 第 '+(r.page+1)+' 页':'')}
 function userMessage(question,refs){
  let text=question.trim();const images=[];
  refs.forEach((r,i)=>{
   text+='\n\n【引用 '+(i+1)+'：'+label(r)+(r.kind==='image'?'（截图）':'')+'】';
   if(r.kind==='text')text+='\n'+r.text.trim()+'\n【引用结束】';
   else images.push({type:'input_image',image_url:r.image,detail:'auto'});
  });
  if(text.length>MAX_TEXT)throw Error('本次文字引用过长，请缩小范围。');
  if(refs.length>MAX_REFS||images.length>MAX_IMAGES)throw Error('最多 12 处引用，其中截图最多 4 张。');
  const content=images.length?[{type:'input_text',text},...images]:text;
  const message={role:'user',content,display:question.trim(),refs};
  if(JSON.stringify({input:[{role:'user',content}]}).length>MAX_BODY)throw Error('截图合计体积过大，请减少图片或缩小截图范围。');
  return message;
 }
 function boundContext(history){
  const asInput=({role,content})=>({role,content});
  const textSize=m=>typeof m.content==='string'?m.content.length:m.content.filter(x=>x.type==='input_text').reduce((n,x)=>n+x.text.length,0);
  const items=history.slice(-20);
  while(items.length>1&&(items[0].role==='assistant'||JSON.stringify(items.map(asInput)).length>MAX_BODY||items.reduce((n,m)=>n+textSize(m),0)>230000||items.some(m=>textSize(m)>80000)))items.shift();
  return items.map(asInput);
 }
 // Only local serialized payload estimates; IndexedDB may compact later.
 function historyStats(history){
  const list=Array.isArray(history)?history:[];let bytes=2,images=0,imageBytes=0;
  for(const [i,m] of list.entries()){
   if(i)bytes++;bytes+=new TextEncoder().encode(JSON.stringify(m)).byteLength;
   const refImages=(m?.refs||[]).filter(r=>r?.kind==='image'&&typeof r.image==='string'&&r.image);
   const inputs=Array.isArray(m?.content)?m.content.filter(x=>x?.type==='input_image'&&x.image_url):[];
   const extra=typeof m?.image==='string'&&m.image?m.image:'';
   images+=Math.max(refImages.length,inputs.length,extra?1:0);
   for(const url of [...refImages.map(r=>r.image),...inputs.map(x=>x.image_url),extra])if(url)imageBytes+=new TextEncoder().encode(url).byteLength;
  }
  return {bytes,images,imageBytes,messages:list.length};
 }
 function cleanScreenshots(history){
  return history.map(m=>{
   if(!m||typeof m!=='object')return m;
   const sourceRefs=Array.isArray(m.refs)?m.refs:[];
   const hasRef=sourceRefs.some(r=>r?.kind==='image'&&r.image);
   const hasInput=Array.isArray(m.content)&&m.content.some(x=>x?.type==='input_image');
   if(!hasRef&&!hasInput&&!m.image)return m;
   const next={...m};
   if(hasRef)next.refs=sourceRefs.map(r=>{
    if(r?.kind!=='image'||!r.image)return r;
    const {image,...meta}=r;return {...meta,removed:true};
   });
   if(m.image){delete next.image;next.imageRemoved=true;}
   const note='\n[历史截图已在本机清理，原图不可再次查看；保留原问答和引用页码。]';
   if(hasInput){
    next.content=m.content.filter(x=>x?.type!=='input_image').map(x=>({...x}));
    const first=next.content.find(x=>x.type==='input_text');
    if(first)first.text+=note;else next.content.unshift({type:'input_text',text:note.trim()});
    if(next.content.length===1&&next.content[0].type==='input_text')next.content=next.content[0].text;
   }else if(typeof next.content==='string')next.content+=note;
   return next;
  });
 }
 function historyDocument(key,history,current){
  const [profile,id]=JSON.parse(key);
  if(current?.id===id)return {id,name:current.name,path:current.path||'',count:current.count};
  const named=history.find(m=>m?.document?.id===id)?.document;
  if(named)return {id,name:named.name,path:named.path||'',count:named.count};
  const ref=history.flatMap(m=>m?.refs||[]).find(r=>r?.docId===id&&r.name);
  if(id==='manual')return {id,name:'独立对话（无 PDF）',path:''};
  if(id.startsWith('pdf:')){const path=id.slice(4);return {id,name:path.split('/').pop(),path};}
  return {id,name:ref?.name||'旧记录（未记录文件名）',path:'',count:undefined};
 }
 function storeFactory(indexedDB){
  let opening;
  function open(){
   if(!opening)opening=new Promise((resolve,reject)=>{
    const req=indexedDB.open('foxit-gpt-reader-v2',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('conversations');
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
   }).catch(err=>{opening=null;throw err});
   return opening;
  }
  async function read(key){
   const db=await open();return new Promise((resolve,reject)=>{
    const tx=db.transaction('conversations','readonly'),req=tx.objectStore('conversations').get(key);
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
   });
  }
  async function write(key,value){
   const db=await open();return new Promise((resolve,reject)=>{
    const tx=db.transaction('conversations','readwrite');tx.objectStore('conversations').put(value,key);
    tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('存储取消'));
   });
  }
  async function list(profile,describe){
   const db=await open(),prefix=JSON.stringify([profile]).slice(0,-1)+',';
   return new Promise((resolve,reject)=>{
    const tx=db.transaction('conversations','readonly'),rows=[];
    const req=tx.objectStore('conversations').openCursor(IDBKeyRange.bound(prefix,prefix+'\uffff'));
    req.onsuccess=()=>{
     const cursor=req.result;if(!cursor)return;
     try{if(typeof cursor.key==='string'&&cursor.key.startsWith(prefix)&&Array.isArray(cursor.value)&&cursor.value.length){rows.push(describe(cursor.key,cursor.value))}cursor.continue()}
     catch(e){reject(e);tx.abort()}
    };
    tx.oncomplete=()=>resolve(rows);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('读取取消'));
   });
  }
  async function update(key,transform){
   const db=await open();return new Promise((resolve,reject)=>{
    const tx=db.transaction('conversations','readwrite'),store=tx.objectStore('conversations'),req=store.get(key);
    let after,problem;
    req.onsuccess=()=>{try{after=transform(req.result);store.put(after,key)}catch(e){problem=e;tx.abort()}};
    tx.oncomplete=()=>resolve(after);tx.onerror=()=>reject(problem||tx.error);tx.onabort=()=>reject(problem||tx.error||Error('更新取消'));
   });
  }
  return {read,write,list,update};
 }
 const api={MAX_REFS,MAX_IMAGES,MAX_BODY,docIdentity,key,label,userMessage,boundContext,historyStats,cleanScreenshots,historyDocument,storeFactory};
 if(typeof module!=='undefined')module.exports=api;
 else root.ReaderCore=api;
})(globalThis);

