import {faceForward,holdHalberd,equipmentPose} from '../halberdier/pose.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
const file=new URL('../halberdier/halberdier.glb',import.meta.url)
test('the same polearm stands on the base in both poses and cradles the musket',()=>{
  const carry=equipmentPose(),rest=equipmentPose(true)
  const edge=new T.Vector3(1,0,0).transformDirection(carry.shaft)
  assert.ok(edge.z>.999,'carried blade faces forward after a quarter turn counterclockwise')
  for(const {shaft,base} of [carry,rest]){
    const foot=new T.Vector3(0,-458,0).applyMatrix4(shaft)
    const tip=new T.Vector3(0,766,0).applyMatrix4(shaft)
    assert.ok(foot.distanceTo(base)<1e-6)
    assert.ok(Math.abs(foot.y)<1e-6 && foot.length()<.22)
    assert.ok(Math.abs(tip.distanceTo(foot)-.94248)<1e-6)
  }
  const contact=rest.seat.clone().applyMatrix4(rest.gun.clone().invert())
  assert.ok(Math.abs(contact.x+20)<.1 && Math.abs(contact.z)<.1)
  assert.ok(contact.y>265 && contact.y<320)
})

for(const rest of [false,true])test(rest?'halberdier supports the musket':'halberdier carries the polearm in one hand',{skip:!existsSync(file)},async()=>{
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  loader.register(()=>({name:'noImages',loadTexture:()=>Promise.resolve(null)}))
  const {scene}=await loader.parseAsync(new Uint8Array(readFileSync(file)).buffer,'')
  faceForward(scene)
  let body
  scene.traverse(m=>{if(m.isSkinnedMesh)body=m})
  const {skinIndex,skinWeight}=body.geometry.attributes
  const weighted=new Set()
  for(let i=0;i<skinIndex.count;i++)for(let j=0;j<skinIndex.itemSize;j++){
    if(skinWeight.getComponent(i,j)>0)weighted.add(body.skeleton.bones[skinIndex.getComponent(i,j)].name)
  }
  for(const side of ['Right','Left'])for(const digit of ['Thumb','Index','Middle','Ring','Pinky']){
    for(let i=1;i<=3;i++){
      const name=side+'Hand'+digit+i
      assert.ok([...weighted].some(bone=>bone.endsWith(name)),name+' must have skin weights')
    }
  }
  const equipment=equipmentPose(rest)
  const sockets=holdHalberd(body,equipment)
  assert.deepEqual(sockets.map(s=>s.side),rest?['Right','Left']:['Right'])
  for(const {side,goal,centre,axis} of sockets){
    assert.ok(centre.distanceTo(goal)<.001,side+' error '+centre.distanceTo(goal))
    assert.ok(axis.dot(rest&&side==='Right'?new T.Vector3(0,0,1):equipment.axis)>.999)
  }
})
