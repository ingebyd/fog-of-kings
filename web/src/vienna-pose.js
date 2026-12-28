import * as T from 'three'
import {bindDissolve} from './duel-pose.js'

const V=T.Vector3, M=T.Matrix4
const pitch=a=>new M().makeRotationX(a)
function anchor(rotation,from,to=from){
  return rotation.setPosition(to.clone().sub(from.clone().applyMatrix4(rotation)))
}
function segment(a,b,start,end){
  const q=new T.Quaternion().setFromUnitVectors(b.clone().sub(a).normalize(),end.clone().sub(start).normalize())
  return anchor(new M().makeRotationFromQuaternion(q),a,start)
}

// Preserve the original bend direction at the start, even for splayed boots.
function bend([a,b,c],start,end,pole,t){
  const line=end.clone().sub(start),d=line.length()
  line.normalize()
  const u=a.distanceToSquared(b),v=c.distanceToSquared(b)
  const along=(u-v+d*d)/(2*d)
  const old=b.clone().sub(a).projectOnPlane(c.clone().sub(a).normalize()).normalize()
  return old.lerp(pole,t).projectOnPlane(line).normalize()
    .multiplyScalar(Math.sqrt(Math.max(0,u-along*along))).addScaledVector(line,along).add(start)
}

export function measure(body,drop){
  const point=name=>{
    const p=body.skeleton.bones.find(b=>b.name.endsWith(name)).getWorldPosition(new V())
    p.y-=drop
    return p
  }
  const chain=(side,names)=>names.map(n=>point(side+n))
  const legs=['Right','Left'].map(s=>chain(s,['UpLeg','Leg','Foot']))
  const arms=['Right','Left'].map(s=>chain(s,['Arm','ForeArm','Hand']))
  const hip=legs[0][0].clone().lerp(legs[1][0],.5)
  return {hip,legs,arms,neck:point('Neck'),rear:legs[0][2].z<legs[1][2].z?0:1}
}

// Matrices are deltas from the baked standing pose. Slots 0/1 are torso
// and head, 2..7 legs, 8..13 arms. The weapon sockets use the wrist deltas.
export function kneel({hip,legs,arms,neck,rear},slot,{fall:t,lean,nod}){
  const [a,b,c]=legs[rear]
  const knee=new V(c.x,.052,.05)
  const height=Math.sqrt(Math.max(0,a.distanceToSquared(b)-(a.x-knee.x)**2-(a.z-.05-knee.z)**2))
  const shift=new V(0,knee.y+height-a.y,-.05).multiplyScalar(t)
  const torso=anchor(pitch(lean),hip,hip.clone().add(shift))
  const pose=[torso,torso.clone().multiply(anchor(pitch(nod),neck))]
  legs.forEach((leg,i)=>{
    const [thigh,shin,foot]=leg
    const start=thigh.clone().add(shift)
    const end=foot.clone()
    if(i===rear){
      const y=.097
      const z=knee.z-Math.sqrt(Math.max(0,foot.distanceToSquared(shin)-(y-knee.y)**2))
      end.lerp(new V(foot.x,y,z),t)
    }else end.z+=.035*t
    const pole=i===rear?knee.clone().sub(start).normalize():new V(i?.13:-.13,0,1)
    const joint=bend(leg,start,end,pole,t)
    pose.push(segment(thigh,shin,start,joint),segment(shin,foot,joint,end),
      anchor(pitch(i===rear?1.15*t:0),foot,end))
  })
  arms.forEach((arm,i)=>{
    const [shoulder,elbow,wrist]=arm
    const start=shoulder.clone().applyMatrix4(torso)
    if(!i && (slot.lance || slot.halberdier || slot.unit==='janissary')){
      // Keep the planted shaft and fingers together. The elbow folds out.
      const hand=anchor(pitch(.065*t),new V(wrist.x,0,wrist.z))
      const end=wrist.clone().applyMatrix4(hand)
      const joint=bend(arm,start,end,new V(-.83,-.35,-.46),t)
      pose.push(segment(shoulder,elbow,start,joint),segment(elbow,wrist,joint,end),hand)
    }else{
      const shield=i && (slot.pancerny || slot.unit==='sipahi')
      const lift=!i && slot.unit==='sipahi'?.65:shield?.23:i && slot.unit==='archer' && !slot.lowered?.19:.05
      const m=anchor(pitch(-lift*t),shoulder,start)
      pose.push(m,m,m)
    }
  })
  return pose
}

