import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {MeshoptSimplifier} from '../node_modules/meshoptimizer/meshopt_simplifier.js'
import {batch,contacts,material} from '../src/objects.js'
import {grip,aim} from './grip.js'
import {armament} from './weapons.js?v=idle'
import {sheathedHilt} from './belt.js'
import {emptyScabbard} from './scabbard.js'
import {viennaRig} from '../src/vienna-pose.js?v=idle'
import {idleAttributes,idleMaterial,idleSlot,idleWeights,writeIdle} from '../src/vienna-idle.js?v=2'
import {agedBrass,hussarFinish} from './finish.js'
import {ottomanRanks,polishRanks} from './deployment.js?v=vienna'

const V=T.Vector3
const world=node=>node.getWorldPosition(new V())
const up=new V(0,1,0)
// Match Peipus: close-up studies enlarge the model and base together.
const figureSize=players=>players?1:1.36

// Pose the source rig once per loadout. The ranks share the resulting skin.
function pose(body,lance){
  const joint=name=>body.skeleton.bones.find(b=>b.name.endsWith(name))
  for(const side of ['Left','Right']){
    const right=side==='Right'
    const {wrist,handle,close}=grip(body,side,1,new V())
    const arm=joint(side+'Arm'), elbow=joint(side+'ForeArm')
    close(right?1:.24)
    aim(arm,world(elbow).sub(world(arm)),right?new V(-.34,-1,.1):new V(.42,-1,-.12))
    aim(elbow,world(wrist).sub(world(elbow)),right?
      new V(lance?-.15:.06,lance?.18:-.25,1):new V(.09,-1,.36))
    if(!right){
      aim(wrist,world(joint('LeftHandMiddle1')).sub(world(wrist)),new V(-.06,-1,.16))
      continue
    }
    const middle=joint('RightHandMiddle1')
    aim(wrist,world(middle).sub(world(wrist)),new V(-.08,-.12,1))
    const axis=lance?new V(-.035,1,.025):new V(-.23,1,.46)
    aim(wrist,up.clone().applyQuaternion(handle.getWorldQuaternion(new T.Quaternion())),axis)
    // Seat the handle just behind the curled fingertips.
    return new T.Matrix4().makeRotationFromQuaternion(new T.Quaternion().setFromUnitVectors(up,axis))
      .setPosition(world(handle).add(new V(0,0,-.009)))
  }
}

// Solve each leg from the hip to a planted ankle. The leading foot is
// opposite the lance, or on the sword side when the blade is drawn.
function stance(body,lance,{drop=lance?.012:.019,spread=lance?.084:.096,reach=1,splay=.22}={}){
  const joint=name=>body.skeleton.bones.find(b=>b.name.endsWith(name))
  for(const side of ['Left','Right']){
    const sign=side==='Left'?1:-1
    const lead=(sign===1)===lance
    const thigh=joint(side+'UpLeg'),knee=joint(side+'Leg'),foot=joint(side+'Foot')
    const hip=world(thigh),ankle=world(foot)
    const upper=hip.distanceTo(world(knee)),lower=ankle.distanceTo(world(knee))
    const yaw=sign*T.MathUtils.degToRad(lead?6:26)
    const orientation=foot.getWorldQuaternion(new T.Quaternion())
      .premultiply(new T.Quaternion().setFromAxisAngle(up,yaw))
    const target=new V(sign*spread,ankle.y+drop,
      reach*(lead?(lance?.043:.06):(lance?-.06:-.081)))
    const axis=target.clone().sub(hip)
    const distance=axis.length()
    axis.normalize()
    const along=(upper*upper-lower*lower+distance*distance)/(2*distance)
    const bend=Math.sqrt(Math.max(0,upper*upper-along*along))
    const forward=new V(sign*splay,0,1).applyAxisAngle(up,yaw)
    const toKnee=forward.projectOnPlane(axis).normalize().multiplyScalar(bend).addScaledVector(axis,along)
    aim(thigh,world(knee).sub(hip),toKnee)
    aim(knee,world(foot).sub(world(knee)),target.sub(world(knee)))
    foot.quaternion.copy(knee.getWorldQuaternion(new T.Quaternion()).invert()).multiply(orientation)
    foot.updateWorldMatrix(true,true)
  }
  return drop
}

