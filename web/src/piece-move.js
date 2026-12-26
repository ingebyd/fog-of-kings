import {MathUtils} from 'three'

export const hybridDuration=.94

// A low glide with overlapping lift and travel. The base leads the stop,
// then the free edge of the cloak catches up after the base has landed.
export function hybridPose(seconds,from,to){
  const ease=(a,b)=>MathUtils.smoothstep(seconds,a,b)
  const pulse=(a,b,c)=>ease(a,b)*(1-ease(b,c))
  const direction=Math.sign(to-from)
  const travel=ease(.07,.77)
  const clearance=ease(0,.21)*(1-ease(.59,.83))
  return {
    z:MathUtils.lerp(from,to,travel),
    height:clearance*(.062+.022*4*travel*(1-travel)),
    angle:direction*MathUtils.degToRad(2.6)*clearance*(pulse(.05,.26,.54)-.52*pulse(.54,.66,.81)),
    trail:direction*(-.045*pulse(.09,.38,.68)+.016*pulse(.68,.78,hybridDuration))
  }
}

export function previewMove(figure,contact,reflection,hem){
  const home=figure.position.z
  const away=home-Math.sign(home)
  let time=hybridDuration,returning=false
  function apply({z,height,angle,trail}){
    figure.position.setZ(z).setY(height)
    figure.rotation.x=angle
    contact.position.set(figure.position.x,0,z)
    contact.scale.setScalar(1+height*1.45)
    contact.material.opacity=Math.exp(-height*6)
    reflection.set(figure.position.x,home,z,height)
    // Convert the direction of travel to local cloth coordinates, even
    // when the player has turned the miniature to inspect it.
    if(hem){
      hem[0]=Math.floor(figure.position.x+5)
      hem[1]=-Math.sin(figure.rotation.y)*trail
      hem[2]=Math.cos(figure.rotation.y)*trail
    }
  }
  apply(hybridPose(0,home,away))
  return {
    start(){
      if(time<hybridDuration)return false
      returning=figure.position.z===away
      time=0
      return true
    },
    get moving(){return time<hybridDuration},
    get advanced(){return figure.position.z===away},
    update(dt){
      if(time>=hybridDuration)return false
      time=Math.min(hybridDuration,time+dt)
      const from=returning?away:home
      const to=returning?home:away
      apply(hybridPose(time,from,to))
      return true
    }
  }
}
