import * as T from 'three'

const vec = () => new T.Vector3()
const position = bone => bone.getWorldPosition(vec())
const delta = (a,b) => a.clone().sub(b).normalize()
const fingerNames = ['Thumb','Index','Middle','Ring','Pinky']

export function grip(skinned,side,height,center){
  const poses = []
  function pose(bone,axis,amount) {
    const localAxis = axis.clone().applyQuaternion(bone.getWorldQuaternion(new T.Quaternion()).invert())
    const initial = bone.quaternion.clone()
    poses.push(value=>bone.quaternion.copy(initial).multiply(new T.Quaternion().setFromAxisAngle(localAxis,amount*value)))
  }
  const bone = suffix => skinned.skeleton.bones.find(b=>b.name.endsWith(side+'Hand'+suffix))
  const wrist = bone('')
  const middle = position(bone('Middle1'))
  const along = delta(middle,position(wrist))
  const across = delta(position(bone('Index1')),position(bone('Pinky1')))
  const inward = along.clone().cross(across).normalize()
  if(inward.x * (middle.x-center.x)>0) inward.negate()
  const axis = along.clone().cross(inward).normalize()
  const target = middle.clone().addScaledVector(inward,height*0.017)
  pose(wrist,axis,0.09)
  for(const name of fingerNames) {
    for(let joint=1;joint<=3;joint++) {
      const b = bone(name+joint)
      const dir = delta(position(bone(name+(joint+1))),position(b))
      const toPalm = name==='Thumb' ? across.clone().negate().addScaledVector(inward,0.48).normalize() : inward
      const bend = dir.clone().cross(toPalm).normalize()
      pose(b,bend,(name==='Thumb'?[0.31,0.40,0.34]:[0.84,1.08,0.70])[joint-1])
    }
  }
  const handle = new T.Group()
  handle.scale.setScalar(height)
  handle.position.copy(middle).addScaledVector(inward,height*0.017)
  handle.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),across)
  // Per-glove offsets and shaft slopes measured in the closed pose, in grip-local space.
  const [x,z,sx,sz] = side === 'Left'
    ? [0.006375,0.0075,-0.09,-0.0975]
    : [-0.00125,0.00825,-0.03,0.015]
  handle.translateX(x*height)
  handle.translateZ(z*height)
  handle.quaternion.multiply(new T.Quaternion().setFromUnitVectors(
    new T.Vector3(0,1,0),new T.Vector3(sx,1,sz).normalize()
  ))
  wrist.attach(handle)
  return {target,wrist,handle,close:value=>poses.forEach(apply=>apply(value))}
}

export function aim(bone,from,to){
  const parent=bone.parent.getWorldQuaternion(new T.Quaternion())
  const turn=new T.Quaternion().setFromUnitVectors(from.normalize(),to.normalize())
  bone.quaternion.premultiply(parent.clone().invert().multiply(turn).multiply(parent))
  bone.updateWorldMatrix(true,true)
}

// Aim a two-link arm while keeping the curled fingers centred on a prop.
export function fitGrip(body,side,goal,direction,fingers,pole,{curl=.94,offset=.86,handScale=1,correction}={}){
  const joint=name=>body.skeleton.bones.find(b=>b.name.endsWith(side+name))
  const {wrist,handle,close}=grip(body,side,1,vec())
  const arm=joint('Arm'),elbow=joint('ForeArm')
  close(curl)
  wrist.scale.multiplyScalar(handScale)
  function frame(y,z){
    const x=y.clone().cross(z).normalize()
    return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeBasis(x,y,x.clone().cross(y)))
  }
  const axis=new T.Vector3(0,1,0)
  const local=frame(axis.clone().applyQuaternion(handle.quaternion),joint('HandMiddle1').position)
  const orientation=frame(direction,fingers).multiply(local.invert())
  const socket=handle.position.clone().multiplyScalar(offset)
  if(correction)socket.sub(correction.clone().applyQuaternion(orientation.clone().invert()).divide(wrist.getWorldScale(vec())))
  const target=goal.clone().sub(socket.clone().multiply(wrist.getWorldScale(vec())).applyQuaternion(orientation))
  const a=position(arm),b=position(elbow),c=position(wrist)
  const u=a.distanceTo(b),v=b.distanceTo(c)
  const line=target.clone().sub(a)
  const d=T.MathUtils.clamp(line.length(),Math.abs(u-v)+.0001,u+v-.0001)
  line.normalize()
  const along=(u*u-v*v+d*d)/(2*d)
  const bend=Math.sqrt(Math.max(0,u*u-along*along))
  const reach=pole.clone().projectOnPlane(line).normalize().multiplyScalar(bend).addScaledVector(line,along)
  aim(arm,b.sub(a),reach)
  aim(elbow,position(wrist).sub(position(elbow)),target.sub(position(elbow)))
  wrist.quaternion.copy(elbow.getWorldQuaternion(new T.Quaternion()).invert().multiply(orientation))
  wrist.updateWorldMatrix(true,true)
  return {side,goal,centre:wrist.localToWorld(socket),axis:axis.applyQuaternion(handle.getWorldQuaternion(new T.Quaternion()))}
}
