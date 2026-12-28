import * as T from 'three'
import {aim,grip,fitGrip} from '../hussar/grip.js'

const V=T.Vector3,Q=T.Quaternion
const world=b=>b.getWorldPosition(new V())
const rotation=b=>b.getWorldQuaternion(new Q())
const up=new V(0,1,0)
export const stepDown=.008

export function faceForward(root){
  root.rotation.y=-Math.PI/2
  root.updateMatrixWorld(true)
}

// The model's sole plane is y=0. Keep both poses on the same base and
// register the support on the low point of the upturned beak.
export function equipmentPose(rest=false){
  const axis=rest?new V(0,1,.135).normalize():up.clone()
  const base=rest?new V(-.026,0,.192):new V(-.165,0,.098)
  const shaft=new T.Matrix4().makeRotationFromQuaternion(new Q().setFromUnitVectors(up,axis))
  // The cutting edge faces forward (+Z) in the one-handed carry.
  if(!rest)shaft.multiply(new T.Matrix4().makeRotationY(-Math.PI/2))
  shaft.scale(new V(.001,.00077,.001)).setPosition(base)
  shaft.multiply(new T.Matrix4().makeTranslation(0,458,0))
  const seat=new V(-31,592,0).applyMatrix4(shaft)
  const gun=new T.Matrix4()
  if(rest){
    gun.makeBasis(up,new V(0,0,1),new V(1,0,0))
    gun.setPosition(seat.x,seat.y+.020,.025)
  }else{
    gun.makeRotationFromEuler(new T.Euler(.047,0,-.365))
    gun.setPosition(-.109,.258-stepDown,-.109)
  }
  gun.scale(new V(.001,.001,.001))
  return {rest,base,axis,shaft,seat,gun}
}


function turn(bone,angles){
  const parent=rotation(bone.parent)
  bone.quaternion.premultiply(parent.clone().invert().multiply(new Q().setFromEuler(angles)).multiply(parent))
  bone.updateWorldMatrix(true,true)
}

export function holdHalberd(body,equipment=equipmentPose()){
  const joint=name=>body.skeleton.bones.find(b=>b.name.endsWith(name))
  const sockets=[]
  const {rest,axis,base,gun}=equipment
  if(rest){
    turn(joint('Spine1'),new T.Euler(.12,-.39,0))
    turn(joint('Neck'),new T.Euler(.19,.25,.42))
    turn(joint('Head'),new T.Euler(-.18,.19,-.1))
  }
  for(const side of ['Right','Left']){
    const right=side==='Right'
    if(!rest && !right){
      const {wrist,close}=grip(body,side,1,new V())
      const arm=joint(side+"Arm"),elbow=joint(side+"ForeArm")
      close(.22)
      aim(arm,world(elbow).sub(world(arm)),new V(.34,-1,-.06))
      aim(elbow,world(wrist).sub(world(elbow)),new V(.08,-1,.27))
      aim(wrist,world(joint('LeftHandMiddle1')).sub(world(wrist)),new V(-.07,-1,.13))
      continue
    }
    const onGun=rest && right
    const direction=onGun?new V(0,0,1):axis
    const fingers=onGun?new V(.9,-.5,0):right?new V(.32,0,1):new V(-.46,0,1)
    const goal=onGun?new V(-19,148,0).applyMatrix4(gun):base.clone().addScaledVector(axis,rest?.688:.664)
    goal.y+=stepDown
    const pole=onGun?new V(-1,-.36,-.6):right?new V(-1,-1,-.3):new V(.55,-1,-.1)
    sockets.push(fitGrip(body,side,goal,direction,fingers,pole,onGun?{curl:.72,offset:1}:{}))
  }
  return sockets
}
