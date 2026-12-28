import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {clone} from 'three/addons/utils/SkeletonUtils.js'
import {bake} from '../hussar/bake.js'
import {archeryKit} from './equipment.js?v=kneel'
import {faceForward,stepDown,carryBow,bowFrame,quiverFrame,figureScale,drape} from './pose.js'

function finish(mat,atlas,env){
  atlas.flipY=false
  atlas.colorSpace=T.SRGBColorSpace
  mat.envMap=env
  mat.envMapIntensity=.35
  mat.color.multiplyScalar(.86)
  mat.onBeforeCompile=shader=>{
    shader.uniforms.faces={value:atlas}
    const vary='flat varying float portrait; varying vec3 restPoint; varying vec3 cheekNormal;\n'
    shader.vertexShader=vary+'attribute float instanceFace; attribute vec3 bindPosition;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`
      #include <begin_vertex>
      portrait=instanceFace;
      restPoint=bindPosition*1000.;
      vec3 cheek=vec3(restPoint.x*.021,(restPoint.y-861.)*.016,1.);
      cheekNormal=normalMatrix*mat3(instanceMatrix)*cheek;`)
    shader.fragmentShader=vary+'uniform sampler2D faces;\n'+shader.fragmentShader.replace(
      '#include <map_fragment>',`
      #include <map_fragment>
      vec3 p=restPoint;
      vec3 dye=diffuseColor.rgb;
      float wool=smoothstep(.94,1.28,dye.g/max(.004,dye.r))*smoothstep(260.,300.,p.y)
        *(1.-smoothstep(762.,806.,p.y));
      diffuseColor.rgb*=mix(vec3(1.),vec3(.63,1.14,1.07),wool);
      float mask=smoothstep(24.,42.,p.z)*(1.-smoothstep(27.,36.,abs(p.x)));
      mask*=smoothstep(823.,832.,p.y)*(1.-smoothstep(889.,899.,p.y));
      if(mask>0.){
        vec4 data=vec4[6](vec4(215,206,338,430),vec4(633,210,345,441),
          vec4(1049,211,354,452),vec4(213,842,993,1098),
          vec4(630,844,1004,1097),vec4(1049,846,1000,1096))[int(portrait)];
        float y=p.y>846.?mix(data.y,data.z,(881.-p.y)/35.):mix(data.z,data.w,(846.-p.y)/18.);
        float x=data.x+p.x*mix(4.35,4.65,smoothstep(847.,878.,p.y));
        diffuseColor.rgb=mix(dye,texture2D(faces,vec2(x,y)/1254.).rgb*.8,mask);
      }`).replace('#include <metalnessmap_fragment>',`
      #include <metalnessmap_fragment>
      float fastener=(1.-smoothstep(31.,43.,abs(p.x)))*smoothstep(608.,647.,p.y)
        *(1.-smoothstep(751.,774.,p.y))*smoothstep(.085,.23,dye.r);
      roughnessFactor=mix(.89,.53,fastener);
      roughnessFactor=mix(roughnessFactor,.77,max(mask,1.-smoothstep(179.,231.,p.y)));
      metalnessFactor=fastener*.59;`).replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      normal=normalize(mix(nonPerturbedNormal,normal,.61));
      float lip=mask*smoothstep(836.,844.,p.y)*(1.-smoothstep(857.,865.,p.y));
      normal=normalize(mix(normal,normalize(cheekNormal),lip*.86));`)
  }
}

export async function loadArchers(env){
  const [model,atlas]=await Promise.all([
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(new URL('archer.glb',import.meta.url).href),
    new T.TextureLoader().loadAsync(new URL('faces.webp',import.meta.url).href)
  ])
  faceForward(model.scene)
  let body
  model.scene.traverse(node=>{if(node.isSkinnedMesh)body=node})
  finish(body.material,atlas,env)
  const rest=Array.from({length:body.geometry.attributes.position.count},(_,i)=>
    body.getVertexPosition(i,new T.Vector3()).applyMatrix4(body.matrixWorld))
  return (scene,slots,{stance,ranks},lowered=false)=>{
    let soldier=body
    if(lowered){
      const copy=clone(model.scene)
      copy.updateMatrixWorld(true)
      copy.traverse(node=>{if(node.isSkinnedMesh)soldier=node})
    }
    const bow=bowFrame(lowered)
    carryBow(soldier,bow,lowered)
    const drop=stance(soldier,true,{drop:stepDown,spread:.079,reach:.9,splay:.05})
    for(const {pivot} of slots)pivot.scale.multiplyScalar(figureScale)
    const group=ranks(scene,bake(soldier,rest,drop,drape),soldier.material,slots,soldier,drop)
    const hitWeapon=archeryKit(env,bow,quiverFrame(),group.place)
    for(const {pivot} of slots)pivot.userData.hitWeapon=hitWeapon
    return group
  }
}
