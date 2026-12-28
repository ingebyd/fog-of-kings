import {bindCombat,poseShield} from './duel-pose.js'
import {combatPose,kneelAt,reveal} from './duel-motion.js'
import {battleMark} from './duel-mark.js?v=10'
import {plateFrame} from './reveal-motion.js?v=4'
import {revealPlates} from './reveal-plate.js?v=4'
import {unitTypes} from './unit-types.js'
import {square} from './battle-motion.js'
import {attackArrow} from './attack-arrow.js'
import {selectFace} from './novgorod-faces.js'

// Only one model per army can fall at once. Retain at most six rigs
// (two armies, three equipment sets) so replays reuse compiled shaders.
function kneelingRig(source){
  const model=source.clone()
  let setFace
  model.traverse(mesh=>{
    if(!mesh.isMesh)return
    mesh.visible=true
    const shared=mesh.material
    mesh.material=shared.clone()
    mesh.material.onBeforeCompile=shared.onBeforeCompile
    mesh.material.customProgramCacheKey=()=>shared.customProgramCacheKey()
    if(mesh.name==='Druzhinnik')setFace=selectFace(mesh.material)
  })
  const shield=model.getObjectByName('TowerShield')
  const pose=bindCombat(model,shield)
  const gear=['Standard','Spear','Drawn sword'].map(name=>model.getObjectByName(name))
    .filter(o=>o?.visible).map(o=>({o,y:o.position.y,z:o.position.z}))
  return {
    apply(figure,frame){
      if(!model.parent){
        setFace?.(figure.userData.face)
        figure.children[0].visible=false
        figure.userData.falling=true
        figure.add(model)
      }
      pose(frame)
      if(shield)poseShield(shield,frame)
      for(const {o,y,z} of gear){
        if(o.name==='Drawn sword'){
          o.position.y=y-.205*frame.fall
          o.position.z=z+.018*frame.fall
        }else o.rotation.x=-.13*frame.fall
      }
      figure.userData.fade=frame.fade
      figure.visible=frame.fade<1
    },
    restore(figure){
      model.removeFromParent()
      figure.children[0].visible=true
      figure.userData.falling=false
      figure.userData.fade=0
    }
  }
}

const units=new Map(unitTypes.map(u=>[u.name,u]))
const standing=combatPose(0,false)
const label=p=>p.strength || (p.role==='Trap'?'T':'⚑')

