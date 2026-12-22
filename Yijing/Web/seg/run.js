/* Local MagicTouch inference. Only the 512 px working copy is sent to this worker. */
'use strict';
importScripts('ort.wasm.min.js');
const S=512, N=S*S, clamp=n=>Math.max(0,Math.min(1,n));
let session;
async function openModel(){
  ort.env.wasm.numThreads=1;
  ort.env.wasm.wasmPaths='./';
  const response=await fetch('touch.onnx');
  if(!response.ok) throw Error('无法读取抠图模型');
  return ort.InferenceSession.create(new Uint8Array(await response.arrayBuffer()),{
    executionProviders:['wasm'],executionMode:'sequential'
  });
}
async function infer(pixels,point){
  const input=new Float32Array(N*4);
  const cx=point.x*S,cy=point.y*S;
  for(let i=0;i<N;i++){
    for(let c=0;c<3;c++)input[i+c*N]=pixels[i*4+c]/255;
    if((i%S-cx)**2+((i/S|0)-cy)**2<100)input[3*N+i]=1;
  }
  const model=await (session ||= openModel());
  const out=await model.run({input_1:new ort.Tensor('float32',input,[1,4,S,S])});
  return out.Identity.data;
}

// Label subjects before trimming. User taps select a single island, while an
// automatic pass can retain a pair. No such cleanup is run on imported alpha.
function select(prob,point,category){
  const labels=new Int32Array(N),queue=new Int32Array(N);
  const groups=[];
  const x0=point?point.x*S:S/2,y0=point?point.y*S:S/2;
  let index=0;
  for(let start=0;start<N;start++){
    if(labels[start]||prob[start]<.28)continue;
    let tail=1,near=Infinity,solid=0,edge=0;
    labels[start]=++index;
    queue[0]=start;
    for(let head=0;head<tail;head++){
      const i=queue[head],x=i%S,y=i/S|0;
      if(prob[i]>.55){
        solid++;
        near=Math.min(near,(x-x0)**2+(y-y0)**2);
        if(!x||!y||x===S-1||y===S-1)edge++;
      }
      for(let yy=Math.max(0,y-1);yy<=Math.min(S-1,y+1);yy++){
        for(let xx=Math.max(0,x-1);xx<=Math.min(S-1,x+1);xx++){
          const j=yy*S+xx;
          if(!labels[j]&&prob[j]>=.28){labels[j]=index;queue[tail++]=j}
        }
      }
    }
    if(solid>25) groups.push({index,solid,near,edge,score:solid/(1+near/N*12)});
  }
  groups.sort((a,b)=>point?a.near-b.near:b.score-a.score);
  const main=groups[0];
  if(!main||point&&main.near>28**2)return null;
  const paired=category==='shoes'||category==='accessory';
  const keep=new Set([main.index]);
  if(!point){
    for(const g of groups.slice(1)){
      if(g.solid>=main.solid*(paired ? .042 : .23)&&g.edge<S*.25)keep.add(g.index);
    }
  }
  const alpha=new Uint8ClampedArray(N);
  let area=0,border=0;
  for(let i=0;i<N;i++){
    if(!keep.has(labels[i]))continue;
    const a=clamp((prob[i]-.28)/.44);
    alpha[i]=255*a*a*(3-2*a);
    if(a<.5)continue;
    area++;
    if(i<S||i>=N-S||i%S===0||i%S===S-1)border++;
  }
  return {alpha,area,border,multiple:keep.size>1};
}

