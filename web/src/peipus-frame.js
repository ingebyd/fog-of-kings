import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {place,material,slab,painted,batch,random} from './objects.js'

export function engraving(name){
  return painted(1536,180,(c,w,h)=>{
    const g=c.createLinearGradient(0,0,0,h)
    for(const [i,v] of [[0,'#845531'],[.1,'#e1af71'],[.58,'#c59a61'],[1,'#82502c']])g.addColorStop(i,v)
    c.fillStyle=g
    c.fillRect(0,0,w,h)
    for(let i=0;i<48000;i++){
      c.fillStyle=i%2?'#49240c21':'#fff9c024'
      c.fillRect(random()*w,random()*h,random()*11,.9)
    }
    c.strokeStyle='#5e3c21'
    c.lineWidth=4
    c.strokeRect(12,10,w-24,h-20)
    c.font='bold 112px Georgia, serif'
    c.textAlign='center'
    c.textBaseline='middle'
    c.fillStyle='#ffecad'
    c.fillText(name,w/2,h/2+10)
    c.fillStyle='#29190e'
    c.fillText(name,w/2,h/2+5)
  })
}

// Forged plates use local XY for their face and +Z for the relief.
// The same fittings turn onto the adjacent rail and the upper deck.
function plate(shape){
  shape.closePath()
  return new T.ExtrudeGeometry(shape,{depth:.035,bevelThickness:.012,bevelSize:.012,bevelSegments:3})
}

function fittings(){
  const top=new T.Shape()
  top.moveTo(.01,.01)
  top.lineTo(.81,.01)
  top.lineTo(.81,.142)
  top.bezierCurveTo(.425,.16,.16,.425,.142,.81)
  top.lineTo(.01,.81)
  const flank=new T.Shape()
  flank.moveTo(.01,.002)
  flank.lineTo(.405,.002)
  flank.bezierCurveTo(.40,.26,.52,.39,.755,.428)
  flank.lineTo(.755,.544)
  flank.lineTo(.01,.544)
  return {top:plate(top),flank:plate(flank)}
}

// A raised central rib on each leaf catches the grazing light. Merge all
// the leaves of a spray before sharing it between the four corners.
export function leaves(x,y,angles,length){
  const pieces=[]
  for(const angle of angles){
    const leaf=new T.Shape()
    leaf.moveTo(0,0)
    leaf.bezierCurveTo(-.008,.44,-.185,.57,0,1)
    leaf.bezierCurveTo(.185,.57,.008,.44,0,0)
    const l=length*(Math.abs(angle)===45?1.08:1)
    const leafGeo=new T.ExtrudeGeometry(leaf,{depth:.008,bevelSize:.013,bevelThickness:.024,
      bevelSegments:2,curveSegments:6})
    const pos=leafGeo.attributes.position
    for(let i=0;i<pos.count;i++){
      const height=Math.sin(Math.PI*pos.getY(i))*.08
      pos.setZ(i,pos.getZ(i)+height-Math.abs(pos.getX(i))*.47)
    }
    leafGeo.computeVertexNormals()
    leafGeo.scale(l,l,l)
    leafGeo.rotateZ(angle*Math.PI/180)
    leafGeo.translate(x,y,.052)
    pieces.push(leafGeo)
    // Raised veins, with a small pair of buds at the shoulders.
    const veins=[
      [[0,0],[0,.34],[0,.84]],
      [[0,.15],[-.20,.33],[-.17,.56]],
      [[0,.15],[.20,.33],[.17,.56]]
    ]
    for(const path of veins){
      const curve=new T.QuadraticBezierCurve3(...path.map(([u,v])=>
        new T.Vector3(u*l,v*l,u===0?.064:.055)))
      const tube=new T.TubeGeometry(curve,10,.005,5,false)
      tube.rotateZ(angle*Math.PI/180)
      tube.translate(x,y,0)
      pieces.push(tube.toNonIndexed())
    }
  }
  return mergeGeometries(pieces)
}

