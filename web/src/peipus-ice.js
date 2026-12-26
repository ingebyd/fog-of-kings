import * as T from 'three'
import {place,material,contacts,random} from './objects.js'
import {noise} from './fire.js'

const tau=2*Math.PI
// Each broken floe is a tilted prism with a thin white fracture lip.
// Separate face vertices keep the silhouette crisp right up to the camera.
function floes(scene,ice){
  const points=[],colors=[],uv=[]
  const palette=[0x294b59,0x5d8294,0xe3f5ff,0xa9c3cf,0xfcffff].map(hex=>new T.Color(hex))
  function tri(a,b,c,ca,cb,cc){
    for(const [p,tint] of [[a,ca],[b,cb],[c,cc]]){
      points.push(...p)
      colors.push(...palette[tint].toArray())
      uv.push(p.x*1.74+.83*p.y,p.z*1.74+p.y*.67)
    }
  }
  function add(x,z,w,d,h,tilt,angle,n=5){
    const center=new T.Vector3(x,h,z)
    const rings=[[],[],[],[]]
    for(let i=0;i<n;i++){
      const a=(i+random()*.55)*tau/n
      const r=.70+random()*.30
      const u=w*Math.cos(a)*r,v=-d*Math.sin(a)*r
      const dx=u*Math.cos(angle)-v*Math.sin(angle), dz=v*Math.cos(angle)+u*Math.sin(angle)
      const y=Math.max(.012,h+tilt*u/w+.12*h*(random()-.5))
      const lip=Math.min(.026,h*.16)
      rings[0].push(new T.Vector3(x+dx*1.15,-.035,z+dz*1.15))
      rings[1].push(new T.Vector3(x+dx,y-lip,z+dz))
      rings[2].push(new T.Vector3(x+dx*.985,y,z+dz*.985))
      rings[3].push(new T.Vector3(x+dx*.90,y+.003,z+dz*.90))
    }
    const [bottom,side,edge,top]=rings
    for(let i=0;i<n;i++){
      const j=(i+1)%n
      tri(bottom[i],bottom[j],side[i],0,0,1)
      tri(bottom[j],side[j],side[i],0,1,1)
      tri(side[i],side[j],edge[i],1,2,4)
      tri(side[j],edge[j],edge[i],2,4,4)
      tri(edge[i],edge[j],top[i],4,4,3)
      tri(edge[j],top[j],top[i],4,3,3)
      tri(top[i],top[j],center,3,3,1)
    }
  }
  function finish(){
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(points,3))
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
    g.computeVertexNormals()
    const m=material(0xffffff,.08,.33,{map:ice,bumpMap:ice,bumpScale:.017,vertexColors:true,side:T.DoubleSide})
    m.onBeforeCompile=shader=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',
        `float veil=texture2D(map,vMapUv*.61).r;
         float dust=texture2D(map,vMapUv*1.69).r;
         diffuseColor.rgb *= .33 + veil*4.3;
         diffuseColor.rgb += .54*smoothstep(.16,.27,dust+.16*veil);`)
    }
    place(scene,g,m)
  }
  return {add,finish}
}

export function pressureRidge(scene,ice){
  contacts(scene,[{x:-2,z:0,s:2.6}])
  const {add,finish}=floes(scene,ice)
  // The four central plates lean into one another. Keep the broken skirt
  // inside the four blocked cells, away from the flanking files.
  for(const [x,z,w,d,h,tilt,angle] of [
    [-.49,-.26,.48,.39,.33,.22,.14],
    [.29,-.39,.54,.37,.39,.32,2.93],
    [-.14,.015,.49,.43,.51,.39,-.52],
    [.52,.16,.41,.43,.29,.22,3.81],
    [-.48,.43,.45,.36,.25,.19,-.58],
    [.12,.53,.50,.35,.21,.18,-1.12]
  ])add(x-2,z,w,d,h,tilt,angle,6)
  for(let i=0;i<246;i++){
    const a=random()*tau,r=.53+random()*.47
    const x=r*Math.cos(a),z=r*Math.sin(a)
    const w=Math.min(.99-Math.max(Math.abs(x),Math.abs(z)),.018+random()**3*.18)
    if(w>.01)add(-2+x,z,w,w*(.48+random()*.4),w*.49+.019,w*.53,random()*tau)
  }
  finish()
}

export function opening(scene,ice,shore){
  const {add,finish}=floes(scene,ice)
  const water=new T.ShaderMaterial({
    uniforms:{shore:{value:shore}},
    vertexShader:`varying vec2 coord;
      varying vec3 world;
      void main(){
        world=(modelMatrix*vec4(position,1.)).xyz;
        coord=position.xy;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader:`
      uniform sampler2D shore;
      varying vec2 coord;
      varying vec3 world;
      ${noise}
      void main(){
        vec2 p=coord;
        float theta=atan(-p.y,p.x);
        float radius=length(p)+grain(vec3(p*9.,3.))*.072-.053*sin(theta*3.+.5)-.039*cos(theta*5.);
        if(radius>.814)discard;
        float swell=grain(vec3(p*4.,8.))*.12;
        float n=grain(vec3((p+swell)*vec2(8.,44.),7.))*.68+grain(vec3(p*vec2(28.,111.),.9))*.32;
        vec3 ray=normalize(world-cameraPosition);
        vec3 sky=texture2D(shore,vec2(.4+ray.x*.25,.35+.3*n-.16*ray.y)).rgb;
        vec3 water=vec3(.005,.023,.047)+sky*vec3(.04,.10,.18)*(.18+.75*pow(1.+ray.y,2.))
          +vec3(.025,.057,.082)*n*n;
        water*=1.-.77*smoothstep(.51,.79,radius);
        water+=vec3(.62,.75,.94)*smoothstep(.795,.84,n);
        gl_FragColor=vec4(water,1.);
        #include <colorspace_fragment>
      }`
  })
  place(scene,new T.PlaneGeometry(1.8,1.8),water,2,.014,0,false).rotation.x=-Math.PI/2
  for(let i=0;i<144;i++){
    const a=random()*tau
    const r=.78+.053*Math.sin(a*3+.5)+.039*Math.cos(5*a)+(random()-.5)*.14
    const w=Math.min(.99-r,.019+random()**3*.17)
    add(2+Math.cos(a)*r,Math.sin(a)*r,w,w*(.48+random()*.45),.019+.25*w,w*.32,random()*tau,4+i%3)
  }
  for(let i=0;i<16;i++){
    const a=random()*tau,r=.43+.24*random(),w=.018+random()**2*.085
    add(2+Math.cos(a)*r,Math.sin(a)*r,w,w*.76,.023+w*.25,w*.14,a,5)
  }
  finish()
}
