// Eight rows of ten, in deployment order. Timing only uses the starting
// cell, never a portrait, strength, unit type or visibility state.
const count=80
const {sin,cos,floor,PI}=Math
function sample(n){
  const x=sin(n*73.173+11.417)*43758.5453
  return x-floor(x)
}

export function idleMotion(){
  const pose=new Float32Array(count*4)
  const cloth=new Float32Array(count*4)
  const rhythm=Array.from({length:count},(_,i)=>({
    offset:2*PI*sample(5*i),speed:1.08+.54*sample(5*i+1),
    wind:2*PI*sample(5*i+2),flutter:1.75+.94*sample(5*i+3),
    depth:.0018+.0014*sample(5*i+4)
  }))

  function update(t){
    for(const [i,{offset,speed,wind,flutter,depth}] of rhythm.entries()){
      const k=i*4
      const inhale=t*speed+offset+.27*sin(.49*t+wind)
      pose[k]=depth*(sin(inhale)-.12*cos(2*inhale))
      pose[k+1]=pose[k+2]=pose[k+3]=0
      // A draught passes down the line. Cloth responds at its own pace,
      // with a long lull between gusts and a slower response at the hem.
      const air=.62*t-.33*(i%10)+wind*.35
      const gust=.2+.8*(.5+.5*sin(air+.44*sin(.37*t+wind)))**3
      const wave=flutter*t+wind+.45*sin(air)
      cloth[k]=.023*gust*sin(wave)
      cloth[k+1]=.011*gust*cos(wave*.78+offset)
      cloth[k+2]=.0085*gust*sin(wave-.92)
      cloth[k+3]=.017*(.36+.64*gust)*sin(.64*wave-.83)
    }
    // One new gesture per interval, at most three in progress. Pick a
    // different file from the previous two, including across interval edges.
    const step=2.2,now=floor(t/step)
    for(let n=now-2;n<=now;n++){
      const seed=6*n
      const age=t-n*step-.54*sample(seed)
      const duration=3.6+2.1*sample(seed+1)
      if(age<=0 || age>=duration)continue
      const file=((n*3%10)+10+floor(2*sample(seed+2)))%10
      const i=file+10*floor(8*sample(seed+3))
      const gesture=floor(3*sample(seed+4))
      const sign=sample(seed+5)<.5?-1:1
      const peak=[.12,.011,.006][gesture]
      pose[i*4+1+gesture]=peak*sign*sin(PI*age/duration)**2
    }
  }
  return {pose,cloth,update,raised:{value:1},movingHem:new Float32Array(3),movingAt:new Float32Array(2)}
}

// Both LODs use the same one-metre local frame. The embroidered devices
// and the batched cloth sample the same slot even when a piece is rotated.
const address=`
  vec3 origin=modelMatrix[3].xyz;
  #ifdef USE_INSTANCING
    origin=(modelMatrix*instanceMatrix[3]).xyz;
  #endif
  int slot=clamp(int(floor(origin.x+5.)),0,9) + (origin.z<0.?40:0)
    + 10*clamp(int(floor(abs(origin.z)))-1,0,3);
`

