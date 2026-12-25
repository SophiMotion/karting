/* Mesh distances in millimetres. Runs off the render thread on GitHub Pages. */
function clearanceEngine(THREE, send) {
  const V = THREE.Vector3, Triangle = THREE.Triangle, Box = THREE.Box3;
  const point = new V(), onRay = new V(), onEdge = new V();
  function triangle(a,b,c) {
    const t = new Triangle(a,b,c);
    t.box = new Box().setFromPoints([a,b,c]);
    t.mid = t.getMidpoint(new V());
    t.edges = [[a,b],[b,c],[c,a]].map(([p,q]) => {
      const dir = q.clone().sub(p);
      return {ray:new THREE.Ray(p,dir.clone().normalize()), end:q, length2:dir.lengthSq()};
    });
    return t;
  }
  function tree(faces) {
    const box = new Box();
    for (const f of faces) box.union(f.box);
    if (faces.length <= 4) return {box,faces};
    const d = box.getSize(new V());
    const axis = d.x>d.y && d.x>d.z?'x':d.y>d.z?'y':'z';
    faces.sort((a,b)=>a.mid[axis]-b.mid[axis]);
    const half = faces.length>>1;
    return {box,left:tree(faces.slice(0,half)),right:tree(faces.slice(half)),size:d.lengthSq()};
  }
  function build(parts) {
    const faces=[];
    for (const {v,f,name,split} of parts) {
      const points=[];
      for (let i=0;i<v.length;i+=3) points.push(new V().fromArray(v,i));
      for (let i=0;i<f.length;i+=3) {
        const t=triangle(points[f[i]],points[f[i+1]],points[f[i+2]]);
        if(name) t.panel=name;
        if(split) t.lifts=[f[i],f[i+1],f[i+2]].map(j=>j>=split?70:0);
        if(t.getArea()>1e-9) faces.push(t);
      }
    }
    return tree(faces);
  }
  function lower(a,b) {
    const x=Math.max(0,a.min.x-b.max.x,b.min.x-a.max.x);
    const y=Math.max(0,a.min.y-b.max.y,b.min.y-a.max.y);
    const z=Math.max(0,a.min.z-b.max.z,b.min.z-a.max.z);
    return x*x+y*y+z*z;
  }
  function distance(a,b,limit,hit) {
    let best=limit*limit;
    function save(wheel,panel,t,u){
      best=wheel.distanceToSquared(panel);
      hit.wheel=wheel.toArray();
      hit.panel=panel.toArray();
      hit.name=u.panel;
      if(t.lifts){
        const w=t.getBarycoord(wheel,new V());
        hit.rise=w.x*t.lifts[0]+w.y*t.lifts[1]+w.z*t.lifts[2];
      }
    }
    function test(t,u,edges) {
      for(const e of t.edges) {
        const p=e.ray.origin;
        if(e.ray.intersectTriangle(u.a,u.b,u.c,false,point) && point.distanceToSquared(p)<=e.length2+1e-9) {
          save(point,point,edges?t:u,edges?u:t); return;
        }
        if(u.closestPointToPoint(p,point).distanceToSquared(p)<best){
          if(edges)save(p,point,t,u);
          else save(point,p,u,t);
        }
        if(edges) for(const f of u.edges) {
          const sq=e.ray.distanceSqToSegment(f.ray.origin,f.end,onRay,onEdge);
          if(sq<best && onRay.distanceToSquared(p)<=e.length2 && onRay.distanceToSquared(onEdge)<best)
            save(onRay,onEdge,t,u);
        }
      }
    }
    function visit(x,y) {
      if(lower(x.box,y.box)>=best) return;
      if(x.faces && y.faces) {
        for(const t of x.faces) for(const u of y.faces) if(lower(t.box,u.box)<best) {
          test(t,u,true); test(u,t,false);
        }
      } else if(!x.faces && (y.faces || x.size>y.size)) {
        const first=lower(x.left.box,y.box)<lower(x.right.box,y.box);
        visit(first?x.left:x.right,y); visit(first?x.right:x.left,y);
      } else {
        const first=lower(x.box,y.left.box)<lower(x.box,y.right.box);
        visit(x,first?y.left:y.right); visit(x,first?y.right:y.left);
      }
    }
    visit(a,b);
    return Math.sqrt(best);
  }
  // The vertical sweep of each tyre triangle is a prism. Its end caps
  // and swept edges cover the boundary at every rise from 0 to 70 mm.
  function wheel(part,angle,rise,sweep) {
    const {v,f,pivot}=part;
    const a=angle*Math.PI/180, c=Math.cos(a), s=Math.sin(a);
    const verts=[], faces=Array.from(f), n=v.length/3;
    for(let i=0;i<v.length;i+=3) {
      const x=v[i]-pivot,y=v[i+1]+518.12752;
      verts.push(pivot?pivot+c*x-s*y:v[i],pivot?s*x+c*y-518.12752:v[i+1],v[i+2]+rise);
    }
    if(sweep) {
      const seen=new Set();
      for(let i=0;i<v.length;i+=3) verts.push(verts[i],verts[i+1],verts[i+2]+70);
      for(let i=0;i<f.length;i++) {
        faces.push(f[i]+n);
        const j=f[i], k=f[i%3===2?i-2:i+1], key=Math.min(j,k)*n+Math.max(j,k);
        seen.add(key);
      }
      for(const key of seen) {
        const j=Math.floor(key/n),k=key%n;
        faces.push(j,k,j+n,k,k+n,j+n);
      }
    }
    return build([{v:verts,f:faces,split:sweep?n:0}]);
  }
  let targets,wheels,version;
  function measure(angle,rise,sweep,mins,indices,hits) {
    for(const [index,part] of wheels.entries()) {
      if(sweep && !part.pivot && angle!==35) continue;
      const mesh=wheel(part,angle,rise,sweep);
      for(let i=0;i<2;i++) {
        const hit={angle,rise};
        const gap=distance(mesh,targets[i],mins[i],hit);
        if(gap<mins[i]) {
          mins[i]=gap;
          indices[i]=index;
          hits[i]=hit;
        }
      }
    }
    return mins;
  }
  function scan(id) {
    const mins=[Infinity,Infinity],indices=[],hits=[];
    let index=0;
    function next() {
      if(id!==version) return;
      const angle=(index%2?-1:1)*(35-Math.floor(index/2));
      measure(angle,0,true,mins,indices,hits);
      if(++index<71) setTimeout(next,0);
      else send({id,mins,indices,hits,sweep:true});
    }
    next();
  }
  return data=>{
    if(data.groups) {
      version=data.id;
      targets=data.groups.map(build);
      wheels=data.wheels;
      setTimeout(()=>scan(data.id),0);
    }
    const indices=[],hits=[];
    // The reference seat moves only when the shell geometry is rebuilt.
    let seatGap;
    if(data.seat){
      const seat=build([data.seat]);
      seatGap=distance(seat,targets[0],Infinity,{});
      seatGap=distance(seat,targets[1],seatGap,{});
    }
    if(data.id===version) send({id:version,seatGap,pose:data.pose,mins:measure(...data.pose,false,[Infinity,Infinity],indices,hits),indices,hits});
  };
}
if(typeof importScripts==='function') {
  importScripts('three.min.js');
  const handle=clearanceEngine(self.THREE,data=>self.postMessage(data));
  self.onmessage=e=>handle(e.data);
}