function freeze(body,rest,bindPosition,drop,lance){
  const g=new T.BufferGeometry()
  const {position,normal,uv}=body.geometry.attributes
  const xyz=new Float32Array(position.count*3), normals=new Float32Array(xyz.length)
  const v=new V(), n=new T.Vector4(), restNormal=new V()
  for(let i=0;i<position.count;i++){
    body.getVertexPosition(i,v).applyMatrix4(body.matrixWorld)
    // The scanned pelt shares weights with the right sleeve. Keep its tail
    // behind the elbow and blend into the moving fabric near the shoulder.
    const point=rest[i]
    const smooth=T.MathUtils.smoothstep
    const seam=point.x+.199-.75*(point.y-.54)-.83*point.z
    const blend=.005+.023*smooth(point.y,.54,.61)
    const pelt=smooth(seam,-blend,blend)*(1-smooth(point.y,.59,.68))*
      smooth(point.x,-.226,-.209)*(1-smooth(point.x,-.115,-.09))*
      (1-smooth(point.z,-.012,.008))
    v.lerp(point,pelt)
    // Keep the embroidered hem continuous across the two leg weights.
    if(point.y<.54 && Math.abs(point.x)<.2){
      const hem=smooth(point.y,.162,.21)*(1-smooth(point.y,.47,.54))*
        (1-smooth(Math.abs(point.x),.19,.2))
      v.lerp(point,hem)
      const front=smooth(point.z,.028,.094)
      const lead=smooth(point.x*(lance?1:-1),-.06,.065)
      v.z+=hem*front*(.009+.023*lead)*(1-smooth(point.y,.26,.51))
    }
    v.y-=drop
    v.toArray(xyz,3*i)
    n.set(normal.getX(i),normal.getY(i),normal.getZ(i),0)
    body.applyBoneTransform(i,n)
    v.copy(n).transformDirection(body.matrixWorld).lerp(restNormal.fromBufferAttribute(normal,i),pelt)
      .normalize().toArray(normals,3*i)
  }
  g.setAttribute('position',new T.BufferAttribute(xyz,3))
  g.setAttribute('bindPosition',bindPosition)
  g.setAttribute('normal',new T.BufferAttribute(normals,3))
  g.setAttribute('uv',uv)
  // Tripo fused a narrow strip of fur to the underside of the vambrace.
  // Separate only those bridging triangles stretched by the raised arm.
  const input=body.geometry.index.array,output=[]
  const stretched=(a,b)=>{
    const p=rest[a]
    if(p.x>-.135 || p.x<-.24 || p.y<.49 || p.y>.64 || p.z>.005)return false
    const depth=Math.abs(xyz[3*a+2]-xyz[3*b+2])
    return depth>.022 && depth>3*rest[a].distanceTo(rest[b])
  }
  for(let i=0;i<input.length;i+=3){
    const a=input[i],b=input[i+1],c=input[i+2]
    if(!lance && sheathedHilt(rest[a],rest[b],rest[c]))continue
    if(!stretched(a,b) && !stretched(b,c) && !stretched(c,a))output.push(a,b,c)
  }
  g.setIndex(output)
  return g
}

