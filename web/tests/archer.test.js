import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {faceForward,bowFrame,quiverFrame,carryBow,stepDown,drape} from '../archer/pose.js'
import {archeryKit} from '../archer/equipment.js'
const file=new URL('../archer/archer.glb',import.meta.url)
const V=T.Vector3

for(const low of [false,true]){
const pose=low?'Lowered':'Upright'
test(pose+' bow and quiver are pickable and stay inside the cell',()=>{
  const bow=bowFrame(low),quiver=quiverFrame()
  const hit=archeryKit(null,bow,quiver,g=>{
    g.computeBoundingBox()
    const {min,max}=g.boundingBox
    assert.ok(min.y>0 && max.y<1)
    assert.ok(min.x>-.35 && max.x<.35 && min.z>-.35 && max.z<.35)
  })
  for(const p of [new V(0,0,0).applyMatrix4(bow),new V(0,120,0).applyMatrix4(quiver)]){
    assert.ok(hit(new T.Ray(p.add(new V(0,0,1)),new V(0,0,-1))))
  }
})

test(pose+' bow fits the weighted hand and clears the coat',{skip:!existsSync(file)},async()=>{
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  loader.register(()=>({name:'noImages',loadTexture:()=>Promise.resolve(null)}))
  const {scene}=await loader.parseAsync(new Uint8Array(readFileSync(file)).buffer,'')
  faceForward(scene)
  let body
  scene.traverse(m=>{if(m.isSkinnedMesh)body=m})
  const {skinIndex,skinWeight}=body.geometry.attributes
  const weighted=new Set()
  const rest=[]
  for(let i=0;i<skinIndex.count;i++){
    rest.push(body.getVertexPosition(i,new V()).applyMatrix4(body.matrixWorld))
    for(let j=0;j<skinIndex.itemSize;j++){
      if(skinWeight.getComponent(i,j)>0)weighted.add(body.skeleton.bones[skinIndex.getComponent(i,j)].name)
    }
  }
  for(const side of ['Right','Left'])for(const digit of ['Thumb','Index','Middle','Ring','Pinky']){
    for(let i=1;i<=3;i++){
      const name=side+'Hand'+digit+i
      assert.ok([...weighted].some(bone=>bone.endsWith(name)),name+' needs weights')
    }
  }
  const bow=bowFrame(low),inv=bow.clone().invert(),q=quiverFrame().invert()
  const {centre,axis}=carryBow(body,bow,low)
  const point=centre.clone()
  point.y-=stepDown
  point.applyMatrix4(inv)
  const bone=s=>body.skeleton.bones.find(b=>b.name.endsWith(s)).getWorldPosition(new V())
  for(const side of ['Right','Left']){
    const elbow=bone(side+'ForeArm'),wrist=bone(side+'Hand'),knuckle=bone(side+'HandMiddle1')
    const flex=wrist.clone().sub(elbow).angleTo(knuckle.clone().sub(wrist))
    assert.ok(flex<T.MathUtils.degToRad(18),side+' wrist alignment')
  }
  assert.ok(point.length()<1)
  assert.ok(bone('LeftForeArm').x<.16,'keep the elbow close to the coat')
  const along=new V(0,1,0).transformDirection(bow)
  if(low){
    assert.ok(Math.abs(along.y)<1e-6,'keep both tips level')
    assert.ok(centre.y-stepDown>.43 && centre.y-stepDown<.46 && bone('LeftHand').y<.52)
    const cord=new V(103,0,0).applyMatrix4(bow)
    const wrist=bone('LeftHand'),elbow=bone('LeftForeArm')
    const arm=wrist.clone().lerp(elbow,(cord.y+stepDown-wrist.y)/(elbow.y-wrist.y))
    const inside=cord.x+along.x*(arm.z-cord.z)/along.z
    assert.ok(cord.y>wrist.y-stepDown && cord.y<elbow.y-stepDown,'string above the fist')
    assert.ok(inside>.105 && inside<arm.x-.03,'string between coat and forearm')
  }else{
    const diagonal=along.applyAxisAngle(new V(1,0,0),T.MathUtils.degToRad(12.5))
    assert.ok(axis.dot(diagonal)>.999)
    assert.ok(centre.y-stepDown>.53 && centre.y-stepDown<.56,'hold the bow below the buckle')
    const elbow=bone('LeftForeArm').sub(new V(0,stepDown,0)).applyMatrix4(inv)
    assert.ok(elbow.x>103,'string must face the elbow')
  }
  const contact=new Map()
  let string=1e3,caseMin=1e3,arrows=1e3,handGap=1e3
  for(let i=0;i<skinIndex.count;i++){
    const name=body.skeleton.bones[skinIndex.getX(i)].name.replace(/^.*?(Left|Right)/, '$1')
    const v=body.getVertexPosition(i,new V()).applyMatrix4(body.matrixWorld)
    drape(v,rest[i])
    v.y-=stepDown
    const p=v.clone().applyMatrix4(inv),k=v.clone().applyMatrix4(q)
    if(Math.abs(p.y)<292)string=Math.min(string,Math.hypot(p.x-103,p.z))
    if(k.y>0&&k.y<270){
      const gap=Math.hypot(k.x/1.34,k.z/.56)-23-k.y*.033
      caseMin=Math.min(caseMin,gap)
      if(name.startsWith('RightHand'))handGap=Math.min(handGap,gap)
    }
    if(k.y>270&&k.y<395)arrows=Math.min(arrows,Math.hypot(k.x/1.7,k.z/.72)-27)
    if(!name.startsWith('LeftHand')||Math.abs(p.y)>30)continue
    const r=Math.hypot(p.x,p.z)
    const digit=name.slice('LeftHand'.length).replace(/[0-9]/g,'')
    assert.ok(r>8.8,name+' passes through handle')
    contact.set(digit,Math.min(r,contact.get(digit)??Infinity))
  }
  for(const digit of ['Thumb','Index','Middle','Ring','Pinky']){
    assert.ok(contact.get(digit)<11,digit+' should touch grip')
  }
  assert.ok(string>10 && arrows>0 && caseMin>0)
  assert.ok(handGap<3,'let the relaxed fingers rest alongside the quiver')
})
}
