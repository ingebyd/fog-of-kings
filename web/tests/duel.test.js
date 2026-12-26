import test from 'node:test'
import assert from 'node:assert/strict'
import {Group} from 'three'
import {combatPose,duelLength,fractureAt,reveal,ranks} from '../src/duel-motion.js'
import {joints,poseShield} from '../src/duel-pose.js'
import {fitShield} from '../src/shields.js'

test('crossed swords appear before the left rank, then the right rank, then the fracture',()=>{
  const at=t=>reveal(t,'win')
  assert.equal(at(0).opacity,0)
  assert.equal(at(.45).opacity,1)
  assert.equal(at(.45).left,0)
  assert.equal(at(.9).left,1)
  assert.equal(at(.9).right,0)
  assert.equal(at(1.5).right,1)
  assert.equal(at(fractureAt).broken,0)
  assert.ok(at(2.2).broken>0)
  assert.equal(at(2.85).opacity,0)
})

test('mist and steel glint peak during entry and clear before the first rank settles',()=>{
  for(const result of Object.keys(ranks)){
    const at=t=>reveal(t,result)
    assert.equal(at(0).mist,0)
    assert.equal(at(.27).mist,1)
    assert.equal(at(.45).mist,1)
    assert.equal(at(.37).glint,1)
    assert.equal(at(.37).left,0)
    for(const t of [.77,1.32,fractureAt,duelLength(result)]){
      assert.equal(at(t).mist,0)
      assert.equal(at(t).glint,0)
    }
  }
})

test('shield starts in the original carried pose and stays above the base',()=>{
  const rest=fitShield(new Group())
  const shield=new Group()
  poseShield(shield,combatPose(0,true))
  assert.ok(shield.position.distanceTo(rest.position)<1e-6)
  assert.ok(shield.quaternion.angleTo(rest.quaternion)<1e-6)
  for(let i=0;i<400;i++){
    poseShield(shield,combatPose(i/100,true))
    assert.ok(shield.position.y>=.023)
  }
})

test('only one knee touches down and both thighs retain their length',()=>{
  for(let i=0;i<=100;i++){
    const p=joints(i/100)
    for(const [y,z] of [[p.y,p.z],[p.frontY,p.frontZ]]){
      assert.ok(Math.abs(Math.hypot(p.hipY-y,p.hipZ-z)-.232)<1e-6)
    }
    assert.ok(p.frontY>.22)
    assert.ok(p.y>.044)
  }
  assert.ok(joints(1).y<.045)
})

for(const [result,loser] of [['win','order'],['loss','novgorod'],['draw',null]]){
  test(result+' keeps both poses until the reveal and removes only the lower rank',()=>{
    const rest=combatPose(0,false)
    const end=duelLength(result)
    for(let i=0;i<=400;i++){
      const t=end*i/400
      const stage=reveal(t,result)
      assert.equal(stage.loser,loser)
      if(stage.right>0)assert.equal(stage.left,1)
      if(stage.broken>0)assert.equal(stage.right,1)
      if(!loser)assert.equal(stage.broken,0)
      for(const side of ['novgorod','order']){
        const p=combatPose(t,stage.loser===side)
        if(t<=fractureAt || side!==loser)assert.deepEqual(p,rest)
        if(p.fade>0)assert.equal(p.fall,1)
        if(i===400)assert.equal(p.fade,Number(side===loser))
      }
    }
    if(loser)assert.equal(ranks[result][loser],Math.min(...Object.values(ranks[result])))
    assert.equal(reveal(end,result).opacity,0)
  })
}