function paintHussars(mat,atlas){
  atlas.flipY=false
  atlas.colorSpace=T.SRGBColorSpace
  mat.onBeforeCompile=shader=>{
    shader.uniforms.portraits={value:atlas}
    const vary='varying vec3 cheekNormal; flat varying float portrait;\n'
    shader.vertexShader=vary+'attribute float instanceFace;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 cheek=vec3(bindPosition.x*19.,(bindPosition.y-.852)*12.,1.);
      portrait=instanceFace;
      cheekNormal=normalMatrix*mat3(instanceMatrix)*cheek;`)
    shader.fragmentShader=vary+'uniform sampler2D portraits;\n'+shader.fragmentShader.replace(
      '#include <map_fragment>',`
      #include <map_fragment>
      vec3 p=restPoint*1000.;
      // Mute red wool separately from the helmet, skin and metal trim.
      vec3 dye=diffuseColor.rgb;
      float red=smoothstep(.38,.74,(dye.r-max(dye.g,dye.b))/max(.012,dye.r));
      float wool=red*(1.-smoothstep(1.1,2.0,dye.g/max(.01,dye.b)));
      float lightness=dot(dye,vec3(.25,.65,.1));
      vec3 muted=mix(dye,vec3(lightness),.46)*vec3(.76,.88,.96);
      diffuseColor.rgb=mix(dye,muted,wool*(1.-smoothstep(760.,804.,p.y)));
      // Keep fine gold embroidery from flickering against the dark skirt.
      float skirt=smoothstep(158.,204.,p.y)*(1.-smoothstep(467.,513.,p.y));
      float distanceFade=smoothstep(3.,12.,length(vViewPosition));
      float gold=smoothstep(.05,.3,dye.r)*smoothstep(.018,.12,dye.g-dye.b);
      diffuseColor.rgb*=1.-skirt*gold*(.14+.51*distanceFade);
      float mask=smoothstep(50.,56.,p.z)*(1.-smoothstep(26.,30.,abs(p.x)));
      mask*=smoothstep(817.,824.,p.y)*(1.-smoothstep(887.,891.,p.y));
      mask*=1.-smoothstep(70.,74.,p.z)*smoothstep(865.,871.,p.y);
      if(mask>0.){
        // Align eyes, upper lip and chin independently on the shared head.
        vec4 data=vec4[4](vec4(317,177,339,440),vec4(943,164,318,432),
          vec4(319,805,970,1125),vec4(944,804,987,1102))[int(portrait)];
        float y=p.y>844.?mix(data.y,data.z,(879.-p.y)/35.):mix(data.z,data.w,(844.-p.y)/23.);
        float width=mix(portrait==0.?3.28:4.38,4.84,smoothstep(848.,873.,p.y));
        vec2 pixel=vec2(data.x+p.x*width,y);
        vec3 paint=texture2D(portraits,pixel/1254.).rgb;
        diffuseColor.rgb=mix(diffuseColor.rgb,paint*.84,mask);
      }`).replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      // The old moustache is embossed in both the scan and its normal map.
      float lip=mask*smoothstep(838.,844.,p.y)*(1.-smoothstep(856.,861.,p.y));
      normal=normalize(mix(normal,normalize(cheekNormal),lip*.9));
      `)
  }
}

function ranks(scene,geometry,mat,slots,body,drop){
  const pos=geometry.attributes.position.array
  const [indices]=MeshoptSimplifier.simplify(geometry.index.array,pos,3,3*25000,.012,['Prune'])
  const far=new T.BufferGeometry()
  for(const [name,attr] of Object.entries(geometry.attributes))far.setAttribute(name,attr)
  far.setIndex(new T.BufferAttribute(indices,1))
  const accessories=[]
  if(slots[0]?.pivot.parent)viennaRig(body,drop,geometry,mat,slots,accessories)
  const mask=idleWeights(body,geometry,drop)
  const idle=idleMaterial(mat)
  for(const slot of slots)slot.idle=idleSlot(slot)
  const groups=[far,geometry].map(g=>{
    g.setAttribute('instanceFace',new T.InstancedBufferAttribute(new Uint8Array(slots.length),1))
    g.setAttribute('idleMask',mask)
    idleAttributes(g,slots.length)
    const mesh=batch(scene,g,idle.material,slots)
    mesh.customDepthMaterial=idle.depth
    return mesh
  })
  function place(geo,finish,include,socket='right',flag=false){
    const pieces=include?slots.filter(include):slots
    const mesh=batch(scene,geo,finish,pieces)
    if(flag){
      idleAttributes(geo,pieces.length,true)
      const cloth=idleMaterial(finish,true)
      mesh.material=cloth.material
      mesh.customDepthMaterial=cloth.depth
    }
    accessories.push({mesh,pieces,socket,flag,finish})
  }
  const standing=pivot=>!pivot.parent || (pivot.parent.visible && !pivot.parent.userData.falling)
  const offset=new T.Matrix4()
  function update(camera,time=0){
    for(const mesh of groups)mesh.count=0
    slots.forEach(({face,pivot,idle})=>{
      if(!standing(pivot))return
      const data=pivot.parent?.userData
      idle.update(time,data?.eliminated?0:data?.idleWeight)
      pivot.updateWorldMatrix(true,false)
      const {x,z}=pivot.parent?.position??pivot.position
      const eye=camera.position
      const close=slots.length===1 || (eye.x-x)**2+(eye.y-.9)**2+(eye.z-z)**2<18
      const mesh=groups[Number(close)]
      writeIdle(mesh,mesh.count,idle)
      mesh.geometry.attributes.instanceFace.setX(mesh.count,face)
      mesh.setMatrixAt(mesh.count++,pivot.matrixWorld)
    })
    for(const {mesh,pieces,socket,flag} of accessories){
      mesh.count=0
      for(const {pivot,idle} of pieces){
        if(!standing(pivot))continue
        if(flag)writeIdle(mesh,mesh.count,idle)
        offset.makeTranslation(idle[socket]).premultiply(pivot.matrixWorld)
        mesh.setMatrixAt(mesh.count++,offset)
      }
      mesh.instanceMatrix.needsUpdate=true
      if(pieces[0]?.pivot.parent)mesh.computeBoundingSphere()
    }
    for(const mesh of groups){
      mesh.instanceMatrix.needsUpdate=true
      mesh.geometry.attributes.instanceFace.needsUpdate=true
      mesh.computeBoundingSphere()
    }
  }
  return {place,update,left:(g,m)=>place(g,m,null,'left'),torso:(g,m)=>place(g,m,null,'torso')}
}

