import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

const tau=2*Math.PI,half=Math.PI/2
const vec=(...xyz)=>new T.Vector3(...xyz)
function group(root,x=0,y=0,z=0,yaw=0){
  const node=new T.Group()
  root.add(node)
  node.position.set(x,y,z)
  node.rotation.y=yaw
  return node
}
function mesh(parent,geo,mat,x=0,y=0,z=0){
  const m=new T.Mesh(geo,mat)
  m.position.set(x,y,z)
  parent.add(m)
  return m
}
function rod(parent,mat,a,b,r,n=8){
  const axis=vec(...b).sub(vec(...a))
  const m=mesh(parent,new T.CylinderGeometry(r,r,axis.length(),n),mat)
  m.position.copy(vec(...a)).addScaledVector(axis,.5)
  m.quaternion.setFromUnitVectors(vec(0,1,0),axis.normalize())
  return m
}
function box(parent,mat,x,y,z,w,h,d,bevel=.004){
  return mesh(parent,new RoundedBoxGeometry(w,h,d,1,bevel),mat,x,y,z)
}
function lathe(parent,mat,profile,n=40){
  return mesh(parent,new T.LatheGeometry(profile.map(pair=>new T.Vector2(...pair)),n),mat)
}
function hoop(parent,mat,r,y,t){
  mesh(parent,new T.TorusGeometry(r,t,7,40),mat,0,y).rotation.x=half
}

// All components are static. Bake transforms once and draw each material once
// per obstacle, retaining the local origin at the blocked four-cell junction.
function bake(root){
  const sets=new Map()
  root.updateMatrixWorld(true)
  root.traverse(o=>{
    if(!o.isMesh)return
    const g=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone()
    g.applyMatrix4(o.matrixWorld)
    if(!sets.has(o.material))sets.set(o.material,[])
    sets.get(o.material).push(g)
  })
  root.clear()
  for(const [mat,parts] of sets){
    const m=mesh(root,mergeGeometries(parts),mat)
    m.castShadow=m.receiveShadow=true
  }
}

function gabions(root,m){
  // Weave successive courses on opposite sides of the uprights.
  const basket=new T.Group()
  const stakes=10
  for(let j=0;j<stakes;j++){
    const x=.159*Math.sin(tau*j/stakes),z=.159*Math.cos(tau*j/stakes)
    rod(basket,m.cane,[x*1.052,0,z*1.052],[x*1.052,.355+.014*Math.cos(17*j),z*1.052],.008,6)
  }
  for(let k=0;k<11;k++){
    const g=new T.TorusGeometry(.159,.017,6,50)
    const p=g.attributes.position
    for(let j=0;j<p.count;j++){
      const a=Math.atan2(p.getY(j),p.getX(j))
      const r=1+.032*Math.sin(stakes*.5*a+Math.PI*k)+.017*Math.sin(3*a+k*.26)
      p.setXYZ(j,p.getX(j)*r,p.getY(j)*r,p.getZ(j)+.006*Math.sin(a*2+k*.47))
    }
    g.computeVertexNormals()
    mesh(basket,g,k%3?m.reed:m.cane,0,.018+.032*k).rotation.x=half
  }
  mesh(basket,new T.CylinderGeometry(.15,.146,.35,24),m.dirt,0,.175)
  hoop(basket,m.cane,.158,.352,.009)
  for(let j=0;j<23;j++){
    const r=.117*Math.sqrt(j/23)
    mesh(basket,new T.DodecahedronGeometry(.025+.013*Math.sin(j*5)**2),j%4?m.dirt:m.clay,
      r*Math.cos(j*2.4),.349+.01*Math.cos(j*6),r*Math.sin(j*2.4)).scale.y=.52
  }
  bake(basket)
  for(let j=0;j<14;j++){
    const a=j*tau/14
    const b=basket.clone()
    b.rotation.y=a*4.2
    b.position.set(.761*Math.sin(a),0,.761*Math.cos(a))
    b.scale.y=.96+.036*Math.sin(7.8*j)
    root.add(b)
  }
}