function bronze(ice){
  const metal=material(0xb08056,.47,.46,{map:ice,bumpMap:ice,bumpScale:.028})
  metal.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      float wear=texture2D(map,vMapUv*1.7).r;
      float hammer=texture2D(map,vMapUv*6.3).g;
      diffuseColor.rgb*=clamp(.21+2.85*wear+1.32*hammer,.43,1.48);
    `)
  }
  return metal
}

function rail(){
  // Keep the grain continuous across the rounded edge. Split the top
  // and the outer face by height rather than interpolating unrelated UVs.
  const rail=slab(10.36,.515,.18,.016)
  const {position,uv}=rail.attributes
  for(let i=0;i<position.count;i++){
    const x=position.getX(i), y=position.getY(i), z=position.getZ(i)
    const around=y+Math.max(0,.09-z)*(y>0?1:-1)
    uv.setXY(i,x/4.48+1,.5+around*.86)
  }
  return rail
}

export function frame(scene,oak,ice){
  const gold=material(0xf2b76f,.54,.32)
  const dark=material(0x603719,.38,.48)
  const bronzePlate=bronze(ice)
  const wood=material(0xe5e6ff,.04,.53,{map:oak,bumpMap:oak,bumpScale:.036,
    emissive:0xaca3a0,emissiveIntensity:.38,emissiveMap:oak})
  wood.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      vec3 grain=texture2D(map,vMapUv).rgb;
      vec3 ash=vec3(dot(grain,vec3(.3,.5,.2)));
      float inlay=smoothstep(.18,.43,grain.r);
      diffuseColor.rgb*=mix(grain,ash,.48)*vec3(1.18,1.3,1.39);
      diffuseColor.rgb+=vec3(.25,.083,.005)*inlay;
    `)
  }
  const board=rail()
  const {top,flank}=fittings()
  const spray=leaves(.139,.139,[-82,-45,-8],.24)
  const rosette=leaves(.235,.305,[0,45,90,135,180,225,270,315],.177)
  const bead=new T.SphereGeometry(1,12,8)
  const topPins=[[.082,.082,.048],[.73,.076,.036],[.076,.73,.036],[.373,.274,.021],[.274,.373,.021]]
  const sidePins=[[.078,.068,.035],[.338,.068,.035],[.078,.468,.035],[.685,.49,.031],[.235,.305,.032]]
  function decorate(parent,geo,relief,pins){
    place(parent,geo,bronzePlate)
    place(parent,relief,dark,.007,-.008,-.004,false)
    place(parent,relief,gold)
    const studs=pins.map(([x,y,s])=>({x,y,z:.048,s,sz:s*.67}))
    batch(parent,bead,dark,studs.map(p=>({...p,s:p.s*1.29,sz:.011})),false)
    batch(parent,bead,gold,studs.map(p=>({...p,z:.056})))
  }
  const trim=slab(10.03,.018,.019,.005)
  for(let i=0;i<4;i++){
    const side=new T.Group()
    side.rotation.y=i*Math.PI/2
    scene.add(side)
    place(side,board,wood,0,-.23,5.09)
    place(side,trim,dark,0,.017,5.006,false)
    const corner=new T.Group()
    corner.rotation.x=-Math.PI/2
    corner.position.set(-5.214,.021,5.214)
    side.add(corner)
    decorate(corner,top,spray,topPins)
    for(const sign of [-1,1]){
      const face=new T.Group()
      face.scale.x=sign
      face.position.set(-5.214*sign,-.5,5.167)
      side.add(face)
      decorate(face,flank,rosette,sidePins)
    }
  }
  place(scene,slab(10.04,.46,10.04),dark,0,-.259,0,false)
  place(scene,slab(3.04,.372,.049,.023),dark,0,-.23,5.19)
  place(scene,slab(3,.346,.052,.018),gold,0,-.23,5.202)
  const title=engraving('LAKE PEIPUS · 1242')
  place(scene,new T.PlaneGeometry(2.975,.327),material(0xffffff,.13,.46,{map:title,bumpMap:title,bumpScale:.009}),0,-.23,5.23,false)
  const pins=[]
  for(const x of [-1.425,1.425])for(const y of [-.345,-.23,-.115])pins.push({x,y,z:5.23,s:.025})
  batch(scene,bead,gold,pins)
}
