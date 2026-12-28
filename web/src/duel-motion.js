import {MathUtils} from 'three'

// Example strengths for the two preview pieces. A match will supply revealed ranks.
export const ranks={
  win:{novgorod:8,order:5},
  loss:{novgorod:5,order:8},
  draw:{novgorod:7,order:7}
}
export const contactAt=.16
// The two contacts in sabres.mp3 are separated by a short silent seam.
export const sabreGap=.45
export const riposteAt=contactAt+sabreGap
export const fractureAt=1.91
export const kneelAt=2.41
export const duelLength=result=>result==='draw'?2.84:3.94

export function reveal(t,result,defeated){
  const ease=(a,b)=>MathUtils.smoothstep(t,a,b)
  const loser=defeated??(result==='draw'?null:result==='win'?'order':'novgorod')
  const rise=ease(0,.4)
  return {
    time:t,rippleAge:t>contactAt && t<contactAt+1.4?t-contactAt:0,
    rise,opacity:rise*(1-ease(2.53,2.84)),left:ease(.49,.77),right:ease(1.04,1.32),
    drift:ease(0,.76),mist:ease(0,.18)*(1-ease(.45,.76)),
    glint:ease(.21,.37)*(1-ease(.37,.61)),
    broken:loser?MathUtils.clamp((t-fractureAt)/.59,0,1):0,loser
  }
}

export function combatPose(t,loses){
  const ease=(a,b)=>loses?MathUtils.smoothstep(t,a,b):0
  const fall=ease(kneelAt,3.03)
  const bow=ease(2.68,3.24)
  const impact=ease(2.94,3.03)*(1-ease(3.03,3.19))
  return {fall,lean:.28*bow+.05*impact,nod:.11*fall+.29*bow+.06*impact,fade:ease(3.32,3.94)}
}
