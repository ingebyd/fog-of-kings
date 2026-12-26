import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {BufferAttribute,BufferGeometry,Group,Mesh,Vector3,Triangle} from 'three'
import {gripNovgorod,onNovgorodHilt} from '../src/novgorod-grip.js'
import {closeFingers,drawSword,onHilt,swordGeometry} from '../src/drawn-sword.js'
import {equipShield,fitShield} from '../src/shields.js'

test('only fingers close around the grip and the scabbard stays on the belt',()=>{
  assert.equal(onHilt(76,645,52),true)
  assert.equal(onHilt(79,588,50),false)
  assert.equal(onHilt(137,610,10),false)
  assert.equal(closeFingers(133,520,32),undefined)
  const [x,y]=closeFingers(136,438,42)
  assert.ok(x<136 && y>438)
})

function bodyMesh(name='crusader'){
  const file=readFileSync(new URL('../art/'+name+'.glb',import.meta.url))
  const end=20+file.readUInt32LE(12)
  const model=JSON.parse(file.toString('utf8',20,end))
  const part=model.meshes[0].primitives[0]
  function data(index,Type,size){
    const a=model.accessors[index],view=model.bufferViews[a.bufferView]
    return new Type(file.buffer,file.byteOffset+end+8+(view.byteOffset??0)+(a.byteOffset??0),a.count*size)
  }
  const positions=data(part.attributes.POSITION,Float32Array,3)
  const indices=data(part.indices,Uint32Array,1)
  return {positions,indices}
}

test('closing the glove keeps neighbouring vertices together on both fingertips',()=>{
  const {positions,indices}=bodyMesh()
  const moved=new Map()
  const vertex=i=>new Vector3().fromArray(positions,3*i).multiplyScalar(1000)
  for(let i=0;i<positions.length/3;i++){
    const p=vertex(i)
    const target=closeFingers(p.x,p.y,p.z)
    if(target)moved.set(i,new Vector3(...target))
  }
  for(let i=0;i<indices.length;i+=3)for(let k=0;k<3;k++){
    const a=indices[i+k],b=indices[i+(k+1)%3]
    if(!moved.has(a) && !moved.has(b))continue
    const u=vertex(a),v=vertex(b)
    const length=(moved.get(a)??u).distanceTo(moved.get(b)??v)
    assert.ok(length<=2*u.distanceTo(v)+.01,'stretched edge '+a+' to '+b)
  }
})

test('the thumb wraps close to the leather without cutting through it',()=>{
  const {positions,indices}=bodyMesh()
  const points=new Map(),axis=new Vector3(1,0,0)
  for(let i=0;i<positions.length;i+=3){
    const p=new Vector3().fromArray(positions,i).multiplyScalar(1000)
    if(p.z<63 || p.x<115 || p.x>143 || p.y<465 || p.y>496)continue
    p.set(...closeFingers(p.x,p.y,p.z)).sub(new Vector3(137,477,42))
    p.applyAxisAngle(axis,Math.PI/18)
    p.z=0
    points.set(i/3,p)
  }
  // Project the thumb surface onto the section perpendicular to the grip.
  const face=new Triangle(),origin=new Vector3(),nearest=new Vector3()
  let distance=Infinity
  for(let i=0;i<indices.length;i+=3){
    const a=points.get(indices[i]),b=points.get(indices[i+1]),c=points.get(indices[i+2])
    if(!a || !b || !c)continue
    face.set(a,b,c).closestPointToPoint(origin,nearest)
    distance=Math.min(distance,nearest.length())
  }
  assert.ok(distance>=9.45 && distance<10.45,'thumb radius in mm: '+distance)
})

