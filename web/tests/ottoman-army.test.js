import test from 'node:test'
import assert from 'node:assert/strict'
import {ottomanRanks,polishRanks} from '../hussar/deployment.js'

for(const size of [20,40])test('Ottoman army fills '+size+' squares with shields in front of the shooters',()=>{
  const army=ottomanRanks(size)
  const squares=pieces=>pieces.map(({x,z})=>[x,z])
  assert.deepEqual(squares(army),squares(polishRanks('poland',size)))
  const units=army.map(p=>p.unit)
  assert.deepEqual(units,[
    ...Array(size/2).fill('sipahi'),
    ...Array(size/4).fill('archer'),
    ...Array(size/4).fill('janissary')
  ])
  assert.equal(army.filter(p=>p.lowered).length,Math.floor(size/8))
  for(const piece of army){
    const {unit,x,z,face,lowered}=piece
    assert.ok(Number.isInteger(face) && face>=0 && face<6)
    if(lowered)assert.equal(unit,'archer')
    for(const neighbour of army){
      if(unit!==neighbour.unit || Math.abs(x-neighbour.x)+Math.abs(z-neighbour.z)!==1)continue
      assert.notEqual(face,neighbour.face)
      if(unit==='archer')assert.notEqual(lowered,neighbour.lowered)
    }
  }
})

for(const size of [20,40])test('Vienna faces both armies across clear central lanes, '+size+' per side',()=>{
  const poles=polishRanks('poland',size,true),ottomans=ottomanRanks(size)
  const occupied=new Set()
  for(const p of [...poles,...ottomans]){
    assert.ok(Math.abs(p.z)>=1.5 && Math.abs(p.z)<=4.5)
    assert.ok(Math.cos(p.yaw??0)*p.z<0)
    occupied.add(p.x+','+p.z)
  }
  assert.equal(occupied.size,2*size)
  for(const [i,p] of poles.entries()){
    assert.equal(p.x,-ottomans[i].x)
    assert.equal(p.z,-ottomans[i].z)
  }
})
