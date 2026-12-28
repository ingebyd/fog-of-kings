import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {faceForward,holdHalberd,equipmentPose,stepDown} from './pose.js?v=kneel'
import {halberd} from './halberd.js?v=kneel'
import {bake} from '../hussar/bake.js'

function finish(mat,atlas,env){
  atlas.flipY=false
  atlas.colorSpace=T.SRGBColorSpace
  mat.envMap=env
  mat.envMapIntensity=.32
  mat.color.multiplyScalar(.82)
  mat.onBeforeCompile=shader=>{
    shader.uniforms.faces={value:atlas}
    const vary='flat varying float portrait; varying vec3 restPoint; varying vec3 cheekNormal;\n'
    shader.vertexShader=vary+'attribute float instanceFace; attribute vec3 bindPosition;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`
      #include <begin_vertex>
      portrait=instanceFace;
      restPoint=bindPosition*1000.;
      vec3 cheek=vec3(restPoint.x*.022,(restPoint.y-855.)*.014,1.);
      cheekNormal=normalMatrix*mat3(instanceMatrix)*cheek;`)
    shader.fragmentShader=vary+'uniform sampler2D faces;\n'+shader.fragmentShader.replace(
      '#include <map_fragment>',`
      #include <map_fragment>
      vec3 p=restPoint;
      vec3 dye=diffuseColor.rgb;
      float wool=smoothstep(.33,.68,(dye.r-max(dye.g,dye.b))/max(.018,dye.r))
        *(1.-smoothstep(1.1,2.,dye.g/max(.01,dye.b)));
      float lightness=dot(dye,vec3(.25,.65,.1));
      diffuseColor.rgb=mix(dye,mix(dye,vec3(lightness),.38)*vec3(.72,.82,.94),
        wool*(1.-smoothstep(770.,806.,p.y)+smoothstep(922.,943.,p.y)));
      float mask=smoothstep(37.,49.,p.z)*(1.-smoothstep(26.,35.,abs(p.x)));
      mask*=smoothstep(822.,830.,p.y)*(1.-smoothstep(895.,901.,p.y));
      if(mask>0.){
        // Centre, eye line, lips and chin, in pixels on the portrait sheet.
        vec4 data=vec4[6](vec4(217,213,348,442),vec4(632,210,356,467),
          vec4(1047,211,356,467),vec4(214,846,1006,1100),
          vec4(631,849,993,1106),vec4(1052,849,1008,1115))[int(portrait)];
        float y=p.y>849.?mix(data.y,data.z,(882.-p.y)/33.):mix(data.z,data.w,(849.-p.y)/24.);
        float x=data.x+p.x*mix(4.32,4.96,smoothstep(852.,879.,p.y));
        diffuseColor.rgb=mix(diffuseColor.rgb,texture2D(faces,vec2(x,y)/1254.).rgb*.79,mask);
      }`).replace('#include <metalnessmap_fragment>',`
      #include <metalnessmap_fragment>
      float brass=smoothstep(.09,.25,dye.g-dye.b)*smoothstep(.15,.36,dye.r)
        *smoothstep(470.,540.,p.y)*(1.-smoothstep(770.,810.,p.y));
      float leather=1.-smoothstep(185.,214.,p.y);
      roughnessFactor=mix(.88-.14*leather,.49,brass);
      metalnessFactor=brass*.62;
      `).replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      normal=normalize(mix(nonPerturbedNormal,normal,.66));
      float lip=mask*smoothstep(836.,846.,p.y)*(1.-smoothstep(856.,863.,p.y));
      normal=normalize(mix(normal,normalize(cheekNormal),lip*.86));`)
  }
}

// Keep the boot cuffs and coat hem fixed while tapering each trouser leg.
// The scan has a single low bridge of cloth between the knees.
function drape(v,p){
  const hem=T.MathUtils.smoothstep(p.y,.318,.367)*(1-T.MathUtils.smoothstep(p.y,.46,.535))
    *(1-T.MathUtils.smoothstep(Math.abs(p.x),.151,.186))
  v.lerp(p,hem)
  v.z+=hem*T.MathUtils.smoothstep(p.z,.015,.07)*(.012+.025*T.MathUtils.smoothstep(-p.x,-.09,.06))
  if(p.y<=.221 || p.y>=.362)return
  const smooth=T.MathUtils.smoothstep
  const x=Math.abs(p.x)
  const gather=smooth(p.y,.225,.285)*(1-smooth(p.y,.32,.362))
  const side=Math.sign(p.x)
  const centre=.072
  const fullness=smooth(p.y,.221,.246)*(1-smooth(p.y,.246,.28))
  const taper=(centre-x)*(.31*gather-.105*fullness)
  v.x+=side*(taper-.008*gather)*smooth(x,0,.023)
  v.z-=(p.z+.007)*(.22*gather-.08*fullness)
  const lift=smooth(p.y,.233,.288)*(1-smooth(p.y,.288,.358))
  v.y+=.039*lift*(1-smooth(x,0,.067))
}


export async function loadHalberdiers(env){
  const [model,atlas]=await Promise.all([
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(new URL('halberdier.glb',import.meta.url).href),
    new T.TextureLoader().loadAsync(new URL('faces.webp',import.meta.url).href)
  ])
  faceForward(model.scene)
  let body
  model.scene.traverse(node=>{if(node.isSkinnedMesh)body=node})
  finish(body.material,atlas,env)
  const rest=Array.from({length:body.geometry.attributes.position.count},(_,i)=>
    body.getVertexPosition(i,new T.Vector3()).applyMatrix4(body.matrixWorld))
  return (scene,slots,{stance,ranks},resting=false)=>{
    const equipment=equipmentPose(resting)
    holdHalberd(body,equipment)
    const drop=stance(body,resting,{drop:stepDown,spread:.082,reach:.77,splay:.06})
    const group=ranks(scene,bake(body,rest,drop,drape),body.material,slots,body,drop)
    const hitWeapon=halberd(env,equipment,group.place)
    for(const {pivot} of slots)pivot.userData.hitWeapon=hitWeapon
    return group
  }
}
