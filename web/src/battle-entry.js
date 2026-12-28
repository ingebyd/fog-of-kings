// Subscribe before Three.js and the model files arrive. Keep only one
// position and its history until the 3D renderer takes over the same feed.
import {follow,syncHistory} from './battle-feed.js'

const params=new URLSearchParams(location.search)
const id=params.get('battle'),side=params.get('side')||undefined
const turn=Number(params.get('from'))
export let startTurn=params.has('from') && Number.isSafeInteger(turn) && turn>=0 ? turn : undefined
let pending,listener,problem,received,controller
// Select assets from the authorized watch response, never from a URL hint.
let ready
export const battlefield=new Promise(resolve=>{ready=resolve})

function receive(snapshot){
  ready({era:snapshot.players?.era,size:snapshot.view.armySize||snapshot.players?.armySize})
  if(!listener && problem)document.querySelector('#loading p').textContent='Setting up the board'
  problem=null
  received=performance.now()
  if(listener)return listener.receive(snapshot,received)
  if(!snapshot.seat || pending?.snapshot?.seat!==snapshot.seat)pending={history:[]}
  if(!snapshot.seat){
    pending.snapshot=snapshot
    return
  }
  if(!syncHistory(pending,snapshot))throw Error('Stale snapshot')
  // A direct link has no lobby cursor. Preserve the first live turn we
  // received, even if several more arrive before the models are ready.
  if(snapshot.phase!=='finished')startTurn??=snapshot.view.played
}

function report(text,lost){
  if(listener)return listener.report(text,lost)
  if(lost)pending=null
  problem={text,lost}
  document.querySelector('#loading p').textContent=text
}

export function attachBattle(receive,report){
  listener={receive,report}
  if(pending?.snapshot)receive({...pending.snapshot,history:pending.history},received)
  pending=null
  if(problem)report(problem.text,problem.lost)
}

function start(){
  controller?.abort()
  const run=controller=new AbortController()
  follow(id,receive,report,run.signal,undefined,side).finally(()=>run.abort())
}
if(id!==null){
  start()
  window.addEventListener('pagehide',()=>controller.abort())
  document.addEventListener('visibilitychange',()=>document.hidden?controller.abort():start())
  window.addEventListener('pageshow',e=>{if(e.persisted && controller.signal.aborted)start()})
}
