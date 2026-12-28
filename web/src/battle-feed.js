// Replay movement and combat separately from the watching side's own insignia.
// A later combat must never create a second plate on an earlier turn.
export const factions={novgorod:'Novgorod',order:'Crusader Order'}
export const viennaFactions={novgorod:'Poland',order:'Ottoman Empire'}

export function initialPosition(armySize=20){
  if(armySize!==20 && armySize!==40)throw Error('Invalid army size')
  const pieces=new Map()
  for(const row of armySize===40?[1,2,3,4,7,8,9,10]:[1,2,9,10])for(const file of 'ABCDEFGHIJ'){
    const side=row<5?'novgorod':'order',at=file+row,id=side+'-'+at
    pieces.set(id,{id,side,at})
  }
  return pieces
}

// The clock took this turn. No piece moved.
export const idle=({outcome})=>outcome==='passed'||outcome==='timed_out'

export function resolveTurn(pieces,event){
  const {actor,defender,outcome,to}=event
  if(idle(event))return pieces
  if(pieces.get(actor.id)?.at!==actor.at || (defender && pieces.get(defender.id)?.at!==to))
    throw Error('Missing turn')
  pieces.delete(actor.id)
  if(defender)pieces.delete(defender.id)
  if(outcome==='advance'||outcome==='attacker_wins')pieces.set(actor.id,{...actor,at:to})
  else if(outcome==='defender_wins')pieces.set(defender.id,defender)
  else if(outcome!=='both_fall')throw Error('Unknown outcome')
  return pieces
}

export function lossesAt(history,turn){
  const lost=[]
  for(let i=0;i<turn;i++){
    const {actor,defender,outcome}=history[i]
    if(outcome==='defender_wins'||outcome==='both_fall')lost.push(actor)
    if(outcome==='attacker_wins'||outcome==='both_fall')lost.push(defender)
  }
  return lost
}

export function positionAt(history,turn,armySize){
  const pieces=initialPosition(armySize)
  for(let i=0;i<turn;i++)resolveTurn(pieces,history[i])
  return pieces
}

export function syncHistory(track,snapshot){
  const {view,history}=snapshot
  // The server filters by seat. Refuse to draw anything that still names a hidden enemy rank.
  if(!factions[snapshot.seat] || view.pieces.some(p=>p.role && !p.public && p.side!==snapshot.seat) ||
    Object.keys(snapshot.insignia??{}).some(id=>!id.startsWith(snapshot.seat+'-')) ||
    snapshot.enemy && snapshot.phase!=='finished')throw Error('Expected one side of the battle')
  if(track.snapshot && track.snapshot.seat!==snapshot.seat)throw Error('Seat changed')
  if(view.played<track.history.length)return false
  if(track.snapshot && track.snapshot.view.armySize!==view.armySize)throw Error('Army size changed')
  const pieces=track.snapshot?new Map(track.pieces):initialPosition(view.armySize),extra=[]
  for(const e of history){
    if(e.turn<=track.history.length)continue
    if(e.turn!==track.history.length+extra.length+1)throw Error('History gap')
    resolveTurn(pieces,e)
    extra.push(e)
  }
  if(view.played!==track.history.length+extra.length || view.pieces.length!==pieces.size ||
    view.pieces.some(p=>pieces.get(p.id)?.at!==p.at || p.public && pieces.get(p.id).role!==p.role))
    throw Error('Board and history disagree')
  track.history.push(...extra)
  track.pieces=pieces
  track.snapshot=snapshot
  return true
}

export function status(snapshot,side){
  if(snapshot.view[side+'Ready'])return 'Ready'
  return snapshot.joined[side]?'Assigning roles':'Waiting for commander'
}

// report's second argument is true once this browser may no longer see the battle.
export async function follow(id,receive,report,signal,request=fetch,side){
  const exhibition=id==='exhibition'
  if(!exhibition && !/^([0-9a-f]{32}|[2-9A-HJKMNP-Z]{6})$/.test(id))return report('Invalid battle ID')
  let last,delay=750
  while(!signal.aborted){
    try{
      const query=(last?'?after='+last.view.played+'&follow=1&phase='+last.phase+
        '&ready='+(last.ready??0)+'&seat='+(last.seat??''):'?after=0')+(side?'&side='+side:'')
      const url=exhibition?'/v1/exhibition':'/v1/battles/'+id+'/watch'+query
      const controller=new AbortController()
      const stop=()=>controller.abort()
      const timeout=setTimeout(stop,28000)
      signal.addEventListener('abort',stop,{once:true})
      let snapshot
      try{
        const response=await request(url,{signal:controller.signal,credentials:exhibition?'omit':'same-origin',cache:'no-store'})
        if(response.status===401)return report('Private battle · Sign in as one of its commanders',true)
        if(response.status===410)return report('Battle canceled or expired',true)
        if(response.status===404)return report('Battle not found',true)
        if(!response.ok)throw Error('Connection interrupted')
        snapshot=await response.json()
      }finally{
        clearTimeout(timeout)
        signal.removeEventListener('abort',stop)
      }
      if(signal.aborted)return
      if(snapshot){
        // This suffix continues the other side's record. Start over from this side.
        if(last && last.seat!==snapshot.seat){
          last=null
          continue
        }
        receive(snapshot)
        last=snapshot
        if(snapshot.phase==='finished')return
      }
      delay=750
    }catch{
      if(signal.aborted)return
      report('Reconnecting…')
      // Reconnect with a complete history instead of resuming across a gap.
      last=null
      await new Promise(resolve=>setTimeout(resolve,delay))
      delay=Math.min(8000,delay*2)
    }
  }
}