export function battleFigures({players,motion,vienna},rippleAge,onDeployment){
  const mark=battleMark(false,vienna),models=new Map(),plates=new Map(),falling=new Map()
  const arrow=attackArrow(players[0].parent)
  const rigs=new Map()
  let roster,others // Our own ranks, and the enemy's once the battle is over.
  for(const f of players)models.set(f.userData.id,f)
  function engrave(f,p,pose,time,arrival=1){
    const frame=plateFrame(time)
    const rank=roster?.[p.id]
    f.userData.at=p.at
    f.userData.unit=units.get(rank ?? (frame.arrival?others?.[p.id] ?? p.role:undefined))
    if(!plates.has(f) && f.userData.unit)plates.set(f,revealPlates(f,p.side,false,true,vienna))
    plates.get(f)?.(f.userData.unit,pose,frame,!!rank,arrival)
  }
  // A verified roster arrives in one packet. Show it as a wave of brass
  // plates from the front row to the rear, in the owner's camera frame.
  function deployment(side,size){
    const rowCount=size/10
    const slots=[]
    for(const [id,f] of models){
      if(!roster[id] || !id.startsWith(side+'-'))continue
      const sign=side==='order'?-1:1
      const file=sign*f.position.x+4.5
      const row=sign*f.position.z-(5.5-rowCount)
      slots.push({f,p:{id,side,at:f.userData.at},start:.7+row*.62+file*.06})
    }
    const end=Math.max(...slots.map(slot=>slot.start))+.42+.65
    return time=>{
      let progress=0
      for(const {f,p,start} of slots){
        const u=Math.min(1,Math.max(0,(time-start)/.42))
        const arrival=u*u*(3-2*u)
        engrave(f,p,standing,0,arrival)
        progress+=arrival
      }
      if(slots.length)onDeployment(progress/slots.length)
      return time>=end
    }
  }
  // After the battle every surviving plate turns to the other side, as in
  // combat, in a wave from the middle of the board to both rear rows.
  function disclosure(pieces,enemy){
    others=enemy
    const slots=[...pieces.values()].filter(p=>!p.public).map(p=>{
      const f=models.get(p.id)
      return {f,p,start:.5+Math.abs(f.position.z)*.28+(f.position.x+4.5)*.04}
    })
    const end=Math.max(0,...slots.map(slot=>slot.start))+1.25
    return time=>{
      for(const {f,p,start} of slots)engrave(f,p,standing,1.32+Math.max(0,time-start))
      return time>=end
    }
  }
  function settle(pieces,ranks,lost=[],enemy){
    if(rippleAge)rippleAge.value=0
    arrow.set(null)
    roster=ranks
    others=enemy
    motion?.movingHem.fill(0)
    for(const [figure,rig] of falling)rig.restore(figure)
    falling.clear()
    mark.update(reveal(0,'draw'),'draw')
    for(const [id,f] of models){
      const p=pieces.get(id)
      f.visible=!!p
      f.rotation.set(0,id.startsWith('novgorod-')?Math.PI:0,0,'ZXY')
      f.scale.setScalar(1)
      f.userData.eliminated=false
      if(vienna)f.userData.idleWeight=1
      if(!p)continue
      const {x,z}=square(p.at)
      f.position.set(x,0,z)
      engrave(f,p,standing,p.public||others?3:0)
    }
    // Use the actual retired models. Four files of ten fit each side of the map.
    const counts={novgorod:0,order:0}
    for(const p of lost){
      const f=models.get(p.id),i=counts[p.side]++
      const side=p.side==='novgorod'?-1:1
      f.visible=true
      f.userData.eliminated=true
      f.scale.setScalar(.56)
      if(vienna)f.position.set(side*(8.42+.61*Math.floor(i/10)),-.423,-6.7+(i%10)*.63)
      else f.position.set(side*(6.08+.57*Math.floor(i/10)),-.49,-side*(i%10-4.5)*.87)
      engrave(f,p,standing,3)
    }
  }
  function animate(pieces,{actor,defender},plan,t){
    arrow.set(plan.arrowAt(t))
    const a=models.get(actor.id)
    const {x,y,z,rx,rz,trailX,trailZ}=plan.travel(t)
    const turn=plan.turnAt(t)
    for(const p of defender?[actor,defender]:[actor]){
      models.get(p.id).rotation.y=(p.side==='novgorod'?Math.PI:0)+turn
    }
    const c=Math.cos(a.rotation.y),s=Math.sin(a.rotation.y)
    motion?.movingAt.set([x,z])
    motion?.movingHem.set([-1,c*trailX-s*trailZ,s*trailX+c*trailZ])
    a.position.set(x,y,z)
    a.rotation.x=rx
    a.rotation.z=rz
    if(!defender || t<plan.approach)return
    const seconds=t-plan.approach
    const stage=reveal(seconds,'draw',plan.defeated)
    if(rippleAge)rippleAge.value=stage.rippleAge
    const labels={},points={}
    for(const p of [actor,defender]){
      const f=models.get(p.id)
      points[p.side]=f.position
      labels[p.side]=label(p)
      const defeated=stage.loser==='both'||stage.loser===p.side
      const pose=combatPose(seconds,defeated)
      if(vienna && defeated)f.userData.idleWeight=Math.min(1,Math.max(0,(kneelAt-seconds)/.36))
      if(pose.fall){
        let rig=f.userData.viennaRig
        if(!vienna){
          const key=p.side+(f.userData.shield|| (f.userData.spear?'spear':'banner'))
          if(!rigs.has(key))rigs.set(key,kneelingRig(f.children[0]))
          rig=rigs.get(key)
        }
        falling.set(f,rig)
        rig.apply(f,pose)
      }
      engrave(f,p,pose,pieces.get(p.id).public||others?3:seconds)
    }
    mark.update(stage,labels,points)
  }
  return {vienna,settle,deployment,disclosure,animate,place:mark.place,align:arrow.align}
}
