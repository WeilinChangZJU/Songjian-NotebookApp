'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const title = $('#title'), body = $('#body'), sideSearch = $('#search'), dialog = $('#modal');
const host = window.chrome?.webview;
const win = document.body, root = document.documentElement;
const fonts = {'微软雅黑':'"Microsoft YaHei","Noto Sans SC",sans-serif','思源宋体':'"Noto Serif SC",SimSun,serif','楷体':'KaiTi,STKaiti,serif','仿宋':'FangSong,STFangsong,serif','等宽字体':'Consolas,"Microsoft YaHei",monospace'};
const encodings = {utf16le:'Unicode (UTF-16 LE)',utf8bom:'UTF-8 with BOM',utf8:'UTF-8'};
const initial = {font:'微软雅黑',size:18,tone:'cream',rules:true,spacing:2,wrap:true};
function read(key,fallback) { try {return JSON.parse(localStorage.getItem(key)) ?? fallback} catch {return fallback} }
function keep(key,value) { try {localStorage.setItem(key,JSON.stringify(value));return true} catch {return false} }
const pref = {...initial,sort:false,collapsed:false,encoding:'utf16le',...read('options',{})};
let notes=[], current=null, tab='all', desktop='', seq=0, loaded=false, locked=false, exitRequested=false;
let saveTask=null, revision=0, dirty=false, error='', timer=0, composing=false, notifyTimer, statsTimer;
let hits=[], hit=-1, sensitive=false, menu=null, generation=0;
const requests=new Map();
function rpc(op,args={}) {
  return new Promise((resolve,reject)=>{
    requests.set(++seq,{resolve,reject});
    host.postMessage({op,args,seq});
  });
}
function toast(msg) {
  clearTimeout(notifyTimer);
  $('#toast').textContent=msg;
  $('#toast').hidden=false;
  notifyTimer=setTimeout(()=>$('#toast').hidden=true,2600);
}
function ask(heading,content,ok='确定',danger=false,info=false) {
  closeMenu();
  $('#modal h2').textContent=heading;
  const desc=$('#description');
  desc.replaceChildren(content);
  $('#ok').textContent=ok;
  $('#ok').classList.toggle('destructive',danger);
  $('.actions [data-do=cancel]').hidden=info;
  dialog.returnValue='';
  dialog.showModal();
  (danger?$('.actions [data-do=cancel]'):$('#ok')).focus();
  return new Promise(resolve=>dialog.addEventListener('close',()=>resolve(dialog.returnValue==='ok'),{once:true}));
}
function help() {
  const info=document.createElement('div');
  info.textContent='停止输入约半秒后，正文会自动保存到桌面的 TXT 文件。标题用作文件名，重名时自动加序号。\n\n默认编码为 Unicode（UTF-16 LE，带 BOM）。可在右下角修改。字体、行距和纸张仅影响本机显示。';
  info.append(document.createElement('hr'));
  for(const [t,key] of [['新建笔记 / 导入 TXT 副本','Ctrl + N / O'],['搜索全部笔记','Ctrl + K'],['查找 / 查找替换','Ctrl + F / H'],['立即保存 / 星标','Ctrl + S / D'],['项目符号 / 编号 / 待办','Ctrl + Shift + 8 / 7 / 9'],['插入日期和时间','Ctrl + ;'],['收起侧栏 / 专注写作','Ctrl + B / F11']]) {
    const row=document.createElement('div'); row.className='row';
    const k=document.createElement('kbd');k.textContent=key;
    row.append(t,k); info.append(row);
  }
  info.append(document.createElement('hr'),'待办按钮可切换未完成、已完成和普通文本。列表按回车续写，空项再按回车结束。');
  return ask('松笺使用指南',info,'知道了',false,true);
}
function look() {
  root.dataset.tone=pref.tone;
  root.style.setProperty('--font',fonts[pref.font]||fonts['微软雅黑']);
  root.style.setProperty('--pt',pref.size+'px');
  root.style.setProperty('--lh',Math.round(pref.size*pref.spacing)+'px');
  win.classList.toggle('ruled',pref.rules);
  win.classList.toggle('nowrap',!pref.wrap);
  win.classList.toggle('collapsed',pref.collapsed);
  $('#font span').textContent=pref.font; $('#size').textContent=pref.size;
  $('#sort span').textContent=pref.sort?'标题排序':'最近编辑';
  $('[data-do=theme] span').textContent=pref.tone==='dark'?'浅色模式':'深色模式';
  $('[data-do=theme] i').innerHTML=icon(pref.tone==='dark'?'sun':'moon');
  $$('[data-theme]').forEach(b=>b.classList.toggle('active',b.dataset.theme===pref.tone));
  $$('[data-line]').forEach(b=>b.classList.toggle('active',+b.dataset.line===pref.spacing));
  for (const key of ['rules','wrap']) $('[data-do='+key+']').classList.toggle('on',pref[key]);
  keep('options',pref);
}
const pad=n=>String(n).padStart(2,'0');
const time=d=>pad(d.getHours())+':'+pad(d.getMinutes());
const date=d=>d.getFullYear()+'年'+(d.getMonth()+1)+'月'+d.getDate()+'日';
function moment(ms) {
  const d=new Date(ms), now=new Date();
  if (date(d)===date(now)) return '今天 '+time(d);
  now.setDate(now.getDate()-1);
  if(date(d)===date(now))return '昨天 '+time(d);
  return (d.getFullYear()===new Date().getFullYear()?date(d).slice(5):date(d))+' '+time(d);
}
function newNote(props={}) {
  return {id:crypto.randomUUID(),title:'',body:'',version:'',updated:Date.now(),encoding:pref.encoding,starred:false,trashed:false,fileName:'',...props};
}
function visible() {
  const q=sideSearch.value.trim().toLowerCase();
  return notes.filter(n=>(tab==='trash'?n.trashed:!n.trashed&&(tab!=='star'||n.starred))
    &&(!q||n.title.toLowerCase().includes(q)||n.body.toLowerCase().includes(q)))
    .sort((a,b)=>pref.sort?a.title.localeCompare(b.title,'zh-CN',{numeric:true}):b.updated-a.updated);
}
function displayName(n) {return n.title.trim()||'未命名笔记'}
function drawList() {
  $$('[data-tab]').forEach(el=>el.classList.toggle('chosen',el.dataset.tab===tab));
  const list=visible(), area=$('#notes');
  $('#count').textContent=(sideSearch.value.trim()?'搜索结果':'笔记')+'  ·  '+list.length;
  const f=document.createDocumentFragment();
  for(const n of list) {
    const card=document.createElement('button');
    card.dataset.id=n.id;
    card.className='card'+(n===current?' current':'');
    card.setAttribute('aria-current',String(n===current));
    card.innerHTML='<div class="row"><strong></strong>'+(n.starred?icon('star'):'')+'</div><p></p><time></time>';
    card.querySelector('strong').textContent=displayName(n);
    card.querySelector('p').textContent=n.body.slice(0,200).trim().replace(/\s+/g,' ')||'暂无内容';
    card.querySelector('time').textContent=moment(n.updated)+(n.issue||n.missing?'  ·  需要检查':'');
    card.title=n.fileName||displayName(n);
    f.append(card);
  }
  if(!list.length) {
    const msg=document.createElement('div'); msg.className='emptyList';
    msg.textContent=sideSearch.value.trim()?'没有匹配的笔记':tab==='star'?'还没有星标笔记':tab==='trash'?'回收站是空的':'还没有笔记';
    f.append(msg);
  }
  area.replaceChildren(f);
}
function warn(message,actions=[]) {
  const bar=$('#warning'); bar.hidden=!message;
  bar.firstElementChild.textContent=message;
  bar.lastElementChild.replaceChildren(...actions.map(([key,label])=>{
    const b=document.createElement('button');b.dataset.do=key;b.textContent=label;return b;
  }));
}
function status() {
  const n=current;
  if (!n) return;
  const d=new Date(n.updated);
  $('#date').textContent=date(d)+'　星期'+'日一二三四五六'[d.getDay()]+'　'+time(d);
  $('#star').classList.toggle('starred',n.starred);
  $('#star').title=(n.starred?'取消星标':'添加星标')+'  Ctrl+D';
  $('#star').setAttribute('aria-pressed',String(n.starred));
  $('#encoding span').textContent=encodings[n.encoding];
  $('#path span').textContent=n.trashed?'回收站':n.fileName?'桌面  /  '+n.fileName:'桌面  /  '+displayName(n)+'.txt';
  $('#path').title=n.trashed?'笔记在回收站中':desktop+(n.fileName?'\\'+n.fileName:'');
  let state='已开启自动保存',glyph='saved';
  if(n.trashed){state='回收站 · 只读';glyph='trash'}
  else if(error){state='未能保存';glyph='warn'}
  else if(n.issue||n.missing){state='本地快照';glyph='warn'}
  else if(dirty){state=saveTask?'正在保存…':'等待保存';glyph='pen'}
  else if(n.version)state='已保存至桌面';
  $('#save i').innerHTML=icon(glyph);$('#save span').textContent=state;
  $('#save').classList.toggle('bad',!!error);
  document.title=(n.version||dirty?displayName(n)+'  ·  ':'')+'松笺';
  if (error) warn(error,[['retry','重试'],['copy','另存为副本'],['reload','放弃修改']]);
  else if(n.issue)warn(n.issue,[['refresh','刷新'],['copy','另存为副本']]);
  else if(n.missing)warn('桌面上的 TXT 已移动或删除。这里显示最近的本地快照。',[['refresh','刷新'],['recreate','重新保存到桌面']]);
  else warn('');
}
function count() {
  if(!current)return;
  const t=body.value, words=TextTools.stats(t);
  $('#stats').textContent=words.words.toLocaleString()+' 字';
  $('#stats').title=words.chars+' 个非空白字符 · '+words.lines+' 行';
  cursor();
}
function cursor() {
  if (!current)return;
  const p=body.selectionStart, end=body.selectionEnd;
  if (end!==p) {$('#cursor').textContent='已选 '+Array.from(body.value.slice(p,end)).length+' 个字符';return}
  const sub=body.value.slice(0,p);
  $('#cursor').textContent='第 '+(1+(sub.match(/\n/g)||[]).length)+' 行，第 '+(1+Array.from(sub.slice(sub.lastIndexOf('\n')+1)).length)+' 列';
}
function controls() {
  const n=current, gone=n?.trashed, readonly=!n||gone||n.issue||n.missing;
  title.readOnly=body.readOnly=!!readonly;
  $('#writing').hidden=!!gone;
  $('#deletedTools').hidden=!gone;
  $('#star').hidden=!!gone;
  $('#save').disabled=!!readonly;
  $('#encoding').disabled=!!readonly;
  $('#path').disabled=!!gone;
  $('#paper').hidden=!n;
  $('#empty').hidden=!!n;
  $('footer').hidden=!n;
  if(!n) {
    $('#empty h2').textContent=tab==='star'?'还没有星标笔记':'回收站是空的';
    $('#empty p').textContent=tab==='star'?'点击标题旁的星星，就能在这里快速找到它。':'移到回收站的笔记可以在这里还原。';
    document.title='松笺';
  }
  $$('#writing button').forEach(b=>b.disabled=!!readonly);
  $$('[data-do=save],[data-do=trash],[data-do=show],[data-do=copy],[data-do=find],[data-do=focus],[data-do=star]').forEach(b=>{
    b.disabled=!n|| (b.dataset.do==='show'&&gone) || (b.dataset.do==='trash'&&(gone||!!n?.issue)) || (['star','save'].includes(b.dataset.do)&&!!readonly);
  });
  historyButtons();
}
function savePosition() {
  if(!current?.version||current.trashed||current.issue||dirty||current.body!==body.value)return;
  keep('position.'+current.id,{p:body.selectionEnd,y:body.scrollTop,x:body.scrollLeft,version:current.version});
}
function openNote(n,focus=false) {
  savePosition();
  generation++;
  closeMenu(); closeFind(false); warn(''); clearTimeout(timer);
  if(current && current!==n&&!current.version&&!current.issue&&!current.body&&!current.title)
    notes=notes.filter(x=>x!==current);
  current=n; error=''; dirty=false; revision=0; composing=false;
  if(n&&!notes.includes(n)) notes.unshift(n);
  if(n&&!n.trashed&&n.version) keep('last',n.id);
  title.value=n?.title||''; body.value=n?.body||'';
  const pos=n?.version?read('position.'+n.id,null):null;
  const usePos=pos&&pos.version===n.version&&!n.trashed;
  const caret=usePos?pos.p:0;
  body.setSelectionRange(caret,caret); title.setSelectionRange(0,0);
  title.scrollLeft=0;
  undoStack=[];redoStack=[];before=null;lastGroup=null;
  controls();drawList();status();count();
  body.scrollTop=usePos?pos.y:0; body.scrollLeft=usePos?pos.x:0;
  if(!n) win.classList.remove('focused');
  if(n&&focus) (n.version?body:title).focus();
  $('#notes .current')?.scrollIntoView({block:'nearest'});
}
function draft() {
  if(!current||!dirty) return;
  const {id,title,body,version,encoding,starred}=current;
  keep('draft',{id,title,body,version,encoding,starred});
}
function changed() {
  if(!current||body.readOnly)return;
  current.title=title.value;current.body=body.value;current.updated=Date.now();
  dirty=true; revision++; generation++;
  clearTimeout(timer);clearTimeout(statsTimer);
  if(!composing) {
    draft();
    if(!error)timer=setTimeout(()=>saveNow(),520);
  }
  status();
  statsTimer=setTimeout(()=>{drawList();count()},90);
  if(!$('#findBar').hidden)scan(false,body.selectionStart);
}
async function saveNow() {
  clearTimeout(timer);
  if(saveTask)return saveTask;
  if(!dirty||!current)return true;
  error='';
  const n=current;
  saveTask=(async()=>{
    try {
      while(dirty&&current===n) {
        const checkpoint=revision;
        const {id,title,body,version,encoding,starred}=n;
        const r=await rpc('save',{id,title,body,version,encoding,starred});
        if(n!==current)return false;
        n.version=r.version;n.fileName=r.fileName;n.missing=false;n.issue='';
        keep('last',n.id);
        if(revision===checkpoint){
          dirty=false;n.updated=r.updated;
          localStorage.removeItem('draft');
        } else draft();
      }
      return true;
    } catch(ex) {
      error=ex.message;draft();return false;
    } finally {saveTask=null;status();drawList()}
  })();
  status();
  return saveTask;
}
async function exclusive(task,flush=true) {
  if(locked||!loaded)return;
  locked=true;generation++;
  try {
    if(flush&&!(await saveNow()))return;
    if(saveTask && !(await saveTask))return;
    win.inert=true;
    await task();
  } catch(ex){toast(ex.message)}
  finally{
    win.inert=false;locked=false;
    if(afterFocus){const el=afterFocus;afterFocus=null;el.focus();if(el===sideSearch)el.select()}
    if(exitRequested)requestClose();
  }
}
let afterFocus=null;
async function requestClose() {
  exitRequested=true;
  if(locked)return;
  exitRequested=false;
  if(dialog.open) dialog.close('cancel');
  win.inert=true;
  if(await saveNow()){savePosition();host.postMessage({op:'closed'})}
  else {
    win.inert=false; host.postMessage({op:'stay'});
    toast('尚未写入 TXT，请先处理保存提示。');
  }
}
async function refresh(force=false) {
  if(!loaded||dirty||locked||dialog.open||saveTask)return;
  const key=++generation;
  try {
    const list=await rpc('list');
    if(key!==generation||dirty||locked||saveTask)return;
    const old=current;
    if(old&&!old.version&&!old.issue)list.unshift(old);
    const replacement=list.find(n=>n.id===old?.id);
    notes=list;
    if(old&&replacement&&old.version===replacement.version&&old.issue===replacement.issue&&old.trashed===replacement.trashed) {
      current=replacement;drawList();status();
    } else if(old||force) {
      const pos=body.selectionStart,top=body.scrollTop, active=document.activeElement;
      openNote(replacement||visible()[0]||(tab==='all'?newNote():null));
      if(replacement){body.setSelectionRange(pos,pos);body.scrollTop=top;active?.focus()}
      if(old&&!replacement?.missing)toast('已重新读取桌面文件');
    } else drawList();
  } catch(ex){toast(ex.message)}
}
function resetFilter() {sideSearch.value='';tab='all'}
function startNote(props) {
  resetFilter();
  openNote(newNote(props)); afterFocus=props?body:title;
}
async function load() {
  if(!host) {
    await ask('请从桌面打开松笺','此网页通过松笺本地窗口自动写入 TXT。请双击桌面上的“松笺”快捷方式，或运行程序目录里的 Songjian.exe。','知道了',false,true);return;
  }
  host.addEventListener('message',({data:m})=>{
    if(m.type==='flush'){if(loaded&&!locked&&!composing)saveNow();return}
    if(m.type==='activated'){refresh();return}
    if(m.type==='close'){requestClose();return}
    const p=requests.get(m.seq);if(!p)return;
    requests.delete(m.seq);m.error?p.reject(new Error(m.error)):p.resolve(m.result);
  });
  try{
    look();
    ({desktop}=await rpc('ready'));
    notes=await rpc('list');
    loaded=true;
    const pending=read('draft',null);
    const old=notes.find(n=>n.id===pending?.id);
    const last=notes.find(n=>n.id===read('last','')&&!n.trashed);
    if(pending&&(!old||old.trashed||old.body!==pending.body||old.title!==pending.title||old.encoding!==pending.encoding)) {
      const restored=old&&old.version===pending.version&&!old.trashed&&!old.issue&&!old.missing;
      if(restored)Object.assign(old,pending);
      const dest=restored?old:newNote({...pending,id:crypto.randomUUID(),version:'',title:(pending.title||'未命名笔记').slice(0,110)+' · 恢复'});
      openNote(dest,true);changed(); toast('已找回上次未保存的草稿'+(restored?'':'，将单独保存'));
    } else {
      localStorage.removeItem('draft');
      openNote(last||visible()[0]||newNote(),true);
    }
  }catch(ex){warn('启动失败，请重新打开松笺。'+ex.message)}
}
let undoStack=[],redoStack=[],before=null,lastGroup=null;
function snapshot(el) {
  return {field:el.id, title:title.value, body:body.value,start:el.selectionStart,end:el.selectionEnd,top:body.scrollTop};
}
function historyButtons() {
  $('[data-do=undo]').disabled=!undoStack.length||body.readOnly;
  $('[data-do=redo]').disabled=!redoStack.length||body.readOnly;
}
function remember(s,type='') {
  if(!s)return;
  const now=Date.now();
  if(!type||!lastGroup||lastGroup.type!==type||lastGroup.field!==s.field||
     lastGroup.end!==s.start||s.start!==s.end||now-lastGroup.time>850) {
    undoStack.push(s);
    let total=0;
    for(let i=undoStack.length-1;i>=0;i--){
      total+=undoStack[i].body.length;
      if(i!==undoStack.length-1&&(total>12000000 || undoStack.length-i>120)){undoStack.splice(0,i+1);break}
    }
  }
  lastGroup=type?{type,time:now,field:s.field,end:$('#'+s.field).selectionEnd}:null;
  redoStack=[];historyButtons();
}
function historyMove(back) {
  if(body.readOnly)return;
  const next=(back?undoStack:redoStack).pop();if(!next)return;
  const el=$('#'+next.field);
  (back?redoStack:undoStack).push(snapshot(el));
  title.value=next.title; body.value=next.body;
  el.focus();el.setSelectionRange(next.start,next.end);body.scrollTop=next.top;
  lastGroup=null;before=null;historyButtons();changed();
}
for(const field of [body,title]){
  field.addEventListener('compositionstart',()=>{composing=true;before=snapshot(field);clearTimeout(timer)});
  field.addEventListener('compositionend',()=>{
    composing=false;
    if(before&&(before.body!==body.value||before.title!==title.value)){remember(before);changed()}
    else if(dirty){draft();clearTimeout(timer);timer=setTimeout(saveNow,520)}
    before=null;
  });
  field.addEventListener('beforeinput',e=>{
    if(e.inputType==='historyUndo'||e.inputType==='historyRedo'){
      e.preventDefault();historyMove(e.inputType==='historyUndo');return;
    }
    if(!composing)before=snapshot(field);
  });
  field.addEventListener('input',e=>{
    if(!composing){
      if(!before&&current)before={...snapshot(field),body:current.body,title:current.title};
      remember(before,['insertText','deleteContentBackward','deleteContentForward'].includes(e.inputType)?e.inputType:'');
      before=null;
    }
    changed();
  });
}
body.addEventListener('selectionchange',cursor);
function edit(result) {
  if(body.readOnly||!result)return;
  const old=snapshot(body);
  if(old.body===result.text){body.focus();return}
  const left=body.scrollLeft;
  body.value=result.text;
  body.focus();
  body.setSelectionRange(result.start,result.end);
  body.scrollTop=old.top;body.scrollLeft=left;
  remember(old); changed(); cursor();
  reveal(result.end);
}
function transform(action) {
  return TextTools.transform(body.value,body.selectionStart,body.selectionEnd,action);
}
function insert(s) {
  const a=body.selectionStart,b=body.selectionEnd;
  edit({text:body.value.slice(0,a)+s+body.value.slice(b),start:a+s.length,end:a+s.length});
}
function reveal(pos) {
  if(body.scrollHeight<=body.clientHeight&&body.scrollWidth<=body.clientWidth)return;
  const mirror=document.createElement('div'),css=getComputedStyle(body);
  for(const key of ['font','lineHeight','letterSpacing','padding','whiteSpace','overflowWrap','tabSize','wordBreak'])
    mirror.style[key]=css[key];
  Object.assign(mirror.style,{position:'absolute',visibility:'hidden',left:'0',top:'0',width:body.clientWidth+'px'});
  mirror.textContent=body.value.slice(0,pos);
  const pin=document.createElement('span');pin.textContent='\u200b';
  mirror.append(pin);document.body.append(mirror);
  const y=pin.offsetTop,x=pin.offsetLeft;mirror.remove();
  if(y<body.scrollTop||y+parseInt(css.lineHeight)>body.scrollTop+body.clientHeight)
    body.scrollTop=Math.max(0,y-body.clientHeight*.45);
  if(!pref.wrap&&(x<body.scrollLeft||x>body.scrollLeft+body.clientWidth))body.scrollLeft=Math.max(0,x-body.clientWidth*.5);
}
function closeFind(focus=true) {
  $('#findBar').hidden=true;$('#replaceRow').hidden=true;
  hits=[];hit=-1;
  paintHits();
  if(focus&&current)body.focus();
}
const highlightLayer=$('#highlights');
function syncHits() {
  if(highlightLayer.hidden)return;
  highlightLayer.style.width=body.clientWidth+'px';
  highlightLayer.style.height=body.clientHeight+'px';
  highlightLayer.scrollTop=body.scrollTop;
  highlightLayer.scrollLeft=body.scrollLeft;
}
body.addEventListener('scroll',syncHits);
new ResizeObserver(syncHits).observe(body);
function paintHits() {
  const layer=highlightLayer;
  layer.replaceChildren();
  layer.hidden=!hits.length;
  if(!hits.length)return;
  const text=body.value;
  const span=document.createDocumentFragment();
  let pos=0;
  for(let i=Math.max(0,hit-800);i<Math.min(hits.length,hit+801);i++){
    const {start,end}=hits[i];
    const mark=document.createElement('mark');
    mark.textContent=text.slice(start,end);
    mark.className=i===hit?'active':'';
    span.append(text.slice(pos,start),mark);
    pos=end;
  }
  span.append(text.slice(pos)+'\u200b');
  layer.append(span);
  syncHits();
}
function find(mode=false) {
  if(!current)return;
  const selected=body.value.slice(body.selectionStart,body.selectionEnd);
  if(selected&&!selected.includes('\n')&&selected.length<256)$('#query').value=selected;
  $('#findBar').hidden=false;
  $('#replaceRow').hidden=!mode||body.readOnly;
  $('[data-do=replaceMode]').disabled=body.readOnly;
  $('#query').focus();$('#query').select();scan();
}
function selectHit(focus=true) {
  const at=hits[hit];
  paintHits();
  $('#matches').textContent=(at?hit+1:0)+' / '+hits.length;
  for(const action of ['next','prev','replace','replaceAll']) $('[data-do='+action+']').disabled=!hits.length;
  if(!at||!focus)return;
  body.setSelectionRange(at.start,at.end);reveal(at.start);syncHits();
}
function scan(move=true,base=0) {
  hits=TextTools.find(body.value,$('#query').value,sensitive);
  hit=hits.findIndex(item=>item.start>=base);
  if(hit<0&&hits.length)hit=0;
  selectHit(move);
}
$('#query').oninput=()=>scan();
function replace(all) {
  if(!hits.length||body.readOnly)return;
  const q=$('#query').value, s=$('#replacement').value;
  if(all) {
    const result=TextTools.replaceAll(body.value,q,s,sensitive);
    edit({text:result.text,start:0,end:0});
    toast('已替换 '+result.count+' 处，可按 Ctrl+Z 撤销');scan(false);
  } else{
    const pos=hits[hit].start;
    selectHit();insert(s);scan(true,pos+s.length);
  }
  $('#replacement').focus();
}
function closeMenu(){
  if(menu){menu.hidden=true;menu=null}
  $$('[data-menu]').forEach(b=>b.classList.remove('active'));
}
function option(text,fn,checked=false,font='') {
  const b=document.createElement('button');b.textContent=text;
  if(checked)b.className='checked';
  if(font)b.style.fontFamily=font;
  b.onclick=()=>{closeMenu();fn()};
  return b;
}
function setSize(n) {pref.size=Math.max(12,Math.min(n,36));look()}
function showMenu(anchor) {
  const panel=$('#'+anchor.dataset.menu), already=menu===panel;
  closeMenu();if(already)return;
  menu=panel;
  if(menu.id==='fontMenu') menu.replaceChildren(...Object.entries(fonts).map(([name,font])=>option(name,()=>{pref.font=name;look()},name===pref.font,font)));
  if(menu.id==='sizeMenu') menu.replaceChildren(...[12,14,16,18,20,22,24,28,32,36].map(n=>option(n,()=>setSize(n),n===pref.size)));
  if(menu.id==='insertMenu'){
    const d=new Date();
    menu.replaceChildren(...[date(d)+' '+time(d),date(d),time(d),d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())].map(t=>option(t,()=>insert(t))));
  }
  if(menu.id==='statsMenu') {
    const s=TextTools.stats(body.value);
    menu.replaceChildren(...[['字数',s.words],['非空白字符',s.chars],['总字符',Array.from(body.value).length],['行数',s.lines]].map(([key,value])=>{
      const row=document.createElement('div');row.className='row';row.innerHTML=key+'<strong>'+value.toLocaleString()+'</strong>';return row;
    }));
  }
  if(menu.id==='encodingMenu') {
    const h=document.createElement('h3');h.textContent='当前 TXT 和新笔记的编码';
    menu.replaceChildren(h,...Object.entries(encodings).map(([code,name])=>option(name,()=>{
      pref.encoding=code;look();
      if(current.encoding!==code) {
        current.encoding=code;
        if(current.version||dirty){changed();saveNow()}else status();
      }
    },current.encoding===code)));
  }
  anchor.classList.add('active');menu.hidden=false;
  const r=anchor.getBoundingClientRect();
  menu.style.left=Math.max(10,Math.min(innerWidth-menu.offsetWidth-10,r.left))+'px';
  menu.style.top=Math.max(10,r.bottom+menu.offsetHeight+16>innerHeight?r.top-menu.offsetHeight-7:r.bottom+7)+'px';
}
window.addEventListener('resize',closeMenu);
document.addEventListener('pointerdown',e=>{if(!e.target.closest('.menu,[data-menu]'))closeMenu()});
function switchTab(next) {
  if(tab===next&&!sideSearch.value&&current)return;
  exclusive(()=>{
    sideSearch.value='';tab=next;
    const list=visible();
    openNote(list.includes(current)?current:list[0]||(next==='all'?newNote():null));
  });
}
function duplicate() {
  if(!current)return;
  exclusive(async()=>{
    const t=displayName(current);
    const name=Array.from(t).reduce((s,c)=>s.length+c.length<=110?s+c:s,'')+' · 副本';
    const n=newNote({title:name,body:current.body,encoding:current.encoding});
    const saved=await rpc('save',n);
    resetFilter();
    localStorage.removeItem('draft');dirty=false;
    const old=current;
    if(old&&!old.version&&!old.issue)notes=notes.filter(x=>x!==old);
    openNote(saved);afterFocus=body;
    notes=await rpc('list');current=notes.find(n=>n.id===saved.id)||saved;
    drawList();toast('副本已保存到桌面');
  },!error);
}
async function removeNote(permanent=false) {
  if(!current||current.issue||(!!current.trashed)!==permanent)return;
  const n=current;
  if(n.version||dirty){
    const approved=await ask(permanent?'永久删除笔记？':'移到回收站？',
      permanent?'永久删除「'+displayName(n)+'」后，无法再从松笺恢复。':'「'+displayName(n)+'」将从桌面移除。你可以在松笺的回收站里还原它。',
      permanent?'永久删除':'移到回收站',true);
    if(!approved)return;
  }
  return exclusive(async()=>{
    if(n.version){
      const result=await rpc(permanent?'purge':'trash',{id:n.id,version:n.version});
        if(!permanent)Object.assign(n,result);
        else localStorage.removeItem('position.'+n.id);
    }
    if(permanent||!n.version)notes=notes.filter(x=>x!==n);
    openNote(visible()[0]||(tab==='all'?newNote():null));
    toast(permanent?'已永久删除':'已移除笔记');
  });
}
async function action(key) {
  if(key==='ok'||key==='cancel'){dialog.close(key);return}
  if(!loaded||locked||dialog.open)return;
  if(!['rules','wrap','reset'].includes(key))closeMenu();
  switch(key) {
    case 'new':return exclusive(()=>startNote());
    case 'back':return switchTab('all');
    case 'hideSide':pref.collapsed=!pref.collapsed;look();break;
    case 'sort':pref.sort=!pref.sort;drawList();look();break;
    case 'star': {
      if(!current||body.readOnly)return;
      return exclusive(async()=>{
        const starred=!current.starred;
        if(current.version)await rpc('star',{id:current.id,starred});
        current.starred=starred;
        if(tab==='star'&&!starred)openNote(visible()[0]||null);
        else {drawList();status();afterFocus=body}
      });
    }
    case 'trash':return removeNote();
    case 'purge':return removeNote(true);
    case 'restore':return exclusive(async()=>{
      if(!current?.trashed)return;
      const r=await rpc('restore',{id:current.id});
      Object.assign(current,r);resetFilter();openNote(current);afterFocus=body;toast('已还原到桌面');
    });
    case 'recreate':if(current?.missing){dirty=true;revision++;if(await saveNow()){controls();toast('已重新保存到桌面')}}break;
    case 'refresh':return refresh(true);
    case 'copy':return duplicate();
    case 'reload':
      if(await ask('放弃本次修改？','将放弃尚未保存的内容，并重新读取桌面文件。需要保留内容时，请先另存为副本。','放弃修改',true)){
        return exclusive(async()=>{
          const list=await rpc('list');
          localStorage.removeItem('draft');dirty=false;notes=list;resetFilter();
          openNote(notes.find(n=>n.id===current.id&&!n.trashed)||visible()[0]||newNote());
        },false);
      }break;
    case 'retry':case 'save':
      if(!current||body.readOnly)return;
      if(!current.version&&!dirty){dirty=true;revision++}
      if(await saveNow())toast('已保存至桌面 · '+current.fileName);break;
    case 'show':if(await saveNow())await rpc('show',{id:current?.version&&!current.missing?current.id:''});break;
    case 'import':return exclusive(async()=>{
      const n=await rpc('import');
      if(n){startNote(n);changed();if(await saveNow())toast('已导入桌面副本，原文件保留')}
    });
    case 'theme':pref.tone=pref.tone==='dark'?'cream':'dark';look();break;
    case 'rules':case 'wrap':pref[key]=!pref[key];look();break;
    case 'reset':Object.assign(pref,initial);look();break;
    case 'smaller':setSize(pref.size-1);break;
    case 'larger':setSize(pref.size+1);break;
    case 'focus':
      if(!current)return;
      win.classList.toggle('focused');body.focus();break;
    case 'undo':case 'redo':historyMove(key==='undo');break;
    case 'bullet':case 'number':case 'todo':edit(transform(key));break;
    case 'help':return help();
    case 'find':find();break;
    case 'replaceMode':$('#replaceRow').hidden=!$('#replaceRow').hidden;if(!$('#replaceRow').hidden)$('#replacement').focus();break;
    case 'case':sensitive=!sensitive;$('#case').classList.toggle('active',sensitive);scan();break;
    case 'prev':case 'next':
      if(hits.length){hit=(hit+(key==='next'?1:-1)+hits.length)%hits.length;selectHit()}break;
    case 'replace':case 'replaceAll':replace(key==='replaceAll');break;
    case 'closeFind':closeFind();break;
  }
}
function run(key) {action(key).catch(e=>toast(e.message))}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||b.disabled)return;
  const data=b.dataset;
  if(data.do)run(data.do);
  else if(data.menu)showMenu(b);
  else if(data.tab)switchTab(data.tab);
  else if(data.id) {
    const n=notes.find(n=>n.id===data.id);
    if(!n)return;
    if(n===current){body.focus();return}
    exclusive(()=>{openNote(n);afterFocus=body});
  } else if(data.theme){pref.tone=data.theme;look()}
  else if(data.line){pref.spacing=+data.line;look()}
});
sideSearch.oninput=drawList;
document.addEventListener('keydown',e=>{
  if(!loaded||locked||dialog.open||e.isComposing||composing||e.keyCode===229)return;
  const key=e.key.toLowerCase(),ctrl=e.ctrlKey||e.metaKey;
  const field=e.target;
  if(key==='escape'){
    if(menu)closeMenu();
    else if(!$('#findBar').hidden)closeFind();
    else if(field===sideSearch){sideSearch.value='';drawList();body.focus()}
    else if(win.classList.contains('focused'))run('focus');
    return;
  }
  if(key==='f11'||key==='f1'){e.preventDefault();run(key==='f11'?'focus':'help');return}
  if(ctrl&&!e.altKey) {
    if((key==='z'||key==='y')&&[body,title].includes(field)){e.preventDefault();historyMove(key==='z'&&!e.shiftKey);return}
    if(key==='k'){
      e.preventDefault();win.classList.remove('focused');pref.collapsed=false;look();
      if(tab!=='all')exclusive(()=>{resetFilter();openNote(visible()[0]||newNote());afterFocus=sideSearch});
      else{sideSearch.focus();sideSearch.select()}return;
    }
    if(key==='h'){e.preventDefault();find(true);return}
    if(e.code==='Semicolon'){e.preventDefault();const d=new Date();insert(date(d)+' '+time(d));return}
    const command=e.shiftKey?{Digit7:'number',Digit8:'bullet',Digit9:'todo',Equal:'larger'}[e.code]:
      {n:'new',o:'import',f:'find',s:'save',d:'star',b:'hideSide','-':'smaller','=':'larger','+':'larger'}[key];
    if(command){e.preventDefault();run(command);return}
  }
  if(key==='enter'){
    if(field===sideSearch){e.preventDefault();$('#notes .card')?.click();return}
    if(field===title){e.preventDefault();body.focus();return}
    if(field===$('#query')||field===$('#replacement')){e.preventDefault();run(field===$('#replacement')?'replace':e.shiftKey?'prev':'next');return}
    if(field===body&&!e.shiftKey&&!ctrl&&!body.readOnly){
      const r=transform('enter');if(r){e.preventDefault();edit(r)}
    }
  }
  if(key==='tab'&&field===body&&!body.readOnly&&!ctrl){
    e.preventDefault();
    if(e.shiftKey||body.selectionStart!==body.selectionEnd)edit(transform(e.shiftKey?'outdent':'indent'));else insert('  ');
  }
});
load();