// The arm weights distinguish fingers from belts and weapons at the same
// height. Blend the continuous coat across both thighs instead of splitting it.
function skin(body,g,{legs,hip,neck}){
  const {skinIndex,skinWeight}=body.geometry.attributes
  const ids=body.skeleton.bones.map(b=>{
    const match=b.name.match(/(Left|Right)(Arm|ForeArm|Hand)/)
    return match?8+(match[1]==='Left'?3:0)+['Arm','ForeArm','Hand'].indexOf(match[2]):0
  })
  const p=g.attributes.position
  const indices=new T.BufferAttribute(new Uint8Array(p.count*4),4)
  const weights=new T.BufferAttribute(new Float32Array(p.count*4),4)
  const smooth=T.MathUtils.smoothstep
  for(let i=0;i<p.count;i++){
    let arm=false
    for(let j=0;j<4;j++){
      const id=ids[skinIndex.getComponent(i,j)]
      if(id && skinWeight.getComponent(i,j)>0)arm=true
      indices.setComponent(i,j,id)
    }
    if(arm){
      for(let j=0;j<4;j++)weights.setComponent(i,j,skinWeight.getComponent(i,j))
      continue
    }
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
    if(y>=hip.y+.035){
      const head=smooth(y,neck.y-.016,neck.y+.049)*(1-smooth(Math.abs(x),.072,.113))*smooth(z,-.127,-.064)
      indices.setXY(i,0,1)
      weights.setXY(i,1-head,head)
      continue
    }
    const side=smooth(x,-.063,.063)
    for(let j=0;j<2;j++){
      const [,knee,ankle]=legs[j],base=2+j*3
      const w=j?side:1-side
      let l=base+1,r=base,k=smooth(y,knee.y-.057,knee.y+.052)
      if(y<ankle.y+.075){
        l=base+2;r=base+1;k=smooth(y,ankle.y+.01,ankle.y+.075)
      }else if(y>hip.y-.072){
        l=base;r=0;k=smooth(y,hip.y-.072,hip.y+.035)
      }
      indices.setComponent(i,j*2,l)
      indices.setComponent(i,j*2+1,r)
      weights.setComponent(i,j*2,w*(1-k))
      weights.setComponent(i,j*2+1,w*k)
    }
  }
  g.setAttribute('poseIndex',indices)
  g.setAttribute('poseWeight',weights)
}

function deform(material,pose,depth){
  const before=material.onBeforeCompile,key=material.customProgramCacheKey()
  material.customProgramCacheKey=()=>key+'-vienna'
  material.onBeforeCompile=shader=>{
    before(shader)
    shader.uniforms.pose=pose
    shader.vertexShader=`
      uniform mat4 pose[14];
      attribute vec4 poseIndex,poseWeight;
    `+shader.vertexShader.replace('void main() {',`void main() {
      mat4 joint=pose[int(poseIndex.x)]*poseWeight.x+pose[int(poseIndex.y)]*poseWeight.y
        +pose[int(poseIndex.z)]*poseWeight.z+pose[int(poseIndex.w)]*poseWeight.w;
    `).replace('#include <morphtarget_vertex>',`
      #include <morphtarget_vertex>
      transformed=(joint*vec4(transformed,1.)).xyz;
      transformed.y=max(0.,transformed.y);
    `)
    if(!depth)shader.vertexShader=shader.vertexShader
      .replace('#include <defaultnormal_vertex>','objectNormal=mat3(joint)*objectNormal;\n#include <defaultnormal_vertex>')
      .replace('mat3(instanceMatrix)*cheek','mat3(instanceMatrix)*mat3(joint)*cheek')
  }
}

// Only one casualty per army at a time, so each loadout shares a single
// articulated copy. Standing ranks retain their original instancing and LODs.
export function viennaRig(body,drop,geometry,material,slots,accessories){
  const joints=measure(body,drop),pose={value:[]},vanish={value:0}
  const g=new T.BufferGeometry().setIndex(geometry.index)
  for(const [name,attr] of Object.entries(geometry.attributes))g.setAttribute(name,attr)
  const face=new T.InstancedBufferAttribute(new Uint8Array(1),1)
  g.setAttribute('instanceFace',face)
  skin(body,g,joints)
  const finishes=new Map()
  function finish(source){
    if(finishes.has(source))return finishes.get(source)
    const m=source.clone()
    m.onBeforeCompile=source.onBeforeCompile
    m.customProgramCacheKey=()=>source.customProgramCacheKey()
    bindDissolve(m,vanish)
    finishes.set(source,m)
    return m
  }
  function depth(){
    const m=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking})
    bindDissolve(m,vanish,true)
    return m
  }
  const rigidDepth=depth()
  const model=new T.Group()
  const soldier=new T.InstancedMesh(g,finish(material),1)
  soldier.castShadow=soldier.receiveShadow=true
  soldier.frustumCulled=false
  soldier.customDepthMaterial=depth()
  deform(soldier.material,pose,false)
  deform(soldier.customDepthMaterial,pose,true)
  model.add(soldier)
  const stand=slots[0].pivot.parent.children[1].clone()
  stand.traverse(m=>{if(m.isMesh)m.material=finish(m.material)})
  const equipment=[]
  const rig={
    apply(f,frame){
      if(!model.parent){
        const slot=slots.find(s=>s.pivot.parent===f)
        if(!equipment.length)for(const {mesh,pieces,socket,finish:source} of accessories){
          const item=new T.Mesh(mesh.geometry,finish(source??mesh.material))
          item.matrixAutoUpdate=false
          item.castShadow=item.receiveShadow=true
          item.customDepthMaterial=rigidDepth
          model.add(item)
          equipment.push({item,pieces,index:{right:10,left:13,torso:0}[socket]})
        }
        for(const {item,pieces} of equipment)item.visible=pieces.includes(slot)
        face.setX(0,slot.face)
        face.needsUpdate=true
        slot.pivot.add(model)
        f.children[1].visible=false
        f.add(stand)
        f.userData.falling=true
      }
      pose.value=kneel(joints,slots[0],frame)
      for(const {item,index} of equipment){
        item.matrix.copy(pose.value[index])
        item.matrixWorldNeedsUpdate=true
      }
      vanish.value=f.userData.fade=frame.fade
      f.children[2].visible=frame.fade<.94
      f.visible=frame.fade<1
    },
    restore(f){
      model.removeFromParent()
      stand.removeFromParent()
      f.children[1].visible=f.children[2].visible=f.visible=true
      f.userData.falling=false
      f.userData.fade=0
    }
  }
  for(const {pivot} of slots)pivot.parent.userData.viennaRig=rig
}
