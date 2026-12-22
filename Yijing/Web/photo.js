// A draft stays outside the catalogue until the user explicitly saves.
(() => {
  const $=id=>document.getElementById(id);
  const markup=(icon,edit=false)=>`<section class="photo-tools ${edit?'editing':''}">
    <div class="photoBox" id="preview">
      ${icon('camera',35)}<b>拍一件你喜欢的衣服</b><small>尽量拍全轮廓，衣物靠近画面中央</small>
    </div>
    <div class="actions picker">
      <button data-do="camera">${icon('camera',18)}拍照</button>
      <button data-do="album">${icon('photo',18)}${edit?'重选原图':'从相册选择'}</button>
    </div>
    <div class="cut-tools" hidden>
      <button id="autoCut">${icon('sparkle',16)}重新抠图</button>
      <button id="touchUp">${icon('edit',15)}精修</button>
      <button id="useSource">用原图</button>
    </div>
    <p id="photoInfo" role="status">自动抠图在本机完成，照片不上传</p>
  </section>`;
  function mount(submit,item,load,draft){
    const preview=$('preview'),info=$('photoInfo'),tools=preview.parentElement.querySelector('.cut-tools');
    const auto=$('autoCut'),edit=$('touchUp'),source=$('useSource');
    let photo,modified=false,seq=0,busy=false,manual=false,previous,saving=false,pending,identifying=false;
    const alive=token=>token===seq&&preview===$('preview');
    const category=()=>$('category').value;
    function render(text,loading=false){
      busy=loading;
      submit.disabled=loading||(!item&&!photo);
      info.textContent=text;
      preview.classList.toggle('in-progress',loading);
      tools.hidden=!photo;
      auto.disabled=edit.disabled=loading;
      source.disabled=!photo||saving||!!pending;
      source.textContent=saving?'保存中':loading?'停止抠图':previous?'看抠图':'用原图';
      for(const picker of preview.parentElement.querySelectorAll('.picker button'))picker.disabled=saving;
      if(!photo||loading&&preview.firstElementChild?.tagName==='IMG')return;
      preview.classList.add('has-photo');
      const image=new Image();
      image.alt='单品预览';
      image.src=photo.image;
      preview.replaceChildren(image);
    }
    async function identify(){
      if(!photo)return;
      const token=++seq;
      const input=photo.original;
      identifying=true;
      render('正在识别衣物，首次使用需加载模型…',true);
      try{
        const result=await Cutout.auto(input,category());
        if(!alive(token))return;
        previous=null;manual=false;modified=true;
        photo.image=result.image;
        render(result.review?'请核对轮廓，漏选或多选可进精修调整':'已自动抠图，点「精修」可调整轮廓');
      }catch(e){
        if(alive(token))render(e.message);
      }finally{if(alive(token))identifying=false}
    }
    async function choose(src,isOld=false){
      const token=++seq;
      if(busy)Cutout.cancel();
      pending=src;identifying=false;
      render('正在读取照片…',true);
      try{
        const saved=isOld?await load():null;
        if(!alive(token))return;
        let next;
        try{next=await Cutout.open(src,saved)}
        catch(error){
          if(!saved||!src)throw error;
          next=await Cutout.open(src);
          next.noSource=true;
        }
        if(!alive(token))return;
        pending=null;
        photo=next;previous=null;manual=isOld||photo.alpha;modified=!isOld;
        render(isOld?(saved&&!next.noSource?'重新抠图会从本机保留的照片开始':'当前仅有成图。可重新抠图，或重选原图补回缺失部分'):
          photo.alpha?'已保留原有透明边缘，可按需重新抠图':'正在准备抠图');
        if(!manual)await identify();
      }catch(e){if(alive(token)){pending=null;render(e.message+(photo?'，已保留上一张':'') )}}
    }
    source.onclick=()=>{
      if(!photo)return;
      if(busy){++seq;identifying=false;Cutout.cancel()}
      manual=true;modified=true;
      if(previous){
        photo.image=previous;previous=null;
        render('已切回抠图');
      }else{
        previous=photo.image!==photo.original?photo.image:null;
        photo.image=photo.original;
        render('当前使用原图，可点「精修」指定要保留的衣物');
      }
    };
    auto.onclick=identify;
    edit.onclick=async()=>{
      if(busy||!photo)return;
      const token=++seq;
      const infer=async point=>(await Cutout.auto(photo.original,category(),point)).image;
      const image=await Retouch.open({...photo,onAuto:()=>infer(null),onPick:infer});
      if(!alive(token)||!image)return;
      previous=null;photo.image=image;modified=manual=true;
      render('已精修，保存后生效');
    };
    $('category').onchange=()=>{
      if(photo&&!manual&&!saving&&!pending&&(!item||modified))identify();
    };
    for(const id of ['album','camera'])$(id).onchange=e=>{
      const file=e.target.files?.[0];e.target.value='';
      if(file&&preview.isConnected&&!saving)choose(file);
    };
    if(item?.missing){
      render('照片读取失败，请重选原图补回衣物');
      load().then(saved=>{if(saved?.source&&alive(0))choose(saved.source,true)}).catch(()=>{});
    }else if(item)choose(item.image,true);
    else if(draft){
      ({photo,manual,previous}=draft);
      modified=!!photo;
      if(draft.pending)choose(draft.pending);
      else if(photo){
        render('已恢复上次编辑的照片');
        if(draft.identifying)identify();
      }
    }else submit.disabled=true;
    return {
      get modified(){return modified||!!pending&&!item},
      get saving(){return saving},
      snapshot(){return (photo||pending)?{photo,manual,previous,pending,identifying}:null},
      retry(){saving=false;render('未能保存，照片和输入内容已保留，可重试')},
      async save(){
        if(!modified)return {};
        if(busy||!photo)return null;
        const token=++seq;
        saving=true;
        render('正在保存…',true);
        try{
          const image=await Model3D.prepare(photo.image,false);
          const record=await Cutout.record(photo);
          if(!alive(token))return null;
          return {image,record};
        }catch(e){
          saving=false;
          if(alive(token))render(e.message);
          return null;
        }
      },
      dispose(){
        ++seq;if(busy)Cutout.cancel();
        for(const id of ['album','camera'])$(id).onchange=null;
        photo=previous=null;
      }
    };
  }
  window.PhotoEditor={markup,mount};
})();
