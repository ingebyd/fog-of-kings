import test from 'node:test'
import assert from 'node:assert/strict'
import {polishRanks} from '../hussar/deployment.js'

for(const size of [20,40])test('Polish army occupies its '+size+' deployment squares',()=>{
  const army=polishRanks('poland',size)
  assert.equal(army.length,size)
  assert.equal(new Set(army.map(s=>s.x+','+s.z)).size,size)
  assert.equal(army.filter(s=>s.pancerny).length,size*.3)
  assert.equal(army.filter(s=>s.halberdier).length,size*.3)
  assert.equal(army.filter(s=>s.lance).length,size*.2)
  assert.deepEqual(army.filter(s=>s.pennon).map(s=>[s.x,s.z]),[[-4.5,-4.5],[4.5,-4.5]])
  for(const {x,z,halberdier,pancerny,lance,pennon,face} of army){
    assert.ok(Math.abs(x)<=4.5 && z>=-4.5 && z<=size/10-5.5)
    assert.ok(Number.isInteger(x+.5) && Number.isInteger(z+.5))
    assert.ok(!pennon || lance)
    assert.equal(Number(halberdier)+Number(pancerny),Math.abs(x)<3?1:0)
    assert.ok(!lance || Math.abs(x)>3)
    assert.ok(face>=0 && face<(halberdier||pancerny?6:4))
  }
})

test('earlier miniature studies keep their original front ranks',()=>{
  for(const [study,mail,foot] of [['hussars',0,0],['halberdiers',0,20],['pancerni',10,10]]){
    const army=polishRanks(study)
    assert.equal(army.length,40)
    assert.equal(army.filter(s=>s.pancerny).length,mail)
    assert.equal(army.filter(s=>s.halberdier).length,foot)
    assert.equal(army.filter(s=>s.pennon).length,5)
  }
})