function battery(root,m){
  gabions(root,m)
  const mount=group(root,.046,.043,-.086,-.55)
  mesh(root,new T.CylinderGeometry(.613,.632,.045,52),m.dirt,0,.022)
  for(const x of [-.26,.262]){
    rod(mount,m.iron,[x,.116,-.265],[x,.116,.265],.029)
    for(const s of [-1,1]){
      const wheel=group(mount,x,.117,s*.211)
      wheel.rotation.x=half*s
      lathe(wheel,m.dark,[[0,-.037],[.112,-.037],[.112,.037],[0,.037]],24)
      hoop(wheel,m.iron,.11,0,.009)
      hoop(wheel,m.cane,.094,.037,.005)
      rod(wheel,m.iron,[0,.035,0],[0,.068,0],.032)
      hoop(wheel,m.trim,.027,.07,.005)
    }
  }
  box(mount,m.wood,0,.18,0,.807,.08,.32)
  for(const s of [-1,1]){
    const z=s*.128
    box(mount,m.wood,-.016,.27,z,.77,.153,.068).rotation.z=-.065
    box(mount,m.cane,-.016,.33,z,.785,.012,.076).rotation.z=-.065
    box(mount,m.wood,-.135,.379,z,.482,.1,.068).rotation.z=-.052
    box(mount,m.dark,.185,.33,z,.233,.078,.066).rotation.z=-.21
    for(const x of [-.33,-.084,.263]){
      box(mount,m.iron,x,.258,s*.166,.039,.144,.008)
      for(const y of [.219,.301])mesh(mount,new T.SphereGeometry(.012,8,6),m.trim,x,y,s*.175)
    }
  }
  const gun=group(mount,-.08,.485)
  gun.rotation.z=half-.173
  // The profile returns into the muzzle to leave a recessed, dark bore.
  lathe(gun,m.bronze,[[0,-.53],[.027,-.523],[.037,-.491],[.025,-.462],[.052,-.454],
    [.1,-.42],[.12,-.38],[.116,-.197],[.108,-.185],[.105,.035],[.093,.075],
    [.079,.386],[.09,.442],[.114,.479],[.114,.515],[.106,.535],[.064,.535],
    [.057,.523],[.057,.35],[0,.35]],52)
  lathe(gun,m.black,[[0,.403],[.058,.403],[.058,.514]])
  for(const y of [-.37,-.225,-.17,.016,.075,.408,.46])hoop(gun,m.iron,
    y<-.17?.118:y<.07?.106:y<.41?.091:.103,y,.006)
  for(const s of [-1,1]){
    const handle=group(gun,-.093,-.059,s*.044)
    const path=new T.CatmullRomCurve3([[0,-.07,0],[-.042,-.063,0],[-.043,.04,0],[0,.048,0]].map(v=>vec(...v)))
    mesh(handle,new T.TubeGeometry(path,18,.009,6),m.trim)
  }
  for(const [h,r,t] of [[-.408,.111,.012],[-.377,.121,.008],[-.209,.116,.006],
    [-.19,.113,.011],[.037,.105,.011],[.063,.097,.005],[.361,.082,.005],
    [.389,.084,.008],[.474,.112,.009],[.518,.111,.009],[.535,.072,.004]])hoop(gun,m.trim,r,h,t)
  rod(mount,m.bronze,[-.15,.486,-.186],[-.15,.486,.186],.042,18)
  for(const s of [-1,1]){
    box(mount,m.iron,-.151,.452,s*.133,.112,.077,.065,.014)
    mesh(mount,new T.TorusGeometry(.05,.01,7,22),m.trim,-.15,.476,s*.167)
  }
  for(let row=0;row<3;row++)for(let i=0;i<3-row;i++)for(let j=0;j<3-row;j++){
    mesh(mount,new T.SphereGeometry(.071,16,10),m.iron,-.255+.142*(i+row*.5),
      .071+.101*row,.275+.142*(j+row*.5))
  }
}

