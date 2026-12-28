import {combatPose,contactAt,duelLength,fractureAt,reveal,riposteAt} from './duel-motion.js'
import {battleMark} from './duel-mark.js?v=10'

// Show one of each loadout with the same palette, shadows and equipment as a match.
export function viennaStudy(players,controls,audio){
  const rigs=new Set(),pieces=[]
  const mark=battleMark(false,true)
  for(const f of players){
    const rig=f.userData.viennaRig
    f.visible=!rigs.has(rig)
    if(!f.visible)continue
    const polish=f.userData.id.startsWith('novgorod')
    const col=pieces.filter(p=>p.polish===polish).length
    f.position.set((col-1.5)*1.22,0,polish?3.5:1.6)
    f.rotation.y=0
    rigs.add(rig)
    pieces.push({f,rig,polish})
  }
  const play=controls.querySelector('button'),scrub=controls.querySelector('input')
  const side=controls.querySelector('select')
  side.options[0].textContent='Poland wins'
  side.options[1].textContent='Ottomans win'
  side.value='draw'
  const duration=duelLength('loss')
  let time=0,playing=false,dirty=true
  function seek(t,run){
    time=t
    playing=run
    dirty=true
    play.textContent=run?'Pause':t===duration?'Replay':t?'Resume':'Fight'
  }
  play.onclick=()=>seek(time>=duration?0:time,!playing)
  side.onchange=()=>seek(0,false)
  scrub.oninput=()=>seek(scrub.valueAsNumber*duration,false)
  controls.hidden=false
  window.addEventListener('keydown',e=>{if(e.code==='KeyM' && !e.repeat)play.click()})
  return {place:mark.place,update(dt){
    if(!dirty && !playing)return false
    if(playing){
      if(time<=contactAt && time+dt>contactAt)audio.play('clash')
      if(time<=riposteAt && time+dt>riposteAt)audio.play('riposte')
      if(time<=fractureAt && time+dt>fractureAt)audio.play('break')
      seek(Math.min(duration,time+dt),time+dt<duration)
    }
    dirty=false
    scrub.value=time/duration
    const stage=reveal(time,side.value,side.value==='draw'?'both':undefined)
    mark.update(stage,side.value)
    for(const {f,rig,polish} of pieces){
      const pose=combatPose(time,stage.loser==='both'||stage.loser===(polish?'novgorod':'order'))
      if(pose.fall)rig.apply(f,pose)
      else if(f.userData.falling)rig.restore(f)
    }
    return {refreshPose:true}
  }}
}
