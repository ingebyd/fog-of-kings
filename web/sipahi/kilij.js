import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

const V=T.Vector3
// X points towards the spine, Y along the grip. The back steps out at
// the yelman, then both bevels taper to a single point.
export function spine(t){
  return new V(.106*t**2.55,.046+.398*t,0)
}

export function blade(){
  const points=[],indices=[]
  const steps=64, facets=8
  for(let j=0;j<steps;j++){
    const t=j/steps,p=spine(t)
    const taper=1-T.MathUtils.smoothstep(t,.73,1)*t
    const w=.011*taper
    const back=w*(1+.64*T.MathUtils.smoothstep(t,.63,.66))
    const section=[[-w,0],[-.24*w,.0029],[.23*w,.0022],[back,.003],[back,0],[back,-.003],[.23*w,-.0022],[-.24*w,-.0029]]
    for(const [x,z] of section)points.push(p.x+x,p.y,z*taper)
    for(let k=0;k<facets;k++){
      const a=facets*j+k,b=facets*j+(k+1)%facets
      if(j===steps-1)indices.push(a,b,facets*steps)
      else indices.push(a,b,b+facets,a,b+facets,a+facets)
    }
  }
  points.push(...spine(1).toArray())
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(points,3))
  g.setIndex(indices)
  const bevels=g.toNonIndexed()
  bevels.computeVertexNormals()
  return bevels
}

export function kilij(env,brass,frame,place){
  const steel=new T.MeshStandardMaterial({color:0xc1c9d0,metalness:.8,roughness:.36,envMap:env,envMapIntensity:.53,side:T.DoubleSide})
  const horn=new T.MeshStandardMaterial({color:0x331f18,metalness:.04,roughness:.59})
  const parts=[]
  const cast=(outline,depth,b)=>{
    const shape=new T.Shape(outline.map(p=>new T.Vector2(...p)))
    return new T.ExtrudeGeometry(shape,{depth,bevelSize:b,bevelThickness:b,bevelSegments:3})
      .translate(0,0,-depth/2).scale(.001,.001,.001)
  }
  const lobes=[[-52,43],[-20,41],[-11,39],[0,34],[11,39],[20,41],[52,43]]
  parts.push(cast([...lobes,...lobes.map(([x,y])=>[-x,90-y])],6,1))
  parts.push(cast([[-10,45],[0,70],[10,45],[0,30]],10,1.5))
  const handle=cast([[-6,39],[6,39],[6,-31],[15,-43],[12,-50],[2,-53],[-7,-48],[-9,-37],[-6,-15]],11,2)
  for(const s of [-1,1]){
    parts.push(new T.SphereGeometry(.0064,14,10).translate(s*.051,.045,0))
    parts.push(new T.CylinderGeometry(.009,.009,.003,16).translate(0,s*.035,0))
    for(const [x,y,r] of [[.003,-.044,.004],[0,-.019,.002],[0,.018,.002],[0,.045,.005]]){
      parts.push(new T.SphereGeometry(r,10,7).scale(1,1,.45).translate(x,y,s*.007))
    }
  }
  place(mergeGeometries(parts.map(p=>p.index?p.toNonIndexed():p)).applyMatrix4(frame),brass)
  place(handle.applyMatrix4(frame),horn)
  place(blade().applyMatrix4(frame),steel)
  const path=[0,.33,.66,1].map(t=>spine(t).applyMatrix4(frame))
  return ray=>path.slice(1).some((point,i)=>ray.distanceSqToSegment(path[i],point)<.0008)
}
