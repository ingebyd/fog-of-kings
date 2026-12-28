import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {material} from '../src/objects.js'
import {agedBrass} from '../hussar/finish.js'
import {openSabre} from './sabre.js'
import {drop,equip,faceForward} from './pose.js'
import {kalkan} from './kalkan.js'

function finish(mat,atlas,links,env){
  atlas.flipY=false
  atlas.colorSpace=T.SRGBColorSpace
  links.flipY=false
  links.wrapS=links.wrapT=T.RepeatWrapping
  links.anisotropy=4
  mat.envMap=env
  mat.envMapIntensity=.42
  mat.color.multiplyScalar(.84)
  mat.onBeforeCompile=shader=>{
    shader.uniforms.portraits={value:atlas}
    shader.uniforms.links={value:links}
    const vary='flat varying float portrait; varying vec3 restPoint; varying vec3 cheekNormal;\n'
    shader.vertexShader=vary+'attribute float instanceFace; attribute vec3 bindPosition;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`
      #include <begin_vertex>
      portrait=instanceFace;
      restPoint=bindPosition*1000.;
      vec3 cheek=vec3(restPoint.x*.023,(restPoint.y-900.)*.017,1.);
      cheekNormal=normalMatrix*mat3(instanceMatrix)*cheek;`)
    shader.fragmentShader=vary+`
      uniform sampler2D portraits, links;
      // Cylinders in the bind pose keep the rings attached when an elbow bends.
      // Hide changes of circumference under the sash, collar and sleeve seams.
      vec2 mailUV(vec3 p){
        vec2 arm=vec2(abs(p.x)-112.,p.y-775.);
        float along=dot(arm,vec2(.55,-.835));
        if(abs(p.x)>112. && p.y>605.){
          float across=dot(arm,vec2(.835,.55));
          return vec2(atan(across,p.z+21.-along*.15)*42./6.283185,-along/5.1);
        }
        bool hood=p.y>820.;
        float count=hood ? 54. : (p.y<610. ? 111. : 87.);
        float angle=atan(p.x*(hood ? .96 : .78),p.z+(hood ? 3. : 7.));
        return vec2(angle*count/6.283185,(p.y+.018*abs(p.x))/5.1);
      }
    `+shader.fragmentShader.replace(
      '#include <map_fragment>',`
      #include <map_fragment>
      vec3 p=restPoint;
      vec3 dye=diffuseColor.rgb;
      float mask=smoothstep(36.,47.,p.z)*(1.-smoothstep(26.,32.,abs(p.x)));
      mask*=smoothstep(858.,866.,p.y)*(1.-smoothstep(933.,939.,p.y));
      if(mask>0.){
        vec4 data=vec4[6](vec4(209,138,329,475),vec4(627,143,335,472),
          vec4(1047,142,334,475),vec4(207,775,974,1108),
          vec4(629,773,977,1104),vec4(1049,774,976,1105))[int(portrait)];
        float y=p.y>885.?mix(data.y,data.z,(921.-p.y)/36.):mix(data.z,data.w,(885.-p.y)/25.);
        float x=data.x+p.x*5.55;
        diffuseColor.rgb=mix(dye,texture2D(portraits,vec2(x,y)/1254.).rgb*.82,mask);
      }
      float red=smoothstep(.25,.7,(dye.r-max(dye.g,dye.b))/max(.02,dye.r));
      float wool=red*(1.-smoothstep(1.,1.9,dye.g/max(.008,dye.b)));
      diffuseColor.rgb*=mix(vec3(1.),vec3(.59,.83,.89),wool*(1.-mask));`).replace(
      '#include <metalnessmap_fragment>',`
      #include <metalnessmap_fragment>
      float neutral=1.-smoothstep(.12,.36,abs(dye.r-dye.b)/max(.024,dye.r));
      float armour=neutral*smoothstep(380.,415.,p.y)*(1.-mask);
      float brass=smoothstep(.105,.22,dye.g-dye.b)*smoothstep(.18,.42,dye.r)*(1.-mask);
      metalnessFactor=max(.57*armour,.71*brass);
      roughnessFactor=mix(.84-.12*(1.-smoothstep(190.,244.,p.y)),.46,max(armour,brass));
      // The original albedo has highlights painted into the mail. Use a
      // low-pass sample only for identifying steel and broad cloth shadows.
      vec3 base=textureLod(map,vMapUv,3.5).rgb;
      float warm=(base.r-base.b)/max(base.r,.018);
      float mail=(1.-smoothstep(.20,.52,warm))*(1.-mask);
      mail*=smoothstep(372.,382.,p.y)*(1.-smoothstep(928.,936.,p.y));
      // Exclude the vambraces without clipping the wide lower hem.
      mail*=1.-smoothstep(155.,171.,abs(p.x))*(1.-smoothstep(638.,665.,p.y));
      mail*=1.-smoothstep(.38,.72,(dye.r-dye.b)/max(dye.r,.02));
      vec2 coil=mailUV(p);
      vec3 ring=texture2D(links,coil).rgb;
      float resolved=1.-smoothstep(.16,.55,max(length(dFdx(coil)),length(dFdy(coil))));
      float occlusion=mix(.36,ring.b,.58+.42*resolved);
      float folds=.72+.4*smoothstep(.035,.42,base.g);
      vec3 iron=vec3(.34,.38,.42)*(.054+occlusion)*folds;
      diffuseColor.rgb=mix(diffuseColor.rgb,iron,mail);
      metalnessFactor=mix(metalnessFactor,.68,mail);
      roughnessFactor=mix(roughnessFactor,.61-.22*occlusion,mail);
      roughnessFactor=mix(roughnessFactor,.77,mask);`).replace(
      '#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      normal=normalize(mix(nonPerturbedNormal,normal,.73));
      vec2 slope=(ring.rg*2.-1.)*(.35+.59*resolved);
      mat3 frame=getTangentFrame(-vViewPosition,nonPerturbedNormal,coil);
      normal=normalize(mix(normal,normalize(frame*vec3(slope,1.)),mail));
      float stache=smoothstep(872.,884.,p.y)*(1.-smoothstep(895.,900.,p.y));
      normal=normalize(mix(normal,normalize(cheekNormal),stache*mask*.84));`)
  }
}

