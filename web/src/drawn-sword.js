import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {polish} from './spear.js?v=6'
import {gripNovgorod,moveGuard,onNovgorodHilt} from './novgorod-grip.js?v=2'

const {smoothstep}=T.MathUtils
const pitch=T.MathUtils.degToRad(10)

// Centre the grip before pitching the blade so the fist stays fixed.
function swordPose(novgorod){
  return new T.Matrix4().makeTranslation(...(novgorod?[141,447,45]:[137,477,42]))
    .multiply(new T.Matrix4().makeRotationX(-pitch))
    .multiply(new T.Matrix4().makeRotationY(Math.PI/2))
    .multiply(new T.Matrix4().makeRotationZ(Math.PI/2))
    .multiply(new T.Matrix4().makeTranslation(0,55,0))
}

// Below the web of the thumb the open glove has a gap at z=68..69 mm.
// Use that gap between the two fingertips, then blend across the palm.
function thumbWeight(x,y,z){
  const web=smoothstep(y,475,490)
  return smoothstep(z,68-18*web,69-3*web)*(1-smoothstep(x,139,150))*(1-smoothstep(y,484,505))
}
function thumbCurl(y){
  return 4+6.75*smoothstep(y,470,484)
}

// Coordinates are millimetres in the mounted Crusader's bind pose.
export function closeFingers(x,y,z){
  if(y>=505 || y<424 || x<115 || z<4)return
  const wrap=thumbWeight(x,y,z)
  const bend=(1-wrap)*smoothstep(481-y,0,60)
  return [x-14*bend-thumbCurl(y)*wrap,y+29*bend+1.5*wrap,z+7*bend-3*wrap]
}

export function onHilt(x,y,z){
  const depth=.54*x+.84*z
  return y>596 && y<685 && depth>74 && depth<99 &&
    (y<609 ? x>32 && x<123 : x>56 && x<94)
}

// Remove the sheathed hilt before generating either LOD. Keep the original
// vertex IDs used by the mail and shield arm.
function freeHand(geometry,novgorod){
  const remove=novgorod?onNovgorodHilt:onHilt
  const {position:p,normal:n,tangent:t}=geometry.attributes
  const indices=geometry.index.array,keep=[]
  const a=new T.Vector3(),b=new T.Vector3(),c=new T.Vector3()
  for(let i=0;i<indices.length;i+=3){
    a.fromBufferAttribute(p,indices[i])
    b.fromBufferAttribute(p,indices[i+1])
    c.fromBufferAttribute(p,indices[i+2])
    a.add(b).add(c).multiplyScalar(1000/3)
    if(!remove(a.x,a.y,a.z))keep.push(indices[i],indices[i+1],indices[i+2])
  }
  geometry.setIndex(keep)
  if(novgorod)return gripNovgorod(geometry,pitch)
  for(let i=0;i<p.count;i++){
    const x=p.getX(i)*1000,y=p.getY(i)*1000,z=p.getZ(i)*1000
    const pos=closeFingers(x,y,z)
    if(!pos)continue
    p.setXYZ(i,...pos.map(k=>k*.001))
    const wrap=thumbWeight(x,y,z)
    const bend=-1.05*smoothstep(481-y,0,53)
    const curlAt=h=>thumbCurl(h)*thumbWeight(x,h,z)
    const angle=bend*(1-wrap)+Math.atan(curlAt(y+.5)-curlAt(y-.5))
    for(const attr of [n,t]){
      a.fromBufferAttribute(attr,i).applyAxisAngle(axis,angle)
      attr.setXYZ(i,a.x,a.y,a.z)
    }
  }
}

