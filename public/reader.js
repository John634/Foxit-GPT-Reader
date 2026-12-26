'use strict';
const $=id=>document.getElementById(id), C=window.ReaderCore;
const csrf=document.querySelector('meta[name="csrf-token"]').content;
let session={}, app=null, refs=[], history=[], controller=null, busy=false, authPoll=null, menuRegistered=false;
let currentDoc=C.docIdentity(''), scope=null, legacyMode=false, switching=false, snapshotSource=null, connected=false;
const db=C.storeFactory(window.indexedDB), drafts=new Map(), cache=new Map(), dirty=new Set();
let storageBusy=false,storageRows=[],storageEpoch=0,pendingCleanup=null;
const status=(id,txt,err=false)=>{$(id).textContent=txt||'';$(id).classList.toggle('error',err)};
const toggle=(id,yes)=>$(id).classList.toggle('hidden',!yes);
const request=async(path,method='GET',data={},signal)=>{
 const opts={method,headers:{'x-reader-csrf':csrf},signal,credentials:'same-origin'};
 if(method==='POST'){opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(data);}
 const r=await fetch('/api/'+path,opts);if(!r.ok){let e;try{e=await r.json()}catch{}throw Error(e?.error||'请求失败（'+r.status+'）')};return r;
};
const api=async(...args)=>(await request(...args)).json();
function updateSend(){
 const locked=busy||switching||legacyMode||storageBusy;
 $('send').disabled=!session.sharing||locked||!scope||!$('model').value||!$('question').value.trim();
 $('stop').disabled=!busy;$('reset').disabled=locked||!scope;$('legacy').disabled=busy||switching||storageBusy;$('logout').disabled=busy||storageBusy;$('refreshStorage').disabled=busy||switching||storageBusy||!session.sharing||!session.profileId;
 for(const id of ['capture','snapshot','clipboard','attachBtn','addManual','clearQuote','file','quote'])$(id).disabled=locked;
 $('question').disabled=locked;
}
$('question').addEventListener('input',updateSend);
const legacyKey=()=>session.profileId?'foxit-gpt-reader-v1:'+session.profileId:null;
function legacyHistory(){
 try {const data=JSON.parse(localStorage.getItem(legacyKey())||'[]');return validHistory(data)}catch{return []}
}
function validHistory(data){return Array.isArray(data)?data.filter(x=>x&&['user','assistant'].includes(x.role)&&typeof x.display==='string'):[]}
function saveHistory(){
 if(!scope||legacyMode)return Promise.resolve();
 const k=scope,doc={id:currentDoc.id,name:currentDoc.name,path:currentDoc.path||"",count:currentDoc.count},record=history.slice(-30).map(m=>({...m,document:doc}));
 cache.set(k,record);
 dirty.add(k);return db.write(k,record).then(()=>{if(cache.get(k)===record)dirty.delete(k);if(scope===k)status('storageStatus','对话已自动保存到本机。');if($('storagePanel').open&&!storageBusy)void refreshStorage()}).catch(()=>{if(scope===k)status('storageStatus','存储失败：本次回复暂留内存，请先不要关闭侧栏。',true)});
}
function clearSnapshot(){snapshotSource=null;toggle('snapshotHelp',false);toggle('clipboard',false)}
function keepDraft(){
 if(scope&&!legacyMode)drafts.set(scope,{refs,question:$('question').value,manual:$('quote').value});
}
function showDocument(){
 $('document').textContent=legacyMode?'旧版独立对话（只读保留）':currentDoc.name+(currentDoc.count?' · '+currentDoc.count+' 页':'');
 $('document').title=legacyMode?'旧版历史未归属某一本 PDF':currentDoc.path||'无 PDF';
 toggle('legacy',Boolean(session.sharing&&legacyHistory().length));
 $('legacy').textContent=legacyMode?'返回当前 PDF':'旧版对话';
}
async function activateScope(){
 if(switching||busy||storageBusy)return;
 const next=session.sharing&&session.profileId?C.key(session.profileId,currentDoc):null;
 if(!legacyMode&&scope===next){showDocument();return}
 switching=true;updateSend();keepDraft();clearSnapshot();
 try{
  legacyMode=false;scope=next;history=[];
  const draft=scope?drafts.get(scope):null;
  refs=draft?.refs||[];$('question').value=draft?.question||'';$('quote').value=draft?.manual||'';
  if(scope){
   try{history=validHistory(cache.has(scope)?cache.get(scope):await db.read(scope));status('storageStatus',currentDoc.temporary?'本机保存；此文档无法取得完整路径或文本指纹，重新打开可能需要手动关联。':'本机按 PDF 自动保存。')}
   catch{status('storageStatus','本地对话存储不可用。',true)}
  }else status('storageStatus','登录后可保存 PDF 对话。');
  showDocument();renderRefs();renderAll();status('requestStatus','');if($('storagePanel').open)void refreshStorage();
 }finally{switching=false;updateSend()}
}
const docIdentities=new Map();
async function identifyDoc(doc){
 const filename=await doc.getFileName(),identity=C.docIdentity(filename);
 const count=await doc.getPageCount();
 identity.count=count;
 // Some Foxit builds report only the basename. Use a local fingerprint, never send sampled text.
 if(/[\\/]/.test(filename))return identity;
 const handle=String(doc.$frDoc?.value?.value||doc.$fpdDoc?.value?.value||'');
 const cacheKey=handle+'|'+filename+'|'+count;
 if(handle&&docIdentities.has(cacheKey))return docIdentities.get(cacheKey);
 const samples=[];let hasText=false;
 try{
  const permissions=await doc.getPermissions();
  if((permissions&(window.Foxit.DefineConst?.FPD_PERM_EXTRACT??16))!==0){
   for(const i of new Set([0,Math.floor((count-1)/2),count-1].filter(x=>x>=0))){
    const page=await doc.getPage(i);if(!page)continue;
    const width=await page.getPageWidth(),height=await page.getPageHeight();
    const textPage=await page.getTextPage();
    const text=String(await textPage?.getTextByRect({left:0,bottom:0,right:width,top:height})||'').trim();
    if(text)hasText=true;
    samples.push([i,width,height,text.slice(0,5000)]);
   }
  }
 }catch{}
 const raw=JSON.stringify([filename.toLowerCase(),count,samples]);
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),b=>b.toString(16).padStart(2,'0')).join('');
 identity.id='pdf-fingerprint:'+digest+(hasText?'':':'+(handle||crypto.randomUUID()));
 identity.path=filename;identity.temporary=!hasText;
 if(handle)docIdentities.set(cacheKey,identity);
 return identity;
}

