/* Local photo collage. All image processing runs on this device. */
(() => {
  'use strict';
  const art = {
    back: 'M15 5 8 12l7 7',
    photo: 'M4 5h11m4 5v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1m-1 12 5-5 4 4 3-3 4 4M19 2v6m-3-3h6',
    reset: 'M4 11a8 8 0 1 1 1 5M4 5v6h6',
  };
  const icon = key => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + art[key] + '"/></svg>';
  const clamp = (x,a,b) => Math.max(a, Math.min(b,x));
  const person = kind => 'assets/models/faceless_' + kind + '.jpg';
  // x, y, width, height as fractions of a 3:4 photo. Layer order follows this list.
  const fit = {
    shoes:[.5,.903,.25,.115], bottom:[.5,.67,.276,.435], top:[.5,.352,.366,.309],
    dress:[.5,.502,.401,.608], outer:[.5,.395,.417,.402], bag:[.683,.575,.211,.188],
    accessory:[.5,.116,.235,.128],
  };
  let state;
  const $ = id => document.getElementById('ty-' + id);
  const inform = msg => {
    if (!$('msg')) return;
    $('msg').textContent = msg;
    $('msg').hidden = !msg;
  };
  const image = src => new Promise((resolve,reject) => {
    const im = new Image();
    const fail = () => reject(new Error('图片无法读取'));
    im.onload = () => im.naturalWidth && im.naturalHeight ? resolve(im) : fail();
    im.onerror = fail;
    if (src) im.src = src;
    else fail();
  });
  function encode(c, type, quality) {
    const data = c.toDataURL(type, quality);
    if (!data.startsWith('data:' + type + ';base64,') || data.endsWith(',')) throw Error('图片编码失败');
    return data;
  }
  function resized(img, max, opaque) {
    const c = document.createElement('canvas');
    const ratio = Math.min(1,max / Math.max(img.naturalWidth,img.naturalHeight));
    c.width = Math.max(1,Math.round(img.naturalWidth * ratio));
    c.height = Math.max(1,Math.round(img.naturalHeight * ratio));
    const ctx = c.getContext('2d', {willReadFrequently: !opaque});
    ctx.imageSmoothingQuality = 'high';
    if (opaque) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0,0,c.width,c.height);
    }
    ctx.drawImage(img,0,0,c.width,c.height);
    return c;
  }
  // Keep transparency for hit testing. Trim the display rectangle, not the saved cutout.
  async function layer(item) {
    const c = resized(await image(item.image), 512, false);
    const w=c.width, h=c.height, rgba=c.getContext('2d').getImageData(0,0,w,h).data;
    let x0=w,y0=h,x1=-1,y1=-1;
    const alpha = new Uint8Array(w*h);
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
      const i=y*w+x;
      alpha[i]=rgba[i*4+3];
      if (alpha[i]<12) continue;
      x0=Math.min(x,x0); x1=Math.max(x,x1);
      y0=Math.min(y,y0); y1=Math.max(y,y1);
    }
    if (x1 < 0) throw Error('单品图片是空的');
    const rect=[x0,y0,x1-x0+1,y1-y0+1];
    const [x,y,width,height]=fit[item.category] || fit.accessory;
    const factor=Math.min(768*width/rect[2],1024*height/rect[3]);
    return { item, img:c, rect, alpha, visible:true, x0:x, y0:y, w:rect[2]*factor, h:rect[3]*factor };
  }
  function reset(a) {
    // A landscape portrait fills only part of the stage height.
    const p=state.photo, height=Math.min(1, .75*p.height/p.width);
    Object.assign(a,{x:a.x0, y:.5+(a.y0-.5)*height, scale:1, rotation:0, height});
  }
  function dress(kind, photo, fresh=false) {
    const s=state;
    if (s.photo) {
      s.poses[s.kind] = s.layers.map(({x,y,scale,rotation,height}) =>
        ({x,y,scale,rotation,height}));
    }
    s.photo=photo;
    s.kind=kind;
    if (kind==='self') s.personal=photo;
    const pose=!fresh && s.poses[kind];
    s.layers.forEach((a,i) => pose ? Object.assign(a,pose[i]) : reset(a));
  }
  function dismiss() {
    $('root').remove();
    state=null;
  }
  function close() {
    if (!state) return false;
    if (state.saving) return true;
    dismiss();
    return true;
  }
  function frame(mode,title) {
    state.serial++;
    state.mode=mode;
    $('root').innerHTML='<div class="ty-bar"><button id="ty-back" aria-label="返回">' + icon('back')
       + '</button><strong>'+title+'</strong><span></span></div><div id="ty-main"></div>'
       + '<div role="status" id="ty-msg" hidden></div><div class="ty-foot" id="ty-foot"></div>';
    $('back').onclick=close;
  }
  function draw() {
    const c=$('canvas');
    if (!c || !state.photo) return;
    const ctx=c.getContext('2d'), w=c.width, h=c.height;
    const p=state.photo, scale=Math.min(w/p.width,h/p.height);
    ctx.fillStyle='#e7e2dd'; ctx.fillRect(0,0,w,h);
    ctx.drawImage(p,(w-p.width*scale)/2,(h-p.height*scale)/2,p.width*scale,p.height*scale);
    for (const a of state.layers) {
      if (!a.visible) continue;
      const zoom=a.scale*a.height, aw=a.w*zoom, ah=a.h*zoom;
      ctx.save();
      ctx.translate(a.x*w,a.y*h);
      ctx.rotate(a.rotation);
      ctx.drawImage(a.img,...a.rect,-aw/2,-ah/2,aw,ah);
      ctx.restore();
    }
  }
  function markPhoto() {
    for (const btn of $('types').querySelectorAll('[data-kind]')) {
      const active=btn.dataset.kind===state.kind;
      btn.classList.toggle('ty-active',active);
      btn.setAttribute('aria-pressed',String(active));
    }
    $('replace').hidden=state.kind!=='self';
  }
  function actions() {
    const busy=state.pending || state.saving;
    $('save').disabled=busy;
    $('root').setAttribute('aria-busy',String(!!busy));
    $('main').inert=!!state.saving;
  }
  function updateSize(a) {
    const value=Math.round(a.scale*100);
    $('size').value=value;
    $('size').setAttribute('aria-valuetext',value+'%');
    $('percent').textContent=value+'%';
  }
  function select(i) {
    const a=state.layers[i];
    if (!a) return;
    state.index=i;
    [...$('pieces').children].forEach((el,j) => {
      el.classList.toggle('ty-active',i===j);
      el.classList.toggle('ty-off',!state.layers[j].visible);
      el.setAttribute('aria-pressed',String(i===j));
    });
    const list=$('pieces'), active=list.children[i];
    const left=active.offsetLeft-list.scrollLeft;
    if (left<0 || left+active.offsetWidth>list.clientWidth) {
      list.scrollLeft=active.offsetLeft-(list.clientWidth-active.offsetWidth)/2;
    }
    $('piece').textContent=a.item.name;
    $('toggle').textContent=a.visible ? '隐藏' : '显示';
    $('size').disabled=$('rotate').disabled=!a.visible;
    updateSize(a);
    actions();
    draw();
  }
  function hit(a,x,y) {
    if (!a.visible) return false;
    const c=Math.cos(a.rotation), s=Math.sin(a.rotation);
    const dx=(x-a.x)*768, dy=(y-a.y)*1024, zoom=a.scale*a.height;
    const u=(dx*c+dy*s)/(a.w*zoom)+.5, v=(dy*c-dx*s)/(a.h*zoom)+.5;
    if (u<0 || u>=1 || v<0 || v>=1) return false;
    const [left,top,w,h]=a.rect;
    return a.alpha[(top+Math.floor(v*h))*a.img.width+left+Math.floor(u*w)]>=12;
  }
  function moveClothes() {
    const canvas=$('canvas'), fingers=new Map(), s=state;
    let a, start;
    const gesture=()=>{
      const [p,q=p]=fingers.values();
      return {x:(p.x+q.x)/2,y:(p.y+q.y)/2,dist:Math.hypot(q.x-p.x,q.y-p.y),angle:Math.atan2(q.y-p.y,q.x-p.x)};
    };
    const baseline=()=>{
      start={...gesture(),cx:a.x,cy:a.y,scale:a.scale,rotation:a.rotation};
    };
    canvas.onpointerdown=e=>{
      if (s.pending || s.saving || e.button!==0 || fingers.size>=2) return;
      const box=canvas.getBoundingClientRect();
      if (!fingers.size) {
        const x=(e.clientX-box.left)/box.width,y=(e.clientY-box.top)/box.height;
        let i=s.layers.length-1;
        while (i>=0 && !hit(s.layers[i],x,y)) i--;
        if (i<0) return;
        a=s.layers[i];
        select(i);
      }
      canvas.setPointerCapture(e.pointerId);
      fingers.set(e.pointerId,{x:e.clientX,y:e.clientY});
      baseline();
    };
    canvas.onpointermove=e=>{
      if (!fingers.has(e.pointerId) || s!==state || s.saving || s.pending || !a.visible) return;
      fingers.set(e.pointerId,{x:e.clientX,y:e.clientY});
      const g=gesture(), box=canvas.getBoundingClientRect();
      if (start.dist>3) {
        a.scale=clamp(start.scale*g.dist/start.dist,.25,3);
        a.rotation=start.rotation+g.angle-start.angle;
        if (a===s.layers[s.index]) updateSize(a);
      }
      a.x=clamp(start.cx+(g.x-start.x)/box.width,.03,.97);
      a.y=clamp(start.cy+(g.y-start.y)/box.height,.03,.97);
      draw();
    };
    canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=e=>{
      if (fingers.delete(e.pointerId) && fingers.size) baseline();
    };
  }
  async function changePhoto(kind,file) {
    const s=state;
    if (!s || s.saving || s.mode!=='preview') return;
    const token=++s.serial;
    const current=()=>state===s && token===s.serial && s.mode==='preview';
    let local;
    s.pending=true;
    actions();
    inform('正在读取照片…');
    try {
      let photo=s.personal;
      if (file || kind!=='self') {
        if (file) local=URL.createObjectURL(file);
        const img=await image(local || person(kind));
        if (!current()) return;
        photo=resized(img,1440,true);
      }
      dress(kind,photo,!!file);
      markPhoto();
      select(s.index);
      inform('');
    } catch (_) {
      if (current()) inform(file ? '无法读取照片，已保留上张图片。请换用 JPG、PNG 或 WebP' : '模特加载失败，请重新选择');
    } finally {
      if (local) URL.revokeObjectURL(local);
      if (current()) { s.pending=false; actions(); }
    }
  }
  function preview() {
    const s=state;
    frame('preview','试衣间');
    $('main').innerHTML = '<div class="ty-preview"><div id="ty-types">'
      + '<button data-kind="female">女模特</button><button data-kind="male">男模特</button>'
      + '<button data-kind="self">' + icon('photo') + '我的照片</button>'
      + '<button id="ty-replace" hidden>更换</button>'
      + '</div><input type="file" accept="image/*" id="ty-file" hidden>'
      + '<div class="ty-art"><canvas id="ty-canvas" width="768" height="1024" aria-label="试穿拼贴"></canvas>'
      + '<span>离线拼贴</span><button aria-label="重置位置和大小" id="ty-reset">' + icon('reset') + '</button></div>'
      + '<p class="ty-caption">拖动衣物，双指缩放或旋转</p>'
      + '<div id="ty-pieces"></div><div class="ty-adjust"><strong id="ty-piece"></strong>'
      + '<input type="range" aria-label="缩放单品" id="ty-size" min="25" max="300" step="1">'
      + '<span id="ty-percent"></span><button id="ty-rotate" aria-label="顺时针旋转 15 度">旋转</button>'
      + '<button id="ty-toggle">隐藏</button></div></div>';
    $('foot').innerHTML='<button class="ty-primary" id="ty-save">保存拼贴</button>';
    markPhoto();
    for (const b of $('types').querySelectorAll('[data-kind]')) {
      b.onclick=()=>{
        if (s.saving) return;
        if (b.dataset.kind==='self' && !s.personal) $('file').click();
        else changePhoto(b.dataset.kind);
      };
    }
    $('replace').onclick=()=>$('file').click();
    $('file').onchange=e=>{
      const file=e.target.files[0];
      if (file && state===s) changePhoto('self',file);
      e.target.value='';
    };
    s.layers.forEach((a,i)=>{
      const btn=document.createElement('button');
      const img=document.createElement('img');
      img.alt=a.item.name;
      img.src=a.item.image;
      btn.appendChild(img);
      btn.onclick=()=>select(i);
      $('pieces').appendChild(btn);
    });
    $('reset').onclick=()=>{
      s.layers.forEach(reset);
      select(s.index);
    };
    $('size').oninput=e=>{
      const a=s.layers[s.index];
      a.scale=Number(e.target.value)/100;
      updateSize(a);
      draw();
    };
    $('rotate').onclick=()=>{
      s.layers[s.index].rotation+=Math.PI/12;
      draw();
    };
    $('toggle').onclick=()=>{
      const a=s.layers[s.index];
      a.visible=!a.visible;
      if (!s.pending) inform('');
      select(s.index);
    };
    select(s.index);
    moveClothes();
    $('save').onclick=()=>save();
  }
  async function save() {
    const s=state;
    if (!s || s.saving || s.pending) return;
    const ids=s.layers.filter(a=>a.visible).map(a=>a.item.id);
    if (!ids.length) return inform('请先显示一件单品');
    let photo;
    try { photo=encode($('canvas'),'image/jpeg',.91); }
    catch (_) { return inform('无法导出拼贴，请尝试减少单品数量'); }
    s.saving=true;
    actions();
    inform('正在保存到日历…');
    try {
      const saved=await s.options.onResult(photo,ids);
      if (saved===false) inform('未保存，调整后可重试');
      else if (s===state) dismiss();
    } catch (_) {
      inform('保存失败，请检查剩余存储空间后重试');
    } finally {
      s.saving=false;
      if (s===state) actions();
    }
  }
  function start(items,options) {
    if (state) return;
    const root=document.createElement('section');
    root.id='ty-root';
    root.setAttribute('role','dialog');
    root.setAttribute('aria-label','试衣间');
    root.setAttribute('aria-modal','true');
    document.body.appendChild(root);
    state={items,options,layers:[],kind:'female',serial:0,index:0,poses:{},pending:false,saving:false};
    return state;
  }
  async function open(items,options={}) {
    if (!items.length) {
      options.toast?.('请先选择一件单品');
      return;
    }
    const s=start(items,options);
    if (!s) return;
    frame('loading','试衣间');
    $('main').innerHTML='<div class="ty-busy">正在摆放衣物…</div>';
    try {
      const order=Object.keys(fit);
      const loaded=await Promise.all(items.map(item=>layer(item).catch(()=>null)));
      if (state!==s) return;
      s.layers=loaded.filter(Boolean).sort((a,b)=>order.indexOf(a.item.category)-order.indexOf(b.item.category));
      if (!s.layers.length) throw Error('没有可用的单品');
      let kind='female', img;
      try { img=await image(person(kind)); }
      catch (_) { kind='male'; img=await image(person(kind)); }
      if (state!==s) return;
      dress(kind,resized(img,1440,true));
      s.index=Math.max(0,s.layers.findIndex(a=>a.item.category==='top'));
      preview();
      const missing=items.length-s.layers.length;
      if (missing) inform('已跳过 '+missing+' 件无法读取的单品');
    } catch (_) {
      if (state!==s) return;
      dismiss();
      options.toast?.('试衣间加载失败，请检查模特和单品图片');
    }
  }
  window.TryOn={open,close};
})();
