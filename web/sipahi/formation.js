import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {material} from '../src/objects.js'
import {bake} from '../hussar/bake.js'
import {agedBrass} from '../hussar/finish.js'
import {kalkan} from '../pancerny/kalkan.js'
import {drop,equip,faceForward,drape} from './pose.js'
import {kilij} from './kilij.js'

function finish(mat,atlas,links,env){
  atlas.flipY=false
  atlas.colorSpace=T.SRGBColorSpace
  links.flipY=false
  links.wrapS=links.wrapT=T.RepeatWrapping
  links.anisotropy=4
  mat.envMap=env
  mat.envMapIntensity=.41
  mat.color.multiplyScalar(.89)
  mat.onBeforeCompile=shader=>{
    shader.uniforms.portraits={value:atlas}
    shader.uniforms.links={value:links}
    const vary='flat varying float portrait; varying vec3 restPoint;\n'
    shader.vertexShader=vary+'attribute float instanceFace; attribute vec3 bindPosition;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`
      #include <begin_vertex>
      portrait=instanceFace;
      restPoint=bindPosition*1000.;`)
    shader.fragmentShader=vary+`
      uniform sampler2D portraits, links;
      // Follow the arm in the unposed scan. The brass cuffs hide the seams.
      vec2 mailUV(vec3 p){
        vec2 arm=vec2(abs(p.x)-95.,p.y-740.);
        if(abs(p.x)>102. && p.y>562.){
          float across=dot(arm,vec2(.863,.505));
          float lengthwise=dot(arm,vec2(.505,-.863));
          return vec2(atan(across,p.z+10.)*40./6.283185,-lengthwise/4.9);
        }
        float count=p.y>775. ? 56. : (p.y<571. ? 116. : 87.);
        return vec2(atan(.82*p.x,p.z+7.)*count/6.283185,(p.y+.024*abs(p.x))/4.9);
      }
    `+shader.fragmentShader.replace(
      '#include <map_fragment>',`
      #include <map_fragment>
      vec3 p=restPoint;
      vec3 dye=diffuseColor.rgb;
      float mask=smoothstep(36.,46.,p.z)*(1.-smoothstep(25.,31.,abs(p.x)));
      mask*=smoothstep(784.,792.,p.y)*(1.-smoothstep(855.,860.,p.y));
      // Preserve the original projecting nasal guard.
      mask*=1.-smoothstep(843.,847.,p.y)*smoothstep(55.,61.,p.z);
      if(mask>0.){
        vec4 data=vec4[6](vec4(211,132,302,481),vec4(628,137,321,482),
          vec4(1047,142,317,497),vec4(211,780,959,1152),
          vec4(630,775,968,1160),vec4(1049,783,962,1142))[int(portrait)];
        float y=p.y>819.?mix(data.y,data.z,(849.-p.y)/30.):mix(data.z,data.w,(819.-p.y)/29.);
        float x=data.x+p.x*5.42;
        diffuseColor.rgb=mix(dye,texture2D(portraits,vec2(x,y)/1254.).rgb*.85,mask);
      }
      float green=smoothstep(.04,.28,(dye.g-dye.r)/max(.01,dye.g));
      diffuseColor.rgb*=mix(vec3(1.),vec3(.79,1.4,1.31),green);
      `).replace('#include <metalnessmap_fragment>',`
      #include <metalnessmap_fragment>
      vec3 base=textureLod(map,vMapUv,3.5).rgb;
      float warm=(base.r-base.b)/max(base.r,.018);
      float mail=(1.-smoothstep(.23,.51,warm))*(1.-mask);
      mail*=smoothstep(344.,365.,p.y)*(1.-smoothstep(844.,860.,p.y));
      mail*=1.-smoothstep(152.,174.,abs(p.x))*(1.-smoothstep(562.,595.,p.y));
      mail*=1.-smoothstep(.38,.72,(dye.r-dye.b)/max(dye.r,.02));
      mail*=1.-smoothstep(777.,804.,p.y)*(1.-smoothstep(26.,34.,abs(p.x)))*smoothstep(20.,33.,p.z);
      float gold=smoothstep(.04,.16,dye.g-dye.b)*smoothstep(.11,.28,dye.r)*(1.-mask);
      float helmet=smoothstep(850.,866.,p.y);
      vec2 coil=mailUV(p);
      vec3 ring=texture2D(links,coil).rgb;
      float resolved=1.-smoothstep(.16,.55,max(length(dFdx(coil)),length(dFdy(coil))));
      float occlusion=mix(.36,ring.b,.58+.42*resolved);
      float folds=.68+.43*smoothstep(.025,.34,base.g);
      vec3 iron=vec3(.215,.232,.25)*(.044+occlusion)*folds;
      diffuseColor.rgb=mix(diffuseColor.rgb,iron,mail);
      metalnessFactor=mix(.68*max(gold,helmet),.68,mail);
      roughnessFactor=mix(.85,.46,max(gold,helmet));
      roughnessFactor=mix(roughnessFactor,.62-.21*occlusion,mail);
      roughnessFactor=mix(roughnessFactor,.79,mask);
      `).replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      normal=normalize(mix(nonPerturbedNormal,normal,.65-.46*mask));
      vec2 slope=(ring.rg*2.-1.)*(.35+.59*resolved);
      mat3 frame=getTangentFrame(-vViewPosition,nonPerturbedNormal,coil);
      normal=normalize(mix(normal,normalize(frame*vec3(slope,1.)),mail));`)
  }
}

export async function loadSipahis(env){
  const texture=new T.TextureLoader()
  const [model,atlas,paint,links]=await Promise.all([
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(new URL('sipahi.glb',import.meta.url).href),
    texture.loadAsync(new URL('faces.webp',import.meta.url).href),
    texture.loadAsync(new URL('kalkan.webp',import.meta.url).href),
    texture.loadAsync(new URL('../pancerny/mail.png',import.meta.url).href)
  ])
  paint.colorSpace=T.SRGBColorSpace
  paint.anisotropy=4
  faceForward(model.scene)
  let body
  model.scene.traverse(node=>{if(node.isSkinnedMesh)body=node})
  finish(body.material,atlas,links,env)
  const rest=Array.from({length:body.geometry.attributes.position.count},(_,i)=>
    body.getVertexPosition(i,new T.Vector3()).applyMatrix4(body.matrixWorld))
  return (scene,slots,{stance,ranks})=>{
    const {shield,sabre}=equip(body)
    stance(body,false,{drop,spread:.087,reach:.8,splay:.08})
    for(const {pivot} of slots)pivot.scale.multiplyScalar(1.055)
    const group=ranks(scene,bake(body,rest,drop,drape),body.material,slots,body,drop)
    const brass=agedBrass(material(0xd5a157,.73,.43,{envMap:env,envMapIntensity:.39}))
    const hitShield=kalkan(shield,paint,env,brass,group.left,{gilt:true})
    const hitSabre=kilij(env,brass,sabre,group.place)
    for(const {pivot} of slots)pivot.userData.hitWeapon=ray=>hitShield(ray)||hitSabre(ray)
    return group
  }
}
