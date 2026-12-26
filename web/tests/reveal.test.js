import test from 'node:test'
import assert from 'node:assert/strict'
import {combatPose,duelLength,reveal,ranks} from '../src/duel-motion.js'
import {plateFrame,plateVisibility} from '../src/reveal-motion.js'

test('only the owner sees a plate until both ranks appear',()=>{
  const before=plateFrame(1.32),after=plateFrame(2.5)
  assert.deepEqual(plateVisibility(before,true,0),{original:1,copy:0})
  assert.deepEqual(plateVisibility(before,false,0),{original:0,copy:0})
  assert.equal(after.yaw-before.yaw,Math.PI)
  assert.equal(before.z,-after.z)
  const midpoint=plateFrame(1.91)
  assert.ok(midpoint.x<-.31 && midpoint.y>after.y)
  assert.ok(Math.abs(midpoint.z)<1e-6)
})

for(const result of Object.keys(ranks)){
  test(result+' keeps both plates on every survivor and removes the fallen piece with its plates',()=>{
    const end=duelLength(result)
    const {loser}=reveal(end,result)
    for(const time of [end,end+6.2,end+3600]){
      const frame=plateFrame(time)
      assert.deepEqual(frame,plateFrame(2.5))
      for(const side of ['novgorod','order']){
        const {fade}=combatPose(time,side===loser)
        const visible=side===loser?0:1
        for(const owner of [true,false]){
          assert.deepEqual(plateVisibility(frame,owner,fade),{original:visible,copy:visible})
        }
      }
    }
  })
}
