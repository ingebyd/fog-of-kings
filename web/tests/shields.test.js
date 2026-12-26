import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {BufferAttribute,BufferGeometry,Group,Mesh,Vector3} from 'three'
import {fitShield,shieldArm,formationRole} from '../src/shields.js'

test('both front ranks carry all ten shields, with standards on C/F for Novgorod and C/G for the Order',()=>{
  for(const side of [1,-1]){
    const rank=n=>Array.from({length:10},(_,file)=>formationRole(side,n,file))
    assert.deepEqual(rank(0),Array(10).fill('carried'))
    const standards=side===1?'CF':'CG'
    assert.deepEqual(rank(1),Array(10).fill('spear'))
    assert.deepEqual(rank(2),rank(0))
    assert.deepEqual(rank(3),Array.from('ABCDEFGHIJ',file=>standards.includes(file)?'banner':'spear'))
  }
})

for(const name of ['novgorod','crusader']){
  test(name+' panel tilts 20 degrees on the forearm',()=>{
    const file=readFileSync(new URL('../art/'+name+'-shield.glb',import.meta.url))
    const model=JSON.parse(file.toString('utf8',20,20+file.readUInt32LE(12)))
    const node=model.nodes.find(n=>n.name==='TowerShield')
    const parts=model.meshes[node.mesh].primitives
    const surface=parts.find(p=>model.materials[p.material].name==='Shield.Heraldry')
    const face=model.accessors[surface.attributes.POSITION]
    assert.ok(Math.abs(face.max[1]-face.min[1]-.624)<.001)
    assert.ok(Math.abs(face.max[0]-face.min[0]-.278)<.003)
    assert.ok(face.max[2]-face.min[2]>.03)
    const paint=model.materials[surface.material]
    assert.ok(paint.normalTexture && paint.pbrMetallicRoughness.metallicRoughnessTexture)
    assert.ok(!model.materials.some(m=>m.name==='Shield.Leather'))
    const fitted=fitShield(new Group())
    const axis=new Vector3(0,1,0).applyQuaternion(fitted.quaternion)
    assert.ok(Math.abs(axis.angleTo(new Vector3(0,1,0))-Math.PI/9)<1e-6)
    assert.ok(axis.x<0)
    const hand=fitted.localToWorld(new Vector3(.066,.47,.024))
    assert.ok(hand.distanceTo(new Vector3(-.026,.692,.096))<1e-6)
  })

  test(name+' loads only the carried arm and can restore the exact banner grip',async()=>{
    const file=readFileSync(new URL('../art/'+name+'.glb',import.meta.url))
    const end=20+file.readUInt32LE(12)
    const model=JSON.parse(file.toString('utf8',20,end))
    const geometry=new BufferGeometry()
    for(const key of ['POSITION','NORMAL','TANGENT']){
      const attr=model.accessors[model.meshes[0].primitives[0].attributes[key]]
      const view=model.bufferViews[attr.bufferView]
      const width=key==='TANGENT'?4:3
      const data=new Float32Array(file.buffer,file.byteOffset+end+8+view.byteOffset,attr.count*width)
      geometry.setAttribute(key.toLowerCase(),new BufferAttribute(data,width))
    }
    const body=new Mesh(geometry)
    body.material.name='tripo_body'
    const before=geometry.clone()
    const loaded=[]
    const setBanner=await shieldArm(body,name,url=>{
      loaded.push(new URL(url).pathname.split('/').pop())
      const b=readFileSync(new URL(url))
      return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)
    })
    assert.deepEqual(loaded,[name+'-carried.bin'])
    assert.notDeepEqual(geometry.attributes.position.array,before.attributes.position.array)
    // Check the back of the glove and knuckles against the curved wood.
    const shield=fitShield(new Group())
    shield.updateMatrixWorld()
    const inverse=shield.matrixWorld.clone().invert()
    const p=new Vector3()
    const nearest=[Infinity,Infinity]
    const sleeveEdge=[-Infinity,-Infinity,-Infinity]
    const rearView=new Vector3(-Math.cos(.5),0,Math.sin(.5))
    const rearHeight=new Vector3(.36*Math.sin(.5),1,.36*Math.cos(.5))
    let elbowY=Infinity, sleeveX=Infinity
    let curled=0
    const positions=geometry.attributes.position
    for(let i=0;i<positions.count;i++){
      if(positions.getX(i)===before.attributes.position.getX(i))continue
      p.fromBufferAttribute(positions,i)
      // At the shoulder the sleeve must stay
      // inside the blue mantle or beneath the edge of the steel pauldron.
      if(p.x<-.09)elbowY=Math.min(elbowY,p.y)
      if(p.y>=.66 && p.y<.70)sleeveX=Math.min(sleeveX,p.x)
      // Sample the outer silhouette at equal intervals in a rear three-quarter view.
      if(name==='crusader' && p.x<-.09 && p.z<.085){
        const band=(.775-p.dot(rearHeight))/.05
        const i=Math.round(band)
        if(i>=0 && i<3 && Math.abs(band-i)<.15){
          sleeveEdge[i]=Math.max(sleeveEdge[i],p.dot(rearView))
        }
      }
      p.applyMatrix4(inverse)
      if(p.x<.048 || p.x>.118 || Math.abs(p.y-.47)>.055)continue
      const clearance=.065-.035*(p.x/.1392)**2-p.z
      const section=p.x<.08?0:1
      nearest[section]=Math.min(nearest[section],clearance)
      // A clenched glove has fingers folded back on the palm side.
      if(p.x>.055 && p.x<.09 && clearance>.035 && clearance<.056)curled++
    }
    for(const gap of nearest)assert.ok(gap>=0 && gap<.003)
    if(name==='crusader'){
      assert.ok(elbowY>.61 && elbowY<.63,'shortened arm should lift the elbow above the belt')
      const [shoulder,joint,mail]=sleeveEdge
      assert.ok(Math.abs(joint-(shoulder+mail)/2)<.006,'pauldron and mail should follow one straight line')
    }else{
      assert.ok(elbowY>.57 && elbowY<.61,'shield elbow should be near belt height')
    }
    assert.ok(sleeveX<-.14 && sleeveX>(name==='novgorod'?-.166:-.174),'upper sleeve flares out')
    assert.ok(curled>10,'fingers must curl into the palm')
    setBanner(true)
    for(const [key,attr] of Object.entries(geometry.attributes)){
      assert.deepEqual(attr.array,before.attributes[key].array)
    }
  })
}
