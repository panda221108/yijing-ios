// The catalog contains references only. Images, sources, and try-on photos
// are independent records in the original v1 store, committed in one write.
(() => {
  'use strict';
  function catalog(state) {
    const strip=({asset,image,photo,missing,...rest})=>({
      ...rest,image:asset||((image||missing)?'@':undefined),photo:photo?'@':undefined
    });
    return {...state,items:state.items.map(strip),outfits:state.outfits.map(strip)};
  }
  function open(){
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open('yijing',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('app');
      req.onsuccess=()=>{
        const store=req.result;
        store.onversionchange=()=>store.close();
        resolve(library(store));
      };
      req.onerror=()=>reject(req.error);
    });
  }
  function library(db){
    let revision=0;
    const memory=new Map();
    function read(keys){
      if(!db)return Promise.resolve(keys.map(key=>memory.get(key)));
      return new Promise((resolve,reject)=>{
        const t=db.transaction('app','readonly'),s=t.objectStore('app');
        const rows=keys.map(key=>s.get(key));
        t.oncomplete=()=>resolve(rows.map(r=>r.result));
        t.onabort=()=>reject(t.error);
      });
    }
    async function load(defaults){
      const [raw,rev]=await read(['catalog','revision']);
      revision=rev||0;
      const state=raw||defaults();
      if(!Array.isArray(state.items)||!Array.isArray(state.outfits)||!state.logs)throw Error('衣橱目录读取异常');
      const custom=state.items.filter(g=>g.image==='@');
      const pictures=await read(custom.map(g=>g.id));
      custom.forEach((g,index)=>{
        g.image=pictures[index];
        if(!g.image){g.image='missing.svg';g.missing=true}
      });
      for(const look of state.outfits)if(look.photo==='@')look.photo=true;
      for(const g of state.items)if(g.model)g.asset=g.image;
      return state;
    }
    async function commit(state,writes=[],removed=[]){
      const next=catalog(state);
      const diskRevision=revision;
      function apply(put,drop){
        removed.forEach(drop);
        for(const [key,value] of writes)put(key,value);
        put('catalog',next);
        put('revision',diskRevision+1);
      }
      if(!db){
        apply((k,v)=>memory.set(k,v),k=>memory.delete(k));
      }else await new Promise((resolve,reject)=>{
        const tx=db.transaction('app','readwrite'),s=tx.objectStore('app');
        let failure;
        tx.oncomplete=resolve;
        tx.onabort=()=>reject(failure||tx.error);
        tx.addEventListener('error',e=>{failure ||= e.target.error});
        const req=s.get('revision');
        req.onsuccess=()=>{
          try{
            if((req.result||0)!==diskRevision)throw Error('stale');
            apply((k,v)=>s.put(v,k),k=>s.delete(k));
          }catch(e){failure=e;tx.abort()}
        };
      });
      revision=diskRevision+1;
    }
    return {load,commit,read,get:async key=>(await read([key]))[0],temporary:!db};
  }
  function copy(data){
    return {...data,items:data.items.slice(),outfits:data.outfits.slice(),logs:{...data.logs}};
  }
  function removeItem(next,id){
    const removed=[];
    next.items=next.items.filter(i=>i.id!==id);
    next.outfits=next.outfits.flatMap(o=>{
      const placements=o.placements.filter(p=>p.id!==id);
      if(placements.length===o.placements.length)return [o];
      if(placements.length||o.photo)return [{...o,placements}];
      removed.push(o.id);return [];
    });
    for(const d of Object.keys(next.logs))if(removed.includes(next.logs[d]))delete next.logs[d];
    return removed;
  }
  function wearCounts({logs,outfits},today){
    const byId=new Map(outfits.map(o=>[o.id,o]));
    const counts=new Map();
    for(const [day,id] of Object.entries(logs)){
      if(day>today)continue;
      for(const key of new Set(byId.get(id)?.placements.map(p=>p.id)||[])){
        counts.set(key,(counts.get(key)||0)+1);
      }
    }
    return counts;
  }
  window.Wardrobe={open,temporary:()=>library(null),copy,removeItem,wearCounts};
})();
