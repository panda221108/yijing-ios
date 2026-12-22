(() => {
'use strict';
if (!Element.prototype.replaceChildren) {
 Element.prototype.replaceChildren=function(...children){this.textContent='';this.append(...children)};
}
const $ = id => document.getElementById(id);
const screen = $('screen'), overlay = $('overlay');
const cats = {top:'上衣', outer:'外套', bottom:'下装', dress:'裙装', bag:'包包', shoes:'鞋履', accessory:'配饰'};
const themes = [
  ['white_diy','原木奶油'],['blush_atelier','玫瑰金'],['cartoon_bear','奶油小熊'],['walnut_vip','深胡桃木']
];
const stickers=[
 ['bear_cute','小熊','初见礼物',()=>true],
 ['cat','黑猫','录入一件衣服',data=>data.items.some(g=>g.created>0)],
 ['ootd','OOTD','保存一套穿搭',data=>data.outfits.some(o=>o.created>0)],
 ['sparkle','星光','累计打卡三天',data=>Object.keys(data.logs).filter(d=>d<=dateKey()).length>=3]
];
function rewards(state=data){
 const known=new Set(state.rewards);
 for (const [key,,,ready] of stickers) if (ready(state)) known.add(key);
 state.rewards=Array.from(known);
}
const art = {
 backup:'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
 closet: 'M5 3h14q1 0 1 1v16H4V4q0-1 1-1ZM12 3v17M9 11v2m6-2v2M6 20v1m12-1v1',
 studio: 'M9 6a3 3 0 1 1 4.5 2.6C12 9.4 12 10 12 11L2.8 17a1.2 1.2 0 0 0 .7 2.2h17a1.2 1.2 0 0 0 .7-2.2L12 11',
 add:'M12 5v14M5 12h14',calendar:'M6 5h12q3 0 3 3v10q0 3-3 3H6q-3 0-3-3V8q0-3 3-3ZM7 3v4m10-4v4M3 10h18M8 14h2m4 0h2m-8 3h2',
 me:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM4 21a8 7 0 0 1 16 0',
 next:'m9 6 6 6-6 6', close:'M6 6l12 12M6 18 18 6', edit:'M15 5l4 4M5 15 17 3q1-1 2 0l2 2q1 1 0 2L9 19l-6 2Z',
 palette:'M21 12c0-5-4-9-9-9a9 9 0 0 0-1 18c2 0 3-1 2-3s0-3 2-3c3 0 6 1 6-3ZM7 11h.5M9 7.5h.5M14 7h.5M17 10h.5',
 sparkle:'M10 3c1 7 2 8 8 9-6 1-7 2-8 9-1-7-2-8-8-9 6-1 7-2 8-9ZM19 2v6m-3-3h6M19 16v5m-2.5-2.5h5',
 heart:'M12 21C10 19 2.5 14 2.5 8.5A5.1 5.1 0 0 1 12 6a5.1 5.1 0 0 1 9.5 2.5C21.5 14 14 19 12 21Z',
 camera:'M3 9q0-2 2-2h2l2-3h6l2 3h2q2 0 2 2v9q0 2-2 2H5q-2 0-2-2ZM16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0Z',
 photo:'M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3ZM3 17l6-6 4 4 3-3 5 5M17 8a1 1 0 1 0-2 0 1 1 0 1 0 2 0Z',
 search:'M17 10A7 7 0 1 1 3 10a7 7 0 1 1 14 0ZM15.5 15.5 21 21',
 check:'m4 12 5 5L20 6',dice:'M6 3h12q3 0 3 3v12q0 3-3 3H6q-3 0-3-3V6q0-3 3-3ZM8 8h.25m7.5 0H16m-4 4h.25M8 16h.25m7.5 0H16',
 info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 8v.1M12 11v5',
 reset:'M3 11a9 9 0 1 1 2 7M3 5v6h6', bag:'M5 8H19l2 13H3ZM9 9V6a3 3 0 0 1 6 0v3',
 door:'M3 21h18M5 21V4h14v17M12 4v17M9 12v1M15 12v1'
};
const icon = (key,size=22,fill=false) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="${fill?'currentColor':'none'}" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${art[key]}"/></svg>`;
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2,8);
const dateKey = (d=new Date()) => [d.getFullYear(),d.getMonth()+1,d.getDate()].map(v=>String(v).padStart(2,'0')).join('-');
const labelDate = () => new Date().toLocaleDateString('zh-CN',{month:'long',day:'numeric'});
let db, data, tab='closet', selected=dateKey(), draft, mode='room', filter='all', keyword='', firstOpen=true;
let editor, toastTimer, activeSheet, saving=false, addDraft, studioDay, editInitial, pendingPrompt;
let order='recent', previousScroll=0;
const nativeAI=typeof window.TryOnNative!=='undefined'&&typeof TryOn.openSettings==='function';
const item=id=>data.items.find(i=>i.id===id);
const photoSource=id=>db.get('source:'+id);
const dateLabel=key=>Number(key.slice(5,7))+'月'+Number(key.slice(8))+'日';
function endEdit(){editor?.dispose();editor=null;editInitial=null}
function hideToast(){
 clearTimeout(toastTimer);
 $('toast').classList.remove('show','with-action');
 $('toast').replaceChildren();
}
function toast(message,action,label='撤销'){
 hideToast();
 const note=$('toast');
 const span=document.createElement('span');
 span.textContent=message+(db?.temporary?' · 仅本次有效':'');
 note.append(span);
 if(action){
   note.classList.add('with-action');
   const b=document.createElement('button');
   b.textContent=label;
   b.onclick=()=>{hideToast();action()};
   note.append(b);
 }
 note.classList.add('show');
 toastTimer=setTimeout(hideToast,action?8500:3100);
}
// Use an in-app prompt so Cancel returns to the same editor, including all
// camera, keyboard and mask state, rather than recreating an empty form.
function ask(title,description,confirmText,cancelText='取消'){
 if(pendingPrompt)return Promise.resolve(false);
 return new Promise(resolve=>{
   const node=document.createElement('div'),previous=document.activeElement;
   node.className='confirm-layer';
   node.innerHTML=`<section role="alertdialog" aria-modal="true" aria-labelledby="promptTitle"><h2 id="promptTitle">${esc(title)}</h2><p>${esc(description)}</p><div class="actions"><button>${esc(cancelText)}</button><button class="wine">${esc(confirmText)}</button></div></section>`;
   const [no,yes]=node.querySelectorAll('button');
   const app=$('app');app.setAttribute('inert','');
   pendingPrompt=ok=>{pendingPrompt=null;node.remove();app.removeAttribute('inert');if(previous?.isConnected)previous.focus({preventScroll:true});resolve(ok)};
   no.onclick=()=>pendingPrompt(false);yes.onclick=()=>pendingPrompt(true);
   node.onclick=e=>{if(e.target===node)pendingPrompt(false)};
   document.body.append(node);no.focus({preventScroll:true});
 });
}
function samples(){
 const items=[
  ['top','重磅连帽卫衣','COS','秋'],['outer','双排扣长风衣','Massimo Dutti','秋'],
  ['bottom','水洗直筒牛仔裤',"Levi's",'四季'],['outer','羊毛针织开衫','UNIQLO','秋'],
  ['shoes','蓝尾德训鞋','Adidas','四季'],['bag','焦糖通勤托特包','Songmont','四季']
 ].map(([category,name,brand,season],i)=>{
   const id=String(i+1), f=`demo_${id}_${category}`;
   return {id,category,name,brand,season,image:`uploads/cutout/${f}.png`,model:`uploads/models/${f}.glb`,favorite:i===1,created:0};
 });
 const p=(id,x,y,scale,rotation)=>({id:String(id),x,y,scale,rotation});
 const outfits=[
  {id:'look1',name:'秋日通勤',placements:[p(3,29,66,1.04,-6),p(1,30,28,.87,-5),p(2,69,34,1,7),p(6,76,59,.8,4),p(5,65,82,.94,-7)],created:0},
  {id:'look2',name:'周末咖啡馆',placements:[p(3,40,63,1.18,5),p(4,65,33,1,-5),p(5,71,81,.98,7),p(6,23,32,.95,-8)],created:0}
 ];
 return {items,outfits,theme:0,decor:true,logs:{}};
}
async function start(){
 try{
   db=await Wardrobe.open();
   data=await db.load(samples);
 }catch(_){
   db=Wardrobe.temporary();
   data=await db.load(samples);
   const warning=document.createElement('div');
   warning.className='session-warning';
   warning.textContent='本地存储暂不可用，当前修改仅本次有效。';
   $('app').prepend(warning);
 }
 await Promise.all(data.items.filter(g=>g.asset).map(async g=>{
   try{g.image=await Model3D.tidy(g.asset)}catch(_){}
 }));
 rewards();restoreDraft();render();
 if(data.items.some(g=>g.missing))toast('有照片未能读取，可在单品编辑里补图');
}
function saveDraft(){
 try{
   const pieces=tab==='studio'?Studio.getPlacements():draft;
   if(pieces!==undefined)sessionStorage.setItem('yijing/studio',JSON.stringify({pieces,day:studioDay}));
 }catch(_){}
}
function restoreDraft(){
 try{
   const saved=JSON.parse(sessionStorage.getItem('yijing/studio'));
   if(Array.isArray(saved?.pieces)){
     draft=saved.pieces.filter(p=>p&&item(p.id));
     if(/^\d{4}-\d{2}-\d{2}$/.test(saved.day))studioDay=saved.day;
   }
 }catch(_){}
}
window.addEventListener('pagehide',saveDraft);
document.addEventListener('visibilitychange',()=>{if(document.hidden)saveDraft()});
async function update(next,writes=[],removed=[]){
 if(saving){toast('正在保存，请稍候');return false}
 saving=true;
 try{
   rewards(next);
   await db.commit(next,writes,removed);
   data=next;
   if($('toast').classList.contains('with-action'))hideToast();
   return true;
 }catch(e){
   if(e.message==='stale')toast('其他页面已更新衣橱，本次未覆盖，请刷新后重试');
   else toast(e.name==='QuotaExceededError'?'空间不足，释放空间后可重试':'保存未完成，请检查本地存储后重试');
   return false;
 }finally{saving=false}
}
function undoable(message,old,files=[],after){
 const saved=data;
 toast(message,async()=>{
   if(saved!==data||saving){toast('衣橱已有新修改，未覆盖');return}
   if(await update(old,files)){
     if(after)after();
     if(tab==='calendar')calendar();
     else if(tab==='closet'||tab==='me')render();
     toast('已撤销');
   }
 });
}
function nav(){
 $('nav').innerHTML=[['closet','衣橱'],['studio','穿搭台'],['add','入库'],['calendar','日历'],['me','我的']].map(([id,name])=>
  `<button data-do="tab" data-id="${id}" class="${tab===id?'current':''} ${id==='add'?'add-nav':''}" aria-label="${name}"><span>${icon(id,id==='add'?26:23)}</span>${name}</button>`).join('');
}
function go(target,initial){
 if($('toast').classList.contains('with-action'))hideToast();
 if(tab==='studio'){draft=Studio.getPlacements();saveDraft();Studio.unmount()}
 if(tab==='add'&&target!=='add'){
   if(editor){
     const saved=editor.snapshot();
     const fields=rawValues();
     addDraft=(saved||fields.name||fields.brand||fields.category!=='top'||fields.season!=='四季')?{saved,fields}:null;
   }
   endEdit();
 }
 const prior=target==='studio'&&initial!==undefined&&initial!==draft?draft:null;
 if(target==='studio'&&initial!==undefined)draft=initial;
 if(target!=='closet')previousScroll=0;
 if(tab==='closet'&&target==='closet'){mode='room';keyword='';filter='all';}
 tab=target;
 closeSheet();
 render(prior);
}
function render(previousLayout){
 nav(); screen.className='page-'+tab; screen.scrollTop=0;
 if(tab==='closet') closet();
 else if(tab==='studio') Studio.mount(screen,{items:data.items.filter(g=>!g.missing),initial:draft,previousLayout,onSave:saveSheet,onTry:tryOut,onAdd:()=>go('add'),toast});
 else if(tab==='calendar') calendar();
 else if(tab==='add') addPage();
 else profile();
}
async function dismiss(){
 if(pendingPrompt||saving||editor?.saving)return;
 if(activeSheet==='edit-item'&&(editor?.modified||JSON.stringify(rawValues())!==editInitial)){
   if(!await ask('放弃这次修改？','照片和单品信息将恢复到上次保存的版本。','放弃修改','继续编辑'))return;
 }
 closeSheet();
}
function closeSheet(){
 if(activeSheet==='edit-item')endEdit();
 Model3D.dispose();activeSheet=null;
 overlay.hidden=true;overlay.innerHTML='';
 screen.removeAttribute('inert');$('nav').removeAttribute('inert');
}
function sheet(title,content,kind=''){
 closeSheet(); activeSheet=kind||'open';
 overlay.innerHTML=`<section class="panel ${kind}" role="dialog" aria-modal="true" aria-label="${esc(title)}"><header class="bar"><h2>${esc(title)}</h2><button class="round" aria-label="关闭" data-do="close">${icon('close')}</button></header>${content}</section>`;
 overlay.hidden=false;screen.setAttribute('inert','');$('nav').setAttribute('inert','');
}
function themeSrc(name,theme=data.theme){return 'assets/closets/'+themes[theme][0]+'_'+name+'.jpg'}
function closet(){
 const grid=mode==='grid';
 screen.innerHTML=`<header class="bar home"><h1>衣境</h1><span class="total">${data.items.length} 件单品</span>
 <div class="modes"><button data-do="room" class="${grid?'':'active'}">衣橱</button><button data-do="grid" class="${grid?'active':''}">全部</button></div>
 <button class="round palette" aria-label="装扮衣橱" data-do="themes">${icon('palette')}</button></header>`;
 if(grid){
  screen.insertAdjacentHTML('beforeend',`<label class="search">${icon('search',19)}<input id="search" type="search" autocomplete="off" placeholder="搜索名称、品牌、季节" value="${esc(keyword)}"></label>
  <div class="pills">${Object.entries({all:'全部',mine:'我录入的',favorite:'收藏',...cats}).map(([k,v])=>`<button data-do="filter" data-id="${k}" class="${k===filter?'on':''}">${v}</button>`).join('')}</div>
  <div class="grid-toolbar"><span id="results" role="status"></span><select aria-label="衣物排序" id="order"><option value="recent">最近入库</option><option value="often">常穿优先</option><option value="seldom">少穿优先</option><option value="name">按名称</option></select></div><div id="grid"></div>`);
  $('order').value=order;
  $('order').onchange=e=>{order=e.target.value;renderGrid()};
  $('search').oninput=e=>{keyword=e.target.value;renderGrid()};
  renderGrid(previousScroll);
  document.querySelector('.pills .on')?.scrollIntoView({block:'nearest',inline:'nearest'});
  return;
 }
 const wood=data.theme===3, pink=data.theme===1;
 const groups=[['bag','accessory'],['outer','top','bottom','dress'],['shoes']];
 const fmt=(v,x,y,w,h)=>`<button class="gar ${v.category}" data-do="item" data-id="${v.id}" style="left:${x}%;top:${y}%;width:${w}%;height:${h}%" aria-label="${esc(v.name)}">`;
 let slots='';
 const row=groups[1], clothing=data.items.filter(i=>row.includes(i.category));
 const hanging=clothing.slice(0,4);
 if(hanging.every(i=>i.created===0))hanging.sort((a,b)=>['2','1','4','3'].indexOf(a.id)-['2','1','4','3'].indexOf(b.id));
 const span=93/Math.max(hanging.length,3);
 const y=wood?29.4:26.4;
 hanging.forEach((g,i)=>{
  const long=g.category==='dress'||g.category==='bottom'||g.category==='outer'&&g.id==='2';
  const w=span*(g.category==='bottom'?1.07:1.24);
  slots+=fmt(g,50+(i-(hanging.length-1)/2)*span-w/2,y,w,(pink||wood?24:30)*(long?1:.72))+
   `<img class="hanger" src="assets/icons/hanger-wood.svg" alt=""><img class="fabric" src="${g.image}" alt="">`+
   `</button>`;
 });
 const bags=data.items.filter(i=>groups[0].includes(i.category)).slice(0,data.decor?2:3);
 bags.forEach((g,i)=>slots+=fmt(g,10+i*27,wood?14:3.2,23,wood?9.3:15.1)+`<img class="shelf-item" src="${g.image}" alt=""></button>`);
 const shoes=data.items.filter(i=>i.category==='shoes').slice(0,data.decor?2:3);
 shoes.forEach((g,i)=>slots+=fmt(g,6+i*28,82,29,wood?9.3:pink?11.2:14.5)+`<img class="shelf-item" src="${g.image}" alt=""></button>`);
 if(data.decor)slots+=`<img class="vase" src="vase.svg" alt=""><img class="boxes" src="boxes.svg" alt="">`;
 if (data.sticker) slots+=`<button class="sticker" data-do="themes" aria-label="更换贴纸"><img src="assets/stickers/${data.sticker}.svg" alt=""></button>`;
 const more=data.items.length-bags.length-hanging.length-shoes.length;
 screen.insertAdjacentHTML('beforeend',`<div class="wardrobe theme${data.theme} ${firstOpen?'opening':''}" id="room">
   <img class="interior" src="${themeSrc('interior')}" alt="">
   ${slots}
   <button class="brass" data-do="grid">${more>0?'另有 '+more+' 件 · 查看全部':'Y I J I N G'}</button>
   ${!hanging.length?' <button data-do="new" class="empty-slot">＋ 挂上第一件衣服</button>':''}
   <img class="door left" src="${themeSrc('door_l')}" alt=""><img class="door right" src="${themeSrc('door_r')}" alt="">
  </div>
  <div class="actions room-actions"><button data-do="doors">${icon('door',19)}<span id="toggleText">关上柜门</span></button>
  <button data-do="lucky" class="wine">${icon('dice',19)}穿搭盲盒</button></div>`);
 firstOpen=false;
}
function renderGrid(top=0){
 const counts=Wardrobe.wearCounts(data,dateKey());
 const terms=keyword.normalize('NFKC').toLowerCase().trim().split(/\s+/);
 const list=data.items.filter(i=>{
   if(!(filter==='all'||i.category===filter||filter==='favorite'&&i.favorite||filter==='mine'&&i.created>0))return false;
   const values=[i.name,i.brand,i.season,cats[i.category]].join(' ').normalize('NFKC').toLowerCase();
   return terms.every(t=>values.includes(t));
 });
 const wear=g=>counts.get(g.id)||0;
 if(order==='name')list.sort((a,b)=>a.name.localeCompare(b.name,'zh'));
 if(order==='often'||order==='seldom')list.sort((a,b)=>(wear(a)-wear(b))*(order==='often'?-1:1));
 $('results').textContent='共 '+list.length+' 件';
 $('grid').innerHTML=list.map(i=>`<div class="piece">
 <button data-do="item" data-id="${i.id}" class="card"><span><img loading="lazy" decoding="async" alt="" src="${i.image}">${i.model?'<em>示例</em>':''}</span><strong>${esc(i.name)}</strong><small>${esc(i.brand||cats[i.category])} · ${esc(i.season)} · ${wear(i)?'穿过 '+wear(i)+' 次':'未打卡'}</small></button>
 <button class="fav ${i.favorite?'liked':''}" data-id="${i.id}" data-do="fav" aria-pressed="${!!i.favorite}" aria-label="收藏${esc(i.name)}">${icon('heart',18,i.favorite)}</button></div>`).join('')||
 `<div class="void">${icon('studio',35)}<p>${!data.items.length?'衣橱还是空的':filter==='favorite'&&!keyword?'暂时没有收藏，轻点爱心即可加入':filter==='mine'&&!keyword?'你还没有录入自己的衣物':'没有符合条件的单品'}</p>${data.items.length?'<button class="small-action" data-do="grid">清除筛选</button> ':''}<button class="small-action wine" data-do="new">录入新衣</button></div>`;
 $('grid').scrollTop=top;
 previousScroll=$('grid').scrollTop;
}
function themesSheet(){
 rewards();
 sheet('装扮衣橱',`<div class="themes">${themes.map((t,i)=>`<button data-do="theme" data-id="${i}" class="${data.theme===i?'chosen':''}"><img src="${themeSrc('interior',i)}" alt=""><span>${t[1]}</span></button>`).join('')}</div><label class="line">摆放花瓶、书和收纳盒<input type="checkbox" id="decor" ${data.decor?'checked':''}></label>
 <button data-do="close" class="wide wine">完成</button>`);
 $('decor').onchange=async e=>{
   const el=e.target;
   if(!await update({...data,decor:el.checked})){el.checked=data.decor;return}
   if(tab==='closet')closet();
 };
 $('decor').parentNode.insertAdjacentHTML('afterend',`<div class="sticker-title"><b>衣橱贴纸</b><small>已收集 ${data.rewards.length} / 4 · 再点一次取下</small></div>
 <div class="sticker-list">${stickers.map(([key,label,task])=>`<button class="${data.sticker===key?'wearing':''} ${data.rewards.includes(key)?'':'locked'}" data-do="sticker" data-id="${key}" aria-label="${label}"><img src="assets/stickers/${key}.svg" alt=""><small>${data.rewards.includes(key)?label:task}</small></button>`).join('')}</div>`);
}
async function detail(id){
 const g=item(id); if(!g)return;
 const wears=Wardrobe.wearCounts(data,dateKey()).get(id)||0;
 if($('grid'))previousScroll=$('grid').scrollTop;
 sheet(g.name,`<div class="viewer"><canvas id="viewer"></canvas><span class="badge" id="dimension">加载中</span><button class="fav ${g.favorite?'liked':''}" data-do="fav" data-id="${id}" aria-label="收藏">${icon('heart',21,g.favorite)}</button></div>
 <p class="hint" id="gesture">左右拖动旋转 · 双指缩放 · 双击复位</p>
 <div class="line"><div><b>${esc(g.brand||cats[g.category])}</b><small>${cats[g.category]} · ${esc(g.season)} · 已穿 ${wears} 次</small></div><button class="edit" data-do="edit" data-id="${id}">${icon('edit',16)}${g.model?'编辑':'编辑 / 抠图'}</button></div>
 <div class="actions"><button data-do="try-item" data-id="${id}">${icon('sparkle',18)}试穿</button><button data-do="use" data-id="${id}" class="wine">${icon('studio',19)}加入穿搭台</button></div>`,'detail');
 const canvas=$('viewer'), badge=$('dimension');
 if(g.missing){
   badge.textContent='缺少照片';$('gesture').textContent='点「编辑 / 抠图」可重选原图，保留已有搭配和打卡';
   canvas.replaceWith(Object.assign(new Image(),{src:g.image,className:'missing-photo',alt:'待补照片'}));
   overlay.querySelectorAll('[data-do="try-item"],[data-do="use"]').forEach(b=>b.disabled=true);
   return;
 }
 async function showModel(useGlb){
   badge.textContent='加载中';
   let source=g;
   if(!useGlb && g.model){
     try {source={...g,model:null,image:await Model3D.prepare(g.image,false)};}catch(_){}
   }
   if(canvas!==$('viewer'))return;
   let kind;
   try{kind=await Model3D.mount(canvas,source)}
   catch(_){
     if(canvas!==$('viewer'))return;
     badge.textContent='照片暂不可用';$('gesture').textContent='可从编辑页面重选照片';
     return;
   }
   if(canvas!==$('viewer')||kind==='disposed')return;
   badge.textContent=kind==='glb'?'示例模型':kind==='mesh'?'照片塑形':'照片';
   if(kind==='photo')$('gesture').textContent='当前设备仅显示图片，可双指缩放';
   else if(g.model){
      badge.innerHTML+=' ⇄';
      badge.setAttribute('role','button');
      badge.setAttribute('aria-label','切换立体模型');
      badge.tabIndex=0;
      badge.onclick=()=>showModel(!useGlb);
      badge.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();badge.click()}};
   }
 }
 await showModel(false);
}
function fields(g={}){
 return `<label class="field">单品名称<input id="itemName" maxlength="32" placeholder="例如 米色亚麻衬衫" value="${esc(g.name||'')}"></label>
 <div class="cols"><label class="field">分类<select id="category">${Object.entries(cats).map(([k,v])=>`<option value="${k}" ${g.category===k?'selected':''}>${v}</option>`).join('')}</select></label>
 <label class="field">季节<select id="season">${['四季','春','夏','秋','冬'].map(s=>`<option ${g.season===s?'selected':''}>${s}</option>`).join('')}</select></label></div>
 <label class="field">品牌<input id="brand" maxlength="26" placeholder="选填" value="${esc(g.brand||'')}"></label>`;
}
function rawValues(){
 return {category:$('category').value,name:$('itemName').value,season:$('season').value,brand:$('brand').value};
}
function values(){
 const g=rawValues();
 return {...g,name:g.name.trim()||'我的'+cats[g.category],brand:g.brand.trim()};
}
function addPage(){
 endEdit();
 screen.innerHTML=`<div class="scroll"><div class="entry-heading"><h1>单品入库</h1><button data-do="reset-add" class="edit">清空重填</button></div>
 ${PhotoEditor.markup(icon)}
 ${fields(addDraft?.fields)}<button data-do="create" class="wide wine" id="create" disabled>存入衣橱</button></div>`;
 editor=PhotoEditor.mount($('create'),null,null,addDraft?.saved);
 if(addDraft)toast('已恢复刚才的入库草稿');
 addDraft=null;
}
function saveSheet(placements){
 if(!placements.length){toast('先选一件衣服吧');return}
 const day=studioDay||dateKey(),today=dateKey(),when=day===today?'今天':day.replaceAll('-','.');
 const before=data.outfits.find(o=>o.id===data.logs[day]);
 sheet('保存穿搭',`<div class="save-preview">${placements.map(p=>`<img src="${item(p.id).image}" alt="">`).join('')}</div>
 <label class="field">穿搭名称<input id="lookName" maxlength="30" placeholder="${dateLabel(day)}穿搭"></label>
 <label class="line">同时${day>today?'计划在':'记录到'}${when}<input type="checkbox" id="wear" ${before?'':'checked'}></label>
 ${before?`<p class="note">${when}已有「${esc(before.name)}」，勾选后将替换当天记录。原搭配仍保留在日历中。</p>`:''}
 <button class="wide wine" id="saveLook">确认保存</button>`);
 $('saveLook').onclick=async e=>{
  const b=e.currentTarget;b.disabled=true;
  const outfit={id:uid(),name:$('lookName').value.trim()||dateLabel(day)+'穿搭',placements,created:Date.now()};
  const next=Wardrobe.copy(data),wear=$('wear').checked;
  next.outfits.unshift(outfit);
  if(wear)next.logs[day]=outfit.id;
  if(!await update(next)){b.disabled=false;return}
  closeSheet();selected=day;studioDay=null;saveDraft();
  toast(wear?(day>today?'已计划在':'已记录到')+when:'已存入日历的搭配库');
 };
}
function tryOut(placements){
 const chosen=placements.map(p=>item(p.id)).filter(i=>i&&!i.missing);
 if(!chosen.length){toast('请先补全单品照片');return}
 TryOn.open(chosen,{toast,onResult:async (photo,visibleIds)=>{
  const kept=placements.filter(p=>item(p.id)&&(!visibleIds||visibleIds.includes(p.id)));
  const outfit={id:uid(),name:labelDate()+'试穿',placements:kept,photo:true,created:Date.now()};
  const next=Wardrobe.copy(data);next.outfits.unshift(outfit);
  if(!await update(next,[[outfit.id,photo]]))return false;
  selected=dateKey();toast('试穿图已存入日历的搭配库');return true;
 }});
}
function calendar(){
 ClosetCalendar.mount(screen,{...data,selected,toast,loadPhoto:id=>db.get(id),
   onDay:day=>{selected=day},
   onStudio:(initial,day)=>{studioDay=day||selected;go('studio',initial)},
   onLog:async(day,id)=>{
     const old=data,next=Wardrobe.copy(data);
     if(id)next.logs[day]=id;else delete next.logs[day];
     if(!await update(next))return false;
     selected=day;if(tab==='calendar')calendar();
     undoable(dateLabel(day)+(id?(day>dateKey()?' 已计划':' 已打卡'):' 已清除记录'),old);
     return true;
   },
   onDelete:async id=>{
     const old=data,next=Wardrobe.copy(data);
     const removed=next.outfits.find(o=>o.id===id);
     if(!removed)return false;
     const files=[];
     if(removed.photo){
       try{const photo=await db.get(id);if(photo)files.push([id,photo])}
       catch(_){toast('读取试穿图失败，未删除');return false}
     }
     next.outfits=next.outfits.filter(o=>o.id!==id);
     Object.keys(next.logs).forEach(d=>{if(next.logs[d]===id)delete next.logs[d]});
     if(data!==old||!await update(next,[],[id]))return false;
     if(tab==='calendar')calendar();
     undoable('已删除搭配',old,files);return true;
   }
 });
}
function profile(){
 const past=Object.entries(data.logs).filter(([d])=>d<=dateKey());
 const stats=Wardrobe.wearCounts(data,dateKey());
 const counts=data.items.map(i=>({i,n:stats.get(i.id)||0})).sort((a,b)=>b.n-a.n);
 const own=data.items.filter(i=>i.created>0).length;
 const row=(action,i,text,right='')=>`<button class="line" data-do="${action}">${icon(i,20)}<b>${text}</b><span>${right}</span>${icon('next',16)}</button>`;
 screen.innerHTML=`<div class="scroll"><h1>我的</h1>
 <div class="passport"><div class="stamp">${icon('studio',34)}</div><div><strong>我的衣帽间</strong><small>${themes[data.theme][1]} · 本地衣橱</small></div>
 <div class="numbers">${[[data.items.length,'件单品','grid'],[data.outfits.length,'套穿搭','history'],[past.length,'天打卡','history']].map(([num,label,id])=>`<button data-do="${id}"><b>${num}</b>${label}</button>`).join('')}</div></div>
 <div class="menu">${row('themes','palette','装扮衣橱',themes[data.theme][1])}${row('mine','camera','我录入的',own+' 件')}${row('favorites','heart','我的收藏',data.items.filter(i=>i.favorite).length+' 件')}${nativeAI?row('settings','sparkle','AI 试穿设置','可选'):''}</div>
 ${counts[0] && counts[0].n?`<h3>常穿单品</h3><div class="menu">${counts.filter(t=>t.n).slice(0,3).map(({i,n})=>`<button class="line" data-do="item" data-id="${i.id}"><img src="${i.image}" alt=""><b>${esc(i.name)}</b><span>${n} 天</span>${icon('next',16)}</button>`).join('')}</div>`:''}
 <div class="menu">${Backup.supported?row('backup','backup','衣橱备份与恢复','本地文件'):''}${row('about','info','使用说明与开源许可','v0.2.0')}</div>
 <p class="notice">${db.temporary?'临时试玩中，关闭页面后不会保留本次修改。':'照片和穿搭保存在当前设备，不会自动同步。清除应用或网站数据会移除记录。'}</p></div>`;
}
async function about(){
 sheet('关于衣境',`<div class="about"><h3>衣橱和穿搭</h3><p>点击单品可旋转查看。衣橱优先陈列新加入的衣物，点击“全部”浏览完整衣物库。试试穿搭盲盒，再锁定喜欢的一件换搭配。</p>
 <h3>拍摄建议</h3><p>先选分类，再拍下完整的单件衣物。自动抠图在本机完成，透明图会保留原轮廓。多件混在一起时可用精修里的点选和加选。穿在人身上的衣物、半透明材质或同色背景可能需要手动擦除或恢复。新录入的单品会在本机保留缩小的原图，供日后修边。单张照片会模拟立体厚度，背面由正面推测。</p>
 <h3>照片与试穿</h3><p>${nativeAI?'日常操作和拼贴在本机完成。AI 试穿须自行配置支持多图编辑的接口，确认后会把模特和选中的衣物发送给服务商，可能产生费用。密钥仅在当前会话中保留。':'试衣间提供手动拼贴。拍照或选图后，照片仅在本机处理。'}衣橱与其他设备独立，清除数据会移除记录。</p>
 <h3>开源许可</h3><p>基于 yhyh0000/ai-wardrobe-3d 制作。</p><pre id="license"></pre></div>`);
 const license=(await Promise.all(['LICENSE.txt','seg/NOTICE.txt'].map(async file=>{try{return await (await fetch(file)).text()}catch(_){return '暂时无法加载许可文件，请稍后重试'}}))).join('\n\n');
 if($('license'))$('license').textContent=license;
}
function toggleDoor(){
 const room=$('room');
 room.classList.remove('opening');
 const closed=room.classList.toggle('closed');
 $('toggleText').textContent=closed?'打开柜门':'关上柜门';
}
function edit(id){
 const g=item(id);
 sheet('编辑单品',`${g.model?'':PhotoEditor.markup(icon,true)}${fields(g)}<button class="wide wine" id="update" data-do="update" data-id="${id}">保存修改</button>
 <button class="delete" data-do="delete" data-id="${id}">删除这件单品</button>`,'edit-item');
 editInitial=JSON.stringify(rawValues());
 if(!g.model)editor=PhotoEditor.mount($('update'),g,()=>photoSource(g.id));
}
async function confirmDelete(id){
 const old=data,g=item(id),previousDraft=draft;
 const next=Wardrobe.copy(data);
 const related=data.outfits.filter(o=>o.placements.some(p=>p.id===id));
 const removed=Wardrobe.removeItem(next,id);
 const days=Object.keys(data.logs).length-Object.keys(next.logs).length;
 const desc=related.length?
  `将从 ${related.length} 套搭配中移除此单品。${removed.length?'其中 '+removed.length+' 套空搭配将一并删除。':''}${days?days+' 天的打卡或计划将清除。':''}${related.some(o=>o.photo)?'已保存的试穿照片会保留。':''}`:
  '移除后可在底部提示中撤销。';
 if(!await ask('删除「'+g.name+'」？',desc,'确认删除'))return;
 const keys=[id,'source:'+id,...removed],files=[];
 try{
   if(!g.model){
     const source=await photoSource(id);
     if(source)files.push(['source:'+id,source]);
     if(!g.missing)files.push([id,g.image]);
   }
 }catch(_){toast('读取照片失败，未删除');return}
 if(data!==old||!await update(next,[],keys))return;
 if(draft)draft=draft.filter(p=>p.id!==id);
 saveDraft();closeSheet();render();
 undoable('单品已移除',old,files,()=>{
   if(tab!=='studio'&&previousDraft?.some(p=>p.id===id)&&!draft?.some(p=>p.id===id)){
     draft=[...(draft||[]),previousDraft.find(p=>p.id===id)];saveDraft();
   }
 });
}
document.addEventListener('click',async e=>{
 if(e.target.closest('#room.closed')){toggleDoor();return;}
 if(e.target===overlay){dismiss();return}
 const button=e.target.closest('[data-do]');if(!button||!data||pendingPrompt||saving||editor?.saving)return;
 const {do:action,id}=button.dataset;
 switch(action){
  case 'tab': if(id!==tab||id==='closet')go(id);break;
  case 'room':mode='room';closet();break;
  case 'grid':case 'favorites':case 'mine':
   filter=action==='favorites'?'favorite':action==='mine'?'mine':'all';keyword='';mode='grid';previousScroll=0;
   if(tab==='closet')closet();else go('closet');break;
  case 'filter':
   filter=id;document.querySelectorAll('.pills button').forEach(b=>b.classList.toggle('on',b===button));
   button.scrollIntoView({block:'nearest',inline:'nearest'});renderGrid();break;
  case 'fav':{
   const g=item(id),favorite=!g.favorite;
   const next={...data,items:data.items.map(i=>i.id===id?{...i,favorite}:i)};
   if(!await update(next))break;
   button.classList.toggle('liked',favorite);button.setAttribute('aria-pressed',String(favorite));
   button.innerHTML=icon('heart',activeSheet?21:18,favorite);
   if(tab==='closet'&&mode==='grid')renderGrid($('grid').scrollTop);
   if(tab==='me')profile();
   break;
  }
  case 'doors':toggleDoor();break;
  case 'themes':themesSheet();break;
  case 'sticker':
   if(!data.rewards.includes(id)){toast(stickers.find(([k])=>k===id)[2]+'即可解锁');break;}
   if(!await update({...data,sticker:data.sticker===id?null:id}))break;
   closeSheet();mode='room';
   if(tab==='closet')closet();else go('closet');
   toast(data.sticker?'已贴到衣橱上':'贴纸已取下');break;
  case 'theme':
   if(!await update({...data,theme:Number(id)}))break;
   firstOpen=true;mode='room';
   if(tab!=='closet')go('closet');else{closeSheet();closet();}
   toast('已换上'+themes[id][1]+'衣橱');break;
  case 'item':detail(id);break;
  case 'close':dismiss();break;
  case 'lucky':
   if(!data.items.length){go('add');return;}
   studioDay=null;go('studio',draft||[]);Studio.shuffle();break;
  case 'new':go('add');break;
  case 'use':
   go('studio',(draft||[]).some(p=>p.id===id)?draft:[...(draft||[]),{id}]);break;
  case 'try-item':closeSheet();tryOut([{id}]);break;
  case 'edit':edit(id);break;
  case 'update':
  case 'create':{
    if(action==='create'&&!editor)break;
    button.disabled=true;
    const patch=values();
    const result=editor?await editor.save():{};
    if(!result||!button.isConnected)break;
    const create=action==='create';
    if(create&&!result.image){button.disabled=false;break}
    const g=create?{id:uid(),favorite:false,created:Date.now(),...patch}:{...item(id),...patch};
    if(result.image){g.image=result.image;delete g.missing}
    const next=Wardrobe.copy(data);
    if(create)next.items.unshift(g);
    else next.items=next.items.map(i=>i.id===id?g:i);
    const files=result.image?[[g.id,result.image],['source:'+g.id,result.record]]:[];
    if(!await update(next,files)){
      button.disabled=false;editor?.retry();break;
    }
    if(create){
      endEdit();addDraft=null;mode='room';go('closet');toast('已放入衣橱');detail(g.id);
    }else{
      closeSheet();render();toast('已更新');if(result.image)detail(id);
    }
    break;
  }
  case 'reset-add':
   if(await ask('清空入库草稿？','当前照片、抠图和填写的信息会被清除。','清空','继续填写')){addDraft=null;addPage()}
   break;
  case 'delete':confirmDelete(id);break;
  case 'camera':case 'album':$(action).click();break;
  case 'settings':if(nativeAI)TryOn.openSettings();break;
  case 'backup':Backup.open({data,db,samples,sheet,closeSheet,update,render,toast});break;
  case 'history':selected=dateKey();go('calendar');break;
  case 'about':about();break;
 }
});
window.handleBack=()=>{
 if(pendingPrompt){pendingPrompt(false);return true}
 if(saving||editor?.saving)return true;
 if(Retouch.close())return true;
 if(TryOn.close())return true;
 if(activeSheet){dismiss();return true;}
 if(tab==='calendar'&&ClosetCalendar.close())return true;
 if(tab!=='closet'||mode==='grid'){mode='room';go('closet');return true;}
 if($('room')&&$('room').classList.contains('closed')){toggleDoor();return true;}
 return false;
};
document.addEventListener('keydown',e=>{if(e.key==='Escape')window.handleBack()});
start().catch(()=>{
 screen.innerHTML='<div class="void">无法打开衣橱，请重新载入页面。</div>';
});
})();
