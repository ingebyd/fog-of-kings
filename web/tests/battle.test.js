import test from 'node:test'
import assert from 'node:assert/strict'
import {initialPosition,positionAt,syncHistory,follow} from '../src/battle-feed.js'
import {battleAudio} from '../src/battle-audio.js'
import {schedule} from '../src/battle-motion.js'
import {timeline} from '../src/battle-timeline.js'
import {combatPose,reveal} from '../src/duel-motion.js'
import {details} from '../src/piece-card.js'
import {unitTypes} from '../src/unit-types.js'

test('piece cards describe every rank and hide undisclosed enemy roles',()=>{
  const piece={id:'order-C10',at:'D7'}
  const hidden=details(piece,'novgorod')
  assert.equal(hidden.title,'Hidden rank')
  assert.equal(hidden.rank,'Unknown strength')
  assert.equal(hidden.path,undefined)
  assert.equal(details(piece,'order').title,'Awaiting rank')
  for(const unit of unitTypes){
    const card=details({...piece,unit},'novgorod')
    assert.equal(card.place,'D7')
    assert.equal(card.title,unit.name)
    assert.equal(card.rank,unit.strength?'Strength '+unit.strength:'Immobile')
    assert.ok(card.note && card.move && card.path)
  }
})

const blue=(at,role,strength)=>piece('novgorod',at,role,strength)
const red=(at,role,strength)=>piece('order',at,role,strength)
function piece(side,at,role,strength){
  return {side,id:side+'-'+at,at,...(role?{role,public:true,strength}:{})}
}
const move=(turn,actor,to)=>({turn,actor,to,outcome:'advance'})
const attack=(turn,actor,defender,outcome)=>({turn,actor,defender,to:defender.at,outcome})
const scout=blue('E2','Scout',2)
const events=[
  move(1,blue('B2'),'B3'),move(2,red('B9'),'B8'),
  attack(3,scout,red('E9','Spy',1),'attacker_wins'),
  attack(4,red('A9','Scout',2),blue('A2','Scout',2),'both_fall'),
  attack(5,{...scout,at:'E9'},red('E10','Flag'),'attacker_wins')
]
function snapshot(n,after=0){
  return {ready:4,seat:'novgorod',phase:n===5?'finished':'playing',joined:{novgorod:true,order:true},
    view:{played:n,pieces:[...positionAt(events,n).values()]},history:events.slice(after,n)}
}

test('public positions deduplicate turns, reject gaps and never project future reveals backwards',()=>{
  const track={history:[],pieces:initialPosition()}
  syncHistory(track,snapshot(1))
  assert.throws(()=>syncHistory(track,snapshot(4,2)),/gap/)
  assert.equal(track.history.length,1)
  syncHistory(track,snapshot(3))
  syncHistory(track,snapshot(3,1))
  syncHistory(track,snapshot(5,3))
  assert.equal(syncHistory(track,snapshot(4)),false)
  assert.equal(track.pieces.size,36)
  assert.equal(track.pieces.get(scout.id).at,'E10')
  assert.equal(positionAt(track.history,2).get(scout.id).role,undefined)
  assert.equal(positionAt(track.history,3).get(scout.id).role,'Scout')
  assert.equal(positionAt(track.history,4).has('order-A9'),false)
  assert.equal(positionAt(track.history,4).has('novgorod-A2'),false)
  assert.throws(()=>syncHistory(track,{...snapshot(5),seat:undefined}),/one side/)
  const bad=snapshot(5)
  bad.view.pieces[0].at='X0'
  assert.throws(()=>syncHistory(track,bad),/disagree/)
})

test('wine ripples follow contact time and reset on rewind',()=>{
  for(const start of ['A2','A8']){
    const plan=schedule(attack(1,blue(start,'Scout',2),red('A9','Warrior',4),'defender_wins'))
    const [hit]=plan.cues.find(([,cue])=>cue==='clash')
    const age=t=>reveal(t-plan.approach,'draw',plan.defeated).rippleAge
    assert.equal(age(hit-.01),0)
    assert.ok(Math.abs(age(hit+.4)-.4)<1e-6)
    assert.equal(age(hit+1.5),0)
    assert.equal(age(0),0)
  }
})