const axis=new T.Vector3(0,0,1)
function blade(){
  const pos=[],tint=[],uv=[],finish=[]
  // Two bevels and a shallow fuller on each face taper to a single point.
  const section=[[-1,0],[-.85,.42],[-.4,1],[-.27,.69],[.27,.69],[.4,1],[.85,.42],[1,0]]
  const stations=[[0,15,3.7],[34,15,3.7],[295,10,2.8],[370,7.8,2],[409,4,1],[428,0,0]]
  for(const side of [-1,1])for(let f=0;f<7;f++){
    const edge=f===0||f===6
    const color=new T.Color([0xfafaff,0xc3c7cc,0xa0a7ad,0x969da5,0xa0a7ad,0xc3c7cc,0xfafaff][f])
    for(let i=1;i<stations.length;i++){
      for(const v of [0,1,2,2,1,3]){
        const [y,w,d]=stations[i-1+(v>>1)]
        const [u,h]=section[f+(v%2)]
        pos.push(side*u*w,y,side*h*d)
        tint.push(color.r,color.g,color.b)
        uv.push(.5+u*.15,y/122)
        finish.push(edge?2:1)
      }
    }
  }
  return facetedMetal(pos,tint,uv,finish)
}

function facetedMetal(pos,tint,uv,finish){
  const g=new T.BufferGeometry()
  for(const [key,data,count] of [['position',pos,3],['color',tint,3],['uv',uv,2],['finish',finish,1]])
    g.setAttribute(key,new T.Float32BufferAttribute(data,count))
  g.computeVertexNormals()
  return g
}

// Each station describes one section of the curved guard in millimetres:
// distance from centre, sweep toward the blade, half-width and half-depth.
function crossguard(){
  const brass=0xb17a36, gold=0xe6ba70, shadow=0x4e4034
  const stations=[
    [0,0,10,8],[11,0,8,7],[17,.5,6.4,6],[26,2,5,5],
    [34,4.5,4.6,4.5],[41,7.5,5,4.7],[43,8.5,5.4,5,shadow],
    [44,9,6.7,6,gold],[46,10,7,6,brass],[47,10.5,6,5,shadow],
    [54,14,8.4,6.4],[57,15,8.8,6.6,brass],[59,16,7,5,gold]
  ]
  const section=[[1,-.48],[1,.48],[.67,.9],[.11,1],[-.11,1],[-.67,.9]]
  const ring=section.concat(section.map(([y,z])=>[-y,-z]))
  const colours=[0x878583,0xd4d1c9,0x686970,brass,0x787981,0xe4ded3]
  const pos=[],tint=[],uv=[],finish=[]
  function vertex([x,y,w,d],[a,b],color,side){
    pos.push(side*x,y+a*w,b*d)
    uv.push(.5+side*x/120,.5+(y+a*w+b*d)/100)
    const c=new T.Color(color)
    tint.push(c.r,c.g,c.b)
    finish.push(color===gold || color===brass || color===shadow ? 0 : 1)
  }
  for(const side of [-1,1]){
    for(let j=0;j<ring.length;j++){
      const a=ring[j],b=ring[(j+1)%ring.length]
      for(let i=1;i<stations.length;i++){
        const color=stations[i][4]??colours[j%6]
        for(const k of side===1?[0,1,2,2,1,3]:[0,2,1,2,3,1])
          vertex(stations[i-1+(k>>1)],k%2?b:a,color,side)
      }
      const end=stations.at(-1)
      for(const p of side===1?[[0,0],a,b]:[[0,0],b,a])vertex(end,p,brass,side)
    }
  }
  return facetedMetal(pos,tint,uv,finish)
}

function orderCross(){
  const shape=new T.Shape()
  shape.moveTo(-4,8)
  shape.quadraticCurveTo(0,7,4,8)
  shape.quadraticCurveTo(0,0,8,4)
  shape.quadraticCurveTo(7,0,8,-4)
  shape.quadraticCurveTo(0,0,4,-8)
  shape.quadraticCurveTo(0,-7,-4,-8)
  shape.quadraticCurveTo(0,0,-8,-4)
  shape.quadraticCurveTo(-7,0,-8,4)
  shape.quadraticCurveTo(0,0,-4,8)
  return new T.ExtrudeGeometry(shape,{depth:.4,curveSegments:4,bevelSize:.22,bevelThickness:.2,bevelSegments:1})
}

