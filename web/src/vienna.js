import * as T from 'three'
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js'
import {batch,contacts,drum,material,place,slab} from './objects.js'
import {candle,candleHalo} from './council.js?v=10'
import {engraving,leaves} from './peipus-frame.js?v=6'
import {camp as encampment,trestle} from './vienna-camp.js?v=13'
import {siegeWorks,quadrant} from './vienna-siege.js?v=3'
import {tableWeapons} from './vienna-weapons.js?v=guard'
import {runner} from './vienna-runner.js'

const half=Math.PI/2

function meadow(scene,field,gold){
  const grass=material(0xd5bc93,0,.94,{map:field,bumpMap:field,bumpScale:.008})
  // Integrate the thin inlay over each pixel so distant ranks stay readable.
  grass.onBeforeCompile=s=>{
    s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`
      vec2 cell=vMapUv*10.;
      vec2 d=abs(fract(cell+.5)-.5);
      vec2 w=max(fwidth(cell),vec2(.00001));
      vec2 line=clamp((.007-d)/w+.5,0.,1.)*min(vec2(1.),.014/w);
      vec2 groove=1.-smoothstep(.017-.5*w,.017+.5*w,d);
      vec3 turf=texture2D(map,vMapUv).rgb;
      vec3 grain=texture2D(map,vMapUv*3.4).rgb;
      float edge=1.-smoothstep(4.76,5.,max(abs(cell.x-5.),abs(cell.y-5.)));
      float stud=smoothstep(.018,.063,length(d));
      diffuseColor.rgb*=turf*(.84+grain.r*1.38)*(.65+.35*edge);
      diffuseColor.rgb*=1.-.56*max(groove.x,groove.y);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.98,.62,.22),max(line.x,line.y));
      diffuseColor.rgb*=.32+.68*stud;
    `)
  }
  place(scene,new T.PlaneGeometry(10,10),grass,0,0,0,false).rotation.x=-half
  const dots=[]
  for(let x=-5;x<=5;x++)for(let z=-5;z<=5;z++){
    if(!z && Math.abs(x)===2)continue
    dots.push({x,y:.007,z,sy:.58})
  }
  batch(scene,new T.SphereGeometry(.039,14,8),gold,dots,false)
}

// A single atlas, with independent grain direction on long boards and end grain.
function strip(atlas,offset,height,repeat=1){
  const t=atlas.clone()
  t.repeat.set(repeat,height)
  t.offset.set(0,offset)
  t.needsUpdate=true
  return t
}

function frame(scene,atlas,gold){
  const top=strip(atlas,.791,.08,1.8)
  const band=strip(atlas,.502,.245,5)
  const walnut=material(0xbba8a0,.04,.52,{map:top,bumpMap:top,bumpScale:.009})
  const scroll=material(0xffecce,.12,.49,{map:band,bumpMap:band,bumpScale:.016})
  const bronze=material(0x8e4b15,.59,.4)
  place(scene,slab(10.56,.385,10.56,.04),walnut,0,-.226,0)
  const plate=new T.Shape()
  plate.moveTo(0,0)
  plate.lineTo(.74,0)
  plate.lineTo(0,.74)
  plate.closePath()
  const blank=new T.ExtrudeGeometry(plate,{depth:.03,bevelSize:.012,bevelThickness:.009,bevelSegments:3})
  const fan=leaves(.086,.086,[-4,-23,-45,-67,-86],.33)
  const curls=new T.CatmullRomCurve3([[.055,.34],[.14,.42],[.22,.35],[.2,.284],[.15,.29],[.155,.327]]
    .map(([x,y])=>new T.Vector3(x,y,.058)))
  const curl=new T.TubeGeometry(curls,24,.012,6)
  const edge=new T.TubeGeometry(new T.CatmullRomCurve3([[.023,.023],[.666,.023],[.023,.666]]
    .map(([x,y])=>new T.Vector3(x,y,.044)),true,'catmullrom',.018),120,.011,8,true)
  for(let i=0;i<4;i++){
    const side=new T.Group()
    scene.add(side)
    side.rotation.y=i*half
    const rail=slab(10.61,.439,.305,.018)
    // Miter the four mouldings at the corners.
    const p=rail.attributes.position
    for(let j=0;j<p.count;j++)p.setX(j,p.getX(j)*(5.1525+p.getZ(j))/5.305)
    place(side,rail,walnut,0,-.199,5.1525)
    place(side,new T.PlaneGeometry(10.55,.398),scroll,0,-.2,5.306,false)
    for(const z of [5.023,5.071,5.276]){
      place(side,slab(2*z,.014,z===5.023?.029:.011,.004),gold,0,.022,z,false)
    }
    const cap=new T.Group()
    cap.position.set(-5.267,.042,5.267)
    cap.rotation.x=-half
    side.add(cap)
    place(cap,blank,bronze)
    place(cap,edge,gold)
    place(cap,fan,gold)
    place(cap,curl,gold)
    place(cap,curl,gold,0,0,.116).rotation.set(0,Math.PI,half)
    place(cap,new T.SphereGeometry(.039,16,8),gold,.08,.08,.054)
  }
  // Incline the face slightly so the inscription also reads from the field view.
  const plaque=new T.Group()
  plaque.name='VIENNA · 1683'
  plaque.position.set(0,-.199,5.351)
  plaque.rotation.x=-.235
  scene.add(plaque)
  place(plaque,slab(3.12,.376,.086,.019),bronze)
  place(plaque,slab(3.07,.353,.042,.015),gold,0,0,.032)
  const title=engraving(plaque.name)
  const etched=material(0xffffff,.13,.46,{map:title,bumpMap:title,bumpScale:.008})
  place(plaque,new T.PlaneGeometry(3.044,.331),etched,0,0,.055,false)
  const pins=[]
  for(const x of [-1.44,1.44])for(const y of [-.096,.096])pins.push({x,y,z:.057,sz:.52})
  batch(plaque,new T.SphereGeometry(.025,14,8),gold,pins,false)
}