test('Spy beats King, Trap survives twice and Trapper advances',()=>{
  const trap=red('B9','Trap')
  const log=[
    attack(1,blue('A2','Spy',1),red('A9','King',10),'attacker_wins'),
    attack(2,blue('B2','Scout',2),trap,'defender_wins'),
    attack(3,blue('C2','Warrior',4),trap,'defender_wins'),
    attack(4,blue('D2','Trapper',3),trap,'attacker_wins')
  ]
  assert.deepEqual(log.map(e=>schedule(e).defeated),['order','novgorod','novgorod','order'])
  const sounds=e=>schedule(e).cues.map(c=>c[1]).filter(c=>['clash','trap','disarm','flag','king'].includes(c))
  assert.deepEqual(log.map(sounds),[['clash','king'],['trap'],['trap'],['disarm']])
  assert.deepEqual(sounds(attack(5,blue('E2','King',10),red('E9','King',10),'both_fall')),['clash','king'])
  assert.deepEqual(sounds(attack(5,blue('E2','King',10),red('E9','Scout',2),'attacker_wins')),['clash'])
  assert.deepEqual(sounds(attack(5,blue('E2','King',10),trap,'defender_wins')),['trap','king'])
  assert.equal(positionAt(log,3).get(trap.id).public,true)
  const final=positionAt(log,4)
  assert.equal(final.get('novgorod-A2').at,'A9')
  assert.equal(final.get('novgorod-D2').at,'B9')
  assert.equal(final.has(trap.id),false)
})

test('a battle ending at deployment opens on the final formation without playback',()=>{
  const data=snapshot(0)
  data.phase='finished'
  data.view.result={winner:'order',reason:'no_moves'}
  let state
  const player=timeline({settle(){},animate:()=>assert.fail('no moves')},null,s=>state=s)
  player.receive(data)
  player.update(1)
  assert.equal(state.ended,true)
  assert.equal(state.playing,false)
  assert.equal(state.cursor,0)
  assert.equal(state.replay,true)
})

test('a turn lost to the clock moves nothing and still ends the replay',()=>{
  const late=(turn,side,outcome)=>({turn,actor:{side},to:'',outcome,result:{}})
  const log=[events[0],late(2,'order','passed'),late(3,'novgorod','timed_out')]
  assert.deepEqual(positionAt(log,3),positionAt(log,1))
  let state
  const player=timeline({settle(){},animate:()=>assert.fail('nothing to animate')},{play(){}},s=>state=s)
  player.receive({...snapshot(1),phase:'playing'})
  player.receive({...snapshot(1),phase:'finished',history:log.slice(1),view:{...snapshot(1).view,played:3}})
  for(let i=0;i<40;i++)player.update(.1)
  assert.equal(state.ended,true)
})

test('long attacks stop adjacent for the duel, then only winning attackers move in',()=>{
  const win=schedule(events[2]),tie=schedule(events[3])
  assert.equal(win.travel(win.approach).z,-2.5)
  assert.equal(win.travel(win.clashEnd).z,-2.5)
  assert.equal(win.travel(win.duration).z,-3.5)
  assert.equal(tie.defeated,'both')
  assert.equal(tie.travel(tie.duration).z,2.5)
  assert.ok(tie.duration-tie.approach>=3.93)
})

test('replay, pause, reconnect and live catch-up share the same completed position',()=>{
  let state,position
  const played=[]
  const figures={settle:p=>position=new Map(p),animate:()=>{}}
  const sound={play:name=>played.push(name)}
  const player=timeline(figures,sound,s=>state=s)
  player.receive(snapshot(1))
  player.receive(snapshot(3,1))
  player.update(.05)
  player.toggle()
  player.receive(snapshot(3))
  player.receive(snapshot(5,3))
  player.update(4)
  assert.equal(state.cursor,1)
  player.toggle()
  for(let i=0;i<460;i++)player.update(.05)
  assert.equal(state.ended,true)
  assert.equal(played.filter(x=>x==='clash').length,2)
  assert.equal(played.filter(x=>x==='flag').length,1)
  assert.equal(played.filter(x=>x==='end').length,1)
  assert.deepEqual(position,positionAt(events,5))
  player.toggle()
  assert.deepEqual(position,initialPosition())
  player.seek(2)
  assert.equal(position.get(scout.id).public,undefined)
  player.latest()
  assert.deepEqual(position,positionAt(events,5))
})

