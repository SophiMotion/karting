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

  // Weld coincident CAD face vertices within each panel, never across panels.
  function indexed(panel) {
    const {attributes,index}=panel.geometry, src=attributes.position.array;
    const points=[], faces=[], map=new Map(), remap=[];
    function id(i){
      if(remap[i]!==undefined)return remap[i];
      const point=[src[3*i],src[3*i+1],src[3*i+2]];
      const key=point.join(',');
      if(!map.has(key)){map.set(key,points.length);points.push(point);}
      return remap[i]=map.get(key);
    }
    for(let i=0;i<index.count;i+=3){
      const a=id(index.array[i]),b=id(index.array[i+1]),c=id(index.array[i+2]);
      if(a!==b&&b!==c&&c!==a)faces.push([a,b,c]);
    }
    return {points,faces};
  }
  function obj(records){
    const chunks=['# SophiKart V2, millimetres, Z up\n'];
    let offset=1;
    panels.forEach((p,i)=>{
      const {points,faces}=indexed(p);
      chunks.push('o '+records[i].file.slice(0,-4)+'\n',
        points.map(v=>'v '+v.join(' ')+'\n').join(''),
        faces.map(t=>'f '+t.map(j=>j+offset).join(' ')+'\n').join(''));
      offset+=points.length;
    });
    return new Blob(chunks,{type:'model/obj'});
  }
  function threeMF(records){
    const xml='<?xml version="1.0" encoding="UTF-8"?>';
    const types=xml+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>';
    const rel=xml+'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" Target="/3D/3dmodel.model"/></Relationships>';
    const colours=[...new Set(records.map(r=>r.colour))];
    let model=xml+'<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources><basematerials id="1">';
    for(const colour of colours)model+='<base name="'+colour+'" displaycolor="'+colour+'"/>';
    model+='</basematerials>';
    panels.forEach((p,i)=>{
      const {points,faces}=indexed(p);
      model+='<object id="'+(i+2)+'" name="'+p.userData.name+'" type="model" pid="1" pindex="'+colours.indexOf(records[i].colour)+'"><mesh><vertices>';
      model+=points.map(([x,y,z])=>'<vertex x="'+x+'" y="'+y+'" z="'+z+'"/>').join('');
      model+='</vertices><triangles>';
      model+=faces.map(([a,b,c])=>'<triangle v1="'+a+'" v2="'+b+'" v3="'+c+'"/>').join('');
      model+='</triangles></mesh></object>';
    });
    model+='</resources><build>'+records.map((_,i)=>'<item objectid="'+(i+2)+'"/>').join('')+'</build></model>';
    return archive([['[Content_Types].xml',encode(types)],['_rels/.rels',encode(rel)],['3D/3dmodel.model',encode(model)]]);
  }
  function glb(){
    const doc={asset:{version:'2.0',generator:'SophiKart'},scene:0,scenes:[{nodes:[]}],nodes:[],meshes:[],materials:[],accessors:[],bufferViews:[],buffers:[]};
    const chunks=[];
    let length=0;
    function accessor(array,type,target,extra={}){
      const bufferView=doc.bufferViews.length;
      doc.bufferViews.push({buffer:0,byteOffset:length,byteLength:array.byteLength,target});
      chunks.push(array);length+=array.byteLength;
      return doc.accessors.push({bufferView,componentType:type==='SCALAR'?5125:5126,count:type==='SCALAR'?array.length:array.length/3,type,...extra})-1;
    }
    panels.forEach((p,i)=>{
      const name=p.userData.name, {points,faces}=indexed(p);
      const pos=new Float32Array(points.length*3),bounds=new THREE.Box3();
      points.forEach(([x,y,z],k)=>pos.set([x/1000,z/1000,-y/1000],k*3));
      bounds.setFromArray(pos);
      const POSITION=accessor(pos,'VEC3',34962,{min:bounds.min.toArray(),max:bounds.max.toArray()});
      const indices=accessor(new Uint32Array(faces.flat()),'SCALAR',34963);
      doc.materials.push({pbrMetallicRoughness:{baseColorFactor:[...p.material.color.toArray(),1],metallicFactor:0,roughnessFactor:0.55},doubleSided:true});
      doc.meshes.push({name,primitives:[{attributes:{POSITION},indices,material:i}]});
      doc.nodes.push({mesh:i,name});doc.scenes[0].nodes.push(i);
    });
    doc.buffers.push({byteLength:length});
    const json=encode(JSON.stringify(doc)),pad=new Uint8Array((4-json.length%4)%4).fill(32);
    const n=json.length+pad.length;
    return new Blob([new Uint32Array([0x46546c67,2,28+n+length,n,0x4e4f534a]),json,pad,new Uint32Array([length,0x004e4942]),...chunks],{type:'model/gltf-binary'});
  }

  const button=document.createElement('button');
  button.type='button';
  button.id='download-shell';
  button.textContent='Download shell';
  const dialog=document.createElement('dialog');
  dialog.id='shell-export';
  dialog.setAttribute('aria-labelledby','export-title');
  dialog.innerHTML='<form method="dialog"><h2 id="export-title">Download shell</h2><button aria-label="Close">×</button></form>'+
    '<h3>Original V2 · CAD</h3><a download="SophiKart-V2.step" data-file="step" href="./viewer/SophiKart-V2.step">STEP · Editable solids for Fusion</a>'+
    '<p>41 panels in the original CAD coordinates. Slider changes and Fusion design history are excluded.</p>'+
    '<h3>Current settings · Mesh</h3><p id="export-size"></p>'+
    '<button type="button" data-file="3mf">3MF · Separate panels with colours</button>'+
    '<button type="button" data-file="glb">GLB · Colour 3D model</button>'+
    '<button type="button" data-file="obj">OBJ · Named panel meshes</button>'+
    '<button type="button" data-file="stl">STL · Complete shell</button>'+
    '<button type="button" data-file="zip">ZIP · Individual STLs and settings</button>'+
    '<p>All panels are included in assembly position. Import STL and OBJ in millimetres. Check fit and mesh integrity before printing.</p><output role="status"></output>';
  dialog.querySelector('a').onclick=()=>dialog.close();
  root.querySelector('.stage-top').append(button);
  document.body.append(dialog);
  const status=dialog.querySelector('output');
  const dimensions=()=>root.querySelector('#v2-size').textContent;
  button.onclick=()=>{
    dialog.querySelector('#export-size').textContent=panels.length+' panels · '+dimensions()+' mm overall';
    status.textContent='';
    dialog.showModal();
  };
  for(const choice of dialog.querySelectorAll('button[data-file]')){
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
          if(ext==='3mf')blob=threeMF(records);
          else if(ext==='obj')blob=obj(records);
          else if(ext==='glb')blob=glb();
          else {
          const files=panels.map((p,i)=>[records[i].file,stl([p])]);
          files.push(['settings.json',encode(JSON.stringify({units:'mm',up:'Z',settings,panels:records},null,2))]);
          blob=archive(files);
          }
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
