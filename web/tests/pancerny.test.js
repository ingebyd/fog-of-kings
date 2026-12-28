import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {faceForward,equip,drop} from '../pancerny/pose.js'
import {openSabre} from '../pancerny/sabre.js'

test('pancerny guard has two straight open arms in the plane of the blade',()=>{
  const reach=[]
  openSabre(null,new T.MeshStandardMaterial(),new T.Matrix4(),g=>{
    const p=g.attributes.position
    for(let i=0;i<p.count;i++){
      if(Math.abs(p.getZ(i))>.044 && p.getY(i)<.1)reach.push(new T.Vector3().fromBufferAttribute(p,i))
    }
  })
  const bounds=new T.Box3().setFromPoints(reach)
  assert.ok(bounds.min.z<-.055 && bounds.max.z>.055)
  assert.ok(bounds.min.y>.038 && bounds.max.y<.058)
  assert.ok(bounds.getSize(new T.Vector3()).x<.013)
})

const file=new URL('../pancerny/pancerny.glb',import.meta.url)
test('pancerny grips the open sabre and kalkan with both rigged gloves',{skip:!existsSync(file)},async()=>{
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
  const {sockets,sabre,shield}=equip(body)
  const joint=name=>body.skeleton.bones.find(b=>b.name.endsWith('Right'+name)).getWorldPosition(new T.Vector3())
  const elbow=joint('ForeArm'),wrist=joint('Hand')
  const flex=wrist.clone().sub(elbow).angleTo(joint('HandMiddle1').sub(wrist))
  assert.ok(elbow.x>-.16 && elbow.x<-.12,'elbow close to the right side')
  assert.ok(flex<T.MathUtils.degToRad(15),'keep wrist aligned with forearm')
  assert.deepEqual(sockets.map(s=>s.side),['Right','Left'])
  for(const {side,centre,axis} of sockets){
    for(const digit of ['Thumb','Index','Middle','Ring','Pinky'])for(let i=1;i<=3;i++){
      const name=side+'Hand'+digit+i
      assert.ok([...weighted].some(bone=>bone.endsWith(name)),name+' must have skin weights')
    }
    const mount=side==='Right'?sabre:shield
    const hilt=new T.Vector3().setFromMatrixPosition(mount)
    hilt.y+=drop
    assert.ok(centre.distanceTo(hilt)<.001,side+' grip error '+centre.distanceTo(hilt))
    assert.ok(axis.dot(new T.Vector3().setFromMatrixColumn(mount,1))>.999)
  }
  const bounds=new T.Box3()
  const boss=new T.Vector3(0,0,.03).applyMatrix4(shield)
  const vertex=new T.Vector3()
  openSabre(null,new T.MeshStandardMaterial(),sabre,g=>{
    const p=g.attributes.position
    for(let i=0;i<p.count;i++){
      vertex.fromBufferAttribute(p,i)
      bounds.expandByPoint(vertex)
      assert.ok(vertex.distanceTo(boss)>.16,'sabre clears shield rim')
      if(Math.abs(vertex.x)<.065)assert.ok(vertex.y<.81,'blade crosses below the face')
    }
  })
  const tip=new T.Vector3(0,.508,-.056).applyMatrix4(sabre)
  assert.ok(Math.abs(bounds.max.y-tip.y)<1e-6)
  assert.ok(tip.x>boss.x && tip.y>.85 && tip.y<1 && tip.z>.15,'point rises over the shield')
  assert.ok(Math.max(-bounds.min.x,bounds.max.x,-bounds.min.z,bounds.max.z)*1.36<.5,'blade must stay inside the square')
  const edge=new T.Vector3().setFromMatrixColumn(sabre,2)
  const axis=new T.Vector3().setFromMatrixColumn(sabre,1)
  const forward=new T.Vector3(0,0,1).projectOnPlane(axis).normalize()
  assert.ok(edge.dot(forward)>.999,'cutting edge faces straight forward across the grip')
})