test('a player follows with the browser session, names a side and requests only the missing suffix',async t=>{
  const urls=[],seen=[]
  t.mock.method(globalThis,'fetch',async (url,init)=>{
    urls.push(url)
    assert.equal(init.credentials,'same-origin')
    return {ok:true,json:()=>urls.length===1?snapshot(2):snapshot(5,2)}
  })
  await follow('a'.repeat(32),s=>seen.push(s.view.played),assert.fail,new AbortController().signal,undefined,'order')
  assert.deepEqual(seen,[2,5])
  assert.match(urls[0],/watch\?after=0&side=order$/)
  assert.match(urls[1],/watch\?after=2&follow=1&phase=playing&ready=4&seat=novgorod&side=order$/)
})

test('Vienna uses sabres for blade contact in battle and in the pose preview',()=>{
  function requested(options){
    const win=new EventTarget(),urls=[]
    win.navigator={}
    win.AudioContext=class {
      state='running'
      createGain(){return {gain:{},connect(){}}}
    }
    win.fetch=async url=>{urls.push(url.split('?')[0]);return {ok:false}}
    battleAudio(win,new EventTarget(),undefined,options)
    return urls
  }
  const original=requested()
  assert.ok(original.includes('/art/swords.mp3'))
  assert.deepEqual(requested({vienna:true}),original.map(url=>url.replace('swords','sabres')))
  assert.deepEqual(requested({vienna:true,effects:['clash']}),['/art/sabres.mp3'])
})

test('only a Vienna blade clash schedules the second contact, respecting replay pause and speed',()=>{
  const second=event=>schedule(event,true).cues.filter(([,cue])=>cue==='riposte').length
  assert.deepEqual(events.map(second),[0,0,1,1,0])
  assert.equal(second(attack(1,scout,red('E9','Trap'),'defender_wins')),0)
  assert.ok(!schedule(events[2]).cues.some(([,cue])=>cue==='riposte'))
  const played=[]
  const player=timeline({vienna:true,settle(){},animate(){}},{play:name=>played.push(name)},()=>{})
  player.receive(snapshot(5))
  player.seek(2,true)
  player.update(schedule(events[2]).approach+.17)
  assert.equal(played.at(-1),'clash')
  player.toggle()
  player.update(1)
  assert.equal(played.at(-1),'clash')
  player.setSpeed(2)
  player.toggle()
  player.update(.23)
  assert.equal(played.at(-1),'riposte')
})

test('Vienna strikes play separate ranges of one decoded sample',async()=>{
  const win=new EventTarget(),starts=[]
  win.navigator={}
  win.fetch=async()=>({ok:true,arrayBuffer:async()=>new ArrayBuffer(1)})
  win.AudioContext=class {
    state='running'
    createGain(){return {gain:{},connect(){}}}
    async decodeAudioData(){return {duration:1.156}}
    createBufferSource(){return {connect(){},start(...args){starts.push(args)}}}
  }
  const audio=battleAudio(win,new EventTarget(),undefined,{vienna:true,effects:['clash']})
  await new Promise(resolve=>setImmediate(resolve))
  audio.play('clash')
  audio.play('riposte')
  assert.deepEqual(starts,[[0,0,.45],[0,.45]])
})

test('sound retries after blocked playback and persists volume and mute independently of animations',async()=>{
  let saved,starts=0,resumes=0
  const win=new EventTarget(),doc=new EventTarget()
  win.localStorage={getItem:()=>saved,setItem:(_,v)=>saved=v}
  win.navigator={audioSession:{}}
  win.AudioContext=class {
    state='suspended'
    constructor(){assert.equal(win.navigator.audioSession.type,'playback');starts++}
    createGain(){return {gain:{},connect(){}}}
    async resume(){resumes++;throw Error('blocked')}
  }
  const audio=battleAudio(win,doc)
  assert.equal(audio.muted,false)
  win.dispatchEvent(new Event('pointerdown'))
  audio.play('clash')
  doc.dispatchEvent(new Event('visibilitychange'))
  assert.equal(resumes,3)
  audio.set(.35,true)
  assert.equal(win.navigator.audioSession.type,'auto')
  const next=battleAudio(win,doc)
  win.dispatchEvent(new Event('pointerdown'))
  win.dispatchEvent(new Event('keydown'))
  assert.equal(win.navigator.audioSession.type,'auto')
  assert.equal(resumes,3)
  assert.equal(next.muted,true)
  assert.equal(next.volume,.35)
  assert.equal(starts,1)
  assert.doesNotThrow(()=>battleAudio(new EventTarget(),doc).set(.7,false))
})

