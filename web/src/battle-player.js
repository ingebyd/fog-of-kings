import {battleFigures} from './battle-figures.js'
import {battleAudio} from './battle-audio.js'
import {battleMusic} from '/art/music.js'
import {factions,idle,status} from './battle-feed.js'
import {attachBattle,startTurn} from './battle-entry.js'
import {timeline} from './battle-timeline.js'

// How the replay words a turn that the clock took.
const late={passed:'Turn passes',timed_out:'Battle lost'}

const reasons={no_moves:'No legal moves',flag_captured:'Flag captured',
  threefold_repetition:'Threefold repetition',no_losses:'80 turns without a loss',time_out:'Time ran out'}

function describe({snapshot,cursor,ended,current,last}){
  if(ended){
    const {winner,reason}=snapshot.view.result
    return (winner?factions[winner]+' wins':'Draw')+' · '+reasons[reason]
  }
  const turn=current??last
  if(turn && idle(turn))return factions[turn.actor.side]+' ran out of time · '+late[turn.outcome]
  if(current)return factions[current.actor.side]+' · '+current.actor.at+' → '+current.to
  if(last?.defender){
    const outcome={both_fall:'Both fall',attacker_wins:'Attacker wins',defender_wins:'Defender wins'}
    return last.actor.role+' vs '+last.defender.role+' · '+outcome[last.outcome]
  }
  const {first}=snapshot.view
  if(!first)return 'Novgorod · '+status(snapshot,'novgorod')+'  /  Order · '+status(snapshot,'order')
  const active=cursor%2===0?first:first==='order'?'novgorod':'order'
  return factions[active]+' to move'
}

