import test from 'node:test'
import assert from 'node:assert/strict'
import {Box3,Group,Mesh,MeshStandardMaterial,Texture,Vector3} from 'three'
import {spear,poleHeight} from '../src/spear.js'

for(const side of ['novgorod','crusader']){
  test(side+' spear rests on the base and keeps the standard grip and tip height',()=>{
    const nov=side==='novgorod'
    const model=new Group(),staff=new Group()
    staff.name='Standard'
    staff.add(new Mesh(undefined,new MeshStandardMaterial({name:'Standard.Oak'})))
    model.add(staff)
    const texture=new Texture()
    const weapon=spear(model,nov,texture)
    const box=new Box3().setFromObject(weapon)
    assert.ok(Math.abs(box.min.y)<1e-6)
    assert.ok(Math.abs(box.max.y-poleHeight)<1e-6)
    assert.deepEqual(weapon.position,nov?new Vector3(-.149,0,.144):new Vector3(-.153,0,.136))
    const head=weapon.children.find(o=>o.material.name==='Spear.Steel')
    assert.equal(head.material.normalMap,texture)
    const {position:p,finish,uv,color}=head.geometry.attributes
    assert.equal(uv.count,p.count)
    assert.ok(uv.array.every(Number.isFinite))
    assert.deepEqual(new Set(finish.array),new Set([0,1,2]))
    let radius=0
    for(let i=0;i<p.count;i++){
      if(p.getY(i)>1.13)radius=Math.max(radius,Math.abs(p.getX(i)))
      if(p.getY(i)>1.16){
        assert.ok(finish.getX(i)>0)
        assert.ok(Math.abs(color.getX(i)-color.getZ(i))<.03,'steel on the entire blade')
      }
    }
    assert.ok(Math.abs(radius-(nov ? .027 : .022))<1e-6)
  })
}
