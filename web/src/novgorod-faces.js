import * as T from 'three'

// Atlas landmarks (px): centre, half eye spacing, eye line, nostrils,
// mouth and beard tip. Last two values adjust chin length and depth (mm).
const sheets=[
  {file:'novgorod-faces.webp',landmarks:[
    [261,37,203,247,276,354, 0,0],
    [773,39,210,258,290,355,-3,-4],
    [1285,38,209,253,289,397, 6,2],
    [261,40,733,796,831,910, 1,-2],
    [771,40,733,791,826,925, 4,2],
    [1286,39,733,785,819,949, 7,0]
  ]},
  {file:'novgorod-faces-2.webp',landmarks:[
    [319,48,263,328,366,438,-5,-6],
    [945,47,263,316,358,459,-2,-3],
    [320,49,891,963,1005,1172,8,1],
    [944,49,891,962,1000,1091,-2,-3]
  ]}
]
const features=sheets.flatMap(s=>s.landmarks)
export const faceCount=features.length

// Front to rear, A to J. The smaller army uses the last two rows.
// The index belongs to a deployment slot, independent of the hidden role.
const rows=[
  [2,6,0,7,3,5,9,8,1,4],
  [5,1,8,4,6,2,7,0,3,9],
  [7,3,9,0,5,8,1,4,6,2],
  [8,0,5,2,1,4,6,9,7,3]
]
export function formationFace(rank,file){
  return rows[rank][file]
}

export async function loadFaces(){
  const loader=new T.TextureLoader()
  return Promise.all(sheets.map(async({file})=>{
    const atlas=await loader.loadAsync(new URL('../art/'+file,import.meta.url).href)
    atlas.flipY=false
    atlas.colorSpace=T.SRGBColorSpace
    atlas.anisotropy=4
    return atlas
  }))
}

// Close-ups share a program and textures, but have a separate index uniform.
// A reused kneeling model can change that index without recompiling.
export function selectFace(mat,index=-1){
  const faceIndex={value:index}
  const prepare=mat.onBeforeCompile.bind(mat)
  mat.onBeforeCompile=shader=>{
    prepare(shader)
    shader.uniforms.faceIndex=faceIndex
  }
  return i=>{faceIndex.value=i}
}

export function bindFaces(mat,atlases){
  const eyes=features.map(p=>new T.Vector4().fromArray(p))
  const beards=features.map(p=>new T.Vector4().fromArray(p,4))
  const prepare=mat.onBeforeCompile.bind(mat)
  const key=mat.customProgramCacheKey()
  mat.customProgramCacheKey=()=>key+'-novgorod-faces'
  mat.onBeforeCompile=shader=>{
    prepare(shader)
    Object.assign(shader.uniforms,{
      faces:{value:atlases[0]},moreFaces:{value:atlases[1]},
      eyeData:{value:eyes},beardData:{value:beards}
    })
    // Use the undeformed position so the paint follows the chin in profile.
    const varyings=`
      varying vec3 facePoint;
      flat varying vec4 eyes,beard;
      flat varying int faceSheet;
    `
    shader.vertexShader=varyings+`
      uniform vec4 eyeData[${faceCount}],beardData[${faceCount}];
      #ifdef USE_INSTANCING
        attribute float instanceFace;
      #else
        uniform int faceIndex;
      #endif
    `+shader.vertexShader
      .replace('#include <begin_vertex>',`
        #include <begin_vertex>
        #ifdef USE_INSTANCING
          int indexFace=int(instanceFace);
        #else
          int indexFace=faceIndex;
        #endif
        eyes=indexFace<0 ? vec4(0.) : eyeData[indexFace];
        beard=indexFace<0 ? vec4(0.) : beardData[indexFace];
        faceSheet=indexFace<${sheets[0].landmarks.length} ? 0 : 1;
        facePoint=position*1000.;
        float jaw=(1.-smoothstep(832.,867.,facePoint.y))*smoothstep(820.,826.,facePoint.y)
          *smoothstep(38.,56.,facePoint.z)*(1.-smoothstep(24.,35.,abs(facePoint.x)));
        transformed.yz+=jaw*vec2(-beard.z,beard.w)*.001;
      `)
    shader.fragmentShader=varyings+'uniform sampler2D faces,moreFaces;\n'+shader.fragmentShader
      .replace('#include <map_fragment>',`
        #include <map_fragment>
        float x=facePoint.x+.65, y=facePoint.y, z=facePoint.z;
        float side=abs(x);
        float edge=899.6-.0042*x*x;
        float chin=825.+.013*x*x;
        float paint=step(1.,eyes.y)*smoothstep(.1,2.,edge-y)*smoothstep(-.8,2.,y-chin)
          *(1.-smoothstep(30.,34.,side))*smoothstep(30.,36.,z);
        vec3 pigment=vec3(0.);
        vec2 texel=1./vec2(faceSheet==0 ? textureSize(faces,0) : textureSize(moreFaces,0));
        vec2 footprintUV=facePoint.xy*vec2(eyes.y/16.,(eyes.z-beard.y)/67.)*texel;
        vec2 dxFace=dFdx(footprintUV),dyFace=dFdy(footprintUV);
        if (paint>0.) {
          float u=eyes.x+x*eyes.y/16.*(1.-.11*smoothstep(16.,34.,side));
          float v=y>875. ? mix(eyes.z,eyes.w,(892.-y)/17.) :
                  y>860. ? mix(eyes.w,beard.x,(875.-y)/15.) :
                            mix(beard.x,beard.y,(860.-y)/35.);
          vec2 uvFace=vec2(u,v)*texel;
          pigment=faceSheet==0 ? textureGrad(faces,uvFace,dxFace,dyFace).rgb
                              : textureGrad(moreFaces,uvFace,dxFace,dyFace).rgb;
          diffuseColor.rgb=mix(diffuseColor.rgb,pigment*1.05,paint);
        }
      `)
      .replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        // The original armour and face share a material. Keep steel outside the mask.
        if (paint>0.) {
          metalnessFactor=mix(metalnessFactor,0.,paint);
          roughnessFactor=mix(roughnessFactor,mix(.94,.81,smoothstep(860.,877.,y)),paint);
          normal=normalize(mix(normal,normalize(vNormal),paint*.68));
        }
      `)
      .replace('#include <opaque_fragment>',`
        outgoingLight+=paint*pigment*(.06+.26*smoothstep(877.,892.,y));
        #include <opaque_fragment>
      `)
  }
}