test('a revealed Scout stays known after ten turns and a full reconnect',()=>{
  const log=events.slice(0,3)
  let scoutAt='E9',otherAt='B8'
  for(const [i,to] of ['B7','E8','B6','E7','B5','E6','B4','E5','A4','E4'].entries()){
    if(i%2){
      log.push(move(4+i,{...scout,at:scoutAt},to))
      scoutAt=to
    }else{
      log.push(move(4+i,{...red('B9'),at:otherAt},to))
      otherAt=to
    }
  }
  const track={history:[],pieces:initialPosition()}
  syncHistory(track,{...snapshot(3),seat:'order'})
  const view={played:13,pieces:[...positionAt(log,13).values()]}
  syncHistory(track,{seat:'order',history:log,view})
  assert.deepEqual(track.pieces.get(scout.id),{...scout,at:'E4'})
  assert.equal(positionAt(track.history,2).get(scout.id).role,undefined)
})

test('own insignia appear once the commander submits and persist through replay',()=>{
  const ranks={'novgorod-A2':'Scout','novgorod-E2':'Scout'}
  let visible
  const player=timeline({settle:(_,r)=>visible=ranks===r},{play(){}},()=>{})
  player.receive(snapshot(0))
  assert.equal(visible,false)
  player.receive({...snapshot(2),insignia:ranks})
  assert.equal(visible,true)
  player.receive({...snapshot(5,2),insignia:ranks})
  player.seek(0)
  assert.equal(visible,true)
  player.latest()
  assert.equal(visible,true)
})

test('all ranks turn over when the board reaches the end, not when the server does',()=>{
  const insignia={'novgorod-A2':'Scout'},enemy={'order-A9':'Scout'}
  let ranks,open,state,turned=0
  const board=()=>timeline({settle(_,r,__,e){ranks=r;open=e},animate(){},disclosure(pieces,e){
    assert.equal(e,enemy)
    turned++
    return t=>t>=2
  }},{play(){}},s=>state=s)
  const live=board()
  live.receive({...snapshot(3),insignia})
  live.receive({...snapshot(5,3),insignia,enemy})
  live.update(.05)
  assert.deepEqual([open,turned,ranks],[undefined,0,insignia])
  for(let i=0;i<400 && !turned;i++)live.update(.05)
  assert.deepEqual([state.ended,state.disclosing],[true,true])
  live.update(2)
  assert.deepEqual([state.ended,state.disclosing],[true,false])
  live.seek(0)
  assert.deepEqual([open,turned],[enemy,1])
  live.clear()
  assert.deepEqual([open,ranks],[undefined,undefined])
  // A finished battle opened later turns the plates before its first turn.
  const later=board()
  later.receive({...snapshot(5),insignia,enemy})
  assert.deepEqual([turned,state.cursor,state.disclosing],[2,0,true])
  later.update(3)
  assert.equal(state.disclosing,false)
  later.seek(5)
  assert.deepEqual([open,turned],[enemy,2])
  assert.throws(()=>board().receive({...snapshot(3),insignia,enemy}),/one side/)
})

test('a slow board shows the verified deployment before any queued moves or losses',()=>{
  for(const waiting of [true,false]){
    let state,shown,lost,deployments=0
    const turns=[]
    const ranks={'novgorod-E2':'Scout'}
    const player=timeline({
      settle(p,_,removed){shown=new Map(p);lost=removed},
      deployment(seat){
        assert.equal(seat,'novgorod')
        deployments++
        return t=>t>=2
      },
      animate(_,event){if(turns.at(-1)!==event.turn)turns.push(event.turn)}
    },{play(){}},s=>state=s,0)
    if(waiting){
      player.receive({...snapshot(0),phase:'assigning'})
      assert.equal(deployments,0)
      player.receive({...snapshot(0),phase:'assigning',insignia:ranks})
    }
    player.receive({...snapshot(4),insignia:ranks})
    player.update(1)
    player.receive({...snapshot(4),insignia:ranks})
    assert.equal(state.deploying,true)
    assert.equal(deployments,1)
    assert.deepEqual(shown,initialPosition())
    assert.deepEqual(lost,[])
    assert.deepEqual(turns,[])
    player.update(1)
    assert.equal(state.deploying,false)
    for(let i=0;i<360;i++)player.update(.05)
    assert.deepEqual(turns,[1,2,3,4])
    assert.equal(lost.length,3)
    assert.deepEqual(shown,positionAt(events,4))
  }
})