function wheel(root,m,x,y,z,tilt){
  const w=group(root,x,y,z)
  w.rotation.x=tilt
  const rim=(r,R,h)=>[[r,-h],[R,-h],[R,h],[r,h],[r,-h]]
  lathe(w,m.dark,rim(.244,.28,.035))
  lathe(w,m.iron,rim(.28,.289,.033))
  for(const s of [-1,1]){
    hoop(w,m.cane,.268,.035*s,.008)
    hoop(w,m.iron,.246,.034*s,.005)
  }
  for(let j=0;j<12;j++){
    const spoke=group(w,0,0,0,j*tau/12)
    box(spoke,m.wood,.15,0,0,.217,.032,.026)
    mesh(spoke,new T.SphereGeometry(.009,6,5),m.iron,.262,.039)
  }
  lathe(w,m.wood,[[0,-.066],[.05,-.066],[.07,0],[.051,.076],[0,.076]],18)
  hoop(w,m.iron,.054,.061,.01)
  rod(w,m.iron,[0,.067,0],[0,.091,0],.029)
  hoop(w,m.trim,.029,.086,.004)
}

function barrel(root,m){
  const tub=group(root,.805,0,.136)
  lathe(tub,m.wood,[[0,0],[.134,0],[.155,.12],[.16,.215],[.155,.316],
    [.134,.44],[.12,.44],[.12,.423],[0,.423]],18)
  for(let i=0;i<18;i++){
    const s=group(tub,0,0,0,tau*i/18)
    rod(s,m.dark,[.134,.008,0],[.161,.211,0],.004,5)
    rod(s,m.dark,[.161,.211,0],[.134,.439,0],.004,5)
  }
  for(const y of [.027,.116,.32,.414]){
    const r=Math.abs(.22-y)>.15?.14:.156
    lathe(tub,m.iron,[[r-.006,y-.017],[r+.004,y-.014],[r+.004,y+.014],[r-.006,y+.017]])
    hoop(tub,m.trim,r+.002,y+.014,.002)
  }
  for(const z of [-.08,-.03,.024,.076]){
    const d=Math.sqrt(.12**2-z**2)
    rod(tub,m.dark,[-d,.425,z],[d,.425,z],.003,6)
  }
}

function crate(root,m,x,z,a,size){
  const c=group(root,x,.157*size,z,a)
  c.scale.setScalar(size)
  box(c,m.dark,0,0,0,.305,.305,.305)
  for(const turn of [[0,0],[0,half],[0,-half],[0,Math.PI],[-half,0]]){
    const face=group(c)
    face.rotation.set(...turn,0)
    for(const i of [-1,0,1])box(face,m.dark,0,i*.087,.154,.268,.083,.012)
    for(const s of [-1,1]){
      box(face,m.wood,0,s*.146,.166,.316,.023,.022)
      box(face,m.wood,s*.146,0,.166,.024,.27,.022)
      box(face,m.wood,0,0,.165,.354,.024,.016).rotation.z=s*Math.PI/4
      for(const t of [-1,1])mesh(face,new T.SphereGeometry(.007,6,4),m.iron,.141*t,.14*s,.177)
    }
  }
}