export function swordGeometry(novgorod=false){
  const parts=[blade()]
  const gilt=0xc99047,light=0xecc67a,steel=0xc3c5cb,dark=0x37201b
  function add(g,color,x,y,z,rx=0,ry=0,rz=0){
    if(g.index)g=g.toNonIndexed()
    g.rotateX(rx).rotateY(ry).rotateZ(rz).translate(x,y,z)
    const count=g.attributes.position.count,colors=new Float32Array(count*3)
    const tint=new T.Color(color)
    for(let i=0;i<count;i++)tint.toArray(colors,3*i)
    g.setAttribute('color',new T.BufferAttribute(colors,3))
    g.setAttribute('finish',new T.Float32BufferAttribute(new Float32Array(count),1))
    parts.push(g)
  }
  function band(y,r,h,color){
    add(new T.CylinderGeometry(r,r,h,20),color,0,y,0)
  }
  band(-46,9,86,dark)
  for(let i=0;i<16;i++)band(-9-i*4.6,9.45,3.9,i%2?0x523027:0x613a29)
  for(const y of [-83,-8]){
    band(y,10.5,5,gilt)
    band(y,11,1.4,light)
  }
  if(!novgorod){
    parts.push(crossguard())
    add(new T.CylinderGeometry(13,13,16,8),0x554537,0,0,0,Math.PI/2)
    for(const sign of [-1,1]){
      for(const [z,r1,r2,h,tint] of [[8,13.5,14,2,gilt],[9.5,12,13.5,1,light],
        [10.1,11.5,11.5,.4,0x4c3c31],[10.4,10.6,11,1,0xd7cdb5]])
        add(new T.CylinderGeometry(r1,r2,h,8),tint,0,0,sign*z,sign*Math.PI/2)
      add(orderCross(),0x960f1d,0,0,sign*11,0,sign===1?0:Math.PI)
    }
  }
  const pommel=-97
  for(const sign of [-1,1]){
    add(new T.CylinderGeometry(11.8,13,3,24),light,0,pommel,sign*8,sign*Math.PI/2)
    add(new T.CylinderGeometry(10,10,1,24),gilt,0,pommel,sign*10,Math.PI/2)
    for(let i=0;i<4;i++)add(new T.BoxGeometry(17,1.6,1),light,0,pommel,sign*10.6,0,0,i*Math.PI/4)
  }
  add(new T.CylinderGeometry(15,15,15,24),steel,0,pommel,0,Math.PI/2)
  band(pommel-15,4,3,gilt)
  const sword=mergeGeometries(parts).applyMatrix4(swordPose(novgorod))
  parts.length=0
  // Rolled lip, dark lining and gilt ferrule around the empty scabbard.
  if(novgorod){
    for(const [y,r,h,c] of [[580,17.5,11,0x71513a],[584,18.5,4,gilt],[586,15,2,0x180f0b]])
      add(new T.CylinderGeometry(r,r,h,32).scale(1,1,.70),c,92,y,65,0,.747,.127)
  }else{
    for(const [y,r,h,c] of [[593,18,11,steel],[598,19,3,gilt],[600,16,2,0x170f0d]])
      add(new T.CylinderGeometry(r,r,h,32).scale(1,1,.58),c,79,y,50,0,.57)
  }
  return mergeGeometries([sword,...parts]).scale(.001,.001,.001)
}

export function drawSword(model,body,novgorod,iron){
  freeHand(body.geometry,novgorod)
  const weapon=new T.Group()
  weapon.name='Drawn sword'
  if(novgorod){
    const guard=model.getObjectByName('Guard').clone()
    for(const part of guard.children)
      part.geometry=(part.geometry.userData.detail??part.geometry).clone()
    moveGuard(guard,swordPose(true))
    weapon.add(...guard.children)
  }
  const m=new T.MeshStandardMaterial({vertexColors:true,metalness:.62,roughness:.36,
    envMap:body.material.envMap,envMapIntensity:.68,normalMap:iron})
  m.onBeforeCompile=polish
  m.name='Guard.DrawnSword'
  const blade=new T.Mesh(swordGeometry(novgorod),m)
  blade.castShadow=blade.receiveShadow=true
  weapon.add(blade)
  model.add(weapon)
  return weapon
}
