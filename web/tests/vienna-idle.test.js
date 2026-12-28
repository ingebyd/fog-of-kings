import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {idleSlot,idleWeights,idleMaterial,idleAttributes,writeIdle} from '../src/vienna-idle.js'
import {ottomanRanks,polishRanks} from '../hussar/deployment.js'

const slots=[...polishRanks('poland',40,true),...ottomanRanks()]
const origin=new T.Vector3()

test('Vienna breathing and glances stay with the starting square, independent of rank and refresh rate',()=>{
  const phases=new Set()
  for(const slot of slots){
    const a=idleSlot(slot),b=idleSlot({...slot,face:9,role:'Trap',strength:0})
    let turn=0,lift=0
    for(let n=0;n<300;n++){
      a.update(n/10)
      turn=Math.max(turn,Math.abs(a.state.y))
      lift=Math.max(lift,Math.abs(a.state.x))
      assert.ok(Math.abs(a.state.z)<.006 && Math.abs(a.state.w)<=1)
      if(slot.lance || slot.halberdier || slot.unit==='janissary')assert.deepEqual(a.right,origin)
    }
    assert.ok(turn>.12 && turn<.17)
    assert.ok(lift>.003 && lift<.0053)
    b.update(29.9)
    assert.deepEqual(a.state,b.state)
    phases.add(b.state.x)
    a.update(10,0)
    assert.ok(a.state.length()===0 && a.right.length()===0 && a.left.length()===0 && a.torso.length()===0)
  }
  assert.equal(phases.size,80)
})

test('the grip offsets use the current instance after culling and detail switches',()=>{
  const mesh={geometry:new T.BufferGeometry()}
  idleAttributes(mesh.geometry,2)
  const a=idleSlot({x:1.5,z:2.5}),b=idleSlot({x:.5,z:-2.5,unit:'janissary'})
  a.update(3)
  b.update(3)
  writeIdle(mesh,0,a)
  writeIdle(mesh,1,b)
  const {idlePose,idleRight,idleLeft}=mesh.geometry.attributes
  assert.ok(new T.Vector3().fromBufferAttribute(idleRight,0).distanceTo(a.right)<1e-7)
  writeIdle(mesh,0,b)
  assert.equal(idlePose.getX(0),Math.fround(b.state.x))
  assert.equal(idleRight.getY(0),0)
  assert.equal(idleLeft.getY(0),Math.fround(b.left.y))
})

test('head mask excludes wings and the original skin distinguishes the two wrists',()=>{
  const skeleton={bones:[{name:'Neck',getWorldPosition:p=>p.set(0,.78,0)},{name:'RightHandThumb2'},{name:'LeftHand'}]}
  const attributes={
    skinIndex:new T.Uint8BufferAttribute([0,0,0,0, 0,0,0,0, 1,0,0,0, 2,0,0,0, 0,0,0,0],4),
    skinWeight:new T.Float32BufferAttribute(Array(5).fill([1,0,0,0]).flat(),4)
  }
  const position=new T.Float32BufferAttribute([0,.85,0, .15,.91,-.1, -.17,.55,.04, .15,.48,.04, .08,.02,0],3)
  const w=idleWeights({skeleton,geometry:{attributes}},{attributes:{position}},.01)
  assert.equal(w.getY(0),1)
  assert.equal(w.getY(1),0)
  assert.equal(w.getZ(2),1)
  assert.equal(w.getW(3),1)
  assert.equal(w.getX(4),0)
})

test('standing and shadow passes use matching motion without modifying the defeat shader',()=>{
  for(const flag of [true,false]){
    const source=new T.MeshStandardMaterial()
    const original=source.onBeforeCompile
    const {material,depth}=idleMaterial(source,flag)
    for(const m of [material,depth]){
      const shader={vertexShader:T.ShaderLib[m===depth?'depth':'standard'].vertexShader}
      m.onBeforeCompile(shader)
      assert.match(shader.vertexShader,/transformed=idlePosition\(transformed\)/)
      assert.doesNotMatch(shader.vertexShader,/}#/)
      assert.equal(shader.vertexShader.includes('idleMask'),!flag)
    }
    assert.equal(source.onBeforeCompile,original)
  }
})
