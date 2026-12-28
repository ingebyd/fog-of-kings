import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {combatPose} from '../src/duel-motion.js'
import {kneel,viennaRig} from '../src/vienna-pose.js'

const V=T.Vector3
const hip=new V(0,.49,-.01),neck=new V(0,.79,0)
const arms=[-1,1].map(s=>[new V(s*.1,.72,0),new V(s*.19,.564,-.018),new V(s*.17,.61,.116)])
const close=(a,b)=>assert.ok(a.distanceTo(b)<1e-6,a.toArray()+' vs '+b.toArray())

for(const rear of [0,1])test('Vienna kneel keeps both legs connected with rear leg '+rear,()=>{
  const legs=[-1,1].map((s,i)=>[new V(s*.05,.49,-.01),new V(s*.078,.266,.056),new V(s*.09,.053,i===rear?-.067:.048)])
  const joints={hip,neck,legs,arms,rear}
  const loadout={lance:rear===0,halberdier:rear===1}
  for(let i=0;i<=100;i++){
    const frame=combatPose(2.41+i*.009,true)
    const pose=kneel(joints,loadout,frame)
    if(!i)for(const m of pose)close(new V(.3,.7,.1).applyMatrix4(m),new V(.3,.7,.1))
    for(const [j,[a,b,c]] of [...legs,...arms].entries()){
      const [u,v,w]=pose.slice(2+3*j)
      close(a.clone().applyMatrix4(u),a.clone().applyMatrix4(pose[0]))
      close(b.clone().applyMatrix4(u),b.clone().applyMatrix4(v))
      close(c.clone().applyMatrix4(v),c.clone().applyMatrix4(w))
      if(j>=2)continue
      const y=b.clone().applyMatrix4(v).y
      if(j!==rear){
        assert.ok(y>.21)
        assert.equal(c.clone().applyMatrix4(w).y,c.y)
      }else if(frame.fall===1)assert.ok(y>.045 && y<.06)
    }
  }
})

test('rewinding and sharing a rig restores the base, face and pennon per piece',()=>{
  const bones=[]
  function bone(name,point){
    bones.push({name,getWorldPosition:p=>p.copy(point)})
  }
  bone('Neck',neck)
  for(const [i,side] of ['Right','Left'].entries()){
    const s=i?1:-1
    bone(side+'UpLeg',new V(s*.05,.49,-.01))
    bone(side+'Leg',new V(s*.078,.266,.056))
    bone(side+'Foot',new V(s*.09,.053,s*.06))
    for(const [j,name] of ['Arm','ForeArm','Hand'].entries())bone(side+name,arms[i][j])
  }
  const slots=[1,3].map(face=>{
    const f=new T.Group(),pivot=new T.Group()
    f.add(pivot,new T.Group(),new T.Group())
    return {pivot,face,lance:true}
  })
  const g=new T.BufferGeometry().setAttribute('position',new T.Float32BufferAttribute([0,.25,0],3))
  const body={skeleton:{bones},geometry:{attributes:{
    skinIndex:new T.Uint8BufferAttribute([0,0,0,0],4),skinWeight:new T.Float32BufferAttribute([1,0,0,0],4)
  }}}
  viennaRig(body,0,g,new T.MeshStandardMaterial(),slots,[{mesh:new T.Mesh(),pieces:[slots[0]],socket:'right'}])
  for(const slot of slots){
    const f=slot.pivot.parent,rig=f.userData.viennaRig
    rig.apply(f,combatPose(3.94,true))
    assert.equal(f.visible,false)
    rig.apply(f,combatPose(3.1,true))
    assert.equal(f.visible,true)
    assert.equal(f.children[1].visible,false)
    const [soldier,pennon]=slot.pivot.children[0].children
    assert.equal(soldier.geometry.attributes.instanceFace.getX(0),slot.face)
    assert.equal(pennon.visible,slot===slots[0])
    rig.restore(f)
    assert.ok(!f.userData.falling && f.children.every(m=>m.visible))
    assert.equal(f.children.length,3)
    assert.equal(slot.pivot.children.length,0)
  }
})
