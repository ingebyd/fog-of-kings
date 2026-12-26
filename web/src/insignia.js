import * as T from 'three'
import { painted } from './objects.js'
export { portraits as insignia } from './unit-types.js'

export const navy='#0b1937', burgundy='#390d1b'

function gilt(c, height) {
  const g = c.createLinearGradient(0, 0, 0, height)
  for (const [at, color] of [[0,'#d8a065'],[.28,'#fff2c3'],[.7,'#eed399'],[1,'#b77c44']]) {
    g.addColorStop(at, color)
  }
  return g
}

const plaque = new T.Shape()
const outline = [[-108,-57],[108,-57],[124,-41],[124,41],[108,57],[-108,57],[-124,41],[-124,-41]]
for(const [i,[x,y]] of outline.entries()){
  if(i===0) plaque.moveTo(x,y)
  else plaque.lineTo(x,y)
}
plaque.closePath()
const bezel=new T.ExtrudeGeometry(plaque,{depth:12,bevelSize:3,bevelThickness:3,bevelSegments:2})
bezel.scale(.001,.001,.001)
const brass=new T.MeshStandardMaterial({color:0xdca655,roughness:.38,metalness:.42})
const panel=new T.PlaneGeometry(.248,.114)

// The legend and the miniature use exactly the same artwork.
export function drawPlate(canvas,unit,enamel){
  const {strength}=unit
  const c=canvas.getContext('2d'), w=canvas.width, h=canvas.height
  c.save()
  c.translate(w/2,h/2)
  c.scale(2,-2)
  c.beginPath()
  for(const [x,y] of outline)c.lineTo(x,y)
  c.closePath()
  c.clip()
  c.resetTransform()
  c.fillStyle=enamel
  c.fillRect(0,0,w,h)
  const glaze=c.createLinearGradient(0,0,0,h)
  glaze.addColorStop(0,'#fff3cf30')
  glaze.addColorStop(.48,'#faf1e500')
  glaze.addColorStop(1,'#0007')
  c.fillStyle=glaze
  c.fillRect(0,0,w,h)
  c.strokeStyle=gilt(c,h)
  c.lineWidth=16
  c.stroke()
  c.save()
  const special=strength===null
  c.translate(special?156:33,22)
  c.scale(1.84,1.84)
  c.fillStyle=gilt(c,100)
  c.shadowColor='#000c'
  c.shadowOffsetY=4
  c.shadowBlur=3
  c.fill(new Path2D(unit.path),'evenodd')
  c.restore()
  c.fillStyle=gilt(c,h)
  if(special){
    c.fill(new Path2D('M38 114 54 106 140 114 54 122Z M458 114 442 106 356 114 442 122Z'))
    c.restore()
    return
  }
  c.fill(new Path2D('M235 32 239 99 249 114 239 129 235 196 231 129 221 114 231 99Z'))
  c.font='bold 180px Georgia, serif'
  c.textAlign='center'
  c.fillStyle='#fff0c1'
  const digits=String(strength)
  const metrics=c.measureText(digits)
  c.translate(358,h/2)
  c.scale(1,148/(metrics.actualBoundingBoxAscent+metrics.actualBoundingBoxDescent))
  c.fillText(digits,0,(metrics.actualBoundingBoxAscent-metrics.actualBoundingBoxDescent)/2,207)
  c.restore()
}

export function strengthPlate(unit,enamel=burgundy){
  const map=painted(496,228,c=>drawPlate(c.canvas,unit,enamel))
  const plate=new T.Mesh(bezel,brass)
  const face=new T.Mesh(panel,new T.MeshBasicMaterial({map,alphaTest:.5,toneMapped:false}))
  face.name='Enamel'
  face.position.z=.0153
  plate.add(face)
  plate.rotation.set(-.72,Math.PI,0,'YXZ')
  plate.scale.setScalar(1.22)
  plate.position.set(0,.059,-.247)
  return plate
}
