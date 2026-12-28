import {factions,viennaFactions} from './battle-feed.js'

const descriptions={
  Spy:'Defeats the King only when the Spy attacks first. If the King attacks, the Spy falls.',
  Scout:'Can attack the first enemy in its row or file. Other pieces and obstacles block the way.',
  Trapper:'The only piece that can disarm a Trap. It survives and takes the Trap’s square.',
  Warrior:'Defeats Spies, Scouts and Trappers. Against another Warrior, both fall.',
  Lieutenant:'Defeats Warriors and weaker ranks. A duel with another Lieutenant removes both.',
  Captain:'Defeats Lieutenants and weaker ranks. A Major or higher rank wins against a Captain.',
  Major:'Defeats Captains and weaker ranks. A Colonel, General or King can defeat it.',
  Colonel:'Defeats Majors and weaker ranks. Only a General or King outranks a Colonel.',
  General:'The King is the only stronger rank. When two Generals meet, both fall.',
  King:'The strongest rank. Beware of Traps and an attacking Spy. Losing the King alone does not end the battle.',
  Trap:'Defeats every attacker except a Trapper. It stays armed after each victory.',
  Flag:'Capture the enemy Flag to win immediately. A standard bearer can have any role.'
}

// The figure holds only what its plate may show at the displayed turn.
// Do not consult the latest server position when looking at an earlier turn.
export function details(data,owner){
  const {unit,eliminated,at}=data
  const side=data.id?.split('-')[0]??'novgorod'
  const own=side===owner
  const place=eliminated?'Fallen':at
  const title=unit?.name??(own?'Awaiting rank':'Hidden rank')
  const strength=unit?.strength
  const rank=!unit?(own?'Deploying':'Unknown strength'):strength?'Strength '+strength:'Immobile'
  const move=!unit?(own?'Assigning roles':'Fog of war'):
    !strength?(title==='Flag'?'Battle objective':'Stationary defence'):
    title==='Scout'?'Any distance along a row or file':'One square along a row or file'
  const note=unit?descriptions[title]:own?
    'Your commander is assigning roles. The plate appears once the server accepts the formation.':
    'Combat reveals this piece’s rank and strength. Its equipment gives no clue to its role.'
  return {side,place,title,rank,move,note,path:unit?.path}
}

export function pieceCard(canvas,pick,camera,owner,vienna=false){
  const card=document.querySelector('#piece-card')
  const find=selector=>card.querySelector(selector)
  const art=find('img')
  const pin=document.createElement('div')
  pin.id='piece-pin'
  pin.hidden=true
  document.body.append(pin)
  let selected,down,previous,width,height
  function close(){
    pin.hidden=card.hidden=true
    previous=selected=null
  }
  function render(){
    if(!selected)return
    if(!selected.visible)return close()
    const data=selected.userData
    const key=[data.unit?.name,data.at,data.eliminated,owner(),data.spear,data.banners].join('/')
    if(key!==previous){
      previous=key
      const {side,place,title,rank,move,note,path}=details(data,owner())
      card.dataset.side=side
      find('small').textContent=[(vienna?viennaFactions:factions)[side],place].filter(Boolean).join(' · ')
      find('h2').textContent=title
      find('strong').textContent=rank
      find('b').textContent=move
      find('p').textContent=note
      find('.piece-rank path').setAttribute('d',path??'M50 3L95 50 50 97 5 50Z M50 20L79 50 50 80 21 50Z')
      if(location.pathname.startsWith('/board/')){
        const gear=data.spear?'spear':data.banners?'banner':'shield'
        const src=vienna?(side==='order'?'/art/pott.webp':'/art/ppol.webp'):'/art/'+(side==='order'?'ord':'nov')+'-'+gear+'.webp'
        if(art.getAttribute('src')!==src){
          art.hidden=false
          art.src=src
        }
      }
      pin.hidden=card.hidden=false
      width=card.offsetWidth
      height=card.offsetHeight
    }
    const point=selected.position.clone()
    point.y+=.54*selected.scale.y
    point.project(camera)
    if(point.z>1 || Math.abs(point.x)>1.08 || Math.abs(point.y)>1.15)return close()
    const x=(1+point.x)*innerWidth/2,y=(1-point.y)*innerHeight/2
    pin.style.left=x+'px'
    pin.style.top=y+'px'
    const narrow=innerWidth<width*1.6
    const left=narrow?(innerWidth-width)/2:x<innerWidth/2?x+32:x-32-width
    const top=narrow?(y<innerHeight/2?y+36:y-36-height):y-height/2
    card.style.left=Math.max(8,Math.min(left,innerWidth-width-8))+'px'
    card.style.top=Math.max(8,Math.min(top,innerHeight-height-8))+'px'
  }
  art.onerror=()=>{art.hidden=true}
  find('button').onclick=close
  document.addEventListener('pointerdown',e=>{
    down=null
    if(card.contains(e.target))return
    close()
    if(e.target===canvas && e.button===0 && e.isPrimary)down=e
  },true)
  canvas.addEventListener('pointermove',e=>{
    if(down && Math.hypot(e.clientX-down.clientX,e.clientY-down.clientY)>6)down=null
  })
  canvas.addEventListener('pointerup',e=>{
    if(e.pointerId!==down?.pointerId)return
    const moved=Math.hypot(e.clientX-down.clientX,e.clientY-down.clientY)
    down=null
    if(moved>6)return
    selected=pick(e)
    render()
  })
  canvas.addEventListener('pointercancel',()=>{down=null})
  canvas.addEventListener('dblclick',close)
  canvas.addEventListener('wheel',close,{passive:true})
  window.addEventListener('resize',close)
  window.addEventListener('keydown',e=>{if(e.key==='Escape')close()})
  return render
}
