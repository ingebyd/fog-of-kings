import * as T from 'three'
import {MeshoptSimplifier} from '../node_modules/meshoptimizer/meshopt_simplifier.js'
import {contacts} from './objects.js'
import {bindIdle,idleMotion} from './peipus-idle.js?v=move2'
import {shieldArm,equipShield,formationRole} from './shields.js?v=23'
import {loadIron,spear} from './spear.js?v=6'
import {raiseStandard,standardLift} from './peipus-standards.js?v=5'
import {navy,strengthPlate} from './insignia.js?v=types5'
import {portraits,sampleRows} from './unit-types.js'
import {bindFaces,formationFace,loadFaces,selectFace} from './novgorod-faces.js'

// Compute the overview indices only once per source part. Both resolutions
// share the original vertex buffers, UVs, tangent frames and material maps.
function prepareRanks(pivot){
  pivot.traverse(mesh=>{
    if(!mesh.isMesh)return
    const full=mesh.geometry
    if(!full.index)return
    const {position,uv}=full.attributes
    const count=full.index.count
    if(count<3000)return
    const body=mesh.material.name.startsWith('tripo_')
    const target=body?32000:Math.max(160,Math.floor(count*.022))
    const [indices]=MeshoptSimplifier.simplifyWithAttributes(
      full.index.array,position.array,3,uv.array,2,[.14,.14],null,
      3*target,body ? .028 : .009,['Prune'])
    const far=new T.BufferGeometry()
    for(const [key,value] of Object.entries(full.attributes))far.setAttribute(key,value)
    far.setIndex(new T.BufferAttribute(indices,1))
    far.userData.detail=full
    mesh.geometry=far
  })
}

// Only the three attributes changed by the sparse arm frames need independent
// storage. All copies of a pose share the same buffers at both distances.
function poseGeometry(source){
  const full=source.userData.detail
  const near=new T.BufferGeometry(),far=new T.BufferGeometry()
  for(const [key,value] of Object.entries(full.attributes)){
    const attr=['position','normal','tangent'].includes(key)?value.clone():value
    near.setAttribute(key,attr)
    far.setAttribute(key,attr)
  }
  near.setIndex(full.index)
  far.setIndex(source.index)
  far.userData.detail=near
  return far
}

