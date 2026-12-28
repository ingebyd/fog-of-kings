import {strengthPlate,drawPlate,navy,burgundy} from './insignia.js?v=types5'
import {unitTypes} from './unit-types.js'
import {painted} from './objects.js'
import {plateVisibility} from './reveal-motion.js?v=4'

const reverse={strength:null,path:'M50 9 82 50 50 91 18 50Z M50 29 67 50 50 71 33 50Z'}

function prepare(plate){
  const face=plate.getObjectByName('Enamel')
  plate.material=plate.material.clone()
  face.material=face.material.clone()
  for(const mesh of [plate,face]){
    mesh.material.transparent=true
    mesh.material.depthWrite=false
    mesh.material.alphaTest=.001
  }
  plate.renderOrder=1
  face.renderOrder=2
  return face.material
}

function show(plate,face,opacity){
  plate.visible=opacity>0
  plate.material.opacity=face.opacity=opacity
}

// Attach after binding the kneeling rig. Each side gets its own physical
// plate, but only the owner's view may read the permanent engraving.
export function revealPlates(figure,side,owner,spectator=false,vienna=false){
  const enamel=vienna?(side==='novgorod'?burgundy:'#073c2e'):side==='novgorod'?navy:burgundy
  const original=strengthPlate(reverse,enamel)
  const copy=original.clone()
  figure.add(original,copy)
  const fixed=prepare(original),travelling=prepare(copy)
  const rank=owner||spectator?fixed.map:painted(496,228,()=>{})
  travelling.map=rank
  let previous
  return (strength,pose,frame,known=false,arrival=1)=>{
    const visibility=plateVisibility(frame,owner||known,pose.fade)
    original.position.y=.059+.16*(1-arrival)
    original.scale.setScalar(1.22+.52*Math.sin(Math.PI*arrival))
    show(original,fixed,visibility.original*arrival)
    show(copy,travelling,visibility.copy)
    if(!original.visible)return
    if(previous!==strength){
      drawPlate(rank.image,typeof strength==='number'?unitTypes[strength-1]:strength,enamel)
      rank.needsUpdate=true
      previous=strength
    }
    if(!copy.visible)return
    copy.position.set(frame.x,frame.y,frame.z)
    copy.rotation.set(frame.pitch,frame.yaw,0,'YXZ')
  }
}
