import * as T from 'three'
import {aim,grip,fitGrip} from '../hussar/grip.js'

const V=T.Vector3
export const stepDown=.007
export const figureScale=1.018

export function faceForward(root){
  root.rotation.y=-Math.PI/2
  root.updateMatrixWorld(true)
}

// Keep the wrist aligned with the forearm while the round grip turns in the palm.
function palmFrame(){
  return new T.Matrix4().makeRotationFromEuler(new T.Euler(.15,.68,.254,'YXZ'))
    .scale(new V(.001,.001,.001)).setPosition(.162,.546,.14)
}

// +X runs from grip to string. Turn it back towards the elbow while
// giving the lower limb a little clearance past the hem.
export function bowFrame(lowered=false){
  if(lowered){
    // Keep the tips level and cant the string up into the gap inside the sleeve.
    const along=new V(.1,0,1).normalize()
    const string=new V(0,1,0).applyAxisAngle(along,.48)
    return new T.Matrix4().makeBasis(string,along,string.clone().cross(along))
      .scale(new V(.001,.001,.001)).setPosition(.18,.452,.008)
  }
  return palmFrame().multiply(new T.Matrix4().makeRotationY(1.232))
}

export function quiverFrame(){
  const bottom=new V(-.178,.263,-.028)
  const rim=new V(-.122,.501,.068)
  const up=rim.clone().sub(bottom).normalize()
  const right=up.clone().cross(new V(-.91,0,.40)).normalize()
  return new T.Matrix4().makeBasis(right,up,right.clone().cross(up))
    .scale(new V(.001,.001,.001)).setPosition(bottom)
}

function wrapFingers(body,direction){
  const world=b=>b.getWorldPosition(new V())
  function bend(name,...segments){
    const joint=i=>body.skeleton.bones.find(b=>b.name.endsWith('LeftHand'+name+i))
    segments.forEach((segment,i)=>{
      const b=joint(i+1)
      aim(b,world(joint(i+2)).sub(world(b)),new V(...segment).applyMatrix3(direction))
    })
  }
  bend('Thumb',[-12,9,-7],[-16,1,0],[-10,-3,6])
  bend('Index',[-18,2,-2],[-10,0,-12],[-1,-2,-15])
  bend('Middle',[-20,1,-2],[-9,-1,-12],[2,-1,-15])
  bend('Ring',[-19,0,1.65],[-10,0,-12],[2,0,-15])
  bend('Pinky',[-13,-2,7],[-11,-1,-3.2],[-5,0,-12])
}

export function carryBow(body,bow,lowered=false){
  const target=new V().setFromMatrixPosition(bow)
  target.y+=stepDown
  // Below the belt the grip crosses the palm diagonally. Let the knuckles
  // follow the descending forearm while the fingers wrap the upright handle.
  const upright=bowFrame()
  const turn=lowered?bow.clone().multiply(new T.Matrix4().makeRotationY(.13)).multiply(upright.clone().invert()):new T.Matrix4()
  const palmAxis=new V(0,1,0).transformDirection(upright).applyAxisAngle(new V(1,0,0),.217).transformDirection(turn)
  const direction=new T.Matrix3().setFromMatrix4(turn.clone().multiply(palmFrame()))
  const correction=new V(1,-1,17).applyMatrix3(direction)
  const socket=fitGrip(body,'Left',target,palmAxis,new V(-.02,-.12,1).transformDirection(turn),
    lowered?new V(.92,-.3,-.25):new V(.5,-1,-.81),{curl:.92,offset:1,handScale:.92,correction})
  wrapFingers(body,direction)
  const joint=s=>body.skeleton.bones.find(b=>b.name.endsWith('Right'+s))
  const pos=b=>b.getWorldPosition(new V())
  const {wrist,close}=grip(body,'Right',1,new V())
  close(.31)
  wrist.scale.multiplyScalar(.92)
  const arm=joint('Arm'),elbow=joint('ForeArm')
  aim(arm,pos(elbow).sub(pos(arm)),new V(-.475,-1,.013))
  aim(elbow,pos(wrist).sub(pos(elbow)),new V(-.34,-1,.51))
  aim(wrist,pos(joint('HandMiddle1')).sub(pos(wrist)),new V(-.07,-1,.46))
  return socket
}

export function drape(v,p){
  const smooth=T.MathUtils.smoothstep
  const width=T.MathUtils.lerp(.16,.102,smooth(p.y,.39,.523))
  const coat=smooth(p.y,.26,.296)*(1-smooth(p.y,.535,.582))*(1-smooth(Math.abs(p.x),width,width+.02))
  v.lerp(p,coat)
  v.z+=coat*smooth(p.z,.01,.073)*(1-smooth(p.y,.32,.49))*(.009+.025*smooth(p.x,-.06,.063))
}
