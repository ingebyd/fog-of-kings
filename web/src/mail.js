import * as T from 'three'

// Shared across both armies. Distant instances use the original GLB shader.
let tile
function mailTile(){
  if(!tile)tile=new T.TextureLoader().loadAsync(new URL('../art/mail.webp',import.meta.url).href).then(t=>{
    t.wrapS=t.wrapT=T.RepeatWrapping
    t.flipY=false
    t.anisotropy=4
    return t
  })
  return tile
}

export function mailAttribute(count,buffer){
  const data=new Uint16Array(buffer)
  if(new Uint32Array(buffer,0,1)[0]!==count || (data.length-2)%4)throw Error('Incompatible mail coordinates')
  const coords=new Uint16Array(3*count)
  let vertex=0
  for(let i=2;i<data.length;i+=4){
    vertex+=data[i]
    if(vertex>=count)throw Error('Invalid mail vertex')
    coords[3*vertex]=data[i+1]
    coords[3*vertex+1]=data[i+2]
    coords[3*vertex+2]=data[i+3]
  }
  return new T.BufferAttribute(coords,3,true)
}

export async function prepareMail(model,name){
  const url=new URL('../art/'+name+'-mail.bin',import.meta.url)
  const [texture,buffer]=await Promise.all([mailTile(),new T.FileLoader().setResponseType('arraybuffer').loadAsync(url.href)])
  model.traverse(mesh=>{
    if(!mesh.material?.name.startsWith('tripo_'))return
    const g=mesh.geometry
    g.setAttribute('mail',mailAttribute(g.attributes.position.count,buffer))
    mesh.material.customProgramCacheKey=()=> 'mail'
    mesh.material.onBeforeCompile=shader=>applyMail(shader,texture)
  })
}

// Use the sleeve's own UV derivatives for the ring normals. The tangent
// in the body GLB belongs to a different UV atlas.
export function applyMail(shader,texture){
  if(shader.instancing)return
  shader.uniforms.mailTile={value:texture}
  shader.vertexShader='attribute vec3 mail; varying vec3 vMail;\n'+shader.vertexShader.replace('#include <uv_vertex>',`
    #include <uv_vertex>
    vMail=vec3(mail.xy*vec2(512.,1024.)/88.,mail.z);
  `)
  shader.fragmentShader='uniform sampler2D mailTile; varying vec3 vMail;\n'+shader.fragmentShader
    .replace('#include <map_fragment>',`
      #include <map_fragment>
      vec2 dxMail=dFdx(vMail.xy), dyMail=dFdy(vMail.xy);
      float footprint=max(length(dxMail),length(dyMail));
      float weave=smoothstep(.08,.72,vMail.z)*(1.-smoothstep(.016,.045,footprint));
      vec3 ring=vec3(.5,.5,0.);
      if(weave>0.){
        ring=textureGrad(mailTile,vMail.xy,dxMail,dyMail).rgb;
        vec3 iron=vec3(.41,.36,.32)*ring.b + .009;
        diffuseColor.rgb=mix(diffuseColor.rgb,iron,weave*.96);
      }
    `)
    .replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      vec3 dxView=dFdx(-vViewPosition), dyView=dFdy(-vViewPosition);
      if(weave>0.){
        vec3 N=normalize(vNormal);
        vec3 S=cross(dyView,N), T=cross(N,dxView);
        vec3 tangent=S*dxMail.x+T*dyMail.x;
        vec3 bitangent=S*dxMail.y+T*dyMail.y;
        float scale=inversesqrt(max(1e-20,max(dot(tangent,tangent),dot(bitangent,bitangent))));
        vec2 slope=(ring.rg*2.-1.)*scale;
        vec3 wire=normalize(N+1.3*(slope.x*tangent+slope.y*bitangent));
        normal=normalize(mix(normal,wire,weave));
        roughnessFactor=mix(roughnessFactor,.62-.29*ring.b,weave);
        metalnessFactor=mix(metalnessFactor,.78,weave);
      }
    `)
}
