import test from 'node:test'
import assert from 'node:assert/strict'
import {MeshStandardMaterial,ShaderLib} from 'three'
import {bindFaces,faceCount,formationFace,selectFace} from '../src/novgorod-faces.js'
import {bindIdle,idleMotion} from '../src/peipus-idle.js'

test('each Novgorod rank has every face with no matching neighbours',()=>{
  const all=Array.from({length:10},(_,i)=>i)
  assert.equal(faceCount,all.length)
  for(let rank=0;rank<4;rank++){
    const row=all.map(file=>formationFace(rank,file))
    assert.deepEqual(row.slice().sort((a,b)=>a-b),all)
    if(!rank)continue
    for(const file of all){
      for(const neighbour of all.filter(i=>Math.abs(i-file)<=1)){
        assert.notEqual(row[file],formationFace(rank-1,neighbour))
      }
    }
  }
})

test('a reused falling model changes face independently of the standing miniature',()=>{
  const body=new MeshStandardMaterial()
  body.name='tripo_novgorod'
  bindFaces(body,[{},{}])
  bindIdle(body,idleMotion())
  selectFace(body,2)
  const rig=body.clone()
  rig.onBeforeCompile=body.onBeforeCompile
  const choose=selectFace(rig,7)
  function compile(material){
    const shader={...ShaderLib.standard,uniforms:{}}
    material.onBeforeCompile(shader)
    return shader
  }
  const standing=compile(body),falling=compile(rig)
  assert.equal(falling.uniforms.faceIndex.value,7)
  choose(0)
  assert.equal(falling.uniforms.faceIndex.value,0)
  assert.equal(standing.uniforms.faceIndex.value,2)
  assert.equal(standing.uniforms.faces.value,falling.uniforms.faces.value)
  assert.equal(standing.uniforms.moreFaces.value,falling.uniforms.moreFaces.value)
  assert.match(falling.vertexShader,/transformed=idlePoint/)
  assert.match(falling.vertexShader,/instanceFace/)
})