function bases(scene,base,slots,enamel=0x512833,players){
  if(players){
    // Move the base, rank plates and instanced model with one journal piece.
    const foot=new T.Group()
    base.traverse(mesh=>{
      if(!mesh.isMesh)return
      const finish=mesh.material.clone()
      if(finish.name==='Base.Enamel')finish.color.set(enamel)
      foot.add(new T.Mesh(mesh.geometry,finish))
    })
    for(const {x,y,z,pivot,s} of slots){
      const figure=new T.Group()
      const side=z>0?'novgorod':'order'
      figure.userData.id=side+'-'+String.fromCharCode(65+x+4.5)+(5.5-z)
      figure.position.set(x,0,z)
      figure.rotation.y=pivot.rotation.y
      pivot.position.set(0,y,0)
      pivot.rotation.y=0
      const stand=foot.clone()
      stand.scale.setScalar(s)
      stand.position.set(.018*s,y,0)
      figure.add(pivot,stand)
      contacts(figure,[{s:1.05}])
      players.push(figure)
      scene.add(figure)
    }
    return
  }
  contacts(scene,slots.map(({x,z})=>({x,z,s:1.05})))
  base.traverse(mesh=>{
    if(!mesh.isMesh)return
    const finish=mesh.material.clone()
    if(finish.name==='Base.Enamel')finish.color.set(enamel)
    batch(scene,mesh.geometry,finish,slots.map(({x,y,z,s})=>({x:x+.018*s,y,z,s})))
  })
}

const loadPancerni=env=>import('../pancerny/formation.js?v=kneel').then(m=>m.loadPancerni(env))
const loadInfantry=env=>import('../halberdier/formation.js?v=kneel').then(m=>m.loadHalberdiers(env))

export async function deployOttomans(scene,env,base,{solo,archer,pair,sipahi,army,size,players}){
  const unit=sipahi?'sipahi':archer?'archer':'janissary'
  const layout=army?ottomanRanks(size):Array.from({length:solo?1:pair?2:6},(_,index)=>({
    x:solo ? .5 : index-(pair ? .5 : 2.5),
    z:solo||pair ? .5 : -1.5,
    unit,face:pair?0:index,lowered:archer && index%2===1
  }))
  const s=figureSize(players),y=.062*s
  const slots=layout.map(piece=>{
    const pivot=new T.Object3D()
    pivot.position.set(piece.x,y,piece.z)
    pivot.scale.setScalar(s)
    pivot.userData.ottoman=true
    return {...piece,y,s,pivot}
  })
  const [mail,bows,guns]=await Promise.all([
    army||sipahi?import('../sipahi/formation.js?v=kneel').then(m=>m.loadSipahis(env)):null,
    army||archer?import('../archer/formation.js?v=kneel').then(m=>m.loadArchers(env)):null,
    army||unit==='janissary'?import('../janissary/formation.js?v=kneel').then(m=>m.loadJanissaries(env)):null,
    MeshoptSimplifier.ready
  ])
  bases(scene,base,slots,0x0e493e,players)
  const groups=[]
  if(mail)groups.push(mail(scene,slots.filter(p=>p.unit==='sipahi'),{stance,ranks}))
  if(guns)groups.push(guns(scene,slots.filter(p=>p.unit==='janissary'),{stance,ranks}))
  if(bows){
    // Clone the resting rig for the low bow before posing the upright one.
    const archers=slots.filter(p=>p.unit==='archer')
    if(!solo)groups.push(bows(scene,archers.filter(p=>p.lowered),{stance,ranks},true))
    groups.push(bows(scene,archers.filter(p=>!p.lowered),{stance,ranks}))
  }
  return {
    figures:slots.map(p=>p.pivot),
    update(camera,time){for(const group of groups)group.update(camera,time)},
    nextFace(){slots[0].face=(slots[0].face+1)%6}
  }
}

