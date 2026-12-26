import * as T from 'three'

export const poleHeight=1.34

// Dimensions in the same millimetre frame as tools/regalia/standard.go.
// One mesh for all the fittings, with separate normals along the blade ridge.
function fittings(novgorod){
  const positions=[],colors=[],indices=[],uv=[],finish=[]
  function point(x,y,z,tint,surface=0){
    positions.push(x*.001,y*.001,z*.001)
    colors.push(tint.r,tint.g,tint.b)
    uv.push(.5+x/165,(y-1090)/165)
    finish.push(surface)
  }
  const steel=0x999da2, dark=0x55535a, brass=0xc18b49, gold=0xf1ca81
  function turn(profile){
    const n=16
    for(const [y,r,color] of profile){
      const tint=new T.Color(color)
      const start=positions.length/3
      for(let i=0;i<n;i++){
        const a=2*Math.PI*i/n
        point(r*Math.sin(a),y,r*Math.cos(a),tint)
        if(y===profile[0][0])continue
        const j=start+i,k=start+(i+1)%n
        indices.push(j-n,k-n,j)
        if(r)indices.push(j,k-n,k)
      }
    }
  }
  turn([[0,9,dark],[3,12,steel],[32,11.7,dark],[33,12.5,brass],[37,12.5,gold],[38,10,brass]])
  if(novgorod){
    turn([[1060,8,dark],[1062,14,brass],[1067,14,gold],[1069,12,dark],
      [1073,12,brass],[1136,10,brass],[1139,13,gold],[1144,13,brass],
      [1146,10,dark],[1150,10,gold],[1154,9,steel],[1155,0,dark]])
  }else{
    turn([[1060,8,dark],[1062,12,steel],[1067,12,steel],[1069,11,dark],
      [1106,9,dark],[1108,12,steel],[1113,12,steel],[1115,9,dark],[1116,0,dark]])
  }
  // A broad willow leaf for Novgorod, a long diamond with a pair of
  // forged lugs below the blade for the Order.
  const tip=[poleHeight*1000,0,0]
  const profile=novgorod
    ? [[1150,8,8],[1163,14,8],[1180,22,9],[1199,26,9],[1221,27,8],
      [1244,25,7],[1275,19,6],[1310,10,4],tip]
    : [[1112,8,8],[1120,9,8],[1140,22,9],[1146,22,9],[1290,7,4],tip]
  // Cross section from one honed edge over the spine to the opposite edge.
  const facets=[[-1,0],[-.82,.25],[-.12,.77],[0,1],[.12,.77],[.82,.25],[1,0]]
  // Reflect the scene on both bevels instead of painting a fixed highlight.
  const iron=0xb7baba,edge=0xe0e3e3
  const tones=[edge,iron,iron,iron,iron,edge]
  for(const face of [1,-1])for(const [f,color] of tones.entries()){
    const tint=new T.Color(color)
    const surface=color===edge?2:1
    for(const [y,w,d] of profile){
      const j=positions.length/3
      const [x,z]=facets[f], [u,v]=facets[f+1]
      point(face*x*w,y,face*z*d,tint,surface)
      if(w)point(face*u*w,y,face*v*d,tint,surface)
      if(y===profile[0][0])continue
      indices.push(j-2,j-1,j)
      if(w)indices.push(j,j-1,j+1)
    }
  }
  if(!novgorod){
    // Taper the stops towards their squared ends. Each face has its own bevel.
    for(const side of [-1,1]){
      const base=positions.length/3
      for(const [x,y,h,d] of [[7,1095,12,7],[34,1099,6,5],[45,1103,6,4]]){
        for(const [dy,dz,color] of [[-1,0,dark],[0,1,steel],[1,0,0xf7f7ef],[0,-1,steel]]){
          point(side*x,y+h*dy,side*d*dz,new T.Color(color),1)
        }
      }
      for(let i=0;i<8;i++){
        const a=base+i,b=i%4===3?a-3:a+1
        indices.push(a,a+4,b,b,a+4,b+4)
      }
      indices.push(base+8,base+10,base+9,base+8,base+11,base+10)
    }
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setAttribute('finish',new T.Uint8BufferAttribute(finish,1))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

export async function loadIron(){
  const texture=await new T.TextureLoader().loadAsync(new URL('../art/spear-iron.webp',import.meta.url).href)
  texture.wrapS=texture.wrapT=T.RepeatWrapping
  return texture
}

// The socket and butt keep their original finish in the same draw call.
export function polish(shader){
  shader.vertexShader='attribute float finish; varying float vFinish;\n'+shader.vertexShader
    .replace('#include <uv_vertex>','#include <uv_vertex>\n vFinish=finish;')
  shader.fragmentShader='varying float vFinish;\n'+shader.fragmentShader
    .replace('#include <normal_fragment_maps>',`
      vec3 iron=texture2D(normalMap,vNormalMapUv).rgb;
      if(vFinish>.5){
        float honed=step(1.5,vFinish);
        vec2 slope=(iron.rg*2.-1.)*mix(.68,.14,honed);
        normal=normalize(tbn*vec3(slope,1.));
        roughnessFactor=clamp(iron.b/3.+.015-.095*honed,.105,.36);
        metalnessFactor=.96;
      }
    `)
    .replace('#include <lights_fragment_maps>',`
      #include <lights_fragment_maps>
      if(vFinish>.5)radiance*=1.75;
    `)
}

export function spear(model,novgorod,texture){
  const group=new T.Group()
  group.name='Spear'
  group.position.set(novgorod ? -.149 : -.153,0,novgorod ? .144 : .136)
  let oak
  model.getObjectByName('Standard').traverse(o=>{
    if(o.material?.name==='Standard.Oak')oak=o.material
  })
  const shaft=new T.CylinderGeometry(.00905,.0108,1.075,16,1,true)
  shaft.translate(0,.5375,0)
  const uv=shaft.attributes.uv
  for(let i=0;i<uv.count;i++)uv.setY(i,uv.getY(i)*7.68)
  const metal=new T.MeshStandardMaterial({
    name:'Spear.Steel',vertexColors:true,metalness:.72,roughness:.35,
    envMap:oak.envMap,envMapIntensity:.6,envMapRotation:oak.envMapRotation
  })
  metal.normalMap=texture
  metal.onBeforeCompile=polish
  const wood=oak.clone()
  wood.color.setHex(novgorod?0x994d24:0x553526)
  group.add(new T.Mesh(shaft,wood),new T.Mesh(fittings(novgorod),metal))
  for(const mesh of group.children)mesh.castShadow=mesh.receiveShadow=true
  return group
}
