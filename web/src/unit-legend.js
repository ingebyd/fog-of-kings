import {drawPlate,navy,burgundy} from './insignia.js?v=types5'
import {unitTypes} from './unit-types.js'

export function setupLegend(trigger,dialog,open){
  const lists=dialog.querySelectorAll('ul')
  const choices=dialog.querySelectorAll('.enamels button')
  let enamel=navy
  const plates=unitTypes.map(unit=>{
    const li=document.createElement('li')
    const canvas=document.createElement('canvas')
    canvas.width=496
    canvas.height=228
    if(unit.strength!==null){
      canvas.setAttribute('role','img')
      canvas.setAttribute('aria-label','Strength '+unit.strength)
    }
    li.append(canvas,unit.name)
    if(unit.ability){
      const note=document.createElement('span')
      note.textContent=unit.ability
      li.append(note)
    }
    lists[unit.strength===null?1:0].append(li)
    return canvas
  })
  function paint(){
    plates.forEach((canvas,i)=>drawPlate(canvas,unitTypes[i],enamel))
  }
  choices.forEach((button,i)=>button.onclick=()=>{
    enamel=i?burgundy:navy
    choices.forEach(choice=>choice.ariaPressed=String(choice===button))
    paint()
  })
  trigger.hidden=false
  trigger.onclick=()=>{
    paint()
    dialog.showModal()
  }
  window.addEventListener('keydown',event=>{
    if(dialog.open)event.stopImmediatePropagation()
    if(event.ctrlKey || event.altKey || event.metaKey || event.repeat)return
    if(event.code!=='KeyL')return
    if(dialog.open)dialog.close()
    else trigger.click()
  },true)
  if(open)trigger.click()
}

// Only the owner's roster is passed in. Skip hit testing during a drag.
export function unitHint(canvas,findUnit){
  const hint=document.createElement('div')
  hint.id='unit-hint'
  hint.hidden=true
  document.body.append(hint)
  let timer
  function clear(){
    clearTimeout(timer)
    hint.hidden=true
  }
  canvas.addEventListener('pointermove',event=>{
    clear()
    if(event.buttons || event.pointerType!=='mouse')return
    timer=setTimeout(()=>{
      const unit=findUnit(event)
      if(!unit)return
      hint.textContent=[unit.name,unit.strength!==null && 'Strength '+unit.strength,unit.ability].filter(Boolean).join(' · ')
      hint.hidden=false
      hint.style.left=Math.min(event.clientX+14,innerWidth-hint.offsetWidth-8)+'px'
      hint.style.top=(event.clientY<54?event.clientY+22:event.clientY-46)+'px'
    },320)
  })
  for(const type of ['pointerdown','pointerleave','wheel'])canvas.addEventListener(type,clear)
  window.addEventListener('keydown',clear,true)
}