function bake(body,rest){
  const g=new T.BufferGeometry()
  const v=new T.Vector3(),n=new T.Vector4()
  const {normal,uv}=body.geometry.attributes
  const attribute=()=>new T.BufferAttribute(new Float32Array(rest.length*3),3)
  const pos=attribute(),normals=attribute(),bind=attribute()
  const smooth=T.MathUtils.smoothstep
  rest.forEach((p,i)=>{
    p.toArray(bind.array,3*i)
    body.getVertexPosition(i,v).applyMatrix4(body.matrixWorld)
    // Let the continuous skirt bridge the stride without stretching the mail.
    // Only the outer fabric reaches the braid. Keep the knees inside it skinned.
    const outer=smooth(Math.hypot(p.x/.145,p.z/.087),.76,.94)
    const lower=Math.max(smooth(p.y,.294,.33),outer*smooth(p.y,.281,.294))
    const hem=lower*(1-smooth(p.y,.47,.55))*(1-smooth(Math.abs(p.x),.17,.202))
    v.lerp(p,hem)
    v.z+=hem*smooth(p.z,.008,.079)*(.009+.03*smooth(-p.x,-.09,.07))
    const lead=smooth(-p.x,.026,.094)*(1-smooth(p.y,.299,.401))
    v.z+=hem*lead*smooth(p.z,-.014,.048)*.031
    v.x-=hem*lead*.013
    pos.setXYZ(i,v.x,v.y-drop,v.z)
    n.set(normal.getX(i),normal.getY(i),normal.getZ(i),0)
    body.applyBoneTransform(i,n)
    v.copy(n).transformDirection(body.matrixWorld).toArray(normals.array,i*3)
  })
  g.setAttribute('position',pos)
  g.setAttribute('normal',normals)
  g.setAttribute('bindPosition',bind)
  g.setAttribute('uv',uv)
  g.setIndex(body.geometry.index)
  return g
}

export async function loadPancerni(env){
  const texture=new T.TextureLoader()
  const [model,atlas,weave,links]=await Promise.all([
    new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(new URL('pancerny.glb',import.meta.url).href),
    texture.loadAsync(new URL('faces.webp',import.meta.url).href),
    texture.loadAsync(new URL('kalkan.webp',import.meta.url).href),
    texture.loadAsync(new URL('mail.png',import.meta.url).href)
  ])
  weave.colorSpace=T.SRGBColorSpace
  weave.anisotropy=4
  faceForward(model.scene)
  let body
  model.scene.traverse(node=>{if(node.isSkinnedMesh)body=node})
  finish(body.material,atlas,links,env)
  const rest=Array.from({length:body.geometry.attributes.position.count},(_,i)=>
    body.getVertexPosition(i,new T.Vector3()).applyMatrix4(body.matrixWorld))
  return (scene,slots,{stance,ranks})=>{
    const {shield,sabre}=equip(body)
    stance(body,false,{drop,spread:.087,reach:.83,splay:.08})
    const group=ranks(scene,bake(body,rest),body.material,slots,body,drop)
    const brass=agedBrass(material(0xd6a35a,.75,.45,{envMap:env,envMapIntensity:.39}))
    const hitShield=kalkan(shield,weave,env,brass,group.left)
    const hilt=new T.Vector3().setFromMatrixPosition(sabre)
    const tip=new T.Vector3(0,.508,-.056).applyMatrix4(sabre)
    openSabre(env,brass,sabre,group.place)
    const hitWeapon=ray=>hitShield(ray)||ray.distanceSqToSegment(hilt,tip)<.0016
    for(const {pivot} of slots)pivot.userData.hitWeapon=hitWeapon
    return group
  }
}