export async function deploy(scene,friendly,opposing,equipment,study=false,combat=false,swords=false,live=false){
  const [,faces,iron,blades]=await Promise.all([MeshoptSimplifier.ready,loadFaces(),
    !study || swords?loadIron():null,swords?import('./drawn-sword.js?v=13'):null])
  const armies=await Promise.all([friendly,opposing].filter(Boolean).map(async (pivot,i)=>{
    raiseStandard(pivot,i===0)
    prepareRanks(pivot)
    const rear=study?null:pivot.clone()
    if(rear)rear.children[0].add(spear(rear,i===0,iron))
    let body
    pivot.traverse(mesh=>{
      if(mesh.material?.name.startsWith('tripo_'))body=mesh
    })
    const poses={banner:body.geometry}
    body.geometry=poseGeometry(poses.banner)
    if(blades){
      // The rear rank and banner override keep the untouched belt and hand.
      // Rebuild the front LOD only after removing the hilt and closing the fist.
      body.geometry=body.geometry.userData.detail
      const weapon=blades.drawSword(pivot.children[0],body,i===0,iron)
      prepareRanks(body)
      prepareRanks(weapon)
    }
    await shieldArm(pivot,i===0?'novgorod':'crusader')
    poses.carried=body.geometry
    if(i===0){
      bindFaces(body.material,faces)
      for(const geometry of Object.values(poses)){
        geometry.setAttribute('instanceFace',new T.InstancedBufferAttribute(new Uint8Array(40),1))
      }
    }
    pivot.children[0].add(equipment[i])
    return {front:pivot,rear,poses}
  }))
  const players=[], footprints=[], details=[]
  let mover,contact
  const batches=new Map()
  function batch(geometry,material){
    if(!batches.has(geometry)){
      const instances=new T.InstancedMesh(geometry,material,80)
      instances.castShadow=instances.receiveShadow=true
      batches.set(geometry,instances)
      scene.add(instances)
    }
    return batches.get(geometry)
  }
  const motion=idleMotion(), materials=new Set()
  const closeFaces=new Map()
  const plates=new Map()
  for(const side of [1,-1])for(let rank=0;rank<4;rank++)for(let file=0;file<10;file++){
    if(study && (rank!==0 || file!==(side===1?4:5)))continue
    const army=armies[side===1?0:1]
    if(!army)continue
    const figure=(rank%2===1?army.rear:army.front).clone()
    figure.userData.standardLift=standardLift
    const role=formationRole(side,rank,file)
    const x=file-4.5,z=study ? .5 : side*(1.5+rank)
    figure.position.set(x,0,z)
    if(live){
      figure.rotation.y=side===1?Math.PI:0
      figure.userData.id=(side===1?'novgorod-':'order-')+String.fromCharCode(65+file)+(5.5-z)
      players.push(figure)
    }else if(side===1){
      figure.rotation.y=study?0:Math.PI
      if(!combat){
        const unit=study?portraits[9]:sampleRows[rank][file]
        figure.userData.unit=unit
        if(!plates.has(unit))plates.set(unit,strengthPlate(unit,navy))
        figure.add(plates.get(unit).clone())
      }
      players.push(figure)
    }else if(study){
      if(!combat)figure.add(strengthPlate(portraits[file]))
      players.push(figure)
    }
    const parts=[]
    const standard=figure.getObjectByName('Standard')
    const weapon=figure.getObjectByName('Spear')
    const shield=figure.getObjectByName('TowerShield')
    figure.updateMatrixWorld(true)
    const inverse=figure.matrixWorld.clone().invert()
    figure.traverse(mesh=>{
      if(mesh.isMesh && mesh.visible && !materials.has(mesh.material)){
        bindIdle(mesh.material,motion)
        materials.add(mesh.material)
      }
      // Keep numbered plates attached to the pivot at both distances.
      if(!mesh.isMesh || !mesh.visible || !mesh.material.name)return
      const far=mesh.geometry
      parts.push({mesh,instances:batch(far,mesh.material),
        transform:new T.Matrix4().multiplyMatrices(inverse,mesh.matrixWorld)})
      mesh.geometry=far.userData.detail??far
    })
    const body=parts.find(p=>p.mesh.material.name.startsWith('tripo_'))
    if(side===1){
      const index=formationFace(rank,file)
      figure.userData.face=index
      if(!closeFaces.has(index)){
        const shared=body.mesh.material
        const mat=shared.clone()
        mat.onBeforeCompile=shared.onBeforeCompile
        mat.customProgramCacheKey=shared.customProgramCacheKey
        selectFace(mat,index)
        closeFaces.set(index,mat)
      }
      body.mesh.material=closeFaces.get(index)
    }
    details.push({figure,parts,close:false,standard,weapon,shield,role,body,poses:army.poses})
    if(!live && !study && side===1 && rank===0 && file===9){
      mover=figure
      contact=contacts(scene,[{s:1.05}])
    }else footprints.push({x,z,s:1.05})
    scene.add(figure)
  }
  if(!combat && !live)contacts(scene,footprints)
  const shadows=live?contacts(scene,footprints):null
  const stamp=new T.Object3D()
  stamp.rotation.x=-Math.PI/2
  const matrix=new T.Matrix4()
  let equipmentChanged=false
  return {players,motion,mover,contact,showBanners(visible){
    for(const {figure,standard,weapon,shield,parts,role,body,poses} of details){
      standard.visible=visible || role==='banner'
      if(weapon)figure.userData.spear=weapon.visible=!standard.visible
      if(shield){
        const stance=visible?'banner':role
        equipShield(figure,stance)
        figure.userData.shield=stance
        body.instances=batch(poses[stance],body.mesh.material)
        body.mesh.geometry=poses[stance].userData.detail
        figure.updateMatrixWorld(true)
        const inverse=figure.matrixWorld.clone().invert()
        for(const {mesh,transform} of parts)transform.multiplyMatrices(inverse,mesh.matrixWorld)
      }
      figure.userData.banners=standard.visible
    }
    equipmentChanged=true
    motion.raised.value=visible?1:0
  },update(camera,moved=false){
    let changed=equipmentChanged || moved
    equipmentChanged=false
    for(const item of details){
      const close=combat || item.figure.userData.falling || !item.figure.userData.eliminated && camera.position.distanceToSquared(item.figure.position)<(item.close?34:29)
      if(close===item.close && item.angle===item.figure.rotation.y)continue
      item.angle=item.figure.rotation.y
      item.close=close
      changed=true
      if(!combat)for(const {mesh} of item.parts)mesh.visible=close
    }
    if(!changed)return
    if(shadows){
      shadows.count=0
      for(const figure of players){
        if(!figure.visible)continue
        const {x,y,z}=figure.position
        const retired=figure.userData.eliminated
        stamp.position.set(x,retired?y+.005:.005,z)
        stamp.scale.setScalar(1.05*(retired?figure.scale.x:1-y*2)*(1-(figure.userData.fade??0)))
        stamp.updateMatrix()
        shadows.setMatrixAt(shadows.count++,stamp.matrix)
      }
      shadows.instanceMatrix.needsUpdate=true
      shadows.frustumCulled=false
    }
    for(const instances of batches.values())instances.count=0
    for(const {figure,parts,close} of details){
      if(close || !figure.visible)continue
      figure.updateMatrix()
      for(const {mesh,instances,transform} of parts){
        if(!mesh.parent.visible)continue
        matrix.multiplyMatrices(figure.matrix,transform)
        // Repack the identity with the transform when a batch loses a slot.
        instances.geometry.attributes.instanceFace?.setX(instances.count,figure.userData.face)
        instances.setMatrixAt(instances.count++,matrix)
      }
    }
    for(const instances of batches.values()){
      const ids=instances.geometry.attributes.instanceFace
      if(ids)ids.needsUpdate=true
      instances.instanceMatrix.needsUpdate=true
      instances.computeBoundingSphere()
    }
  }}
}
