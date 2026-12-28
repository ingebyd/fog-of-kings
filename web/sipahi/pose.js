import * as T from 'three'
import {aim,fitGrip} from '../hussar/grip.js'

const V=T.Vector3
export const drop=.009

export function faceForward(root){
  root.rotation.y=-Math.PI/2
  root.updateMatrixWorld(true)
}

function curlHand(body,side,frame){
  const joint=name=>body.skeleton.bones.find(b=>b.name.endsWith(side+'Hand'+name))
  const pos=b=>b.getWorldPosition(new V())
  const axes=new T.Matrix3().setFromMatrix4(frame)
  function curl(name,...segments){
    segments.forEach((segment,i)=>{
      const b=joint(name+(i+1))
      aim(b,pos(joint(name+(i+2))).sub(pos(b)),new V(...segment).applyMatrix3(axes))
    })
  }
  if(side==='Right'){
    curl('Thumb',[10,12,0],[15,7,4],[7,3,10])
    curl('Index',[7,5,18],[15,0,1],[12,-1,-8])
    curl('Middle',[19,0,10],[14,0,-3],[7,0,-13])
    curl('Ring',[17,0,9],[13,0,-6],[6,0,-14])
    curl('Pinky',[16,0,1],[10,0,-9],[1,0,-12])
  }else{
    curl('Thumb',[-10,10,0],[-16,1,3],[-11,-5,4])
    curl('Index',[-18,1,11],[-13,0,-7],[-2,-1,-15])
    curl('Middle',[-20,0,5],[-12,0,-8],[0,0,-14])
    curl('Ring',[-19,0,7],[-12,0,-8],[-1,0,-14])
    curl('Pinky',[-14,0,10],[-11,0,-1],[-8,0,-10])
  }
}

export function equip(body){
  const grip=new V(-.153,.442,.06)
  const centre=new V(.132,.582,.162)
  const yaw=new T.Quaternion().setFromAxisAngle(new V(0,1,0),.817)
  const direction=new V(-.22,-.88,.406).normalize().applyQuaternion(yaw)
  // Roll the fist around the hilt without changing the blade plane.
  const carry=new T.Quaternion().setFromAxisAngle(direction,-.68).multiply(yaw)
  const up=new V(0,1,0)
  const palm=new V(.952,-.052,.302).applyQuaternion(carry).projectOnPlane(direction).normalize()
  const hand=new T.Matrix4().makeBasis(palm,direction,palm.clone().cross(direction))
  // The edge is local -X. Roll the weapon independently of the knuckles.
  const back=up.clone().projectOnPlane(direction).normalize()
  const sabre=new T.Matrix4().makeBasis(back,direction,back.clone().cross(direction))
  sabre.setPosition(grip.clone().addScaledVector(up,-drop))
  const shield=new T.Matrix4().makeRotationY(.51).multiply(new T.Matrix4().makeRotationX(.18))
  shield.setPosition(centre.clone().addScaledVector(up,-drop))
  // The descending hilt runs diagonally across the palm. Keep the wrist
  // in line with the forearm and wrap the fingers around the grip.
  const correction=(frame,x,y,z)=>new V(x,y,z).applyMatrix3(new T.Matrix3().setFromMatrix4(frame)).multiplyScalar(.001)
  const sockets=[
    fitGrip(body,'Right',grip,new V(-.59,-.217,.778).normalize().applyQuaternion(carry),new V(.012,-1,-.087).applyQuaternion(carry),new V(-1,-.5,.03),
      {curl:.84,handScale:.93,offset:1,correction:correction(hand,-6,9.24,6)}),
    fitGrip(body,'Left',centre,up.transformDirection(shield),new V(-.12,-.2,1),new V(.49,-1,-.24),
      {curl:.84,handScale:.93,offset:1,correction:correction(shield,5,0,11)})
  ]
  curlHand(body,'Right',hand)
  curlHand(body,'Left',shield)
  return {sockets,sabre,shield}
}

export function drape(v,p){
  const smooth=T.MathUtils.smoothstep
  const width=T.MathUtils.lerp(.164,.102,smooth(p.y,.36,.53))
  const hem=smooth(p.y,.23,.26)*(1-smooth(p.y,.52,.58))*(1-smooth(Math.abs(p.x),width,width+.025))
  v.lerp(p,hem)
  v.z+=hem*smooth(p.z,.01,.067)*(1-smooth(p.y,.30,.48))*(.009+.028*smooth(-p.x,-.06,.063))
}
