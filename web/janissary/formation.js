import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {material} from '../src/objects.js'
import {agedBrass} from '../hussar/finish.js'
import {bake} from '../hussar/bake.js'
import {musket} from '../halberdier/musket.js'
import {faceForward,stepDown,standGuard,gunFrame,figureScale,drape} from './pose.js'

function finish(mat,atlas,env){
  atlas.flipY=false
  atlas.colorSpace=T.SRGBColorSpace
  mat.envMap=env
  mat.envMapIntensity=.38
  mat.color.multiplyScalar(.84)
  mat.onBeforeCompile=shader=>{
    shader.uniforms.faces={value:atlas}
    const vary='flat varying float portrait; varying vec3 restPoint; varying vec3 cheekNormal;\n'
    shader.vertexShader=vary+'attribute float instanceFace; attribute vec3 bindPosition;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`
      #include <begin_vertex>
      portrait=instanceFace;
      restPoint=bindPosition*1000.;
      vec3 cheek=vec3(restPoint.x*.021,(restPoint.y-824.)*.015,1.);
      cheekNormal=normalMatrix*mat3(instanceMatrix)*cheek;`)
    shader.fragmentShader=vary+'uniform sampler2D faces;\n'+shader.fragmentShader.replace(
      '#include <map_fragment>',`
      #include <map_fragment>
      vec3 p=restPoint;
      vec3 dye=diffuseColor.rgb;
      // Bring up green wool in shadow while retaining the red sash and leather.
      float wool=smoothstep(.82,1.12,dye.g/max(.003,dye.r))*smoothstep(289.,312.,p.y)
        *(1.-smoothstep(749.,783.,p.y));
      diffuseColor.rgb*=mix(vec3(1.),vec3(.67,1.34,1.45),wool);
      float mask=smoothstep(31.,43.,p.z)*(1.-smoothstep(27.,36.,abs(p.x)));
      mask*=smoothstep(778.,790.,p.y)*(1.-smoothstep(858.,865.,p.y));
      if(mask>0.){
        // Centre, eye line, lips and chin in the portrait atlas.
        vec4 data=vec4[6](vec4(221,227,377,484),vec4(630,232,387,481),
          vec4(1046,229,390,486),vec4(220,832,980,1090),
          vec4(631,830,990,1090),vec4(1044,830,995,1080))[int(portrait)];
        float y=p.y>808.?mix(data.y,data.z,(846.-p.y)/38.):mix(data.z,data.w,(808.-p.y)/25.);
        float x=data.x+p.x*mix(4.52,4.96,smoothstep(813.,844.,p.y));
        diffuseColor.rgb=mix(diffuseColor.rgb,texture2D(faces,vec2(x,y)/1254.).rgb*.80,mask);
      }`).replace('#include <metalnessmap_fragment>',`
      #include <metalnessmap_fragment>
      float warm=smoothstep(.27,.55,(dye.g-dye.b)/max(.02,dye.g));
      float brass=warm*smoothstep(.12,.31,dye.r)*(1.-mask)
        *max(smoothstep(861.,870.,p.y),smoothstep(427.,476.,p.y)*(1.-smoothstep(713.,749.,p.y))
          *(1.-smoothstep(135.,155.,abs(p.x))));
      float leather=1.-smoothstep(185.,214.,p.y);
      roughnessFactor=mix(.9-.18*leather,.48,brass);
      roughnessFactor=mix(roughnessFactor,.78,mask);
      metalnessFactor=brass*.67;`).replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      normal=normalize(mix(nonPerturbedNormal,normal,.62));
      float lip=mask*smoothstep(798.,808.,p.y)*(1.-smoothstep(819.,826.,p.y));
      normal=normalize(mix(normal,normalize(cheekNormal),lip*.93));`)
  }
}

export async function loadJanissaries(env){
  const [model,atlas]=await Promise.all([
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(new URL('janissary.glb',import.meta.url).href),
    new T.TextureLoader().loadAsync(new URL('faces.webp',import.meta.url).href)
  ])
  faceForward(model.scene)
  let body
  model.scene.traverse(node=>{if(node.isSkinnedMesh)body=node})
  finish(body.material,atlas,env)
  const rest=Array.from({length:body.geometry.attributes.position.count},(_,i)=>
    body.getVertexPosition(i,new T.Vector3()).applyMatrix4(body.matrixWorld))
  return (scene,slots,{stance,ranks})=>{
    const gun=gunFrame()
    standGuard(body,gun)
    const drop=stance(body,false,{drop:stepDown,spread:.073,reach:.73,splay:.045})
    for(const {pivot} of slots)pivot.scale.multiplyScalar(figureScale)
    const group=ranks(scene,bake(body,rest,drop,drape),body.material,slots,body,drop)
    const light={envMap:env,envMapIntensity:.51}
    const iron=material(0x414956,.75,.46,light)
    const steel=material(0x99a6b3,.78,.42,light)
    const brass=agedBrass(material(0xd0a354,.73,.48,light))
    const inlay=material(0xf0ddb6,.12,.51,light)
    const hitWeapon=musket(gun,{iron,steel,brass,inlay},(mat,g)=>group.place(g,mat))
    for(const {pivot} of slots)pivot.userData.hitWeapon=hitWeapon
    return group
  }
}
