(() => {
  'use strict';
  const SIZE=512;
  function canvas(w,h){
    const c=document.createElement('canvas');
    c.width=w;c.height=h;
    return c;
  }
  const release=c=>{c.width=c.height=1};
  const png=c=>{
    const url=c.toDataURL('image/png');
    if(!url.startsWith('data:image/'))throw Error('图片处理失败，请尝试较小的照片');
    return url;
  };
  async function decode(src,limit=1152){
    const file=typeof src!=='string';
    const url=file?URL.createObjectURL(src):src;
    try{
      const img=await new Promise((resolve,reject)=>{
        const i=new Image();
        i.onload=()=>resolve(i);
        i.onerror=()=>reject(Error('读不到这张照片，请换一张 JPG、PNG 或 WebP'));
        i.src=url;
      });
      if(!img.naturalWidth||!img.naturalHeight)throw Error('照片没有可用的内容');
      const scale=Math.min(1,limit/Math.max(img.naturalWidth,img.naturalHeight));
      const c=canvas(Math.max(1,Math.round(img.naturalWidth*scale)),Math.max(1,Math.round(img.naturalHeight*scale)));
      const ctx=c.getContext('2d',{willReadFrequently:true});
      ctx.imageSmoothingEnabled=scale<1;
      if(scale<1)ctx.imageSmoothingQuality='high';
      ctx.drawImage(img,0,0,c.width,c.height);
      return c;
    }finally{if(file)URL.revokeObjectURL(url)}
  }
  function bounds(c){
    const w=c.width,h=c.height;
    const p=c.getContext('2d').getImageData(0,0,w,h).data;
    let left=w,top=h,right=-1,bottom=-1,alpha=false;
    for(let i=0;i<w*h;i++){
      const a=p[i*4+3];
      if(a<255)alpha=true;
      if(!a)continue;
      const x=i%w,y=i/w|0;
      if(x<left)left=x;if(x>right)right=x;
      if(y<top)top=y;if(y>bottom)bottom=y;
    }
    if(right<left)throw Error('这张图是全透明的，请换一张');
    return {left,top,width:right-left+1,height:bottom-top+1,alpha};
  }

  // Keep one lazily loaded worker. Drop its WASM heap after a short idle period.
  let worker,active,idle;
  const unavailable='智能抠图暂不可用，可以手动修边';
  function cancel(){
    clearTimeout(idle);
    if(worker)worker.terminate();
    worker=null;
    if(active)active.reject(Error('已取消抠图'));
    active=null;
  }
  function run(pixels,point,category){
    if(active)cancel();
    clearTimeout(idle);
    return new Promise((resolve,reject)=>{
      try{
        worker ||= new Worker('seg/run.js');
        const current=worker;
        const timeout=setTimeout(()=>finish({error:'抠图超时，可重试或手动修边',unavailable:true}),45000);
        const task={reject:e=>{clearTimeout(timeout);reject(e)}};
        active=task;
        function finish(message){
          if(active!==task)return;
          clearTimeout(timeout);active=null;
          current.onerror=current.onmessage=null;
          if(message.unavailable)cancel();
          else idle=setTimeout(cancel,45000);
          if(message.error)reject(Error(message.error));else resolve(message);
        }
        current.onerror=e=>{e.preventDefault();finish({error:unavailable,unavailable:true})};
        current.onmessage=e=>finish(e.data);
        current.postMessage({pixels,point,category},[pixels.buffer]);
      }catch(e){reject(Error(unavailable));cancel()}
    });
  }

  // Re-open the aligned source + matte. Only the compact display PNG is loaded
  // on startup. Older records have no source and are never silently reprocessed.
  async function open(src,saved){
    if(saved?.source){
      const {source,mask}=saved;
      if(!mask)return {original:source,image:source};
      const c=await decode(source);
      try{
        const m=await decode(mask);
        const ctx=c.getContext('2d');
        ctx.globalCompositeOperation='destination-in';
        ctx.drawImage(m,0,0);
        release(m);
        return {original:source,image:png(c)};
      }finally{release(c)}
    }
    const c=await decode(src);
    try{
      const {alpha}=bounds(c);
      const original=alpha?png(c):c.toDataURL('image/jpeg',.94);
      if(!original.startsWith('data:image/'))throw Error('请换一张较小的照片');
      return {original,image:original,alpha};
    }finally{release(c)}
  }
  async function auto(source,category,point=null){
    const c=await decode(source);
    const work=canvas(SIZE,SIZE);
    try{
      const box=bounds(c);
      const {left,top,width,height}=box;
      if(Math.min(width,height)<12)throw Error('图片过小，可手动修边');
      let target=null;
      if(point){
        target={x:(point.x*c.width-left)/width,y:(point.y*c.height-top)/height};
        if(target.x<0||target.x>=1||target.y<0||target.y>=1)throw Error('请点在衣物上');
      }
      const ctx=work.getContext('2d',{willReadFrequently:true});
      ctx.fillStyle='#e6e3de';ctx.fillRect(0,0,SIZE,SIZE);
      ctx.imageSmoothingQuality='high';
      ctx.drawImage(c,left,top,width,height,0,0,SIZE,SIZE);
      const sample=ctx.getImageData(0,0,SIZE,SIZE);
      const {alpha,review}=await run(sample.data,target,category);
      const matte=ctx.createImageData(SIZE,SIZE);
      for(let i=0;i<alpha.length;i++)matte.data[i*4+3]=alpha[i];
      ctx.putImageData(matte,0,0);
      const dest=c.getContext('2d');
      dest.globalCompositeOperation='destination-in';
      dest.drawImage(work,left,top,width,height);
      bounds(c);
      return {image:png(c),review};
    }finally{release(c);release(work)}
  }
  async function record(photo){
    const source=photo.original;
    if(source===photo.image)return {source};
    const c=await decode(photo.image);
    try{
      const ctx=c.getContext('2d');
      const mask=ctx.getImageData(0,0,c.width,c.height);
      // Store alpha relative to the source so translucent edges aren't
      // multiplied twice when re-opening a saved cutout.
      const base=await decode(source);
      const initial=base.getContext('2d').getImageData(0,0,c.width,c.height).data;
      release(base);
      for(let i=0;i<mask.data.length;i+=4){
        mask.data[i]=mask.data[i+1]=mask.data[i+2]=0;
        mask.data[i+3]=initial[i+3]?255*mask.data[i+3]/initial[i+3]:0;
      }
      ctx.putImageData(mask,0,0);
      return {source,mask:png(c)};
    }finally{release(c)}
  }
  window.Cutout={open,auto,record,cancel};
})();