export function watchBattle(id,roster,switchView,rippleAge){
  const $=sel=>document.querySelector(sel)
  const music=battleMusic()
  const audio=battleAudio(window,document,music)
  const sound=$('#sound')
  function mixer(){
    const off=audio.muted||!audio.volume
    sound.title=off?'Turn sound on':'Mute sound'
    sound.setAttribute('aria-label',sound.title)
    $('#waves').setAttribute('d',off?'M16 9l6 6m0-6l-6 6':'M16 9q3 3 0 6m3-9q6 6 0 12')
  }
  sound.onclick=()=>{
    audio.set(audio.volume||.6,audio.volume>0 && !audio.muted)
    mixer()
  }
  mixer()

  const progress=$('#deployment-progress')
  const models=battleFigures(roster,rippleAge,fraction=>{
    progress.style.setProperty('--fill',fraction)
    progress.ariaValueNow=Math.round(fraction*100)
  })
  // Don't flash the default full army while awaiting the first private view.
  models.settle(new Map())
  const play=$('#play'),turn=$('#turn'),transport=$('#transport'),message=$('#match-status')
  const caption=message.querySelector('output')
  const jump=$('#catch-up')
  const result=$('#battle-result')
  let atEnd=false
  function dismiss(){
    result.hidden=true
  }
  result.querySelector('button').onclick=dismiss
  window.addEventListener('keydown',e=>{if(e.key==='Escape')dismiss()})
  document.addEventListener('pointerdown',e=>{
    if(!result.hidden && !result.contains(e.target))dismiss()
  })
  function verdict({ended,disclosing,snapshot}){
    if(ended && disclosing)return // Let both armies turn their plates first.
    // The server can already know the winner while the board is still
    // playing the opening turns. Only the displayed cursor may end play.
    if(!ended) dismiss()
    else if(!atEnd){
      const {winner,reason}=snapshot.view.result
      const turns=snapshot.view.played
      result.dataset.side=winner||'draw'
      result.querySelector('small').textContent=factions[winner]||'Lake Peipus'
      result.querySelector('h2').textContent=winner?'Victory':'Draw'
      result.querySelector('.verdict-detail').textContent=reasons[reason]+' · '+turns+(turns===1?' turn':' turns')
      result.hidden=false
    }
    atEnd=ended
  }
  let clock,agents,setup
  // The lit clock already shows whose move it is. Say only what it cannot.
  let routine=false,offline=false
  function say(text,turn=false){
    // Nothing the board plays meanwhile may hide a lost connection.
    if(offline)return
    caption.textContent=text
    routine=turn
    message.hidden=routine && !!clock
  }
  const player=timeline(models,audio,state=>{
    const {snapshot,cursor,ended,playing,current}=state
    verdict(state)
    music.playback(playing && !ended && (snapshot.phase==='playing' || snapshot.phase==='finished'),ended)
    const total=snapshot.view.played,finished=snapshot.phase==='finished'
    const deploying=state.deploying || snapshot.phase==='assigning'
    progress.hidden=!deploying || offline
    if(!state.deploying)progress.removeAttribute('aria-valuenow')
    switchView(snapshot.seat==='order',finished,snapshot.view.armySize,deploying)
    const mode=id==='exhibition'?'Sample battle':deploying?'Deployment':finished?'Replay':'Live'
    jump.hidden=finished || total<=cursor+(current?1:0)
    jump.textContent='Turn '+(cursor+(current?1:0))+' of '+total+' · Go live'
    // A running battle only plays forward. The replay opens once it is over.
    transport.hidden=!finished
    play.disabled=turn.disabled=total===0
    $('#speed').hidden=total===0
    for(const b of $('#speed').children)b.setAttribute('aria-pressed',Number(b.value)===state.speed)
    $('header small').textContent='Lake Peipus · '+mode
    const event=current??state.last
    if(state.deploying)say('Your formation')
    else if(snapshot.phase==='assigning')say('Deployment')
    else say(describe(state),!ended && !(event && idle(event)))
    $('#counter').textContent='Turn '+(cursor+(current?1:0))+' / '+total
    turn.max=total
    turn.value=cursor
    play.textContent=ended?'Replay':playing?'Pause':'Play'
  },startTurn)
  // The server's clocks run on while the board replays or is paused.
  const panel=document.querySelectorAll('.clock')
  let received=0
  const time=ms=>{
    const s=Math.max(0,Math.ceil(ms/1000))
    return Math.floor(s/60)+':'+String(s%60).padStart(2,'0')
  }
  function tick(){
    for(const el of panel)el.hidden=!clock&&!agents&&!setup
    if(setup && !offline){
      const ms=setup.clock?.setupRemainingMs
      caption.textContent='Deployment'+(ms?' · '+time(ms-(performance.now()-received)):'')
    }
    if(!clock)return
    const {battleMs,moveLimitMs,moveRemainingMs,active}=clock,spent=performance.now()-received
    for(const el of panel){
      const mine=el.dataset.side===active,left=moveRemainingMs-spent
      el.classList.toggle('active',mine)
      el.classList.toggle('low',mine && left<10000)
      el.querySelector(':scope > span').textContent=time(battleMs[el.dataset.side]-(mine?spent:0))
      el.querySelector('strong').textContent=time(mine?left:moveLimitMs)
    }
  }
  function setClock(snapshot,at){
    clock=snapshot?.phase==='playing' && snapshot.clock?{moveRemainingMs:0,...snapshot.clock,active:snapshot.view.active}:null
    setup=snapshot?.phase==='assigning'?snapshot:null
    agents=snapshot?.agents
    for(const el of panel){
      const side=el.dataset.side,agent=agents?.[side]
      el.querySelector('b span').textContent=factions[side]
      const label=el.querySelector('small')
      label.textContent=agent?[agent.client,agent.model].filter(Boolean).join(' · '):''
      label.title=agent?.model?'Model reported by the agent':''
      el.classList.toggle('identity',!clock&&!setup)
      el.classList.toggle('deploy',!!setup)
      if(!clock)el.classList.remove('active','low')
      if(setup){
        el.classList.toggle('active',!!setup.view[side+'Ready'])
        el.querySelector(':scope > span').textContent=status(setup,side)
      }
    }
    received=at??performance.now()
    message.hidden=routine && !!clock
    tick()
  }
  setInterval(tick,250)
  play.onclick=player.toggle
  jump.onclick=player.latest
  for(const b of $('#speed').children)b.onclick=()=>player.setSpeed(Number(b.value))
  turn.oninput=()=>player.seek(turn.valueAsNumber)
  function lock(){
    atEnd=false
    dismiss()
    music.playback(false,true)
    setClock()
    switchView(false,false)
    player.clear()
    jump.hidden=true
    transport.hidden=true
  }
  function receive(snapshot,at){
    offline=false
    if(!snapshot.seat){
      lock()
      say(['playing','finished'].includes(snapshot.phase)?'Only the two commanders can see this battle':'Waiting for both agents to connect')
      return
    }
    player.receive(snapshot)
    setClock(snapshot,at)
  }
  attachBattle(receive,(text,lost)=>{
    progress.hidden=true
    if(lost)lock()
    setClock()
    offline=false
    say(text)
    offline=true
  })
  return {update:player.update,place:models.place,align:models.align}
}
