import * as T from 'three'

// One repeatable, mip-filtered tile for fine hide grain, directional scuffs
// and soft fibres. The tile contains no lighting or colours from the scene.
function grainTile(){
  const size=256
  const bytes=new Uint8Array(size*size*4)
  let seed=4813
  function random(){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed>>>24
  }
  for(let i=0;i<bytes.length;i+=4){
    bytes[i]=random()
    bytes[i+1]=random()
  }
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    let across=0,along=0
    for(let k=0;k<12;k++){
      across+=bytes[4*(y*size+(x+k)%size)]
      along+=bytes[4*(((y+k)%size)*size+x)+1]
    }
    const i=4*(y*size+x)
    bytes[i+2]=T.MathUtils.clamp(128+(across-1530)/4,0,255)
    bytes[i+3]=T.MathUtils.clamp(128+(along-1530)/4,0,255)
  }
  const texture=new T.DataTexture(bytes,size,size)
  texture.wrapS=texture.wrapT=T.RepeatWrapping
  texture.magFilter=T.LinearFilter
  texture.minFilter=T.LinearMipmapLinearFilter
  texture.generateMipmaps=true
  texture.needsUpdate=true
  return texture
}

const grain=grainTile()

// Procedural fittings share the same grain even where the geometry has no UVs.
export function agedBrass(mat){
  mat.onBeforeCompile=shader=>{
    shader.uniforms.grainTile={value:grain}
    const varying='varying vec3 brassPoint,brassNormal;\n'
    shader.vertexShader=varying+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      brassPoint=position;
      brassNormal=normal;
    `)
    shader.fragmentShader=varying+'uniform sampler2D grainTile;\n'+shader.fragmentShader.replace(
      '#include <metalnessmap_fragment>',`
      #include <metalnessmap_fragment>
      vec3 weights=pow(abs(brassNormal),vec3(4.));
      weights/=max(.00001,dot(weights,vec3(1.)));
      vec3 q=brassPoint*2.4;
      vec2 wear=texture2D(grainTile,q.yz).rg*weights.x
        +texture2D(grainTile,q.zx).rg*weights.y
        +texture2D(grainTile,q.xy).rg*weights.z;
      float tarnish=smoothstep(.19,.87,wear.r);
      diffuseColor.rgb*=mix(vec3(.93,.86,.76),vec3(.69,.57,.45),tarnish);
      roughnessFactor+=.065*(wear.g-.5)+.045*tarnish;
      `)
  }
  return mat
}

// Tripo bakes the whole figure into one atlas. Use the original surface
// coordinates so the zones stay on the same parts after the arms are posed.
export function hussarFinish(mat){
  const prepare=mat.onBeforeCompile.bind(mat)
  const key=mat.customProgramCacheKey()
  mat.customProgramCacheKey=()=>key+'-hussar-finish'
  mat.onBeforeCompile=shader=>{
    prepare(shader)
    shader.uniforms.grainTile={value:grain}
    shader.vertexShader='attribute vec3 bindPosition; varying vec3 restPoint;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\nrestPoint=bindPosition;')
    shader.fragmentShader='uniform sampler2D grainTile; varying vec3 restPoint;\n'+shader.fragmentShader.replace(
      '#include <metalnessmap_fragment>',`
      #include <metalnessmap_fragment>
      vec3 q=restPoint*1000.;
      vec3 base=diffuseColor.rgb;
      float xAbs=abs(q.x);
      float leatherHand=smoothstep(213.,240.,xAbs)*(1.-smoothstep(489.,512.,q.y));
      float boots=1.-smoothstep(181.,202.,q.y);
      float belt=smoothstep(510.,555.,q.y)*(1.-smoothstep(598.,607.,q.y))*(1.-smoothstep(109.,153.,xAbs));
      float hide=max(max(leatherHand,boots),belt);
      float peltSide=1.-smoothstep(-65.,-11.,q.x);
      float mantle=smoothstep(643.,714.,q.y)*(1.-smoothstep(788.,814.,q.y));
      float tail=(1.-smoothstep(-18.,-6.,q.z))*smoothstep(390.,435.,q.y)*(1.-smoothstep(640.,703.,q.y));
      float fur=peltSide*max(mantle,tail);
      float feather=smoothstep(682.,741.,q.y)*(1.-smoothstep(-82.,-48.,q.z));
      float faceArea=smoothstep(789.,826.,q.y)*(1.-smoothstep(883.,895.,q.y))*
        (1.-smoothstep(27.,34.,xAbs))*smoothstep(44.,57.,q.z);
      float cloth=smoothstep(184.,212.,q.y)*(1.-smoothstep(478.,537.,q.y))*
        (1.-smoothstep(170.,200.,xAbs));
      float soft=max(max(fur,feather),max(cloth,faceArea));
      // Metallic reflectance on chased brass and blued steel only. Avoid
      // interpreting the embroidered hem or the leopard spots as gilding.
      float brass=smoothstep(.12,.39,(base.g-base.b)/max(.018,base.g))*
        smoothstep(.07,.22,base.r);
      float metalZone=(1.-soft)*(1.-hide*(1.-brass));
      float metal=metalZone*max(smoothstep(.055,.29,metalnessFactor),
        (1.-smoothstep(.31,.59,roughnessFactor))*smoothstep(.045,.15,base.r));
      vec4 grain=texture2D(grainTile,vMapUv*25.)-.5;
      vec2 hairUV=vec2(q.x+.6*q.y-.45*q.z,q.y)*.017;
      float hair=texture2D(grainTile,hairUV).a-.5;
      float brush=grain.b;
      float micro=mix(grain.r,brush,metal);
      micro=mix(micro,hair,fur);
      float matte=mix(.72-.085*hide,.94,soft);
      float satin=mix(.515,.45,brass);
      roughnessFactor=clamp(mix(matte,satin,metal)+.14*(roughnessFactor-.38)+.1*micro,.39,.99);
      metalnessFactor=metal*mix(.68,.78,brass);
      vec3 steelTint=vec3(.91,.99,1.09);
      vec3 giltTint=vec3(1.04,.89,.66);
      diffuseColor.rgb*=mix(vec3(1.),mix(steelTint,giltTint,brass),metal);
      diffuseColor.rgb*=1.+micro*mix(.18+.18*hide,.12,metal)+.29*hair*fur;
      `).replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      // Keep the engraved detail, but soften noisy low-roughness highlights.
      normal=normalize(mix(nonPerturbedNormal,normal,mix(.78,.48,metal)));
      vec2 relief=mix(grain.rg*.115,vec2(grain.r*.021,brush*.085),metal);
      relief=mix(relief,vec2(hair*.19,grain.g*.045),fur);
      normal=normalize(normal+tbn*vec3(relief*(1.-faceArea),0.));
      `)
  }
}
