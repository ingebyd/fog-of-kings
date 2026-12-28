import {idle,initialPosition,lossesAt,positionAt,resolveTurn,syncHistory} from './battle-feed.js'
import {schedule} from './battle-motion.js?v=sabres2'
import {kneelAt} from './duel-motion.js'

// Receiving turns never advances the displayed cursor. A player can
// pause or rewind while both agents keep playing.
export function timeline(figures,sound,refresh,from){
  const track={history:[],pieces:initialPosition()}
  let speed=1,cursor=0,shown=initialPosition(),playing=true,time=0,plan,dirty=true,replay=false
  let deployment,disclosure
  // All ranks open once the board itself has shown the end, or before the first
  // turn for a player who comes back to a finished battle. Rewinding keeps them.
  let opened=false,returning=false
  const finished=()=>track.snapshot?.phase==='finished' && cursor===track.history.length
  function status(){
    refresh({speed,cursor,playing,replay,deploying:!!deployment,disclosing:!!disclosure,ended:finished(),snapshot:track.snapshot,
      last:track.history[cursor-1],current:plan && track.history[cursor]})
  }
  function reset(deploy=false){
    time=0
    plan=null
    disclosure=null
    const {insignia,enemy}=track.snapshot??{}
    const open=enemy && !opened && !deploy && (returning||finished())
    if(deploy && returning)opened=true
    figures.settle(shown,insignia,lossesAt(track.history,cursor),opened?enemy:undefined)
    if(open){
      opened=true
      disclosure=figures.disclosure?.(shown,enemy)
      time=finished()?0:-.9 // A replay opens under the fading title.
      disclosure?.(time)
    }
    deployment=deploy?figures.deployment?.(track.snapshot.seat,track.snapshot.view.armySize):null
    deployment?.(0)
    dirty=true
    status()
  }
  function seek(n,play=false,deploy=false){
    cursor=n
    replay=track.snapshot?.phase==='finished' || cursor<track.history.length
    shown=positionAt(track.history,cursor,track.snapshot?.view.armySize)
    playing=play && !finished()
    reset(deploy)
  }
  // Drop everything one side knew before another side, or nobody, looks at the board.
  function clear(){
    deployment=null
    disclosure=null
    opened=returning=false
    Object.assign(track,{history:[],pieces:initialPosition(),snapshot:undefined})
    speed=1
    cursor=time=0
    shown=initialPosition()
    playing=true
    replay=false
    plan=null
    figures.settle(shown)
    dirty=true
  }
  function receive(snapshot){
    if(track.snapshot && track.snapshot.seat!==snapshot.seat)clear()
    const first=!track.snapshot
    const count=Object.keys(track.snapshot?.insignia??{}).length
    if(!syncHistory(track,snapshot))throw Error('Stale snapshot')
    const assigned=Object.keys(snapshot.insignia??{}).length
    const deploy=!count && assigned && (snapshot.phase!=='finished'||from===0 && snapshot.view.played>0)
    if(first){
      returning=snapshot.phase==='finished'
      const start=snapshot.phase==='finished'?0:Math.min(from??track.history.length,track.history.length)
      seek(start,true,deploy && !start)
    }else if(count!==assigned)reset(deploy && !cursor)
    else status()
  }
  function update(dt){
    const event=track.history[cursor]
    const changed=dirty
    dirty=false
    if(disclosure && dt>0){
      time+=dt
      if(disclosure(time)){
        disclosure=null
        time=0
        status()
      }
      return 'motion'
    }
    if(!playing || dt<=0)return changed?'motion':false
    if(deployment){
      time+=dt
      if(deployment(time)){
        deployment=null
        time=0
        status()
      }
      return 'motion'
    }
    if(!event)return changed?'motion':false
    if(!plan){
      plan=schedule(event,figures.vienna)
      status()
    }
    const prev=time
    time+=dt*(track.snapshot.phase==='finished'?speed:1)
    for(const [at,cue] of plan.cues)if(prev<=at && time>at)sound.play(cue)
    if(time<plan.duration){
      if(!idle(event))figures.animate(shown,event,plan,time)
      if(!changed && event.defender && prev>=plan.approach && time<plan.approach+kneelAt)return 'reveal'
    }else{
      resolveTurn(shown,event)
      cursor++
      if(cursor===track.history.length)replay=finished()
      if(finished()){
        playing=false
        sound.play('end')
      }
      reset()
    }
    return 'motion'
  }
  return {receive,clear,seek,update,latest:()=>seek(track.history.length,true),setSpeed(rate){
    if(track.snapshot?.phase!=='finished'||![1,2,4].includes(rate))return
    speed=rate
    status()
  },toggle(){
    if(finished())return seek(0,true)
    playing=!playing
    status()
  }}
}
