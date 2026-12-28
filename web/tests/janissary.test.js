import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {faceForward,gunFrame,standGuard,figureScale,stepDown,drape} from '../janissary/pose.js'

const file=new URL('../janissary/janissary.glb',import.meta.url)

test('Janissary coat clears the leading knee without pulling the belt gear forward',()=>{
  const stride=new T.Vector3(-.01,.006,.04)
  for(const rest of [
    new T.Vector3(-.065,.535,.073),new T.Vector3(-.065,.455,.095),
    new T.Vector3(-.015,.53,.084),new T.Vector3(-.015,.44,.1)
  ]){
    const posed=rest.clone().add(stride)
    drape(posed,rest)
    assert.ok(posed.distanceTo(rest)<1e-6)
  }
  const knee=new T.Vector3(-.073,.31,.085)
  const hem=knee.clone().add(stride)
  drape(hem,knee)
  assert.ok(hem.z-knee.z>.035)
})

test('Janissary musket stands upright inside the base',()=>{
  const gun=gunFrame()
  for(const x of [-59,-8]){
    const corner=new T.Vector3(x,0,0).applyMatrix4(gun)
    assert.equal(corner.y,0)
    assert.ok(corner.length()*figureScale<.218)
  }
  const muzzle=new T.Vector3(2,755,0).applyMatrix4(gun)
  const wood=new T.Vector3(-8,559,0).applyMatrix4(gun)
  assert.ok(muzzle.z>wood.z+.009,'barrel should face forward')
  assert.ok(muzzle.y>.8 && muzzle.y<.95)
})

test('Janissary retains all finger weights and grips the musket',{skip:!existsSync(file)},async()=>{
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
      assert.ok([...weighted].some(bone=>bone.endsWith(name)),name+' needs weights')
    }
  }
  const gun=gunFrame()
  const sleeves=[]
  for(let i=0;i<skinIndex.count;i++){
    if(body.skeleton.bones[skinIndex.getX(i)].name.endsWith('ForeArm')){
      sleeves.push([i,body.getVertexPosition(i,new T.Vector3()).applyMatrix4(body.matrixWorld)])
    }
  }
  const {centre,axis}=standGuard(body,gun)
  for(const [i,rest] of sleeves){
    const posed=body.getVertexPosition(i,new T.Vector3()).applyMatrix4(body.matrixWorld)
    const sleeve=posed.clone()
    drape(sleeve,rest)
    assert.ok(sleeve.distanceTo(posed)<1e-6,'coat pulls sleeve at '+rest.toArray())
  }
  const point=centre.clone()
  point.y-=stepDown
  point.applyMatrix4(gun.clone().invert())
  const bone=s=>body.skeleton.bones.find(b=>b.name.endsWith(s)).getWorldPosition(new T.Vector3())
  const inv=gun.clone().invert()
  const local=p=>p.sub(new T.Vector3(0,stepDown,0)).applyMatrix4(inv)
  // Sample the skin against the barrel, ramrod and rounded walnut cross-section
  // near the grip. Check both penetration and fingers hovering above the stock.
  const contact=new Map()
  for(let i=0;i<skinIndex.count;i++){
    const name=body.skeleton.bones[skinIndex.getX(i)].name
    if(!name.includes('RightHand'))continue
    const p=local(body.getVertexPosition(i,new T.Vector3()).applyMatrix4(body.matrixWorld))
    const stock=Math.hypot((Math.abs(p.x+7.6)/7.6)**(1/.72),(Math.abs(p.z)/8.6)**(1/.72))**.72
    const gap=Math.min(Math.hypot(p.x-2,p.z)-8.5,Math.hypot(p.x+17,p.z)-2.2,(stock-1)*8)
    assert.ok(gap>-.5,name+' intersects musket by '+(-gap))
    const digit=name.split('RightHand')[1].replace(/[0-9]/g,'')
    contact.set(digit,Math.min(gap,contact.get(digit)??Infinity))
  }
  for(const digit of ['Thumb','Index','Middle','Ring','Pinky']){
    assert.ok(contact.get(digit)<1.5,digit+' should touch the musket')
  }
  for(const side of ['Right','Left']){
    const elbow=bone(side+'ForeArm'),wrist=bone(side+'Hand'),knuckle=bone(side+'HandMiddle1')
    const flex=wrist.clone().sub(elbow).angleTo(knuckle.sub(wrist))
    assert.ok(flex<T.MathUtils.degToRad(17),side+' wrist alignment')
  }
  assert.ok(point.distanceTo(new T.Vector3(-4,559,0))<1,point.toArray().join(','))
  assert.ok(axis.y>.999)
})