export async function deploySingle(scene,env,base,{resting,pancerny}){
  const [foot]=await Promise.all([
    pancerny?loadPancerni(env):loadInfantry(env),
    MeshoptSimplifier.ready
  ])
  const pivot=new T.Object3D()
  const s=1.36,x=.5,z=.5,y=.062*s
  pivot.position.set(x,y,z)
  pivot.scale.setScalar(s)
  pivot.userData={pancerny,halberdier:!pancerny}
  const piece={x,y,z,s,pivot,face:0,halberdier:!pancerny,pancerny,resting}
  bases(scene,base,[piece])
  const group=foot(scene,[piece],{stance,ranks},resting)
  return {figures:[pivot],update:group.update,nextFace(){piece.face=(piece.face+1)%6}}
}

export async function deployVienna(scene,env,base,size=40,live=false){
  const players=live?[]:undefined
  const [poland,ottomans]=await Promise.all([
    deployHussars(scene,env,base,'poland',size,true,players),
    deployOttomans(scene,env,base,{army:true,size,players})
  ])
  return {
    players,figures:[...poland.figures,...ottomans.figures],
    update(camera,time){poland.update(camera,time);ottomans.update(camera,time)}
  }
}

export async function deployHussars(scene,env,base,study,size,near=false,players){
  const layout=polishRanks(study,size,near)
  const infantry=layout.some(s=>s.halberdier)
  const pancerni=layout.some(s=>s.pancerny)
  const [model,atlas,foot,mail]=await Promise.all([
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(new URL('hussar.glb',import.meta.url).href),
    new T.TextureLoader().loadAsync(new URL('faces.webp',import.meta.url).href),
    infantry?loadInfantry(env):null,
    pancerni?loadPancerni(env):null,
    MeshoptSimplifier.ready
  ])
  model.scene.updateMatrixWorld(true)
  let body
  model.scene.traverse(node=>{if(node.isSkinnedMesh)body=node})
  const mat=body.material
  mat.envMap=env
  mat.envMapIntensity=.32
  mat.color.multiplyScalar(.78)
  paintHussars(mat,atlas)
  hussarFinish(mat)
  const initial=body.skeleton.bones.map(b=>b.quaternion.clone())
  const rest=Array.from({length:body.geometry.attributes.position.count},(_,i)=>
    body.getVertexPosition(i,new V()).applyMatrix4(body.matrixWorld))
  // Portrait coordinates must follow the head even when the stance lowers the hips.
  const bindPosition=new T.BufferAttribute(new Float32Array(rest.length*3),3)
  rest.forEach((p,i)=>p.toArray(bindPosition.array,3*i))
  const slots=layout.map(piece=>{
    const {x,z,lance,pancerny,halberdier}=piece
    const s=figureSize(players),y=.062*s
    const pivot=new T.Object3D()
    pivot.position.set(x,y,z)
    pivot.rotation.y=piece.yaw
    pivot.scale.setScalar(s)
    pivot.userData={hussar:true,lance,halberdier,pancerny}
    pivot.updateMatrixWorld()
    return {...piece,y,s,pivot}
  })
  bases(scene,base,slots,0x512833,players)
  const gold=agedBrass(material(0xdba34f,.76,.45,{envMap:env,envMapIntensity:.4}))
  const groups=[false,true].map(lance=>{
    body.skeleton.bones.forEach((b,i)=>b.quaternion.copy(initial[i]))
    model.scene.updateMatrixWorld(true)
    const mount=pose(body,lance)
    const drop=stance(body,lance)
    mount.elements[13]-=drop
    const pieces=slots.filter(s=>!s.halberdier && !s.pancerny && s.lance===lance)
    const group=ranks(scene,freeze(body,rest,bindPosition,drop,lance),mat,pieces,body,drop)
    armament(env,gold,mount,lance,group.place)
    if(!lance)emptyScabbard(group.torso,gold,drop)
    return group
  })
  if(foot)groups.push(foot(scene,slots.filter(s=>s.halberdier),{stance,ranks}))
  if(mail)groups.push(mail(scene,slots.filter(s=>s.pancerny),{stance,ranks}))
  return {
    figures:slots.map(s=>s.pivot),
    update(camera,time){for(const group of groups)group.update(camera,time)}
  }
}