async function readDoc(){
 if(!app)return {doc:null,identity:C.docIdentity('')};
 app.doc=null;const doc=await app.getActiveDoc();if(!doc)return {doc:null,identity:C.docIdentity('')};
 return {doc,identity:await identifyDoc(doc)};
}
let syncPromise=null;
async function syncDoc(){
 if(syncPromise)return syncPromise;
 syncPromise=(async()=>{
  if(busy||switching||storageBusy)return false;
  try{
   const {identity}=await readDoc(),changed=identity.id!==currentDoc.id;
   currentDoc=identity;
   if(!legacyMode)await activateScope();else showDocument();
   return changed;
  }catch(e){status('foxitStatus','暂时无法识别当前 PDF，请重试。',true);throw e}
 })();
 try{return await syncPromise}finally{syncPromise=null}
}
$('legacy').onclick=async()=>{
 if(busy||switching||storageBusy)return;
 if(legacyMode){await activateScope();return}
 keepDraft();clearSnapshot();legacyMode=true;scope=null;history=legacyHistory();refs=[];
 $('question').value='';$('quote').value='';showDocument();renderRefs();renderAll();updateSend();
 status('storageStatus','旧版对话保留，不会混入当前 PDF 的上下文。');
};
function clearQuote(){refs=[];$('quote').value='';$('file').value='';clearSnapshot();renderRefs()}
$('clearQuote').onclick=clearQuote;
function addReference(ref){
 if(refs.length>=C.MAX_REFS)throw Error('最多 12 处引用。');
 if(ref.kind==='image'&&refs.filter(r=>r.kind==='image').length>=C.MAX_IMAGES)throw Error('截图最多 4 张。');
 refs=[...refs,ref];renderRefs();
}
async function jump(ref){
 if(!app||!Number.isInteger(ref.page)||!ref.docId)return;
 try{
  const {doc,identity}=await readDoc();
  if(!doc||identity.id!==ref.docId)throw Error('请先打开引用的 PDF：'+ref.name);
  const view=await doc.getCurrentDocView();if(!view)throw Error('无法获取当前 PDF 视图。');
  await view.gotoPageView(ref.page);status('foxitStatus','已定位 PDF 第 '+(ref.page+1)+' 页。');
 }catch(e){status('foxitStatus',e.message,true)}
}
function refCard(ref,i,editable){
 const card=document.createElement('div');card.className='ref-card';
 const top=document.createElement('div');top.className='ref-top';
 const tag=document.createElement('span');tag.className='ref-number';tag.textContent='引用 '+(i+1)+' · '+(ref.kind==='image'?'截图':'文字');top.append(tag);
 if(Number.isInteger(ref.page)&&ref.docId){
  const go=document.createElement('button');go.className='page-link';go.textContent='第 '+(ref.page+1)+' 页 ↗';go.title='定位 '+ref.name;go.onclick=()=>jump(ref);top.append(go);
 }else if(ref.name){const label=document.createElement('small');label.textContent=ref.name;top.append(label)}
 if(editable){const del=document.createElement('button');del.className='ref-remove';del.textContent='移除';del.onclick=()=>{refs=refs.filter((_,n)=>n!==i);renderRefs()};top.append(del)}
 card.append(top);
 if(ref.kind==='image'){if(ref.removed||!ref.image){const marker=document.createElement('div');marker.className='removed-image';marker.textContent='截图已清理 · 保留引用位置';card.append(marker)}else{const img=document.createElement('img');img.className='image';img.alt='PDF 区域截图';img.src=ref.image;card.append(img)}}
 else if(editable){const input=document.createElement('textarea');input.className='ref-text';input.value=ref.text;input.setAttribute('aria-label','引用 '+(i+1)+' 文本');input.oninput=()=>{ref.text=input.value};card.append(input)}
 else{const p=document.createElement('div');p.className='ref-text static';p.textContent=ref.text;card.append(p)}
 if(ref.docId){const hint=document.createElement('div');hint.className='hint';hint.textContent=ref.name+(ref.kind==='text'?' · 捕获时所在页':'');card.append(hint)}
 return card;
}
function renderRefs(){
 $('refs').replaceChildren(...refs.map((r,i)=>refCard(r,i,true)));$('refCount').textContent=refs.length+' 处';
}
$('addManual').onclick=()=>{try{const text=$('quote').value.trim();if(!text)throw Error('请先粘贴文字。');addReference({kind:'text',text,name:'手动文本'});$('quote').value=''}catch(e){status('foxitStatus',e.message,true)}};