function dispatch(desk,gold,grain){
  const letter=new T.Group()
  desk.add(letter)
  letter.position.set(6.78,.014,-4.94)
  letter.rotation.y=-.38
  const paper=material(0xe9cba0,0,.95,{map:grain,bumpMap:grain,bumpScale:.005})
  paper.onBeforeCompile=s=>{s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>','diffuseColor.rgb*=.56+texture2D(map,vMapUv).r;')}
  for(let i=0;i<3;i++)place(letter,slab(2.13,.04,1.72,.019),paper,0,.02+.04*i,0).rotation.y=.006*i
  for(const x of [-.035,.035]){
    place(letter,slab(.021,.144,1.749,.009),gold,x,.064,0)
    place(letter,slab(2.156,.144,.021,.009),gold,0,.064,x+.14)
  }
  const wax=material(0x701622,.12,.38)
  place(letter,drum(.312,.347,.066,29),wax,0,.163,.14)
  place(letter,new T.TorusGeometry(.25,.027,8,36),wax,0,.199,.14).rotation.x=half
  place(letter,leaves(0,-.135,[-45,0,45],.226),wax,0,.158,.14).rotation.x=-half
}

function velvet(desk,atlas,side){
  const cloth=strip(atlas,.003,.241,4)
  const velvet=material(0xffffff,0,.84,{map:cloth,bumpMap:cloth,bumpScale:.003,side:T.DoubleSide})
  if(side<0)velvet.onBeforeCompile=s=>{
    s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`
      vec3 weave=texture2D(map,vMapUv).rgb;
      diffuseColor.rgb=mix(vec3(.12,.002,.007)+weave.g*vec3(2.,.08,.12),weave,smoothstep(.04,.22,weave.r));
    `)
  }
  place(desk,runner(side),velvet)
}

function table(scene,atlas,map,field,gold,envMap){
  const desk=new T.Group()
  scene.add(desk)
  desk.position.y=-.423
  const wood=strip(atlas,.755,.238,6)
  trestle(desk,wood,gold)
  const chart=material(0xc8a384,0,.98,{map,bumpMap:map,bumpScale:.003})
  chart.onBeforeCompile=s=>{
    s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`
      vec2 d=abs((vMapUv-.5)*vec2(15.8,14.4))-5.31;
      float dist=length(max(d,0.));
      diffuseColor.rgb*=texture2D(map,vMapUv).rgb*(.18+.82*smoothstep(-.06,.34,dist));
    `)
  }
  place(desk,new T.PlaneGeometry(15.8,14.4),chart,0,0,0,false).rotation.x=-half
  velvet(desk,atlas,1)
  velvet(desk,atlas,-1)
  dispatch(desk,gold,field)
  tableWeapons(desk,envMap)
  const halo=candleHalo()
  const tray=new T.Group()
  tray.position.set(-6.26,.012,-4.43)
  tray.rotation.y=.62
  desk.add(tray)
  const dish=place(tray,drum(.96,.88,.068,64),material(0xab652b,.55,.39),0,.04)
  dish.scale.z=.65
  const rim=place(tray,new T.TorusGeometry(.937,.033,8,60),gold,0,.082)
  rim.rotation.x=half
  rim.scale.y=.65
  const candles=new T.Group()
  candles.position.y=.078
  tray.add(candles)
  candle(candles,[-.413,0,.96,.214],halo)
  candle(candles,[.343,0,1.49,.234],halo)
  const light=new T.PointLight(0xff9829,3.8,3.6)
  light.position.set(0,1.23,0)
  tray.add(light)
  contacts(desk,[{x:-6.26,z:-4.43,s:2.65},{x:6.8,z:-4.87,s:3.26}])
}

export async function vienna(scene,loader,renderer){
  const [field,atlas,map,siege,camp,panel]=await Promise.all(['field','oak','map','siege','camp','pavilion'].map(async name=>{
    const t=await loader.loadAsync('art/vienna/'+name+'.webp')
    t.colorSpace=T.SRGBColorSpace
    t.anisotropy=8
    t.wrapS=t.wrapT=T.MirroredRepeatWrapping
    return t
  }))
  const room=new RoomEnvironment()
  const pmrem=new T.PMREMGenerator(renderer)
  const envMap=pmrem.fromScene(room,.032).texture
  room.dispose()
  pmrem.dispose()
  const gold=material(0xeb8b21,.61,.28,{envMap,envMapIntensity:.37})
  meadow(scene,field,gold)
  frame(scene,atlas,gold)
  table(scene,atlas,map,field,gold,envMap)
  contacts(scene,[{x:-2,s:2.56},{x:2,sx:2.68,sz:2.14},{x:2.26,z:.67,s:.83},
    {x:1.2,z:.39,s:.73},{x:1.54,z:.7,s:.59},{x:2.81,z:.14,s:.67}])
  siegeWorks(scene,siege,envMap)
  encampment(scene,camp,field,strip(atlas,.762,.21),quadrant(siege,1,0),strip(atlas,.004,.24,3),gold,panel)
  return {}
}
