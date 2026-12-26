import test from 'node:test'
import assert from 'node:assert/strict'
import {PerspectiveCamera,Vector3} from 'three'
import {BoardCamera,constrainView,peipusZoomLimit,rankAngles,rankView} from '../src/camera.js'

test('Peipus zoom stops with the near table edge in frame',()=>{
  const camera=new PerspectiveCamera(26,1914/1182,.12,380)
  const target=new Vector3(0,.08,0)
  camera.position.setFromSphericalCoords(peipusZoomLimit(camera.aspect),Math.PI/2-26*Math.PI/180,0).add(target)
  camera.lookAt(target)
  camera.updateMatrixWorld()
  const edge=new Vector3(0,-.53,11.8).project(camera)
  const corner=new Vector3(13.5,-.53,-11.8).project(camera)
  assert.ok(edge.y<-.78 && edge.y>-.94)
  assert.ok(corner.x>.69 && corner.x<.78)
  assert.ok(peipusZoomLimit(9/16)>=35*16/9)
})

for(const degrees of rankAngles)for(const fov of [37,26]){
  test(`both ranks fit the ${degrees} degree camera with a ${fov} degree field of view`,()=>{
    for(const aspect of [9/19,3/4,1,16/10,16/9,21/9,32/9]){
      const camera=new PerspectiveCamera(fov,aspect,.045,130)
      const {elevation,distance,look}=rankView(camera,4.5,degrees)
      camera.position.setFromSphericalCoords(distance,Math.PI/2-elevation,0).add(look)
      camera.lookAt(look)
      camera.updateMatrixWorld()
      for(const z of [3.5,4.5]) for(const x of [-4.5,4.5]){
        for(const [dx,y,dz] of [[-.38,0,.3],[.38,0,.3],[.62,1.45,-.18],[.18,1.62,-.18]]){
          const ndc=new Vector3(x+dx,y,z+dz).project(camera)
          assert.ok(Math.abs(ndc.x)<.96 && Math.abs(ndc.y)<.70)
        }
      }
      if(degrees>=41){
        // Even the low corners of the far portraits clear the near spear tips.
        const tip=new Vector3(0,1.62,4.5-.18).project(camera)
        const corner=new Vector3(0,.87,3.5-.18).project(camera)
        assert.ok(corner.y>tip.y, `overlap at aspect ${aspect}`)
      }
      if(degrees===77){
        const nearFinial=new Vector3(0,1.62,4.30).project(camera)
        const number=new Vector3(0,.01,3.89).project(camera)
        assert.ok(number.y>nearFinial.y, `strength hidden at aspect ${aspect}`)
      }
    }
  })
}

test('orbit stops at both flanks, 20 degrees above the board and the original overhead limit',()=>{
  const events=new EventTarget()
  events.style={}
  events.ownerDocument=events
  events.getRootNode=()=>events
  globalThis.document=globalThis.window=events
  const camera=new PerspectiveCamera()
  camera.position.set(0,8,10)
  const controls=new BoardCamera(camera,events)
  controls.enableDamping=false
  controls.rotateUp(-Math.PI)
  assert.ok(Math.abs(Math.PI/2-controls.getPolarAngle()-Math.PI/9)<1e-9)
  controls.rotateUp(Math.PI)
  assert.equal(controls.getPolarAngle(),.001)
  for(const side of [-1,1]){
    controls.rotateLeft(-side*2*Math.PI)
    assert.equal(controls.getAzimuthalAngle(),side*3*Math.PI/8)
    assert.ok(camera.position.z>0)
  }
  controls.dispose()
})

test('focus, pan and zoom cannot see behind the first enemy row',()=>{
  const camera=new PerspectiveCamera()
  for(const z of [-18,-5,-4.5,-3.5,0,4.5,12]){
    for(const distance of [1.15,4,17,70]){
      for(const elevation of [Math.PI/9,.7,Math.PI/2-.001]){
        for(let angle=-67.5;angle<=67.5;angle+=2.5){
          const pivot=new Vector3(0,.45,z)
          camera.position.setFromSphericalCoords(distance,Math.PI/2-elevation,angle*Math.PI/180).add(pivot)
          const before=camera.position.clone().sub(pivot)
          constrainView(camera,pivot)
          assert.ok(camera.position.z>=-3.161)
          assert.ok(camera.position.clone().sub(pivot).distanceTo(before)<1e-8)
        }
      }
    }
  }
})