function wagon(root,m){
  const cart=group(root,-.052,0,-.169,.234)
  for(const z of [-.23,.23])box(cart,m.dark,0,.341,z,1.37,.103,.061)
  for(let i=-2;i<=2;i++)box(cart,m.wood,0,.409,i*.12,1.36,.046,.116)
  for(const s of [-1,1]){
    for(let j=0;j<4;j++){
      const y=.467+j*.081
      box(cart,m.wood,0,y,s*(.302+j*.01),1.332,.076,.033)
      box(cart,m.cane,0,y+.036,s*(.302+j*.01),1.336,.006,.036)
      box(cart,m.wood,s*.68,y,0,.031,.077,.64+j*.02)
    }
    for(const x of [-.59,-.244,.213,.593]){
      box(cart,m.dark,x,.587,s*.35,.056,.383,.041).rotation.x=s*.116
      box(cart,m.iron,x,.775,s*.349,.06,.065,.058)
      box(cart,m.iron,x,.4,s*.322,.062,.043,.075)
      for(const y of [.441,.593,.779]){
        mesh(cart,new T.SphereGeometry(.011,8,6),m.trim,x,y,s*(.371+(y-.58)*.119))
      }
    }
    for(const z of [-.23,.23])box(cart,m.iron,s*.7,.586,z,.017,.337,.033)
  }
  for(const x of [-.433,.264])rod(cart,m.dark,[x,.29,-.468],[x,.29,.468],.04)
  for(const x of [-.433,.264])wheel(cart,m,x,.29,-.45,-half)
  wheel(cart,m,.264,.29,.45,half)
  const support=box(cart,m.wood,-.458,.177,.24,.095,.349,.126)
  support.rotation.z=.45
  // Pinched folds in the tarpaulin follow the load underneath.
  const canvas=new T.BoxGeometry(1.18,.316,.587,74,20,40)
  const p=canvas.attributes.position
  const core=vec(.467,.035,.171)
  for(let j=0;j<p.count;j++){
    const pt=vec().fromBufferAttribute(p,j)
    const inner=pt.clone().clamp(core.clone().negate(),core)
    const normal=pt.sub(inner).normalize()
    const {x,y,z}=inner.addScaledVector(normal,.123)
    const u=x+.123*Math.sin(6*z+4*x-3*y)-.31*z
    const fold=.024*Math.sin(26*u)+.009*Math.cos(53*u-7*z)+.005*Math.cos(82*u+3*z)
    const height=.081*Math.sin(5*x+.25)-.051*Math.cos(9*z-4*x)
    p.setXYZ(j,x+normal.x*fold,y+height+normal.y*fold,z+normal.z*fold)
  }
  canvas.computeVertexNormals()
  mesh(cart,canvas,m.linen,0,.628)
  wheel(root,m,.264,.081,.668,.055)
  barrel(root,m)
  crate(root,m,-.769,.394,.296,.943)
  crate(root,m,-.455,.701,-.126,.878)
  box(root,m.wood,.672,.129,.469,.79,.048,.083).rotation.set(0,-.986,-.264,'YXZ')
  box(root,m.dark,-.335,.039,.362,.535,.058,.067).rotation.y=.613
}

export function quadrant(atlas,x,y){
  const map=atlas.clone()
  map.offset.set(.5*x+.006,.5*y+.006)
  map.repeat.set(.488,.488)
  map.needsUpdate=true
  return map
}

export function siegeWorks(scene,atlas,envMap){
  const oak=quadrant(atlas,0,1),patina=quadrant(atlas,1,1)
  const earth=quadrant(atlas,0,0),linen=quadrant(atlas,1,0)
  const wood=(color,map=oak)=>new T.MeshStandardMaterial({color,map,bumpMap:map,bumpScale:.001,roughness:.86})
  const metal=(color,metalness,roughness)=>new T.MeshStandardMaterial({color,metalness,roughness,envMap,envMapIntensity:.33})
  const m={wood:wood(0xf2f1ef),dark:wood(0xb5b5b5),cane:wood(0xffeece),reed:wood(0xcbb084),
    dirt:wood(0xfcd3ac,earth),clay:wood(0xffebc7,earth),bronze:metal(0xffffff,.66,.4),trim:metal(0xb78c4c,.7,.39),
    iron:metal(0x423c38,.53,.44),black:metal(0x100e0a,.08,.94),linen:wood(0xffead7,linen)}
  Object.assign(m.bronze,{map:patina,bumpMap:patina,bumpScale:.0011,envMapIntensity:.51})
  m.linen.bumpScale=.0006
  for(const [x,z] of [[-2,0],[2,.05]]){
    const stones=new T.Group()
    for(let i=0;i<144;i++){
      const a=i*2.4,r=.54+.38*Math.sin(16.34*i)**2
      const size=.014+.028*Math.cos(7.2*i)**6
      const stone=mesh(stones,new T.DodecahedronGeometry(size),i%3?m.dirt:m.clay,
        r*Math.cos(a),size*.62,r*Math.sin(a))
      stone.scale.y=.72
      stone.rotation.y=a
    }
    scene.add(stones)
    bake(stones)
    stones.position.set(x,0,z)
  }
  for(const [x,build] of [[-2,battery],[2,wagon]]){
    const root=new T.Group()
    root.name=build===battery?'Gabion battery':'Broken wagon'
    build(root,m)
    bake(root)
    root.position.x=x
    scene.add(root)
  }
}
