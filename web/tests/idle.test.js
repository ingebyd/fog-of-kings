import test from 'node:test'
import assert from 'node:assert/strict'
import {MeshStandardMaterial,ShaderLib} from 'three'
import {bindIdle,idleMotion} from '../src/peipus-idle.js'

test('both lines on each side breathe and stir independently of the frame rate',()=>{
  const a=idleMotion(),b=idleMotion()
  for(let i=0;i<=300;i++)a.update(i/30)
  b.update(10)
  assert.deepEqual(a.pose,b.pose)
  assert.deepEqual(a.cloth,b.cloth)
  for(const channels of [a.pose,a.cloth]){
    assert.equal(channels.length,320)
    assert.equal(new Set(channels.filter((_,i)=>i%4===0)).size,80)
    assert.ok(channels.every(Number.isFinite))
  }
})

test('at most three gestures overlap and no two share a file',()=>{
  const {pose,update}=idleMotion()
  const participants=new Set(),gestures=new Set()
  for(let frame=0;frame<12000;frame++){
    update(frame/10)
    const files=new Set()
    for(let i=0;i<80;i++){
      assert.ok(Math.abs(pose[i*4])<.0036)
      for(let g=1;g<=3;g++){
        if(!pose[i*4+g])continue
        assert.ok(!files.has(i%10))
        files.add(i%10)
        participants.add(i)
        gestures.add(g)
      }
    }
    assert.ok(files.size<=3)
  }
  assert.equal(gestures.size,3)
  assert.equal(participants.size,80)
})

test('every cloak gets a visible but bounded swing over a minute',()=>{
  const {cloth,update}=idleMotion()
  const peaks=new Float32Array(80)
  for(let frame=0;frame<1800;frame++){
    update(frame/30)
    for(let i=0;i<80;i++){
      peaks[i]=Math.max(peaks[i],Math.abs(cloth[i*4+3]))
    }
  }
  for(const peak of peaks)assert.ok(peak>.012 && peak<.018)
})

test('all cloth layers share a deformation and the base and pole stay rigid',()=>{
  const motion=idleMotion()
  function program(name){
    const mat=new MeshStandardMaterial({name})
    bindIdle(mat,motion)
    const shader={vertexShader:ShaderLib.standard.vertexShader,uniforms:{}}
    mat.onBeforeCompile(shader)
    return shader
  }
  const linen=program('Standard.Linen')
  assert.equal(linen.uniforms.idleCloth.value,motion.cloth)
  assert.match(linen.vertexShader,/vec3 transformed=idlePoint/)
  for(const part of ['Cross','Reverse','Falcon','Portrait']){
    assert.equal(program('Standard.'+part).vertexShader,linen.vertexShader)
  }
  for(const name of ['Base.Stone','Base.Brass','Base.Foot','Base.Enamel','Standard.Oak']){
    assert.equal(program(name).vertexShader,ShaderLib.standard.vertexShader)
  }
})
