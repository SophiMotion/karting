/* Export the assembled, resized meshes directly. Inspection transforms and
   visibility flags belong only to the viewport. Coordinates are millimetres. */
function installShellDownload(root, panels, controls) {
  const encode = text => new TextEncoder().encode(text);
  function stl(parts) {
    const capacity = parts.reduce((n,p)=>n+p.geometry.index.count/3,0);
    const bytes = new Uint8Array(84+50*capacity), data = new DataView(bytes.buffer);
    bytes.set(encode('SophiKart Mario V2 | mm | Z up'));
    const a=new THREE.Vector3(), b=a.clone(), c=a.clone(), normal=a.clone();
    let offset=84;
    function vector(v) {
      for(const n of [v.x,v.y,v.z]){
        if(!Number.isFinite(n)) throw Error('Invalid mesh coordinates');
        data.setFloat32(offset,n,true);
        offset+=4;
      }
    }
    for(const {geometry} of parts){
      const positions=geometry.attributes.position.array, indices=geometry.index.array;
      for(let i=0;i<indices.length;i+=3){
        a.fromArray(positions,3*indices[i]);
        b.fromArray(positions,3*indices[i+1]);
        c.fromArray(positions,3*indices[i+2]);
        THREE.Triangle.getNormal(a,b,c,normal);
        if(!normal.lengthSq())continue;
        vector(normal);vector(a);vector(b);vector(c);
        offset+=2;
      }
    }
    if(offset===84)throw Error('No triangles to export');
    data.setUint32(80,(offset-84)/50,true);
    return bytes.subarray(0,offset);
  }

  // Store the panel files in a standard ZIP without external services.
  function archive(files){
    const table=Uint32Array.from({length:256},(_,n)=>{
      for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0);
      return n;
    });
    const local=[], directory=[];
    let offset=0, size=0;
    for(const [filename,bytes] of files){
      const name=encode(filename);
      let crc=0xffffffff;
      for(const value of bytes)crc=(crc>>>8)^table[(crc^value)&255];
      const header=new Uint8Array(30), h=new DataView(header.buffer);
      h.setUint32(0,0x04034b50,true);
      h.setUint16(4,20,true);
      h.setUint16(12,33,true);
      h.setUint32(14,~crc,true);
      h.setUint32(18,bytes.length,true);
      h.setUint32(22,bytes.length,true);
      h.setUint16(26,name.length,true);
      const entry=new Uint8Array(46), e=new DataView(entry.buffer);
      e.setUint32(0,0x02014b50,true);
      e.setUint16(4,20,true);
      entry.set(header.subarray(4),6);
      e.setUint32(42,offset,true);
      local.push(header,name,bytes);
      directory.push(entry,name);
      offset+=30+name.length+bytes.length;
      size+=46+name.length;
    }
    const footer=new DataView(new ArrayBuffer(22));
    footer.setUint32(0,0x06054b50,true);
    footer.setUint16(8,files.length,true);
    footer.setUint16(10,files.length,true);
    footer.setUint32(12,size,true);
    footer.setUint32(16,offset,true);
    return new Blob([...local,...directory,footer],{type:'application/zip'});
  }

  const button=document.createElement('button');
  button.type='button';
  button.id='download-shell';
  button.textContent='Download shell';
  const dialog=document.createElement('dialog');
  dialog.id='shell-export';
  dialog.setAttribute('aria-labelledby','export-title');
  dialog.innerHTML='<form method="dialog"><h2 id="export-title">Download shell</h2><button aria-label="Close">×</button></form>'+
    '<p id="export-size"></p><p>Includes all panels, even hidden ones, in their assembled positions. Excludes the chassis, seat and wheels.</p>'+
    '<button type="button" data-file="stl">Complete shell · STL</button>'+
    '<button type="button" data-file="zip">Individual panels · ZIP</button>'+
    '<p>Import in millimetres. The ZIP includes one STL per panel and a settings file with the selected colours. Check fit and mesh integrity before printing.</p><output role="status"></output>';
  root.querySelector('.stage-top').append(button);
  document.body.append(dialog);
  const status=dialog.querySelector('output');
  const dimensions=()=>root.querySelector('#v2-size').textContent;
  button.onclick=()=>{
    dialog.querySelector('#export-size').textContent=panels.length+' panels · '+dimensions()+' mm overall';
    status.textContent='';
    dialog.showModal();
  };
  for(const choice of dialog.querySelectorAll('[data-file]')){
    choice.onclick=()=>{
      try{
        const ext=choice.dataset.file;
        const settings=Object.fromEntries([...controls].map(([key,input])=>[key,+input.value]));
        let blob;
        if(ext==='stl')blob=new Blob([stl(panels)],{type:'model/stl'});
        else{
          const records=panels.map(p=>{
            const name=p.userData.name;
            const key=/fender/i.test(name)?'fender':/bumper/i.test(name)?'bumper':'body';
            const colour=/stripe/i.test(name)?'#FFFFFF':root.querySelector('#kart-colour-'+key).value;
            return {file:name.replace(/[^a-zA-Z0-9.-]+/g,'_')+'.stl',colour};
          });
          const files=panels.map((p,i)=>[records[i].file,stl([p])]);
          files.push(['settings.json',encode(JSON.stringify({units:'mm',up:'Z',settings,panels:records},null,2))]);
          blob=archive(files);
        }
        const link=document.createElement('a');
        link.href=URL.createObjectURL(blob);
        link.download='SophiKart-shell-'+dimensions().replace(/ × /g,'x')+'mm-seat'+settings.setback+'.'+ext;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(()=>URL.revokeObjectURL(link.href),60000);
        dialog.close();
      }catch(error){
        status.textContent='Could not prepare the download. '+error.message;
      }
    };
  }
}
