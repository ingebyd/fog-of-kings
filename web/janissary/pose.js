import * as T from 'three'
import {aim,fitGrip} from '../hussar/grip.js'

const V=T.Vector3
export const stepDown=.006
export const figureScale=1.065
const handScale=.9

export function faceForward(root){
  root.rotation.y=-Math.PI/2
  root.updateMatrixWorld(true)
}

// Keep the gun upright on its heel with the barrel ahead of the wood (+Z).
export function gunFrame(){
  return new T.Matrix4().makeRotationY(-Math.PI/2-.16)
    .scale(new V(.00094,.00114,.00094)).setPosition(-.174,0,.084)
}

// Each vector aims one phalanx in musket space. The thumb closes from
// behind the wood while the four fingers cross the barrel towards the rod.
function wrapFingers(body,gun){
  const world=b=>b.getWorldPosition(new V())
  const direction=new T.Matrix3().setFromMatrix4(gun)
  function bend(name,...segments){
    const joint=i=>body.skeleton.bones.find(b=>b.name.endsWith('RightHand'+name+i))
    segments.forEach((segment,i)=>{
      const b=joint(i+1)
      aim(b,world(joint(i+2)).sub(world(b)),new V(...segment).applyMatrix3(direction))
    })
  }
  bend('Thumb',[-5,8,-12],[4,3,-16],[13,-4,-2])
  bend('Index',[13,2,-14],[-2,-1,-16],[-13,-2,-7])
  bend('Middle',[9,1,-18],[-4,-1,-16],[-15,-1,-5])
  bend('Ring',[8,0,-17],[-4,-1,-16],[-14,-2,-6])
  bend('Pinky',[12,-1,-9],[-1,-1,-13],[-6,0,-12])
}

export function standGuard(body,gun){
  const grip=new V(-4,559,0).applyMatrix4(gun)
  grip.y+=stepDown
  // Move the bare palm clear of the asymmetric barrel and fore-end.
  const correction=new V(15.5,2,10.85).applyMatrix3(new T.Matrix3().setFromMatrix4(gun))
  const socket=fitGrip(body,'Right',grip,new V(0,1,0),
    new V(-.12,0,1),new V(-.87,-1,-.43),{curl:.8,offset:.92,handScale,correction})
  wrapFingers(body,gun)
  // Thumb resting by the sash, fingers loosely folded over the belt.
  fitGrip(body,'Left',new V(.075,.557,.073),new V(-.62,.77,.14).normalize(),
    new V(-.42,-.28,.94),new V(.91,-.86,-.77),{curl:.51,handScale})
  return socket
}

export function drape(v,p){
  const smooth=T.MathUtils.smoothstep
  // The pouch and flask share the coat mesh. Keep them in the belt's rest
  // frame and fade the knee clearance out below the flask (y = .44).
  // Narrow the mask above the hips so it stays clear of the sleeves in A-pose.
  const width=T.MathUtils.lerp(.16,.105,smooth(p.y,.395,.51))
  const coat=smooth(p.y,.269,.302)*(1-smooth(p.y,.55,.57))*(1-smooth(Math.abs(p.x),width,width+.025))
  v.lerp(p,coat)
  const hem=coat*(1-smooth(p.y,.31,.435))
  v.z+=hem*smooth(p.z,.012,.068)*(.012+.026*smooth(-p.x,-.065,.06))
}