// When the prediction spills onto the frame, compare the colour cast of the
// touching background with the interior. Suppress that cast in a second model
// input only. Never paint over the source or remove all light/dark pixels.
function contrast(pixels,mask){
  const edge=[[],[],[],[]],center=[[],[],[],[]];
  for(let y=0;y<S;y+=2)for(let x=0;x<S;x+=2){
    const i=y*S+x;
    if(mask[i]<160)continue;
    const a=(x<18||y<18||x>=S-18||y>=S-18)?edge:
      (Math.abs(x-S/2)<S*.24&&Math.abs(y-S/2)<S*.24?center:null);
    if(!a)continue;
    const r=pixels[i*4],g=pixels[i*4+1],b=pixels[i*4+2];
    a[0].push(r-b);a[1].push(g-b);a[2].push(r-g);a[3].push((r+g+b)/3);
  }
  if(edge[0].length<250||center[0].length<500)return null;
  const median=a=>a.sort((a,b)=>a-b)[a.length>>1];
  const rim=edge.map(median),inner=center.map(median);
  const delta=inner.map((v,c)=>Math.abs(v-rim[c]));
  const axis=delta.slice(0,3).indexOf(Math.max(...delta.slice(0,3)));
  const diff=delta[axis];
  if(diff<7||diff>75||delta[3]>80)return null;
  const spread=median(edge[axis].map(v=>Math.abs(v-rim[axis])));
  if(spread>diff*.47)return null;
  const copy=new Uint8ClampedArray(pixels),evidence=new Float32Array(N);
  for(let i=0;i<copy.length;i+=4){
    const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
    const cast=axis===0?r-b:axis===1?g-b:r-g;
    const distance=Math.abs(cast-rim[axis]);
    const w=Math.max(clamp((distance-diff*.28)/Math.max(6,diff*.48)),
      clamp((Math.abs((r+g+b)/3-rim[3])-42)/36));
    evidence[i/4]=w;
    copy[i]=r*w+140*(1-w);copy[i+1]=g*w+154*(1-w);copy[i+2]=b*w+172*(1-w);
  }
  return {copy,evidence};
}
// Only during a second pass for a garment that ran into the frame. Reject
// narrow background-coloured extensions connected to the outside. Do not
// open holes in the print or apply this to straps and pairs of accessories.
function trimRim(prob,evidence,first){
  const seen=new Uint8Array(N),queue=new Int32Array(N);
  const stride=S+1,sums=new Int32Array(stride*stride);
  for(let y=0;y<S;y++){
    let row=0;
    for(let x=0;x<S;x++){
      if(prob[y*S+x]>.54)row++;
      sums[(y+1)*stride+x+1]=sums[y*stride+x+1]+row;
    }
  }
  // Only trim residual thin branches near the outside of a leaked mask.
  // Dense sleeves, the central print, and ordinary high-contrast edges survive.
  const r=Math.round(S*.08);
  let end=0;
  for(let i=0;i<N;i++){
    const x=i%S,y=i/S|0;
    if(Math.min(x,y,S-1-x,S-1-y)>S*.16)continue;
    const l=Math.max(x-r,0),t=Math.max(y-r,0)*stride;
    const h=Math.min(x+r+1,S),b=Math.min(y+r+1,S)*stride;
    const density=(sums[b+h]-sums[t+h]-sums[b+l]+sums[t+l])/((2*r+1)**2);
    if(density<.38||(prob[i]<.67&&density<.43&&evidence[i]<.5)){
      prob[i]*=clamp((density-.35)/.1);
    }
  }
  // A small enclosed hole newly introduced by contrast normalization is
  // usually a printed motif. Restore only where both surrounding masks agree.
  for(let i=0;i<N;i++){
    if(seen[i]||prob[i]>.52)continue;
    let outer=false;
    end=1;queue[0]=i;seen[i]=1;
    for(let j=0;j<end;j++){
      const z=queue[j];
      if(z%S===0||z%S===S-1||z<S||z>=N-S){outer=true;continue}
      for(const k of [z-1,z+1,z-S,z+S]){
        if(!seen[k]&&prob[k]<=.52){queue[end++]=k;seen[k]=1}
      }
    }
    if(!outer&&end<N*.004)for(let j=0;j<end;j++){
      const k=queue[j];
      if(first[k]>240)prob[k]=1;
    }
  }
}
// An overlapping pair can be treated as a single shoe, with pieces of its
// partner missing. Probe the other side and merge only consistent predictions.
async function completePair(pixels,base){
  if(base.area>N*.7||base.area<N*.025)return;
  let left=0,right=0;
  for(let i=0;i<N;i++)if(base.alpha[i]>127){
    if(i%S<S/2)left++;else right++;
  }
  const x=left<right ? .28 : .72;
  const point={x,y:.52};
  const extra=select(await infer(pixels,point),point,'shoes');
  if(!extra||extra.border>S*.15||extra.area>base.area*1.6)return;
  let common=0;
  for(let i=0;i<N;i++)if(extra.alpha[i]>127&&base.alpha[i]>127)common++;
  const complementary=Math.min(left,right)<base.area*.15&&extra.area>base.area*.32;
  if(!complementary&&(common<extra.area*.58||extra.area-common>base.area*.25))return;
  for(let i=0;i<N;i++)base.alpha[i]=Math.max(base.alpha[i],extra.alpha[i]);
  base.area+=extra.area-common;
}
async function segment({pixels,point,category}){
  // Bias the first point away from the space between legs or a handle loop.
  const seed=point||{x:.5,y:category==='bottom' ? .22 : category==='bag' ? .66 : .5};
  let best=select(await infer(pixels,seed),point,category);
  if(!point&&(!best||best.area<N*.025||best.area>N*.92)){
    // A gap between two shoes or trouser legs can put the centre on the floor.
    const alternate=select(await infer(pixels,{x:.38,y:.39}),null,category);
    if(alternate&&alternate.area<N*.92&&(!best||alternate.area>best.area||best.area>N*.92))best=alternate;
  }
  if(!best)return null;
  if(!point&&category==='shoes')await completePair(pixels,best);
  const touchedFrame=best.border>S*.18;
  if(touchedFrame){
    const adjusted=contrast(pixels,best.alpha);
    if(adjusted){
      const prob=await infer(adjusted.copy,seed);
      if(['outer','top','bottom','dress'].includes(category))trimRim(prob,adjusted.evidence,best.alpha);
      const second=select(prob,point,category);
      if(second&&second.border<best.border*.72&&second.area>best.area*.37){
        let overlap=0;
        for(let i=0;i<N;i++)if(second.alpha[i]>127&&best.alpha[i]>127)overlap++;
        if(overlap>second.area*.84)best=second;
      }
    }
  }
  if(best.area>N*.97||best.area<N*.0006)return null;
  const review=touchedFrame||best.border>S*.12||best.area<N*.025||best.area>N*.85||
    (best.multiple&&category!=='shoes'&&category!=='accessory');
  return {alpha:best.alpha,review};
}
self.onmessage=async e=>{
  try{
    const result=await segment(e.data);
    if(result)self.postMessage(result,[result.alpha.buffer]);
    else self.postMessage({error:'没认准主体，试试点选衣物或手动擦除'});
  }catch(_){self.postMessage({error:'智能抠图未能加载，可重试或手动修边',unavailable:true})}
};
