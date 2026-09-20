"use strict";
const MapImport = (() => {
  let bitmap=null, label='', serial=0;
  const picker=document.createElement('input'); picker.type='file'; picker.accept='.png,.json'; picker.hidden=true; document.body.append(picker);
  const mapCard=document.getElementById('map').closest('.card');
  const bar=document.createElement('div');bar.className='row';bar.style.cssText='gap:8px;flex-wrap:wrap;margin-bottom:10px';
  const upload=document.createElement('button');upload.className='pb';upload.textContent='↥ Import map / นำเข้า';upload.title='Import PNG or AimDK map JSON for preview';
  const live=document.createElement('button');live.className='pb gray';live.textContent='↺ Live map';live.disabled=true;
  const status=document.createElement('p');status.className='note';status.setAttribute('role','status');status.textContent='Import previews a local map only; it does not change the robot’s map or navigation goals.';
  bar.append(upload,live);mapCard.querySelector('.body').prepend(bar,status);
  upload.onclick=()=>picker.click();
  live.onclick=()=>{++serial;bitmap?.close();bitmap=null;live.disabled=true;status.textContent='Showing the selected live ROS map topic.';};
  picker.onchange=async()=>{
    const file=picker.files[0];picker.value='';if(!file)return;
    const epoch=++serial;
    try{
      if(file.size>32*1024*1024)throw Error('File limit: 32 MB');
      let blob=file, name=file.name;
      if(file.name.toLowerCase().endsWith('.json')){
        const doc=JSON.parse(await file.text()),data=doc.data||doc;
        if(typeof data.map_data!=='string')throw Error('Expected AimDK Get2DWholeMap JSON with base64 map_data');
        const base64=data.map_data.replace(/^data:image\/png;base64,/, '');
        const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));blob=new Blob([bytes],{type:'image/png'});
        name=`${data.map_name||file.name} · map ID ${data.map_id||'unknown'}`;
      }
      const header=new Uint8Array(await blob.slice(0,24).arrayBuffer());
      if(header.length<24||[137,80,78,71,13,10,26,10].some((v,i)=>header[i]!==v))throw Error('Only PNG map images are supported');
      const view=new DataView(header.buffer),w=view.getUint32(16),h=view.getUint32(20);
      if(!w||!h||w*h>16000000)throw Error('Map limit: 16 million pixels');
      const image=await createImageBitmap(blob);
      if(epoch!==serial){image.close();return;}
      bitmap?.close();bitmap=image;label=name;live.disabled=false;
      status.textContent='Imported preview / แผนที่นำเข้า — display only. Scale, orientation and map-to-robot alignment are not verified. Live map messages remain separate.';
    }catch(e){if(epoch===serial)status.textContent='Import failed / นำเข้าไม่สำเร็จ: '+e.message;}
  };
  return {draw(){
    if(!bitmap)return false;
    const cv=document.getElementById('map'),ctx=cv.getContext('2d');ctx.fillStyle='#141a26';ctx.fillRect(0,0,cv.width,cv.height);
    if(document.getElementById('mapShow').checked){const scale=Math.min(cv.width/bitmap.width,cv.height/bitmap.height);ctx.imageSmoothingEnabled=false;ctx.drawImage(bitmap,(cv.width-bitmap.width*scale)/2,(cv.height-bitmap.height*scale)/2,bitmap.width*scale,bitmap.height*scale);}
    document.getElementById('mapInfo').textContent=`Imported · ${label} · ${bitmap.width}×${bitmap.height} px · no live localization`;
    return true;
  }};
})();

(() => {
  const button=document.createElement('button');button.className='hbtn';button.id='navTheme';button.setAttribute('aria-label','Switch dark or light theme');
  document.querySelector('header .hd').append(button);
  const apply=()=>{const theme=App.themeMode==='light'?'light':'dark';document.documentElement.dataset.theme=theme;button.textContent=theme==='dark'?'☀ Light':'☾ Dark';};
  button.onclick=()=>{App.themeMode=App.themeMode==='light'?'dark':'light';Prefs.save();apply();};apply();
})();
