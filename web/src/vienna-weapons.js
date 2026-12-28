import * as T from 'three'
import {archeryKit} from '../archer/equipment.js?v=table'
import {agedBrass} from '../hussar/finish.js'

const half=Math.PI/2
function add(parent,g,m,x=0,y=0,z=0){
  const part=new T.Mesh(g,m)
  part.position.set(x,y,z)
  part.castShadow=part.receiveShadow=true
  parent.add(part)
  return part
}

// The fuller and cutting edge share the same taper and meet at one point.
function shashka(root,envMap){
  const brass=agedBrass(new T.MeshStandardMaterial({color:0xf2b854,metalness:.72,roughness:.36,envMap}))
  const horn=new T.MeshStandardMaterial({color:0x311a12,roughness:.39,envMap,envMapIntensity:.31})
  const steel=new T.MeshStandardMaterial({metalness:.78,roughness:.31,vertexColors:true,envMap,envMapIntensity:.82})
  const shape=[[-1,0],[-.45,.029],[-.08,.035],[.12,.024],[.45,.023],[.63,.035],[.93,.032],[1,.021]]
  const section=shape.concat(shape.slice(1).reverse().map(([x,z])=>[x,-z]))
  const tones=[0xf7f7ed,0xb6c2c7,0x82939e,0x65747a,0xc9d2d0,0xa4afb4,0xe2e5de,0xa1acae]
  const points=[],indices=[],colors=[],steps=88,n=section.length
  for(let i=0;i<steps;i++){
    const t=i/steps
    const taper=1-T.MathUtils.smoothstep(t,.79,1)*t
    for(let j=0;j<n;j++){
      const [x,z]=section[j],a=n*i+j,b=n*i+(j+1)%n
      points.push(.64*t**2.65+.115*x*taper*(1-.19*t),4.67*t,z*taper)
      colors.push(...new T.Color(tones[Math.min(j,n-j)]).toArray())
      if(i===steps-1)indices.push(a,b,steps*n)
      else indices.push(a,b,b+n,a,b+n,a+n)
    }
  }
  points.push(.64,4.67,0)
  colors.push(1,1,1)
  const blade=new T.BufferGeometry()
  blade.setAttribute('position',new T.Float32BufferAttribute(points,3))
  blade.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  blade.setIndex(indices)
  const facets=blade.toNonIndexed()
  facets.computeVertexNormals()
  add(root,facets,steel)

  // Two rounded horn cheeks form the hooked pommel.
  const h=new T.Shape()
  h.moveTo(-.092,.014)
  h.bezierCurveTo(-.098,-.28,-.042,-.55,-.097,-.734)
  h.bezierCurveTo(-.157,-.96,.011,-1.018,.212,-.923)
  h.quadraticCurveTo(.32,-.81,.146,-.785)
  h.bezierCurveTo(.04,-.76,.084,-.32,.093,.014)
  h.closePath()
  const cheek=new T.ExtrudeGeometry(h,{depth:.049,bevelSize:.023,bevelThickness:.028,bevelSegments:5})
  for(const s of [-1,1]){
    const grip=add(root,cheek,horn,0,0,s*.031)
    grip.scale.z=s
    for(const [x,y,r] of [[0,-.24,.031],[0,-.59,.031],[.05,-.857,.064]]){
      add(root,new T.TorusGeometry(r,.01,8,24),brass,x,y,s*.108)
      add(root,new T.SphereGeometry(r*.72,16,8),brass,x,y,s*.11).scale.z=.44
    }
  }
  for(const [y,r,height] of [[-.036,.131,.126],[.035,.139,.022],[-.106,.137,.018],[-.144,.119,.014]]){
    add(root,new T.CylinderGeometry(r,r,height,36),brass,0,y).scale.z=.885
  }
  const guard=new T.Group()
  guard.name='Open guard'
  root.add(guard)
  for(const s of [-1,1]){
    const curve=new T.CatmullRomCurve3([[0,0],[.21,.016],[.41,.005],[.534,-.046],[.595,-.118]]
      .map(([x,y])=>new T.Vector3(x*s,.019+y*s,0)))
    add(guard,new T.TubeGeometry(curve,36,.047,14),brass)
    const tip=curve.getPoint(1)
    add(guard,new T.SphereGeometry(.072,20,14),brass,...tip.toArray())
    const collar=add(guard,new T.TorusGeometry(.052,.013,8,16),brass,...curve.getPoint(.84).toArray())
    collar.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),curve.getTangent(.84))
  }
  const langet=new T.Shape([[0,-.155],[.094,.01],[0,.285],[-.094,.01]].map(p=>new T.Vector2(...p)))
  add(guard,new T.ExtrudeGeometry(langet,{depth:.044,bevelThickness:.012,bevelSize:.011,bevelSegments:3}),brass,0,0,.082)
  add(guard,new T.SphereGeometry(.05,20,12),brass,0,.016,.136).scale.z=.42
}

export function tableWeapons(desk,envMap){
  const sword=new T.Group()
  sword.name='Shashka'
  sword.position.set(-6.34,.143,1.55)
  sword.rotation.set(-half-.028,.188,0,'YXZ')
  shashka(sword,envMap)
  desk.add(sword)

  const bow=new T.Group()
  bow.name='Ottoman bow'
  bow.position.set(7.25,.118,-.55)
  bow.rotation.set(-half,Math.PI+.045,0,'YXZ')
  const frame=new T.Matrix4().makeScale(.011,.0102,.011)
  archeryKit(envMap,frame,null,(geometry,mat)=>add(bow,geometry,mat))
  desk.add(bow)
}
