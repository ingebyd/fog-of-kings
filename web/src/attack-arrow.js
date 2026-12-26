import {Mesh,MeshBasicMaterial,PlaneGeometry} from 'three'
import {painted} from './objects.js'

// The two halves share one texture and one draw call. Stretch the shaft
// independently so the point keeps its shape on long Scout attacks.
export function attackArrow(scene){
  const map=painted(512,256,c=>{
    const shape=new Path2D('M4 128 L178 100 H323 L270 36 L482 128 L270 220 L323 156 H178 Z')
    const gold=c.createLinearGradient(0,65,0,190)
    for(const [at,color] of [[0,'#e29732'],[.47,'#fff7ca'],[.52,'#ffc34d'],[1,'#bf6313']])
      gold.addColorStop(at,color)
    c.lineJoin='round'
    c.lineWidth=16
    c.strokeStyle='#542909'
    c.shadowBlur=21
    c.shadowColor='#ffb12e'
    c.stroke(shape)
    c.shadowBlur=0
    c.fillStyle=gold
    c.fill(shape)
    c.strokeStyle='#fff4ba'
    c.lineWidth=5
    c.stroke(shape)
  })
  const plane=new PlaneGeometry(1,.48,2,1)
  const arrow=new Mesh(plane,new MeshBasicMaterial({map,transparent:true,depthWrite:false,toneMapped:false}))
  arrow.name='Attack direction'
  arrow.frustumCulled=false
  arrow.visible=false
  arrow.renderOrder=3
  scene.add(arrow)
  const position=plane.attributes.position
  let frame
  function set(next){
    frame=next
    arrow.visible=!!next
  }
  function align(camera){
    if(!frame)return
    const {x,z,dx,dz,range,progress,opacity}=frame
    // Seen end-on at table height, the attacker hides the entire gap.
    // Run the short arrow along the near edge of the two bases instead.
    const cx=camera.position.x-x,cz=camera.position.z-z
    const across=cz*dx-cx*dz
    const along=cx*dx+cz*dz
    const edge=range===1?Math.min(1,Math.abs(along)/camera.position.y):0
    const offset=(across<0?-1:1)*.32*edge
    const rim=.23-.16*edge
    const length=(range-2*rim)*progress
    arrow.position.set(x+dx*rim-dz*offset,.012,z+dz*rim+dx*offset)
    arrow.rotation.set(-Math.PI/2,-Math.atan2(dz,dx),0,'YXZ')
    arrow.material.opacity=opacity
    const head=Math.min(.29,length*.58)
    for(const i of [0,3]){
      position.setX(i,0)
      position.setX(i+1,length-head)
      position.setX(i+2,length)
    }
    position.needsUpdate=true
    arrow.scale.y=head/.29
  }
  return {set,align}
}