test('joining midgame starts at the chosen turn and only Go live skips the queue',()=>{
  let state
  const player=timeline({settle(){},animate(){}},{play(){}},s=>state=s,1)
  player.receive(snapshot(4))
  assert.equal(state.cursor,1)
  player.update(.01)
  assert.equal(state.current.turn,2)
  player.latest()
  assert.equal(state.cursor,4)
  assert.equal(state.current,null)
})

test('attack arrows run between the two rims in each direction and clear before combat',()=>{
  for(const to of ['E3','E5','D4','F4','E9','A4']){
    const plan=schedule(attack(1,blue('E4','Scout',2),red(to,'Warrior',4),'defender_wins'))
    assert.equal(plan.arrowAt(0),null)
    const a=plan.arrowAt(plan.approach-.15)
    assert.ok(plan.arrowAt(.15).progress<a.progress)
    assert.equal(a.progress,1)
    assert.equal(a.x,-.5)
    assert.equal(a.z,1.5)
    assert.equal(a.x+a.dx*a.range,to.charCodeAt(0)-69.5)
    assert.equal(a.z+a.dz*a.range,5.5-Number(to[1]))
    assert.equal(plan.arrowAt(plan.approach),null)
    assert.equal(plan.arrowAt(plan.duration),null)
  }
  assert.equal(schedule(events[0]).arrowAt(.3),null)
})

test('a player sees live through the decisive attack, with stationary frames during reveal',()=>{
  let state
  const player=timeline({settle(){},animate(){}},{play(){}},s=>state=s)
  player.receive(snapshot(4))
  player.receive(snapshot(5,4))
  const approach=schedule(events[4]).approach
  assert.equal(player.update(approach+.01),'motion')
  assert.equal(player.update(.05),'reveal')
  assert.equal(state.replay,false)
  assert.equal(state.ended,false)
  for(let i=0;i<110;i++){
    const t=.11+i*.05,frame=player.update(.05)
    if(t<3.94 && combatPose(t,true).fall>0)assert.equal(frame,'motion')
  }
  assert.equal(state.ended,true)
  player.toggle()
  assert.equal(state.replay,true)
})

test('a private battle stops on authorization failure and exhibition needs no cookies',async()=>{
  const messages=[]
  const signal=new AbortController().signal
  await follow('b'.repeat(32),assert.fail,m=>messages.push(m),signal,async()=>({status:401}))
  assert.match(messages[0],/Private battle/)
  await follow('exhibition',s=>assert.equal(s.view.played,5),assert.fail,signal,async(url,opt)=>{
    assert.equal(opt.credentials,'omit')
    return {ok:true,json:()=>snapshot(5)}
  })
})

test('the board refuses enemy ranks that combat has not revealed',()=>{
  const fresh=()=>({history:[],pieces:initialPosition()})
  const own=snapshot(2)
  own.view.pieces=own.view.pieces.map(p=>p.id==='novgorod-A2'?{...p,role:'Scout',strength:2}:p)
  assert.equal(syncHistory(fresh(),own),true)
  const enemy=snapshot(2)
  enemy.view.pieces=enemy.view.pieces.map(p=>p.id==='order-A9'?{...p,role:'Scout',strength:2}:p)
  assert.throws(()=>syncHistory(fresh(),enemy),/one side/)
  assert.throws(()=>syncHistory(fresh(),{...snapshot(2),insignia:{'order-A9':'Scout'}}),/one side/)
})

