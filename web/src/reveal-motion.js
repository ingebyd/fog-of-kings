import {MathUtils} from 'three'

export function plateFrame(time){
  const progress=MathUtils.smoothstep(time,1.32,2.5)
  const lift=Math.sin(progress*Math.PI)
  const angle=Math.PI*(1+progress)
  const radius=.247+.068*lift
  return {
    x:radius*Math.sin(angle),z:radius*Math.cos(angle),y:.059+.052*lift,
    yaw:angle,pitch:-.72-.21*lift,
    arrival:MathUtils.smoothstep(time,1.32,1.57)
  }
}

export function plateVisibility(frame,owner,fade){
  return {
    original:(1-fade)*(owner?1:frame.arrival),
    copy:(1-fade)*frame.arrival
  }
}
