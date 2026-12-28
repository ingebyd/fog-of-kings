import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {material,painted} from '../src/objects.js'
import {agedBrass} from '../hussar/finish.js'
import {musket} from './musket.js'

// Broad hammer marks under finer honing scratches. Both faces of the
// axe and the hook use the same planar millimetre coordinates.
function forgedSteel(env){
  const map=painted(256,256,c=>{
    const tone=c.createLinearGradient(0,0,85,230)
    for(const [t,color] of [[0,'#fcfcfa'],[.34,'#bcc2cb'],[.59,'#f6f3f0'],[1,'#a0a4ab']]){
      tone.addColorStop(t,color)
    }
    c.fillStyle=tone
    c.fillRect(0,0,256,256)
    let seed=1683
    const sample=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
    for(let i=0;i<1200;i++){
      const x=sample()*256,y=sample()*256,r=2+sample()*14
      const mark=c.createRadialGradient(x,y,0,x,y,r)
      mark.addColorStop(0,i%2?'#24202514':'#ffffff26')
      mark.addColorStop(1,'transparent')
      c.fillStyle=mark
      c.fillRect(x-r,y-r,2*r,2*r)
    }
    for(let i=0;i<1800;i++){
      const x=sample()*256,y=sample()*256
      c.strokeStyle=i%2?'#ffffff38':'#28212824'
      c.lineWidth=.5
      c.beginPath()
      c.moveTo(x,y)
      c.lineTo(x+sample()*16,y+sample()*4-2)
      c.stroke()
    }
  })
  return material(0x99a6b3,.78,.45,{map,bumpMap:map,bumpScale:.00016,envMap:env,envMapIntensity:.48})
}

export function halberd(env,{shaft:root,gun,rest},place){
  const light={envMap:env,envMapIntensity:.53}
  const steel=forgedSteel(env)
  const edge=material(0xd4dfeb,.84,.31,light)
  const iron=material(0x49505a,.72,.48,light)
  const brass=agedBrass(material(0xd9a253,.74,.47,light))
  const wrap=material(0x51272a,.03,.76)
  const grain=painted(128,512,c=>{
    c.fillStyle='#784425'
    c.fillRect(0,0,128,512)
    for(let i=0;i<160;i++){
      const x=(i*83)%128,y=(i*109)%640-140
      c.strokeStyle=i%3?'#3d231934':'#f1bb773c'
      c.beginPath()
      c.moveTo(x,y)
      c.quadraticCurveTo(x+Math.sin(i)*4,y+62,x+1,y+150)
      c.stroke()
    }
  })
  grain.colorSpace=T.SRGBColorSpace
  const wood=material(0xffffff,.01,.72,{map:grain})
  const sets=new Map()
  function add(mat,g){
    if(!sets.has(mat))sets.set(mat,[])
    sets.get(mat).push(g.index?g.toNonIndexed():g)
  }
  function rod(mat,r,a,b,top=r){
    add(mat,new T.CylinderGeometry(top,r,b-a,12).translate(0,(a+b)/2,0))
  }
  rod(wood,8.3,-434,579,7.9)
  rod(iron,5,-458,-416,9.5)
  rod(brass,10,-421,-415)
  rod(wrap,9,350,495)
  for(let i=0;i<=16;i++)rod(i===0||i===16?brass:wrap,9.5,350+i*9,352.4+i*9)
  // Dark langets pinned to the wood, a turned socket and brass collars.
  for(const s of [-1,1]){
    add(iron,new T.BoxGeometry(8,106,2).translate(0,297,8*s))
    for(const y of [257,299,338])add(brass,new T.SphereGeometry(2.3,8,6).translate(0,y,9*s))
  }
  rod(iron,12,494,642,10)
  for(const y of [495,506,528,613,630])rod(brass,13,y,y+4)
  rod(steel,8,636,660,15)
  const spike=new T.LatheGeometry([[0,643],[10,643],[13,674],[8,701],[0,766]]
    .map(([x,y])=>new T.Vector2(x,y)),4)
  add(edge,spike.scale(1,1,.52))
  // Broad pierced axe with a polished convex cutting bevel and an opposing beak.
  function plate(shape,mat,thickness,transform){
    const g=new T.ExtrudeGeometry(shape,{depth:thickness,curveSegments:16,
      bevelSegments:2,bevelThickness:1,bevelSize:1})
    const {position,uv}=g.attributes
    for(let i=0;i<position.count;i++){
      uv.setXY(i,(position.getX(i)+116)/256,(position.getY(i)-440)/256)
    }
    g.translate(0,0,-thickness/2)
    add(mat,transform?g.applyMatrix4(transform):g)
  }
  const axe=new T.Shape()
  axe.moveTo(6,605)
  axe.bezierCurveTo(33,598,71,621,94,659)
  axe.bezierCurveTo(127,608,133,549,85,473)
  axe.bezierCurveTo(79,518,36,556,6,539)
  axe.closePath()
  for(const [x,y,r] of [[73,565,10],[59,582,5],[81,588,5]]){
    const eye=new T.Path()
    eye.absarc(x,y,r,0,Math.PI*2,false)
    axe.holes.push(eye)
  }
  const slimmer=new T.Matrix4().makeScale(.71,.91,1).setPosition(0,51,0)
  plate(axe,steel,6,slimmer)
  const bevel=new T.Shape()
  bevel.moveTo(94,659)
  bevel.bezierCurveTo(127,608,133,549,85,473)
  bevel.bezierCurveTo(112,549,111,604,94,659)
  plate(bevel,edge,6.5,slimmer)
  const hook=new T.Shape()
  hook.moveTo(-6,619)
  hook.bezierCurveTo(-17,616,-12,592,-31,592)
  hook.bezierCurveTo(-52,592,-46,623,-69,640)
  hook.bezierCurveTo(-60,609,-71,579,-38,571)
  hook.lineTo(-6,563)
  hook.closePath()
  plate(hook,steel,8)
  for(const s of [-1,1]){
    for(const [x,y,r] of [[0,577,9],[25,574,4],[-24,579,4]]){
      add(brass,new T.SphereGeometry(r,12,8).scale(1,1,.5).translate(x,y,(x===0?11:4)*s))
    }
  }
  for(const [mat,parts] of sets)place(mergeGeometries(parts).applyMatrix4(root),mat)
  const hitMusket=musket(gun,{iron,steel,brass,wrap:rest?null:wrap},(mat,geometry)=>{
    place(geometry,mat,null,'torso')
  })
  // Reuse the weapon transform for picking, including after the hips lower.
  const inverse=root.clone().invert()
  const haft=new T.Box3(new T.Vector3(-30,-458,-30),new T.Vector3(30,766,30))
  const blade=new T.Box3(new T.Vector3(-72,480,-35),new T.Vector3(89,656,35))
  return ray=>{
    const local=ray.clone().applyMatrix4(inverse)
    return local.intersectsBox(haft)||local.intersectsBox(blade)||hitMusket(ray)
  }
}