test('Novgorod glove closes without pulling the sleeve or stretching the thumb web',()=>{
  assert.ok(onNovgorodHilt(85,640,66))
  assert.ok(!onNovgorodHilt(94,570,65))
  const {positions,indices}=bodyMesh('novgorod')
  const geometry=new BufferGeometry().setIndex(new BufferAttribute(indices,1))
  for(const name of ['position','normal','tangent'])
    geometry.setAttribute(name,new BufferAttribute(positions.slice(),3))
  gripNovgorod(geometry,Math.PI/18)
  const moved=new Set(),p=geometry.attributes.position
  const old=i=>new Vector3().fromArray(positions,3*i)
  const now=i=>new Vector3().fromBufferAttribute(p,i)
  for(let i=0;i<p.count;i++){
    if(old(i).equals(now(i)))continue
    assert.ok(old(i).y<.496 && old(i).x>.106)
    moved.add(i)
  }
  assert.ok(moved.size>1000 && moved.size<5000)
  let nearest=Infinity
  for(const i of moved){
    const v=now(i).sub(new Vector3(.141,.447,.045)).applyAxisAngle(new Vector3(1,0,0),Math.PI/18)
    nearest=Math.min(nearest,Math.hypot(v.x,v.y))
  }
  assert.ok(nearest>=.00945 && nearest<.0105,"grip clearance: "+nearest)
  let stretch=0
  for(let i=0;i<indices.length;i+=3)for(let k=0;k<3;k++){
    const a=indices[i+k],b=indices[i+(k+1)%3]
    if(!moved.has(a) && !moved.has(b))continue
    stretch=Math.max(stretch,now(a).distanceTo(now(b))-old(a).distanceTo(old(b)))
  }
  assert.ok(stretch<.006,'maximum edge extension: '+stretch)
})

for(const [name,grip] of [['crusader',new Vector3(.137,.477,.042)],['novgorod',new Vector3(.141,.447,.045)]]){
  test(name+' keeps its rear rank sheathed and restores the front swords after banners',()=>{
    const novgorod=name==='novgorod'
    const front=new Group(),guard=new Group(),shield=new Group()
    guard.name='Guard'
    shield.name='TowerShield'
    guard.add(new Mesh(new BufferGeometry().setAttribute('position',
      new BufferAttribute(new Float32Array([.091,.593,.065]),3))))
    if(novgorod)front.add(guard)
    const rear=front.clone()
    const {positions,indices}=bodyMesh(name)
    const geometry=new BufferGeometry().setIndex(new BufferAttribute(indices,1))
    for(const key of ['position','normal','tangent'])
      geometry.setAttribute(key,new BufferAttribute(positions.slice(),3))
    const weapon=drawSword(front,new Mesh(geometry),novgorod,null)
    front.add(shield)
    assert.ok(geometry.index.count<indices.length)
    assert.equal(rear.getObjectByName('Drawn sword'),undefined)
    if(novgorod){
      const at=group=>new Vector3().fromBufferAttribute(group.children[0].geometry.attributes.position,0)
      assert.ok(at(rear.getObjectByName('Guard')).distanceTo(new Vector3(.091,.593,.065))<1e-6)
      assert.ok(at(weapon).distanceTo(grip)<.056)
    }
    for(const pose of ['carried','banner','carried']){
      equipShield(front,pose)
      assert.equal(weapon.visible,pose!=='banner')
      assert.equal(shield.visible,weapon.visible)
      if(novgorod)assert.equal(guard.visible,!weapon.visible)
    }
  })

  test(name+' drawn sword rises ten degrees from the raised grip without yaw',()=>{
    const {position,finish}=swordGeometry(name==='novgorod').attributes
    const point=new Vector3(),tip=new Vector3()
    for(let i=0;i<position.count;i++){
      if(!finish.getX(i))continue
      point.fromBufferAttribute(position,i)
      if(point.z>tip.z)tip.copy(point)
    }
    const blade=tip.sub(grip)
    assert.ok(Math.abs(blade.length()-.483)<1e-6)
    assert.ok(Math.abs(blade.x)<1e-6)
    assert.ok(Math.abs(Math.atan2(blade.y,blade.z)-Math.PI/18)<1e-6)
  })

  test(name+' carried shield clears the raised blade',()=>{
    const file=readFileSync(new URL('../art/'+name+'-shield.glb',import.meta.url))
    const end=20+file.readUInt32LE(12)
    const model=JSON.parse(file.toString('utf8',20,end))
    const shield=fitShield(new Group(),true)
    shield.updateMatrix()
    let edge=-Infinity
    for(const part of model.meshes[model.nodes.find(n=>n.name==='TowerShield').mesh].primitives){
      const a=model.accessors[part.attributes.POSITION],v=model.bufferViews[a.bufferView]
      const points=new Float32Array(file.buffer,file.byteOffset+end+8+(v.byteOffset??0)+(a.byteOffset??0),a.count*3)
      const p=new Vector3()
      for(let i=0;i<points.length;i+=3){
        p.fromArray(points,i).applyMatrix4(shield.matrix)
        const bladeHeight=grip.y+(p.z-grip.z)*Math.tan(Math.PI/18)
        if(Math.abs(p.y-bladeHeight)<.016)edge=Math.max(edge,p.x)
      }
    }
    assert.ok(edge>0 && edge<grip.x-.004-.009,'shield rim at '+edge)
  })
}
