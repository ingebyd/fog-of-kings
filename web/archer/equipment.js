import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {agedBrass} from '../hussar/finish.js'

const V=T.Vector3
const tau=2*Math.PI

function hideGrain(){
  const size=256,pixels=new Uint8Array(size*size*4)
  let seed=1683
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    const light=184+50*seed/4294967296+12*Math.sin(tau*x/32+2*Math.sin(tau*y/64))
      +10*Math.cos(tau*(x+2*y)/32)
    pixels.set([light,light,light,255],(x+y*size)*4)
  }
  const map=new T.DataTexture(pixels,size,size)
  map.wrapS=map.wrapT=T.RepeatWrapping
  map.generateMipmaps=true
  map.minFilter=T.LinearMipmapLinearFilter
  map.magFilter=T.LinearFilter
  map.needsUpdate=true
  return map
}

// Keep the bow and belt equipment independent from the skinned coat.
// Batch the fittings by finish so each material costs one draw per formation.
export function archeryKit(env,bow,quiver,place){
  const parts=new Map()
  function mount(socket){
    for(const [mat,pieces] of parts)place(mergeGeometries(pieces),mat,null,socket)
    parts.clear()
  }
  const finish=(color,roughness=.59,metalness=.04)=>new T.MeshStandardMaterial({
    color,roughness,metalness,envMap:env,envMapIntensity:.47
  })
  const horn=finish(0x422018,.47),leather=finish(0x71422c,.76)
  leather.map=leather.bumpMap=hideGrain()
  leather.bumpScale=.00034
  const brass=agedBrass(finish(0xd3a259,.5,.64))
  const bone=finish(0xe0cca4),reed=finish(0x976133)
  const thread=finish(0x452224,.8)
  let frame=bow
  function add(m,g){
    if(!parts.has(m))parts.set(m,[])
    const part=g.index?g.toNonIndexed():g
    parts.get(m).push(part.applyMatrix4(frame))
  }
  function rod(m,a,b,r,end=r,n=12){
    const d=b.clone().sub(a)
    const g=new T.CylinderGeometry(end,r,d.length(),n)
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new V(0,1,0),d.normalize()))
    add(m,g.translate(...a.clone().lerp(b,.5).toArray()))
  }
  function wire(m,r,points,n=points.length*2){
    add(m,new T.TubeGeometry(new T.CatmullRomCurve3(points),n,r,6))
  }
  function stud(m,x,y,z,r){
    add(m,new T.SphereGeometry(r,10,6).translate(x,y,z))
  }

  // Tapered, flattened limbs with curved rigid tips and a thin gold inlay.
  const spine=new T.CatmullRomCurve3([
    [0,29,9],[0,48,9.8],[-6,72,8.2],[-8,98,7.3],[1,139,6.4],
    [24,185,6],[60,222,5.3],[84,249,5.5],[93,268,5.2],[99,292,4.2],[97,300,3]
  ].map(a=>new V(...a)))
  for(const sign of [-1,1]){
    function at(t,u=0,v=0){
      const p=spine.getPoint(t),d=spine.getTangent(t)
      const w=T.MathUtils.lerp(9,4,T.MathUtils.smoothstep(t,.25,.94))
      return new V(p.x+u*d.y*p.z,sign*(p.y-u*d.x*p.z),v*w)
    }
    function limb(m,start,end,count,scale=1){
      const pos=[],indices=[],n=14
      for(let i=0;i<=count;i++)for(let j=0;j<n;j++){
        const a=tau*j/n
        const p=at(T.MathUtils.lerp(start,end,i/count),scale*Math.cos(a),scale*Math.sin(a))
        pos.push(...p.toArray())
        if(i===count)continue
        const k=i*n+j,b=i*n+(j+1)%n
        indices.push(k,k+n,b,b,k+n,b+n)
      }
      if(sign<0)indices.reverse()
      const g=new T.BufferGeometry()
      g.setAttribute('position',new T.Float32BufferAttribute(pos,3))
      g.setAttribute('uv',new T.Float32BufferAttribute(new Float32Array(pos.length/3*2),2))
      g.setIndex(indices)
      g.computeVertexNormals()
      add(m,g)
    }
    limb(horn,0,.785,46)
    limb(bone,.785,1,16)
    stud(bone,...at(1).toArray(),3.6)
    wire(thread,1.14,[new V(103,sign*283,0),new V(103,sign*292,0),
      new V(99,sign*293,4),new V(95,sign*292,0),new V(99,sign*293,-4),new V(103,sign*292,0)])
    for(const t of [.067,.111,.34,.56,.724,.783,.947])limb(brass,t-.006,t+.006,3,1.085)
    for(const side of [-1,1]){
      wire(brass,.59,Array.from({length:42},(_,i)=>at(.09+i*.016,.01,side)))
      for(const t of [.18,.24,.42,.48,.635]){
        for(const dir of [-1,1])wire(brass,.82,[at(t-.025,0,side),at(t,dir*.51,side*.88),at(t+.025,0,side)])
      }
    }
    rod(brass,new V(0,sign*28,0),new V(0,sign*34,0),10.5)
  }
  rod(thread,new V(0,-30,0),new V(0,30,0),9.45,9.45,24)
  wire(leather,.74,Array.from({length:182},(_,i)=>new V(9.36*Math.cos(i*.57),i*.309-28,9.36*Math.sin(i*.57))),260)
  rod(bone,new V(103,-292,0),new V(103,292,0),.86,.86,8)
  for(const [lo,hi] of [[-292,-254],[-31,45],[254,292]])rod(thread,new V(103,lo,0),new V(103,hi,0),1.12)
  mount("left")
  if(!quiver)return

  // Slung quiver. The lip, lining and arrows are visible from above.
  const width=1.34,depth=.56
  frame=quiver.clone().scale(new V(width,1,depth))
  const up=y=>new V(0,y,0)
  const radius=y=>23+y/30
  function sleeve(m,y,h,extra=0){
    add(m,new T.CylinderGeometry(radius(y+h)+extra,radius(y)+extra,h,40,1,true).translate(0,y+h/2,0))
  }
  sleeve(leather,0,269)
  rod(brass,up(0),up(7),24,24.25,40)
  for(const [y,h,m] of [[11,4,horn],[18,2,brass],[231,2,brass],[235,19,horn],[255,3,brass],[259,11,leather]]){
    sleeve(m,y,h,1)
  }
  const lining=finish(0x28170f,.95)
  lining.side=T.DoubleSide
  sleeve(lining,201,69,-2)
  rod(lining,up(199),up(202),28,28,32)
  add(brass,new T.TorusGeometry(31,2.2,8,36).rotateX(Math.PI/2).translate(0,270,0))
  function onHide(y,a,lift=.2){
    const r=radius(y)+lift
    return new V(r*Math.sin(a),y,r*Math.cos(a))
  }
  for(const a of [0,Math.PI]){
    for(const side of [-1,1]){
      wire(horn,1.35,[20,84,148,230].map(y=>onHide(y,a+side*1.15)))
      wire(brass,.65,[20,84,148,230].map(y=>onHide(y,a+side*1.04)))
    }
    wire(brass,.95,Array.from({length:35},(_,i)=>onHide(30+5.4*i,a+.18*Math.sin(i*.47))))
    for(let j=0;j<8;j++){
      const y=35+j*21,d=j%2?-1:1
      const s=a+.18*Math.sin((y-30)*.087)
      wire(brass,.9,[onHide(y,s),onHide(y+8,a+d*.6),onHide(y+21,a+d*.73),onHide(y+10,a+d*.29),onHide(y,s)])
    }
    for(let j=-2;j<=2;j++)stud(brass,...onHide(244,a+j*.47,1).toArray(),2.1)
  }
  // From the two studs on the back of the case to the curved belt in body space.
  frame=quiver
  const toCase=quiver.clone().invert()
  for(const side of [-1,1]){
    const anchor=new V(side*29,248,-12)
    const belt=(side<0?new V(-.074,.585,.012):new V(-.046,.585,.051)).applyMatrix4(toCase)
    const along=belt.clone().sub(anchor)
    const across=along.clone().cross(new V(0,0,1)).normalize()
    const strap=new T.BoxGeometry(13,along.length(),3.6)
    along.normalize()
    strap.applyMatrix4(new T.Matrix4().makeBasis(across,along,across.clone().cross(along))
      .setPosition(anchor.clone().lerp(belt,.5)))
    add(leather,strap)
    stud(brass,...anchor.toArray(),4)
    stud(brass,...anchor.clone().lerp(belt,.82).toArray(),3.7)
  }
  for(let i=0;i<9;i++){
    const a=i*2.4
    const end=new V((i-4)*11,379+(i*13)%21,i%2?9:-8)
    const axis=end.clone().sub(up(12)).normalize()
    const point=d=>end.clone().addScaledVector(axis,-d)
    rod(reed,point(142),end,2.2,2.05,9)
    rod(thread,point(61),point(55),2.48)
    rod(thread,point(9),point(4),2.43)
    rod(bone,point(4),point(-1),2.45)
    for(let j=0;j<3;j++){
      const angle=a+j*tau/3
      const radial=new V(Math.sin(angle),0,Math.cos(angle)).projectOnPlane(axis).normalize()
      const side=axis.clone().cross(radial)
      const f=new T.Shape([new T.Vector2(1,-56),new T.Vector2(9,-24),
        new T.Vector2(9,-13),new T.Vector2(1,-9)])
      const g=new T.ExtrudeGeometry(f,{depth:.65,bevelEnabled:false})
      g.applyMatrix4(new T.Matrix4().makeBasis(radial,axis,side).setPosition(end))
      add(bone,g)
      for(const d of [16,20,24,28,32,36,40,44]){
        const tip=point(d).addScaledVector(radial,Math.min(8.8,(56-d)*.25+1))
        rod(reed,point(d-4).addScaledVector(radial,2),tip,.36,.26,4)
      }
    }
  }
  mount("torso")
  const inv=bow.clone().invert(),q=quiver.clone().invert()
  const arc=new T.Box3(new V(-21,-304,-14),new V(110,304,14))
  const caseBox=new T.Box3(new V(-54,0,-20),new V(54,402,20))
  return ray=>ray.clone().applyMatrix4(inv).intersectsBox(arc)||ray.clone().applyMatrix4(q).intersectsBox(caseBox)
}
