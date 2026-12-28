import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {faceForward,equip,drop} from '../sipahi/pose.js'
import {kilij,spine} from '../sipahi/kilij.js'
import {kalkan} from '../pancerny/kalkan.js'

const file=new URL('../sipahi/sipahi.glb',import.meta.url)
test('sipahi grips the open sabre and kalkan with both rigged hands',{skip:!existsSync(file)},async()=>{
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
  for(const {side,centre} of sockets){
    const joint=name=>body.skeleton.bones.find(b=>b.name.endsWith(side+name)).getWorldPosition(new T.Vector3())
    const elbow=joint('ForeArm'),wrist=joint('Hand')
    const flex=wrist.clone().sub(elbow).angleTo(joint('HandMiddle1').sub(wrist))
    const mount=side==='Right'?sabre:shield
    const hilt=new T.Vector3().setFromMatrixPosition(mount)
    hilt.y+=drop
    assert.ok(centre.distanceTo(hilt)<.001,side+' grip centred on handle')
    assert.ok(flex<T.MathUtils.degToRad(side==='Right'?8:18),side+' wrist follows forearm')
    if(side==='Right'){
      const upper=elbow.clone().sub(joint('Arm'))
      const bend=upper.angleTo(wrist.clone().sub(elbow))
      assert.ok(bend>T.MathUtils.degToRad(5) && bend<T.MathUtils.degToRad(14),'relaxed sword arm')
      assert.ok(elbow.x>wrist.x && elbow.x<joint('Arm').x,'elbow between shoulder and wrist in front view')
    }
    assert.ok(Math.abs(elbow.x)<.165 && wrist.z>elbow.z+.035,side+' elbow stays by the body behind the wrist')
    const inv=mount.clone().invert()
    const contact={}
    for(let i=0;i<skinIndex.count;i++){
      const name=body.skeleton.bones[skinIndex.getX(i)].name
      if(!name.includes(side+'Hand'))continue
      const v=body.getVertexPosition(i,new T.Vector3()).applyMatrix4(body.matrixWorld)
      v.y-=drop
      v.applyMatrix4(inv)
      if(Math.abs(v.y)>.036)continue
      const digit=name.split('Hand')[1].replace(/[0-9]/g,'')
      contact[digit]=Math.min(contact[digit]??Infinity,Math.hypot(v.x,v.z))
    }
    for(const digit of ['Thumb','Index','Middle','Ring','Pinky']){
      assert.ok(contact[digit]>.0065 && contact[digit]<.0105,side+' '+digit+' wraps the grip')
      for(let i=1;i<=3;i++){
        const name=side+'Hand'+digit+i
        assert.ok([...weighted].some(bone=>bone.endsWith(name)),name+' must have skin weights')
      }
    }
  }
  const tip=spine(1).applyMatrix4(sabre)
  assert.ok(tip.y>.04 && tip.y<.19 && tip.z>.2,'tip down and forward')
  const axis=new T.Vector3().setFromMatrixColumn(sabre,1)
  const edge=new T.Vector3(-1,0,0).transformDirection(sabre)
  const down=new T.Vector3(0,-1,0).projectOnPlane(axis).normalize()
  assert.ok(edge.dot(down)>.999,'cutting edge faces the board')
  assert.ok(tip.x>-.074 && tip.x<-.046,"point just inside the right boot in front view")
  const brass=new T.MeshStandardMaterial()
  const check=g=>{
    g.computeBoundingBox()
    const {min,max}=g.boundingBox
    assert.ok(Math.max(-min.x,max.x,-min.z,max.z)*1.36*1.055<.5,'gear stays inside the square')
    assert.ok(min.y>.04,'clear the base')
  }
  const hit=kilij(null,brass,sabre,check)
  assert.ok(hit(new T.Ray(tip.add(new T.Vector3(0,0,1)),new T.Vector3(0,0,-1))))
  kalkan(shield,null,null,brass,check,{gilt:true})
})
