import {blade} from './blade.js'
import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {material,painted} from '../src/objects.js'

function pennon(){
  const map=painted(768,256,c=>{
    c.fillStyle='#882235'
    c.fillRect(0,0,768,256)
    c.fillStyle='#ffedcd'
    c.fillRect(0,0,768,8)
    c.fillRect(0,248,768,8)
    c.fillRect(12,0,5,256)
    c.translate(172,128)
    for(let i=0;i<4;i++){
      c.beginPath()
      c.moveTo(-21,0)
      c.lineTo(-46,-92)
      c.lineTo(46,-92)
      c.lineTo(21,0)
      c.fill()
      c.rotate(Math.PI/2)
    }
  })
  map.colorSpace=T.SRGBColorSpace
  const cloth=new T.PlaneGeometry(1,1,48,2)
  const p=cloth.attributes.position
  for(let i=0;i<p.count;i++){
    const u=p.getX(i)+.5,v=p.getY(i)
    const t=u*(v===0?.62:1)
    p.setXYZ(i,.27*t,.658+v*.092-.033*t+.01*Math.sin(7*t),.019*Math.sin(t*9))
  }
  cloth.computeVertexNormals()
  return [material(0xffffff,.02,.8,{map,side:T.DoubleSide}),cloth]
}


export function armament(env,gold,mount,lance,place){
  const steel=material(0xb0c3d2,.83,.4,{envMap:env,envMapIntensity:.46,side:T.DoubleSide})
  const wood=material(0x603825,0,.67)
  const leather=material(0x391e14,0,.78)
  const parts=new Map()
  function add(mat,geo){
    if(!parts.has(mat))parts.set(mat,[])
    geo.deleteAttribute('uv')
    parts.get(mat).push(geo)
  }
  function rod(mat,r,a,b,top=r){
    add(mat,new T.CylinderGeometry(top,r,b-a,16).translate(0,(a+b)/2,0))
  }
  function knob(x,y,r){
    add(gold,new T.SphereGeometry(r,14,10).translate(x,y,0))
  }
  rod(leather,.0049,-.049,.05)
  for(const y of [-.048,.047])rod(gold,.009,y-.004,y+.004)
  if(lance){
    const end=-mount.elements[13]/mount.elements[5]
    rod(wood,.009,end+.018,-.05,.007)
    rod(gold,.0095,end,end+.019)
    rod(wood,.012,.05,.716,.005)
    rod(gold,.04,.05,.056)
    rod(wood,.039,.056,.092,.013)
    for(const y of [.061,.081,.102,.13,.56,.592,.704,.715]){
      rod(gold,y<.1?.04-(y-.056)*.7:y<.15?.014:.008,y,y+.005)
    }
    const tip=new T.LatheGeometry([[0,.718],[.009,.718],[.02,.743],[.017,.768],[0,.845]]
      .map(([r,y])=>new T.Vector2(r,y)),8)
    add(steel,tip.scale(1,1,.36))
    const [mat,cloth]=pennon()
    place(cloth.applyMatrix4(mount),mat,slot=>slot.pennon,'right',true)
  }else{
    add(steel,blade())
    // Local -X is the cutting edge. Keep the open quillons in the blade plane.
    const path=new T.CatmullRomCurve3([[-.049,.04],[-.039,.046],[0,.047],
      [.037,.048],[.048,.054]].map(([x,y])=>new T.Vector3(x,y,0)))
    add(gold,new T.TubeGeometry(path,24,.0038,10))
    knob(-.049,.04,.0055)
    knob(.048,.054,.0055)
    knob(0,-.051,.011)
    rod(gold,.011,.045,.058,.009)
    mount.multiply(new T.Matrix4().makeRotationY(Math.PI/2))
  }
  for(const [mat,partsForMaterial] of parts){
    place(mergeGeometries(partsForMaterial).applyMatrix4(mount),mat)
  }
}
