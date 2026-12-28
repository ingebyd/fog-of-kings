import test from 'node:test'
import assert from 'node:assert/strict'
import {blade} from '../hussar/blade.js'

test('all four sabre bevels meet at a single sharp tip',()=>{
  const g=blade(),p=g.attributes.position,end=p.count-1
  assert.equal(g.index.array.filter(i=>i===end).length,4)
  for(let i=0;i<end;i++)assert.ok(p.getY(i)<p.getY(end))
})
