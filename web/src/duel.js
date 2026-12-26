import {combatPose,duelLength,reveal,ranks} from './duel-motion.js'
import {plateFrame} from './reveal-motion.js?v=4'
import {revealPlates} from './reveal-plate.js?v=4'
import {contacts} from './objects.js'
import {bindCombat,poseShield} from './duel-pose.js'
import {battleMark} from './duel-mark.js?v=8'

function fighter(scene,figure,side,owner){
  const z=owner ? .5:-.5
  figure.position.set(.5,0,z)
  figure.rotation.y=owner?Math.PI:0
  const shield=figure.getObjectByName('TowerShield')
  const pose=bindCombat(figure,shield)
  const plate=revealPlates(figure,side,owner)
  const shadow=contacts(scene,[{s:1.05}])
  shadow.position.set(.5,0,z)
  return (frame,result,motion)=>{
    figure.visible=frame.fade<1
    pose(frame)
    poseShield(shield,frame)
    plate(ranks[result][side],frame,motion)
    shadow.material.opacity=1-frame.fade
  }
}

export function duel(scene,roster,{reflection,rippleAge},controls,asOrder){
  const blue=fighter(scene,roster.players[0],'novgorod',!asOrder)
  const white=fighter(scene,roster.players[1],'order',asOrder)
  const mark=battleMark(asOrder)
  const play=controls.querySelector('button')
  const select=controls.querySelector('select')
  const scrub=controls.querySelector('input')
  const status=controls.querySelector('output')
  select.value=asOrder?'win':'loss'
  const duration=()=>duelLength(select.value)
  let time=0,playing=false,changed=true
  function seek(t,run){
    time=t
    playing=run
    changed=true
    play.textContent=playing?'Pause':time>=duration()?'Replay':time?'Resume':'Fight'
  }
  select.onchange=()=>seek(0,false)
  play.onclick=()=>seek(time>=duration()?0:time,!playing)
  scrub.oninput=()=>seek(scrub.valueAsNumber*duration(),false)
  controls.hidden=false
  return {place:mark.place,update(dt){
    if(!playing && !changed)return false
    const result=select.value,end=duration()
    if(playing){
      time=Math.min(time+dt,end)
      if(time===end)seek(end,false)
    }
    changed=false
    scrub.value=time/end
    const stage=reveal(time,result)
    rippleAge.value=stage.rippleAge
    const motion=plateFrame(time)
    const label=time<end?'':'Ranks revealed'
    if(status.textContent!==label)status.textContent=label
    mark.update(stage,result)
    const a=combatPose(time,stage.loser==='novgorod')
    const b=combatPose(time,stage.loser==='order')
    blue(a,result,motion)
    white(b,result,motion)
    reflection.set(asOrder ? -.5 : .5,asOrder ? .5 : -.5,1-a.fade,1-b.fade)
    return {refreshPose:true}
  }}
}