const secret=(n,seat,after=0)=>{
  // Quiet moves name the mover's role for its own side only.
  const s=structuredClone({...snapshot(n,after),seat})
  for(const e of s.history)if(!e.defender && e.actor.side===seat)e.actor.role='Warrior'
  s.insignia=Object.fromEntries([...initialPosition().values()].filter(p=>p.side===seat).map(p=>[p.id,'Warrior']))
  return s
}
test('changing seats replaces the plates and the private record, twenty for twenty',()=>{
  let ranks,pieces
  const player=timeline({settle:(p,r)=>{pieces=new Map(p);ranks=r},animate(){}},{play(){}},()=>{})
  player.receive(secret(2,'novgorod'))
  assert.equal(pieces.get('novgorod-B2').role,'Warrior')
  player.receive(secret(2,'order'))
  assert.deepEqual([...new Set(Object.keys(ranks).map(id=>id.split('-')[0]))],['order'])
  assert.equal(pieces.get('novgorod-B2').role,undefined)
  assert.equal(pieces.get('order-B9').role,'Warrior')
  player.clear()
  assert.equal(ranks,undefined)
  assert.deepEqual(pieces,initialPosition())
  assert.equal(player.update(.05),'motion')
  assert.equal(player.update(.05),false)
})

test('a new seat refetches the whole record and a lost session is reported as such',async()=>{
  const replies=[secret(2,'novgorod'),secret(4,'order',2),secret(4,'order')],urls=[],seen=[],reports=[]
  await follow('c'.repeat(32),s=>seen.push([s.seat,s.history.length]),(...r)=>reports.push(r),new AbortController().signal,
    async url=>{
      urls.push(url)
      const reply=replies.shift()
      return reply?{ok:true,json:()=>reply}:{status:401}
    })
  assert.deepEqual(seen,[['novgorod',2],['order',4]])
  assert.match(urls[2],/after=0$/)
  assert.equal(reports.length,1)
  assert.equal(reports[0][1],true)
})

test('both sides face sideways or backwards for combat, then face home',()=>{
  for(const [attacker,defender,sign] of [[blue,red,-1],[red,blue,1]]){
    for(const [target,angle] of [['D4',-sign*Math.PI/2],['F4',sign*Math.PI/2],
      [sign===1?'E5':'E3',Math.PI],[sign===1?'E3':'E5',0]]){
      for(const outcome of ['attacker_wins','defender_wins']){
        const plan=schedule(attack(1,attacker('E4'),defender(target),outcome))
        assert.equal(plan.turnAt(0),0)
        assert.equal(plan.turnAt(plan.approach),angle)
        assert.equal(plan.turnAt(plan.clashEnd),angle)
        assert.equal(Math.abs(plan.turnAt(plan.duration)),0)
      }
    }
    const side=schedule(attack(1,attacker('A4'),defender('J4'),'both_fall'))
    assert.equal(side.travel(.15).x,-4.5)
    assert.equal(side.turnAt(side.approach),sign*Math.PI/2)
    assert.equal(schedule(move(1,attacker('E4'),'F4')).turnAt(.5),0)
  }
})

test('losses, speed and playhead follow the replay without changing live timing',()=>{
  let state,lost
  const player=timeline({settle:(_,__,dead)=>{lost=dead},animate(){}},{play(){}},s=>{state=s})
  player.receive(snapshot(0))
  player.setSpeed(4)
  assert.equal(state.speed,1)
  player.receive(snapshot(5))
  player.setSpeed(2)
  player.update(.48)
  assert.equal(state.cursor,1)
  player.setSpeed(4)
  player.update(.24)
  assert.equal(state.cursor,2)
  player.toggle()
  player.update(2)
  assert.equal(state.cursor,2)
  assert.deepEqual(lost,[])
  player.seek(4)
  assert.deepEqual(lost.map(p=>p.id),['order-E9','order-A9','novgorod-A2'])
  player.seek(2)
  assert.deepEqual(lost,[])
  assert.equal(state.speed,4)
  player.seek(5)
  assert.equal(lost.length,4)
  assert.ok(state.ended)
})

test('full battles play back all four ranks, including a failed attack',()=>{
  const actor=blue('E4','Scout',2),defender=red('E7','Trap')
  const history=[attack(1,actor,defender,'defender_wins')]
  const view={armySize:40,played:1,pieces:[...positionAt(history,1,40).values()]}
  let visible,lost
  const player=timeline({settle:(shown,_,dead)=>{visible=shown;lost=dead}},null,()=>{})
  player.receive({view,history,seat:'order',phase:'finished'})
  assert.equal(visible.size,80)
  player.seek(1)
  assert.equal(visible.size,79)
  assert.deepEqual(lost,[actor])
  assert.equal(visible.get(defender.id).role,'Trap')
  player.seek(0)
  assert.equal(visible.get(defender.id).role,undefined)
  assert.deepEqual(lost,[])
})
