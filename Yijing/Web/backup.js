/* Portable, user-initiated local files. Merge only new entries. Never import
   markup, model paths, arbitrary storage keys, preferences or credentials. */
(() => {
  'use strict';
  const max=48*1024*1024;
  const native=typeof window.WardrobeFiles?.save==='function';
  const supported=native||(!window.TryOnNative&&/^https?:$/.test(location.protocol));
  const types=new Set(['top','bottom','outer','dress','shoes','bag','accessory']);
  const tooLarge='备份超过 48 MB，可取消勾选抠图原图后再试';
  function check(test){
    if(!test)throw Error('备份内容不完整或格式不支持，未修改衣橱');
  }
  function bitmap(url){
    check(typeof url==='string'&&url.length<=12*1024*1024&&
      /^data:image\/(?:png;base64,iVBORw0KGgo|jpeg;base64,\/9j\/)/.test(url)&&
      !/[^a-zA-Z0-9+/=]/.test(url.slice(url.indexOf(',')+1)));
    return url;
  }
  function label(text,max,empty=false){
    check(typeof text==='string'&&text.length<=max&&(empty||text.trim()));
    return text;
  }
  // Decode one picture at a time. A valid data URL prefix alone cannot
  // distinguish a usable photo from a truncated file.
  async function verifyPictures(writes){
    async function size(url){
      const img=new Image();
      try{
        img.src=url;
        await img.decode();
        check(img.naturalWidth>0&&img.naturalHeight>0&&Math.max(img.naturalWidth,img.naturalHeight)<=4096);
        return img.naturalWidth+'x'+img.naturalHeight;
      }catch(_){throw Error('备份中的图片损坏或尺寸异常，未修改衣橱')}
      finally{img.removeAttribute('src')}
    }
    for(const [,value] of writes){
      if(typeof value==='string')await size(value);
      else{
        const source=await size(value.source);
        if(value.mask)check(await size(value.mask)===source);
      }
    }
  }
  function identity(key){
    check(typeof key==='string'&&/^[a-z0-9]{1,48}$/.test(key)&&!['revision','catalog','constructor','prototype'].includes(key));
    return key;
  }
  function time(value){
    check(Number.isSafeInteger(value)&&value>=0);return value;
  }
  function day(key){
    check(/^\d{4}-\d\d-\d\d$/.test(key));
    const d=new Date(key+'T00:00:00Z');
    check(Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===key);
  }
  async function exportFile(data,db,full){
    let bytes=0;
    const count=url=>{bytes+=url?.length||0;if(bytes>max)throw Error(tooLarge)};
    const items=[],outfits=[];
    for(const g of data.items){
      const {id,name,brand,season,category,favorite,created}=g;
      const row={id,name,brand,season,category,favorite,created};
      if(!g.model){
        if(g.missing)throw Error('请先为缺少照片的单品补图');
        row.image=bitmap(g.image);count(row.image);
        if(full){
          const source=await db.get('source:'+id);
          if(source){row.original={source:bitmap(source.source)};count(source.source);
            if(source.mask){row.original.mask=bitmap(source.mask);count(source.mask)}
          }
        }
      }
      items.push(row);
    }
    for(const o of data.outfits){
      const {id,name,placements,created}=o;
      const row={id,name,placements,created};
      if(o.photo){row.photo=bitmap(await db.get(id));count(row.photo)}
      outfits.push(row);
    }
    const text=JSON.stringify({format:'yijing-v1',items,outfits,logs:data.logs});
    if(new Blob([text]).size>max)throw Error(tooLarge);
    return text;
  }
  function merge(raw,current,defaults){
    check(raw?.format==='yijing-v1'&&Array.isArray(raw.items)&&Array.isArray(raw.outfits)&&raw.logs&&typeof raw.logs==='object'&&!Array.isArray(raw.logs));
    const known=new Set(),items=new Set(),looks=new Set(),writes=[],fresh=[],newLooks=[];
    const next=Wardrobe.copy(current);
    const byId=new Map([...current.items,...current.outfits].map(o=>[o.id,o]));
    const demos=new Map(defaults.items.map(g=>[g.id,g]));
    const keys=new Set([...demos.keys(),...defaults.outfits.map(o=>o.id)]);
    const stats={items:0,outfits:0,logs:0,skipped:0};
    function register(id){
      identity(id);check(!known.has(id));known.add(id);
    }
    for(const g of raw.items){
      register(g.id);items.add(g.id);check(types.has(g.category));
      const demo=demos.get(g.id);
      const row={id:g.id,created:time(g.created),category:g.category,name:label(g.name,32),brand:label(g.brand,26,true),season:g.season,favorite:g.favorite===true};
      check(['春','夏','秋','冬','四季'].includes(row.season));
      if(demo){row.asset=demo.image;row.model=demo.model;row.image=demo.image;row.created=0}
      else{check(!keys.has(g.id));row.image=bitmap(g.image)}
      if(byId.has(g.id)){
        check(!!byId.get(g.id).category);
        stats.skipped++;continue;
      }
      if(!demo){
        writes.push([g.id,row.image]);
        if(g.original){
          const source={source:bitmap(g.original.source)};
          if(g.original.mask)source.mask=bitmap(g.original.mask);
          writes.push(['source:'+g.id,source]);
        }
      }
      stats.items++;fresh.push(row);
    }
    for(const o of raw.outfits){
      register(o.id);looks.add(o.id);
      check(Array.isArray(o.placements)&&o.placements.length<=raw.items.length&&!demos.has(o.id));
      const ids=new Set();
      const placements=o.placements.map(p=>{
        check(items.has(p.id)&&!ids.has(p.id));ids.add(p.id);
        const copy={id:p.id};
        for(const k of ['x','y','scale','rotation']){
          if(p[k]!==undefined){
            check(Number.isFinite(p[k])&&(k==='scale'?p[k]>0&&p[k]<=10:Math.abs(p[k])<=360000));
            copy[k]=p[k];
          }
        }
        if(p.locked===true)copy.locked=true;
        return copy;
      });
      check(placements.length||o.photo);
      if(byId.has(o.id)){check(!byId.get(o.id).category);stats.skipped++;continue}
      const row={id:o.id,name:label(o.name,64),created:time(o.created),placements};
      if(o.photo){row.photo=true;writes.push([o.id,bitmap(o.photo)])}
      stats.outfits++;newLooks.push(row);
    }
    for(const [date,id] of Object.entries(raw.logs)){
      day(date);check(looks.has(id));
      if(!next.logs[date]){next.logs[date]=id;stats.logs++}
      else stats.skipped++;
    }
    next.items=fresh.concat(next.items);
    next.outfits=newLooks.concat(next.outfits);
    return {next,writes,stats};
  }
  function open({data,db,samples,sheet,closeSheet,update,render,toast}){
    const $=id=>document.getElementById(id);
    sheet('衣橱备份与恢复',`<div class="backup-tools">
      <p class="note">备份衣物、搭配、试穿照和日历。文件含私人照片，未加密，请保存在可信的位置。</p>
      <label class="line">包含抠图前的原图<input id="fullCopy" type="checkbox" checked></label>
      <button class="wide wine" id="backupFile">导出本地备份</button>
      <p class="note">恢复只补充缺少的记录，不覆盖已有单品、搭配和日期。支持 48 MB 以内的衣境 JSON 文件。</p>
      <input hidden type="file" id="restoreFile" accept="application/json,.json">
      <button class="wide" id="readCopy">选择备份文件</button>
      <p role="status" id="backupStatus" class="note"></p>
      <button hidden class="wide wine" id="applyCopy">确认合并</button>
    </div>`);
    const status=$('backupStatus'),apply=$('applyCopy'),exportBtn=$('backupFile'),input=$('restoreFile'),read=$('readCopy');
    let pending,link;
    function busy(value){apply.disabled=exportBtn.disabled=read.disabled=value}
    if(db.temporary){read.disabled=true;status.textContent='临时试玩仅支持导出'}
    exportBtn.onclick=async()=>{
      busy(true);pending=null;apply.hidden=true;status.textContent='正在整理衣橱…';
      try{
        const text=await exportFile(data,db,$('fullCopy').checked);
        if(!status.isConnected)return;
        if(native){
          if(!window.WardrobeFiles.save(text))throw Error('暂时无法启动保存，请稍后重试');
          status.textContent='请在系统文件夹中选择保存位置';
        }else{
          if(link)URL.revokeObjectURL(link);
          const blob=new Blob([text],{type:'application/json'});
          link=URL.createObjectURL(blob);
          const a=document.createElement('a');a.href=link;
          a.download='衣境-'+new Date().toISOString().slice(0,10)+'.json';
          a.textContent='保存备份文件 · '+(blob.size/1048576).toFixed(2)+' MB';
          a.className='wide wine';
          status.replaceChildren(a);
          const saved=link;
          setTimeout(()=>{URL.revokeObjectURL(saved);if(link===saved&&a.isConnected)status.textContent='下载已过期，请重新导出'},180000);
        }
      }catch(e){status.textContent=e.message||'备份失败，请重试'}
      finally{busy(false);read.disabled=db.temporary}
    };
    read.onclick=()=>input.click();
    input.onchange=async()=>{
      const file=input.files[0];input.value='';
      if(!file)return;
      pending=null;busy(true);apply.hidden=true;status.textContent='正在核对备份…';
      try{
        if(file.size>max)throw Error('请选择 48 MB 以内的备份文件');
        const raw=JSON.parse(await file.text());
        if(!status.isConnected)return;
        const candidate=merge(raw,data,samples());
        await verifyPictures(candidate.writes);
        if(!status.isConnected)return;
        pending=candidate;
        const {items,outfits,logs,skipped}=pending.stats;
        status.textContent=items+outfits+logs?`将增加 ${items} 件单品、${outfits} 套搭配、${logs} 天记录，跳过 ${skipped} 条已有内容。`:'衣橱已包含这些记录，无需重复导入。';
        apply.hidden=!(items+outfits+logs);
        if(!apply.hidden)apply.scrollIntoView({block:'nearest'});
      }catch(e){status.textContent=e instanceof SyntaxError?'文件无法识别，请选择衣境备份':e.message}
      finally{busy(false)}
    };
    apply.onclick=async()=>{
      if(!pending||db.temporary)return;
      busy(true);
      if(await update(pending.next,pending.writes)){
        pending=null;closeSheet();render();toast('备份已合并，原有记录已保留');
      }else busy(false);
    };
  }
  window.Backup={open,supported,exportFile,merge,verifyPictures};
})();
