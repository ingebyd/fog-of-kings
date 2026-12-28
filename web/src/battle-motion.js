import {hybridDuration,hybridPose} from './piece-move.js?v=3'
import {contactAt,duelLength,fractureAt,riposteAt} from './duel-motion.js'
import {MathUtils} from 'three'

export const square=at=>({x:at.charCodeAt(0)-65-4.5,z:5.5-Number(at.slice(1))})

// A Scout closes to the last empty square. Only a surviving attacker
// crosses the final square. Combat outcomes always come from the engine.
export function schedule({actor,to,defender,outcome},vienna=false){
  if(outcome==='passed'||outcome==='timed_out')return {approach:0,clashEnd:0,duration:1.5,defeated:null,cues:[]}
  const from=square(actor.at),end=square(to)
  const dx=Math.sign(end.x-from.x),dz=Math.sign(end.z-from.z)
  const stop=defender?{x:end.x-dx,z:end.z-dz}:end
  const distance=Math.abs(stop.x-from.x)+Math.abs(stop.z-from.z)
  // Both armies start facing opposite directions. Rotate them by the same
  // offset so their local +Z axes meet along the line of attack.
  const forward=actor.side==='novgorod'?-1:1
  const yaw=!defender?0:dx?dx*forward*Math.PI/2:dz===forward?0:Math.PI
  const pivot=Math.abs(yaw)===Math.PI ? .46 : yaw ? .32 : 0
  const walk=distance?hybridDuration+.105*(distance-1):0
  // Let the arrow lead the Scout. For adjacent bases the cue has to
  // read on its own, even when neither player needs to turn.
  const depart=defender?Math.max(pivot,walk ? .36 : .92):pivot
  const approach=depart+walk
  function arrowAt(t){
    if(!defender || t<=0 || t>=approach)return null
    const progress=MathUtils.smoothstep(t,0,walk ? .36+.55*walk : .52)
    const opacity=MathUtils.smoothstep(t,0,.14)*(1-MathUtils.smoothstep(t,approach-.23,approach))
    return {x:from.x,z:from.z,dx,dz,range:distance+1,progress,opacity}
  }
  const advance=defender && outcome==='attacker_wins'
  const defeated=!defender?null:outcome==='both_fall'?'both':advance?defender.side:actor.side
  const clashEnd=approach+(defender?duelLength('loss'):0)
  const returnAt=clashEnd+(advance?hybridDuration:0)
  const duration=returnAt+(defeated==='both'?0:pivot)
  function turnAt(seconds){
    if(!pivot || seconds<=0 || seconds>=duration)return 0
    const elapsed=seconds<=returnAt?seconds:duration-seconds
    const u=Math.min(1,Math.max(0,elapsed/pivot))
    return yaw*u*u*(3-2*u)
  }
  const cues=[]
  function step(start,length){
    cues.push([start,'lift'],[start+.88*length,'land'])
  }
  if(walk)step(depart,walk)
  if(defender){
    // A trap or a flag has no sword to cross. Both ranks are already public here.
    const contact=defender.role==='Flag'?'flag':defender.role!=='Trap'?'clash':advance?'disarm':'trap'
    cues.push([approach+contactAt,contact],[approach+.49,'reveal'])
    if(vienna && contact==='clash')cues.push([approach+riposteAt,'riposte'])
    cues.push([approach+1.04,'reveal'],[approach+fractureAt,'break'])
    if([actor,defender].some(p=>p.role==='King' && (defeated==='both'||defeated===p.side)))
      cues.push([approach+fractureAt,'king'])
    if(advance)step(clashEnd,hybridDuration)
  }
  function travel(seconds){
    const final=advance && seconds>=clashEnd
    const a=final?stop:from,b=final?end:stop
    const t=final?seconds-clashEnd:walk?Math.max(0,seconds-depart)*hybridDuration/walk:0
    const p=hybridPose(t,0,1)
    return {x:a.x+(b.x-a.x)*p.z,z:a.z+(b.z-a.z)*p.z,y:p.height,
      rx:dz*p.angle,rz:-dx*p.angle,trailX:dx*p.trail,trailZ:dz*p.trail}
  }
  return {approach,clashEnd,duration,defeated,cues,travel,turnAt,arrowAt}
}