function renderMath(target,text){
 if(!window.markdownit||!window.katex){target.textContent=text;return}
 // Protect LaTeX delimiters against Markdown interpreting them as escapes.
 const formulas=[];
 const shield=text.replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^\n$]+?)\$/g,(all,a,b,c,d)=>{
  const id=formulas.length;formulas.push({tex:a??b??c??d,display:a!==undefined||b!==undefined,original:all});return 'ZZAIMATHMARK'+id+'ZZ';
 });
 const md=window.markdownit({html:false,linkify:false,breaks:true});
 // Do not load external resources or make network requests from model text.
 md.renderer.rules.image=(tokens,i)=>md.utils.escapeHtml(tokens[i].content||'图片');
 md.renderer.rules.link_open=()=>'';md.renderer.rules.link_close=()=>'';
 target.innerHTML=md.render(shield);
 const walker=document.createTreeWalker(target,NodeFilter.SHOW_TEXT);const nodes=[];while(walker.nextNode())nodes.push(walker.currentNode);
 for(const node of nodes){
  const t=node.nodeValue;if(!t.includes('ZZAIMATHMARK'))continue;
  const f=document.createDocumentFragment();let last=0;for(const match of t.matchAll(/ZZAIMATHMARK(\d+)ZZ/g)){
   f.append(document.createTextNode(t.slice(last,match.index)));const math=formulas[Number(match[1])],el=document.createElement('span');
   if(math){try{katex.render(math.tex,el,{displayMode:math.display,throwOnError:false,trust:false,maxExpand:1000})}catch{el.textContent=math.original}}f.append(el);last=match.index+match[0].length;
  }
  f.append(document.createTextNode(t.slice(last)));node.replaceWith(f);
 }
}
function bubble(role,text,img,render=true,citations=[]){
 const p=document.createElement('article');p.className='bubble '+role;const head=document.createElement('div');head.className='role';head.textContent=role==='user'?'你':'GPT';p.append(head);
 const a=document.createElement('div');a.className='answer';if(role==='assistant'&&render)renderMath(a,text);else{a.textContent=text;a.style.whiteSpace='pre-wrap'}p.append(a);
 for(const [i,ref] of citations.entries())p.append(refCard(ref,i,false));
 if(img){const pic=document.createElement('img');pic.className='image';pic.alt='引用图片';pic.src=img;p.append(pic)}$('messages').querySelector('.empty')?.remove();$('messages').append(p);return a
}
function renderAll(){
 $('messages').replaceChildren();
 if(!history.length){const p=document.createElement('div');p.className='empty';p.textContent='引用一段 PDF，问问这个公式为什么成立。';$('messages').append(p)}
 for(const item of history){const a=bubble(item.role,item.display,item.image,true,item.refs||[]);if(item.imageRemoved){const mark=document.createElement('div');mark.className='removed-image';mark.textContent='历史截图已清理';a.append(mark)}}
}
function formatBytes(n){
 if(n<1024)return n+' B';if(n<1024*1024)return (n/1024).toFixed(1)+' KB';if(n<1024**3)return (n/1024**2).toFixed(2)+' MB';return (n/1024**3).toFixed(2)+' GB';
}
function renderStorage(){
 const list=$('storageList');list.replaceChildren();
 const total=storageRows.reduce((n,r)=>n+r.bytes,0),imageTotal=storageRows.reduce((n,r)=>n+r.imageBytes,0),legacy=session.profileId?C.historyStats(legacyHistory()).bytes:0;
 $('storageTotal').textContent='本机历史约 '+formatBytes(total+(legacy>2?legacy:0))+'（'+storageRows.length+' 份文档）';
 const info=document.createElement('div');info.className='hint';info.textContent='PDF 对话截图数据约 '+formatBytes(imageTotal)+'；旧版独立历史 '+formatBytes(legacy>2?legacy:0);list.append(info);
 for(const row of storageRows){
  const card=document.createElement('div');card.className='storage-card';
  const name=document.createElement('strong');name.textContent=row.doc.name+(row.doc.count?' · '+row.doc.count+' 页':'')+(row.key===scope?'（当前）':'');name.title=row.doc.path||row.doc.id;card.append(name);
  const detail=document.createElement('div');detail.className='hint';detail.textContent='对话 '+row.messages+' 条 · 总计 '+formatBytes(row.bytes)+' · 截图 '+row.images+' 张 / '+formatBytes(row.imageBytes);card.append(detail);
  const identity=document.createElement('div');identity.className='storage-id hint';identity.textContent=row.doc.path&&/[\\/]/.test(row.doc.path)?row.doc.path:'文档标识 …'+row.doc.id.slice(-12);card.append(identity);
  if(pendingCleanup===row.key){
   const warning=document.createElement('div');warning.className='cleanup-warning';warning.textContent='永久清理这份文档的历史截图？文字、问答及引用页码仍保留。之后 GPT 无法重新查看已清理的原图。';card.append(warning);
   const buttons=document.createElement('div');buttons.className='row';
   const yes=document.createElement('button');yes.className='danger';yes.textContent='确认清理截图';yes.disabled=storageBusy||busy||switching||dirty.has(row.key);yes.onclick=()=>void cleanupStorage(row.key);buttons.append(yes);
   const no=document.createElement('button');no.textContent='取消';no.disabled=storageBusy;no.onclick=()=>{pendingCleanup=null;renderStorage()};buttons.append(no);card.append(buttons);
  }else{
   const clean=document.createElement('button');clean.className='danger';clean.textContent='清理历史截图';clean.disabled=!row.images||storageBusy||busy||switching||dirty.has(row.key);clean.onclick=()=>{pendingCleanup=row.key;renderStorage()};card.append(clean);
  }
  list.append(card);
 }
 if(!storageRows.length){const empty=document.createElement('div');empty.className='hint';empty.textContent='暂无已保存的 PDF 对话。';list.append(empty)}
}
async function refreshStorage(){
 const epoch=++storageEpoch,profile=session.profileId;
 if(!session.sharing||!profile){storageRows=[];pendingCleanup=null;$('storageTotal').textContent='登录后查看历史存储';$('storageList').replaceChildren();return}
 try{
  const found=await db.list(profile,(key,record)=>({key,doc:C.historyDocument(key,record,currentDoc),...C.historyStats(record)}));
  if(epoch!==storageEpoch||session.profileId!==profile)return;
  storageRows=found.sort((a,b)=>Number(b.key===scope)-Number(a.key===scope)||b.bytes-a.bytes);renderStorage();
 }catch(e){if(epoch===storageEpoch)status('storageNotice','未能读取历史统计：'+e.message,true)}
}
async function cleanupStorage(key){
 if(storageBusy||busy||switching||pendingCleanup!==key||dirty.has(key)||!session.sharing)return;
 const profile=session.profileId,row=storageRows.find(r=>r.key===key);if(!row||JSON.parse(key)[0]!==profile)return;
 storageBusy=true;renderStorage();updateSend();status('storageNotice','正在清理选中文档…');
 try{
  let removed=0,delta=0;
  const cleaned=await db.update(key,record=>{
   const before=C.historyStats(record||[]),after=C.cleanScreenshots(Array.isArray(record)?record:[]);
   const remaining=C.historyStats(after);removed=before.images;delta=Math.max(0,before.bytes-remaining.bytes);return after;
  });
  cache.set(key,cleaned);if(scope===key&&!legacyMode){history=cleaned;renderAll()}
  pendingCleanup=null;
  status('storageNotice','已清理 '+removed+' 张历史截图，历史数据减少约 '+formatBytes(delta)+'。原 PDF、文字和问答均未改动。');
 }catch(e){status('storageNotice','清理失败，原记录未确认修改：'+e.message,true)}
 finally{storageBusy=false;await refreshStorage();updateSend();syncDoc().catch(()=>{})}
}
$('storagePanel').addEventListener('toggle',()=>{if($('storagePanel').open){void refreshStorage()}else{pendingCleanup=null}});
$('refreshStorage').onclick=()=>void refreshStorage();
$('reset').onclick=()=>{if(!history.length)return;if(!confirm('仅清除当前 PDF 保存的对话？'))return;history=[];void saveHistory();renderAll();status('requestStatus','已开始新对话。')};
async function refreshSession(){
 try{
  const oldProfile=session.profileId;session=await api('session');
  $('connection').textContent=session.sharing?'已连接：'+(session.identity?.email||session.profileLabel||'ChatGPT 账号'):session.status==='connected'?'已登录，但尚未授权计划用量':'未连接 ChatGPT';
  toggle('plan',Boolean(session.sharing));toggle('logout',session.status==='connected'||session.status==='reauth_required');toggle('login',!session.sharing&&!session.authBusy);toggle('cancelLogin',session.authBusy);
  $('login').textContent=session.status==='connected'?'授权使用 ChatGPT 计划':'Continue with ChatGPT';
  if(session.authError)status('loginStatus',session.authError,true);
  else if(session.authBusy)status('loginStatus','请在系统浏览器中登录并授权，完成后返回福昕。');
  else status('loginStatus',session.sharing?'已授权使用 ChatGPT 计划。':'登录和用量授权均由你在官方页面完成。');
  if(session.sharing){await syncDoc().catch(()=>activateScope());if(!oldProfile||oldProfile!==session.profileId||!$('model').value)await loadModels()}
  else {scope=null;legacyMode=false;history=[];refs=[];drafts.clear();cache.clear();dirty.clear();pendingCleanup=null;storageRows=[];storageEpoch++;if($('storagePanel').open)void refreshStorage();renderRefs();renderAll();showDocument();$('model').replaceChildren(new Option('登录后加载模型',''));$('model').disabled=true;}
  if(session.authBusy){clearTimeout(authPoll);authPoll=setTimeout(refreshSession,1200)}
 }catch(e){status('loginStatus',e.message,true);$('login').disabled=false}
 updateSend();
}
async function loadModels(){
 $('model').disabled=true;
 try{const r=await api('models');const list=r.models||[];let old=$('model').value;$('model').replaceChildren(...list.map(m=>new Option(m.displayName,m.slug)));if(list.some(m=>m.slug===old))$('model').value=old;
 if(!list.length){$('model').append(new Option('无可用模型',''));status('loginStatus','账号未返回可用模型。',true)}else $('model').disabled=false;
 }catch(e){$('model').replaceChildren(new Option('加载模型失败',''));status('loginStatus',e.message,true)}
 updateSend();
}
$('login').onclick=async()=>{try{$('login').disabled=true;await api('login','POST',{reconsent:session.status==='connected'&&!session.sharing});await refreshSession()}catch(e){status('loginStatus',e.message,true)}finally{$('login').disabled=false}};
$('cancelLogin').onclick=async()=>{try{await api('cancel-login','POST');await refreshSession()}catch(e){status('loginStatus',e.message,true)}};
$('logout').onclick=async()=>{if(busy||storageBusy)return;try{await api('logout','POST');await refreshSession()}catch(e){status('loginStatus',e.message,true)}};
$('usage').onclick=async()=>{try{await api('usage','POST')}catch(e){status('loginStatus',e.message,true)}};