const banner=`
  vec4 breeze=idleCloth[slot];
  float drop=max(0.,(.966-position.y)/.398);
  float span=(position.x+.302)/.115;
  float bend=breeze.x+span*breeze.y+drop*breeze.z;
  float lift=drop*drop*bend;
  // The emblems, threads and both faces bend as one sheet.
  // Transform the normals by the local slope so highlights travel with it.
  objectNormal.xy-=objectNormal.z*vec2(drop*drop*breeze.y/.115,
    -drop*(2.*bend+drop*breeze.z)/.398);
  idlePoint.z+=lift;
  idlePoint.x+=.18*lift;
  idlePoint.y+=1.5*lift*lift;
`
const soldier=`
  vec4 state=idlePose[slot];
  // Rear ranks hold the spear at the same point as the standard.
  float pole=abs(origin.z)>4.?1.:idleRaised;
  float grip=(1.-smoothstep(-.125,-.079,position.x))*smoothstep(.008,.105,position.z)
    *smoothstep(.52,.62,position.y)*(1.-smoothstep(.735,.8,position.y));
  // Keep the shield grip steady as the torso shifts.
  grip=max(grip,(1.-pole)*smoothstep(.082,.131,position.z)
    *(1.-smoothstep(.0,.048,position.x))*smoothstep(.46,.55,position.y));
  float chest=smoothstep(.59,.785,position.y);
  float weight=smoothstep(.11,.62,position.y);
  idlePoint.x+=state.z*weight*(1.-grip);
  idlePoint.y+=state.x*chest*(1.-grip)+state.w*grip*pole;
  idlePoint.z+=state.x*chest*(1.-smoothstep(.78,.86,position.y))*(1.-grip);
`
const head=`
  float yaw=state.y*smoothstep(.811,.865,position.y);
  mat2 turn=mat2(cos(yaw),-sin(yaw),sin(yaw),cos(yaw));
  idlePoint.xz+=(turn*position.xz-position.xz);
  objectNormal.xz=turn*objectNormal.xz;
  #ifdef USE_TANGENT
    objectTangent.xz=turn*objectTangent.xz;
  #endif
`
const hem=`
  // Carry the slower swing sideways so it reads from behind the ranks.
  // The two corners curl at different times as the faster ripple passes.
  vec2 wind=idleCloth[slot].wz;
  float edge=1.-smoothstep(.06,.55,position.y);
  float across=position.x*4.;
  float swing=wind.x+.42*wind.y*across;
  float curl=wind.y+.55*wind.x*across;
  if(movingHem.x<0.?distance(origin.xz,movingAt)<.22:slot==int(movingHem.x)){
    swing+=movingHem.y;
    curl+=movingHem.z;
  }
  idlePoint.x+=edge*swing;
  idlePoint.z+=edge*curl;
  idlePoint.y+=edge*(.18*abs(curl)+1.6*swing*swing);
  objectNormal.x-=edge*2.2*wind.x*objectNormal.z;
`

function deformation(name){
  if(name.startsWith('Standard.'))return name==='Standard.Oak'?'':banner
  if(name.startsWith('Cloak.'))return soldier+hem
  if(name.startsWith('tripo_'))return soldier+head
  if(/^(Gauntlet|Surcoat|Guard)\./.test(name))return soldier
  // The GLBs reuse these materials on the pole, cloak and gauntlet.
  if(['Brass','Bronze','Gilt'].includes(name))return `
    if(position.x<-.19 && position.y<.96){${banner}}
    else if(position.y<.9 && position.z<.117){${soldier}}
  `
  return ''
}

export function bindIdle(material,motion){
  const deform=deformation(material.name)
  if(!deform)return
  const baseKey=material.customProgramCacheKey()
  const prepare=material.onBeforeCompile.bind(material)
  material.customProgramCacheKey=()=>baseKey+deform
  material.onBeforeCompile=shader=>{
    prepare(shader)
    shader.uniforms.idlePose={value:motion.pose}
    shader.uniforms.idleCloth={value:motion.cloth}
    shader.uniforms.idleRaised=motion.raised
    if(material.name.startsWith('Cloak.')){
      shader.uniforms.movingHem={value:motion.movingHem}
      shader.uniforms.movingAt={value:motion.movingAt}
      shader.vertexShader='uniform vec3 movingHem; uniform vec2 movingAt;\n'+shader.vertexShader
    }
    shader.vertexShader=`uniform float idleRaised; uniform vec4 idlePose[${count}], idleCloth[${count}];\n`+shader.vertexShader
      .replace('#include <beginnormal_vertex>',`
        #include <beginnormal_vertex>
        vec3 idlePoint=position;
        ${address}
        ${deform}
      `)
      .replace('#include <begin_vertex>','vec3 transformed=idlePoint;')
  }
}
