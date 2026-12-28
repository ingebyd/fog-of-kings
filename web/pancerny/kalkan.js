import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

const radius=.148
// The grip is centred at the hand. A shallow dished back leaves room for
// the glove and has its own lining, independent of the coiled front.
export function kalkan(frame,texture,env,brass,place,{gilt=false}={}){
  const r=radius
  const weave=new T.MeshStandardMaterial({color:0xffffff,metalness:.035,roughness:.81,map:texture,bumpMap:texture,bumpScale:.00065})
  weave.color.multiplyScalar(gilt?1.32:1.15)
  const hide=new T.MeshStandardMaterial({color:0x512d1e,metalness:.025,roughness:.79})
  const steel=new T.MeshStandardMaterial({color:0x8c9195,metalness:.79,roughness:.39,envMap:env,envMapIntensity:.48})
  const pieces=new Map()
  function add(mat,geo){
    if(!pieces.has(mat))pieces.set(mat,[])
    pieces.get(mat).push(geo.index?geo.toNonIndexed():geo)
  }
  function ring(mat,at,width,z){
    add(mat,new T.TorusGeometry(at,width,8,80).translate(0,0,z))
  }
  function turned(mat,profile){
    add(mat,new T.LatheGeometry(profile.map(([x,y])=>new T.Vector2(x,y)),64).rotateX(Math.PI/2))
  }
  function pin(mat,x,y,z,size){
    add(mat,new T.SphereGeometry(size,10,7).scale(1,1,.59).translate(x,y,z))
  }
  const face=new T.RingGeometry(.036,r,96,48)
  const {position,uv}=face.attributes
  for(let i=0;i<position.count;i++){
    const x=position.getX(i),y=position.getY(i),t=Math.hypot(x,y)/r
    position.setZ(i,.05-.043*t*t+(gilt?.00012:.00055)*Math.cos(2*Math.PI*24*t))
    uv.setXY(i,.498+.484*x/r,.505+.49*y/r)
  }
  face.computeVertexNormals()
  add(weave,face)
  turned(hide,[[0,.038],[.04,.035],[.078,.026],[.12,.011],[r,-.002],[r,.008]])
  ring(hide,r-.001,.0052,.003)
  ring(hide,r-.01,.002,-.001)
  if(gilt){
    // Radially fluted umbo and two circles of brass studs.
    const profile=[[.048,.044],[.044,.05],[.041,.054],[.032,.067],[.018,.078],[.006,.083],[0,.084]]
    const dome=new T.LatheGeometry(profile.map(p=>new T.Vector2(...p)),120).rotateX(Math.PI/2)
    const p=dome.attributes.position
    for(let i=0;i<p.count;i++){
      const a=Math.atan2(p.getY(i),p.getX(i))
      const z=p.getZ(i)
      p.setZ(i,z+.0016*Math.cos(20*a)*Math.sin(Math.PI*(z-.044)/.04))
    }
    dome.computeVertexNormals()
    add(steel,dome)
    ring(brass,r-.001,.0025,.007)
    ring(brass,.046,.0027,.048)
    ring(brass,.057,.001,.044)
    pin(brass,0,0,.084,.006)
    for(let i=0;i<12;i++){
      const a=(i+.5)*Math.PI/6
      pin(brass,.052*Math.cos(a),.052*Math.sin(a),.045,.005)
      pin(brass,.101*Math.cos(a),.101*Math.sin(a),.03,.0036)
    }
  }else{
    turned(steel,[[.042,.045],[.037,.051],[.032,.061],[.022,.069],[.012,.073],[0,.074]])
    ring(brass,.0405,.0027,.048)
    ring(brass,.0355,.001,.054)
    for(let i=0;i<12;i++){
      const a=i*Math.PI/6
      pin(brass,.039*Math.cos(a),.039*Math.sin(a),.051,.0028)
      if(i%3===0)pin(brass,.073*Math.cos(a),.073*Math.sin(a),.038,.0045)
    }
  }
  // Leather-wrapped centre bar with riveted mounting pads.
  add(hide,new T.CylinderGeometry(.008,.008,.096,12))
  for(const sign of [-1,1]){
    const y=sign*.046
    add(hide,new T.BoxGeometry(.024,.019,.042).translate(0,y,.014))
    add(brass,new T.CylinderGeometry(.009,.009,.006,12).translate(0,sign*.038,0))
    pin(brass,0,y,-.007,.004)
  }
  for(const [mat,parts] of pieces)place(mergeGeometries(parts).applyMatrix4(frame),mat)
  const inverse=frame.clone().invert()
  const bounds=new T.Sphere(new T.Vector3(0,0,.03),r)
  return ray=>ray.clone().applyMatrix4(inverse).intersectsSphere(bounds)
}
