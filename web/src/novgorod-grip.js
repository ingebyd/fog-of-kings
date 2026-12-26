import * as T from 'three'

const {smoothstep,lerp}=T.MathUtils
const centre=new T.Vector3(91,593,65)
const up=new T.Vector3(-.128,1,.024).normalize()
const span=new T.Vector3().crossVectors(up,new T.Vector3(.68,0,.734)).normalize()
const face=new T.Vector3().crossVectors(span,up)
const fromBelt=new T.Matrix4().makeBasis(span,up,face).setPosition(centre).invert()
const local=new T.Vector3()

// Match the mounting frame in tools/regalia/novgorod.go, including the
// cast core under the separate guard. The belt lies behind this cut.
export function onNovgorodHilt(x,y,z){
  if(y<568 || y>686 || x<35 || z<19)return false
  const p=local.set(x,y,z).applyMatrix4(fromBelt)
  if(p.y>6)return p.y<91 && Math.abs(p.x)<20 && Math.abs(p.z)<12
  return p.y> -11-.003*p.x*p.x && Math.abs(p.x)<52 && Math.abs(p.z)<11
}

// Turn the original brushed steel and brass quillons as a rigid unit.
export function moveGuard(guard,pose){
  const m=new T.Matrix4().makeRotationX(Math.PI).multiply(fromBelt)
  m.premultiply(pose)
  m.elements[12]*=.001
  m.elements[13]*=.001
  m.elements[14]*=.001
  guard.traverse(o=>{if(o.isMesh)o.geometry.applyMatrix4(m)})
}

// Below the cuff the leather glove is separate from the kaftan. Below
// the thumb web the thumb is also separate. Join duplicates at UV seams
// before following either connected component.
function component(p,index,limit,seed){
  const parent=new Map(),seams=new Map()
  function root(i){
    let j=i
    while(parent.get(j)!==j)j=parent.get(j)
    parent.set(i,j)
    return j
  }
  let start,nearest=Infinity
  const v=new T.Vector3()
  for(let i=0;i<p.count;i++){
    if(p.getX(i)<.106 || p.getY(i)<.4 || p.getY(i)>=limit || p.getZ(i)<.005)continue
    v.fromBufferAttribute(p,i)
    const key=v.toArray().join(',')
    parent.set(i,seams.get(key)??i)
    seams.set(key,i)
    const distance=v.distanceToSquared(seed)
    if(distance<nearest){nearest=distance;start=i}
  }
  for(let i=0;i<index.length;i+=3){
    const a=index[i],b=index[i+1],c=index[i+2]
    if(!parent.has(a) && !parent.has(b) && !parent.has(c))continue
    for(const [j,k] of [[a,b],[b,c],[c,a]])
      if(parent.has(j) && parent.has(k))parent.set(root(j),root(k))
  }
  const id=root(start)
  return new Set([...parent.keys()].filter(i=>root(i)===id))
}

export function gripNovgorod(geometry,pitch){
  const {position:p,normal:n,tangent:t}=geometry.attributes
  const hand=component(p,geometry.index.array,.496,new T.Vector3(.151,.444,.06))
  const thumb=component(p,geometry.index.array,.465,new T.Vector3(.147,.45,.081))
  const v=new T.Vector3(),turn=new T.Euler()
  const c=Math.cos(pitch),s=Math.sin(pitch)
  for(const i of hand){
    const x=p.getX(i)*1000,y=p.getY(i)*1000,z=p.getZ(i)*1000
    // Work in the plane of the palm, with the four knuckles along Z.
    const dx=(x-141)*Math.cos(1)-(z-45)*Math.sin(1)
    const dz=(x-141)*Math.sin(1)+(z-45)*Math.cos(1)
    const wrist=1-smoothstep(y,457,496),curl=1-smoothstep(y,448,476)
    const radius=Math.max(9.8,17+.75*(dx-4+.024*dz*dz+.15*Math.max(0,435-y)))
    const angle=(Math.min(y,464)-447)*.056
    // Blend the thumb into the palm above the web. Keep the inside of
    // the palm tangent to the leather wrap as the fingers bend.
    const opposed=lerp(thumb.has(i)?1:0,smoothstep(-dx,8,19),smoothstep(y,451,465))
    const u=lerp(dx,lerp(radius*Math.cos(angle),-17+(dx+19)*.68,opposed),curl)
    const rise=lerp(y-447,lerp(radius*Math.sin(angle),(y-450)*.9,opposed),curl)
    const h=y>447?Math.max(rise,Math.sqrt(Math.max(0,100-u*u))):rise
    const w=lerp(dz,3+.82*dz,curl*opposed)
    p.setXYZ(i,lerp(x,141+u,wrist)*.001,lerp(y,447+h*c+w*s,wrist)*.001,lerp(z,45+w*c-h*s,wrist)*.001)
    turn.set(-pitch*wrist,-wrist,(1-opposed)*angle*curl,'XZY')
    for(const attr of [n,t]){
      v.fromBufferAttribute(attr,i).applyEuler(turn)
      attr.setXYZ(i,v.x,v.y,v.z)
    }
  }
}