test('dragging depends on elapsed time and distance, not pointer event count',()=>{
  function orbit(eventsPerFrame, fps){
    const events=new EventTarget()
    events.style={}
    events.ownerDocument=events
    events.getRootNode=()=>events
    events.clientHeight=1000
    globalThis.document=globalThis.window=events
    const camera=new PerspectiveCamera()
    camera.position.set(0,8,10)
    const controls=new BoardCamera(camera,events)
    controls.dispatchEvent({type:'start'})
    for(let i=0;i<eventsPerFrame;i++)controls.rotateLeft(.6/eventsPerFrame)
    assert.equal(controls.getAzimuthalAngle(),0)
    for(let i=0;i<fps/6;i++)controls.advance(1/fps)
    controls.dispatchEvent({type:'end'})
    const yaw=controls.getAzimuthalAngle()
    controls.dispose()
    return yaw
  }
  const yaw=orbit(1,60)
  assert.ok(yaw<-.45 && yaw>-.6)
  assert.ok(Math.abs(yaw-orbit(14,60))<1e-8)
  assert.ok(Math.abs(yaw-orbit(2,30))<1e-8)
  assert.ok(Math.abs(yaw-orbit(8,120))<1e-8)
})

test('keyboard pan leaves camera presets available',()=>{
  const events=new EventTarget()
  events.style={}
  events.ownerDocument=events
  events.getRootNode=()=>events
  globalThis.document=globalThis.window=events
  const camera=new PerspectiveCamera()
  camera.position.set(0,8,10)
  const controls=new BoardCamera(camera,events)
  controls.held.add('KeyD')
  controls.advance(1/60)
  controls.held.clear()
  assert.ok(controls.target.x>0)
  camera.position.set(5,8,5).add(controls.target)
  controls.update()
  assert.ok(Math.abs(controls.getAzimuthalAngle()-Math.PI/4)<1e-8)
  controls.dispose()
})

test('both live seats have mirrored limits, then replay unlocks a full orbit in place',()=>{
  const events=new EventTarget()
  events.style={}
  events.ownerDocument=events
  events.getRootNode=()=>events
  globalThis.document=globalThis.window=events
  const camera=new PerspectiveCamera()
  camera.position.set(0,8,10)
  const controls=new BoardCamera(camera,events)
  controls.enableDamping=false
  for(const order of [false,true])for(const armySize of [20,40]){
    controls.setView(order,false,armySize)
    const side=order?-1:1
    for(const sign of [-1,1]){
      controls.target.set(0,0,0)
      camera.position.set(0,8,10*side)
      controls.update()
      controls.rotateLeft(-sign*Math.PI/2)
      const angle=sign*Math.PI*3/8
      assert.ok(Math.abs(camera.position.x-side*10*Math.sin(angle))<1e-8)
      assert.ok(Math.abs(camera.position.z-side*10*Math.cos(angle))<1e-8)
      controls.target.z=-side*4
      camera.position.multiplyScalar(.12).add(controls.target)
      const offset=camera.position.clone().sub(controls.target)
      constrainView(camera,controls.target,controls.view)
      assert.ok(Math.abs(side*camera.position.z+(armySize===40?1.16:3.16))<1e-8)
      assert.ok(camera.position.clone().sub(controls.target).distanceTo(offset)<1e-8)
    }
  }
  const before=camera.position.clone()
  controls.setView(true,true,40)
  controls.update()
  assert.ok(camera.position.distanceTo(before)<1e-8)
  camera.position.set(0,8,10)
  controls.target.set(0,0,0)
  controls.update()
  for(let i=1;i<=24;i++){
    controls.rotateLeft(-Math.PI/12)
    constrainView(camera,controls.target,controls.view)
    assert.ok(Math.abs(camera.position.z-10*Math.cos(i*Math.PI/12))<1e-8)
    assert.ok(Math.abs(camera.position.x-10*Math.sin(i*Math.PI/12))<1e-8)
  }
  controls.dispose()
})