async function initFoxit(){
 try{
  if(!window.Foxit?.PluginApp)throw Error('福昕 SDK 未加载。');
  app=await Promise.race([window.Foxit.PluginApp.create({pluginInfo:{id:'FoxitGPTReader',name:'GPT Reader',version:'0.3.0',description:'PDF reference',author:'Foxit GPT Reader contributors',license:''}}),new Promise((_,fail)=>setTimeout(()=>fail(Error('未连接福昕')),4000))]);
  if(!app)throw Error('未连接福昕');
  connected=true;status('foxitStatus','已连接福昕，可连续引用选中内容。');
  try{
   menuRegistered=await app.registerForContextMenuAddition('Select',{menuItems:[{index:0,title:'引用到 GPT 阅读助手',name:'FoxitGPTReader.quote',tooltip:'引用到 GPT 阅读助手',describeText:'引用 PDF 选区',isSeparator:false,isEnable:true,icon:'',executeProc:async()=>{await app.showTaskPanel(true);await capture()}}]});
  }catch{}
  await syncDoc();setInterval(()=>{if(!busy&&!switching)syncDoc().catch(()=>{})},1700);
 }catch(e){app=null;connected=false;status('foxitStatus','暂未连接福昕。可手动粘贴文本或截图；需从福昕插件入口打开。',true);await activateScope()}
}
async function sourceForDoc(){
 if(!app)throw Error('请从福昕插件入口打开，并打开 PDF。');
 await syncDoc();
 const {doc,identity}=await readDoc();if(!doc)throw Error('请先打开 PDF。');
 if(currentDoc.id!==identity.id||legacyMode)throw Error('请切换到当前 PDF 对话。');
 const perms=await doc.getPermissions();const extract=window.Foxit.DefineConst?.FPD_PERM_EXTRACT??16;
 if((perms&extract)===0)throw Error('该 PDF 禁止复制内容。');
 const page=await doc.getCurrentPageIndex();
 return {doc,source:{docId:identity.id,name:identity.name,page}};
}
async function capture(){
 if(busy||legacyMode||storageBusy)return;
 try{
  const {doc,source}=await sourceForDoc();
  const selection=await doc.getTextSelectTool();const text=await selection?.getSelectedText();
  if(!text?.trim())throw Error('请先在 PDF 中选中一段文字。公式建议使用框选截图。');
  if(text.length>78000)throw Error('选区过长，请缩小范围。');
  addReference({kind:'text',text,...source});status('foxitStatus','已添加第 '+(source.page+1)+' 页文字引用，可继续选取。');
 }catch(e){status('foxitStatus',e.message,true)}
}
$('capture').onclick=capture;
$('snapshot').onclick=async()=>{
 if(busy||legacyMode||storageBusy)return;
 try{
  const {source}=await sourceForDoc();
  snapshotSource=source;toggle('snapshotHelp',true);toggle('clipboard',true);
  const tool=await app.getToolByName(window.Foxit.DefineConst?.FR_NAME_SNAPSHOT||'Snapshot Tool');
  if(!tool)throw Error('福昕未返回快照工具。请在福昕工具栏选择快照后框选。');
  await app.setActiveTool(tool,true);
  status('foxitStatus','请在当前 PDF 页框选公式或图表，然后导入快照。');
 }catch(e){status('foxitStatus',e.message,true)}
};
$('cancelSnapshot').onclick=clearSnapshot;
async function attach(file,source=null){
 if(busy||legacyMode||storageBusy)return;
 if(!file||!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('请选择 PNG、JPEG 或 WebP 图片。');
 if(file.size>5*1024*1024)throw Error('每张图片不能超过 5 MB。');
 const result=await new Promise((ok,fail)=>{const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=fail;reader.readAsDataURL(file)});
 if(source){const {source:now}=await sourceForDoc();if(now.docId!==source.docId||now.page!==source.page)throw Error('PDF 或页码已切换，请重新截图。')}
 addReference({kind:'image',image:result,...(source||{name:file.name||'手动截图'})});
 if(source)clearSnapshot();status('foxitStatus','已添加截图，发送前请确认预览。');
}
$('attachBtn').onclick=()=>$('file').click();
$('file').onchange=async()=>{try{for(const f of $('file').files)await attach(f)}catch(e){status('foxitStatus',e.message,true)}finally{$('file').value=''}};
$('clipboard').onclick=async()=>{
 try{
  if(!snapshotSource)throw Error('请先使用框选公式/图表。');
  const source=snapshotSource;const permission=await navigator.permissions.query({name:'clipboard-read'}).catch(()=>null);if(permission?.state!=='granted'){ question.focus();status('foxitStatus','请按 Ctrl+V 粘贴快照（无需额外剪贴板权限）。');return } const items=await navigator.clipboard.read();
  for(const item of items){const type=item.types.find(t=>['image/png','image/jpeg','image/webp'].includes(t));if(type){await attach(await item.getType(type),source);return}}
  throw Error('剪贴板中没有图片。请先在 PDF 上完成快照。');
 }catch(e){status('foxitStatus','未能直接读取剪贴板，请点击问题框并按 Ctrl+V 粘贴快照。',true)}
};
document.addEventListener('paste',e=>{
 const item=[...(e.clipboardData?.items||[])].find(x=>x.kind==='file'&&x.type.startsWith('image/'));
 if(item&&!busy&&!legacyMode&&!storageBusy){e.preventDefault();attach(item.getAsFile(),snapshotSource).catch(err=>status('foxitStatus',err.message,true))}
});
async function send(){
 if(busy||switching||legacyMode||storageBusy||!session.sharing||!$('model').value||!$('question').value.trim())return;
 try{if(await syncDoc()){status('requestStatus','PDF 已切换，已恢复对应对话。请确认问题后发送。',true);return}}catch{return}
 if(!scope||!$('question').value.trim())return;
 let user;try{
  const all=refs.slice();if($('quote').value.trim())all.push({kind:'text',text:$('quote').value.trim(),name:'手动文本'});
  user=C.userMessage($('question').value,all.map(r=>({...r})));
 }catch(e){status('requestStatus',e.message,true);return}
 busy=true;controller=new AbortController();updateSend();if($('storagePanel').open)renderStorage();
 const context=C.boundContext([...history,user]);
 history.push(user);void saveHistory();bubble('user',user.display,null,true,user.refs);
 $('question').value='';clearQuote();const answer=bubble('assistant','正在等待回复…',null,false);let text='',done=false;
 try{
  const r=await request('chat','POST',{model:$('model').value,input:context},controller.signal);
  const reader=r.body.getReader(), decoder=new TextDecoder();let pending='';
  while(true){
   const {value,done:finished}=await reader.read();pending+=decoder.decode(value||new Uint8Array(),{stream:!finished});
   let at;while((at=pending.indexOf('\n'))>=0){const line=pending.slice(0,at);pending=pending.slice(at+1);if(!line)continue;
    const event=JSON.parse(line);if(event.type==='delta'){text+=event.delta;answer.textContent=text}
    else if(event.type==='done'){text=event.text;done=true}
    else if(event.type==='error')throw Error(event.error);
   }
   if(finished)break;
  }
  if(!done)throw Error('回复未完整返回。');
  renderMath(answer,text);history.push({role:'assistant',content:text,display:text});await saveHistory();status('requestStatus','回复完成。');
 }catch(e){
  if(text){renderMath(answer,text);answer.append(document.createTextNode('\n[回复未完成]'));history.push({role:'assistant',content:text,display:text+'\n[回复未完成]'});await saveHistory()}else answer.textContent=controller.signal.aborted?'已停止。':'未能获取回复。';
  status('requestStatus',controller.signal.aborted?'已停止生成。':e.message,true)
 }finally{busy=false;controller=null;updateSend();if($('storagePanel').open)void refreshStorage();answer.scrollIntoView({block:'end',behavior:'smooth'});syncDoc().catch(()=>{})}
}
$('send').onclick=send;$('stop').onclick=()=>controller?.abort();$('question').onkeydown=e=>{if((e.ctrlKey||e.metaKey)&&e.key==='Enter'){e.preventDefault();send()}};
window.addEventListener('DOMContentLoaded',()=>{void refreshSession();void initFoxit()});



