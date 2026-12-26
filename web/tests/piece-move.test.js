import test from 'node:test'
import assert from 'node:assert/strict'
import {Group,Vector4} from 'three'
import {hybridPose,previewMove,hybridDuration} from '../src/piece-move.js'

const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,a+' vs '+b)

for(const [from,to] of [[3.5,2.5],[2.5,3.5]]){
  test('hybrid glide from '+from+' to '+to+' clears the ice and settles the cloak last',()=>{
    const pose=t=>hybridPose(t,from,to)
    const dir=Math.sign(to-from)
    let last=from
    for(let i=0;i<=940;i++){
      const {height,z,angle}=pose(i/1000)
      assert.ok(height>=.365*Math.abs(Math.sin(angle)) && height<=.0841)
      assert.ok(dir*(z-last)>=-1e-10)
      if(z!==from && z!==to)assert.ok(height>0)
      last=z
    }
    near(pose(.42).height,.084)
    assert.ok(dir*pose(.38).trail<0)
    assert.ok(dir*pose(.84).trail>0)
    near(pose(.84).height,0)
    near(pose(.84).angle,0)
    near(pose(hybridDuration).z,to)
    near(pose(hybridDuration).trail,0)
  })
}

test('repeated moves keep the contact shadow, facing and reflection aligned',()=>{
  const piece=new Group(),shadow=new Group(),reflection=new Vector4()
  piece.scale.setScalar(1.36)
  piece.position.set(4.5,0,3.5)
  piece.rotation.y=Math.PI
  shadow.material={opacity:1}
  const hem=new Float32Array(3)
  const move=previewMove(piece,shadow,reflection,hem)
  for(const hz of [30,60,120,45]){
    const wasAdvanced=move.advanced
    assert.ok(move.start())
    assert.ok(!move.start())
    let peak=0
    while(move.update(1/hz)){
      assert.equal(hem[0],9)
      near(hem[1],0)
      peak=Math.max(peak,Math.abs(hem[2]))
      near(piece.position.z,shadow.position.z)
      near(piece.position.z,reflection.z)
      near(piece.position.y,reflection.w)
      near(piece.rotation.y,Math.PI)
      assert.equal(shadow.material.opacity<1,piece.position.y>0)
    }
    assert.ok(peak>.04)
    assert.equal(move.advanced,!wasAdvanced)
    near(hem[2],0)
    near(piece.rotation.x,0)
    near(shadow.scale.x,1)
  }
  assert.deepEqual(piece.position.toArray(),[4.5,0,3.5])
})
