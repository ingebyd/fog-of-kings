import * as T from 'three'

const {sin,cos,PI}=Math
const smooth=T.MathUtils.smoothstep

// Use the starting square even after a move, a turn or a change of LOD.
// Timing never depends on a portrait, the concealed role or its strength.
export function idleSlot({x,z,unit,lance,halberdier,resting}){
  const seed=x+4.5+10*(z+4.5)
  const random=i=>T.MathUtils.euclideanModulo(sin(seed*71.37+i*33.19)*43758.5453,1)
  const phase=2*PI*random(1),pace=1.18+.51*random(2)
  const wind=2*PI*random(3),period=14+12*random(4),offset=period*random(5)
  const amplitude=.0031+.0015*random(6)
  const planted=lance || halberdier || unit==='janissary'
  const state=new T.Vector4(0,0,0,0),right=new T.Vector3(),left=new T.Vector3(),torso=new T.Vector3()
  function update(time,amount=1){
    const strength=amount*smooth(time,0,.85)
    const cycle=time*pace+phase+.23*sin(time*.48+wind)
    const breath=strength*amplitude*(sin(cycle)-.14*cos(2*cycle))
    const air=time*.82+wind
    const flutter=strength*sin(air*2.52+.6*sin(air))*(.55+.45*sin(air-.5*x))
    // Glance, hold, then turn back. Leave long stretches of quiet between looks.
    const n=Math.floor((time+offset)/period)
    const age=(time+offset)-period*n
    const glance=smooth(age,0,.88)*(1-smooth(age,1.75,3.05))
    const yaw=strength*(.018*sin(.72*time+phase)+.145*glance*(random(7+n)<.5?-1:1))
    const sway=strength*(.0036*sin(.69*time+wind)+.0022*sin(.37*time+phase))
    const settle=.009*strength*smooth(age,6,7.35)*(1-smooth(age,7.35,9.1))
    state.set(breath,yaw,sway,flutter)
    // The wrists and their rigid equipment receive identical local offsets.
    torso.set(sway,0,0)
    if(planted)right.set(0,0,0)
    else right.set(sway,.53*breath+settle,.62*breath+.35*settle)
    if(resting)left.set(0,0,0)
    else left.set(sway,.44*breath+.64*settle,.58*breath-.28*settle)
  }
  return {state,right,left,torso,update}
}

// Collapse the scan's original skin to the upper body, head and two grips.
// Forearm influence tapers towards the elbow. Sleeves never drag a planted weapon.
export function idleWeights(body,geometry,drop){
  const {skinWeight,skinIndex}=body.geometry.attributes
  const {bones}=body.skeleton
  const neck=bones.find(b=>b.name.endsWith('Neck')).getWorldPosition(new T.Vector3()).y-drop
  const arms=bones.map(b=>{
    const part=b.name.match(/(Left|Right)(ForeArm|Hand)/)
    return part?(part[1]==='Right'?1:-1)*(part[2]==='Hand'?1:.62):0
  })
  const p=geometry.attributes.position
  const mask=new T.BufferAttribute(new Uint8Array(4*p.count),4,true)
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i)
    let wrist=0
    for(let j=0;j<4;j++)wrist+=arms[skinIndex.getComponent(i,j)]*skinWeight.getComponent(i,j)
    const head=smooth(y,neck-.015,neck+.047)*(1-smooth(Math.abs(x),.073,.112))*smooth(z,-.123,-.073)
    const chest=smooth(y,.545,neck-.025)
    mask.setXYZW(i,chest,head,Math.max(0,wrist),Math.max(0,-wrist))
  }
  return mask
}

const bodyCode=`
  attribute vec4 idleMask, idlePose;
  attribute vec3 idleRight, idleLeft;
  mat2 idleTurn(){
    float angle=idlePose.y*idleMask.y;
    float c=1.-.5*angle*angle;
    return mat2(c,-angle,angle,c);
  }
  vec3 idlePosition(vec3 p){
    float lift=idlePose.x*idleMask.x;
    vec3 shift=vec3(idlePose.z*smoothstep(.21,.49,p.y),lift,.88*lift);
    float hem=smoothstep(.17,.255,p.y)*(1.-smoothstep(.26,.48,p.y));
    shift.x+=.0035*idlePose.w*hem*smoothstep(.085,.14,length(p.xz));
    shift=shift*max(0.,1.-idleMask.z-idleMask.w)+idleMask.z*idleRight+idleMask.w*idleLeft;
    p.xz=idleTurn()*p.xz;
    return p+shift;
  }`

// Keep the pennon seam sewn to the lance. Its two tails flex independently.
const flagCode=`
  attribute vec4 idlePose;
  vec3 idlePosition(vec3 p){
    float span=uv.x*(abs(uv.y-.5)*.76+.62);
    p.z+=span*(.024*idlePose.w+.008*idlePose.x*(uv.y-.5)*200.);
    p.y+=span*idlePose.w*.004;
    return p;
  }`

function bind(m,flag,depth){
  const before=m.onBeforeCompile.bind(m),key=m.customProgramCacheKey()
  m.customProgramCacheKey=()=>key+(flag?'-pennon':'-vienna-idle')
  m.onBeforeCompile=shader=>{
    before(shader)
    let v=shader.vertexShader
    if(!flag && !depth){
      v=v.replace('#include <defaultnormal_vertex>',`
        objectNormal.xz=idleTurn()*objectNormal.xz;
        #include <defaultnormal_vertex>
      `).replace('cheekNormal=normalMatrix','cheek.xz=idleTurn()*cheek.xz; cheekNormal=normalMatrix')
    }
    shader.vertexShader=(flag?flagCode:bodyCode)+'\n'+v.replace('#include <morphtarget_vertex>',`
      #include <morphtarget_vertex>
      transformed=idlePosition(transformed);
    `)
  }
}

// Isolate the standing shader from the shared material used by the kneeling rig.
export function idleMaterial(source,flag=false){
  const material=source.clone()
  material.onBeforeCompile=source.onBeforeCompile
  material.customProgramCacheKey=()=>source.customProgramCacheKey()
  const depth=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking})
  bind(material,flag,false)
  bind(depth,flag,true)
  return {material,depth}
}

export function idleAttributes(geometry,count,flag=false){
  const add=(name,size)=>geometry.setAttribute(name,
    new T.InstancedBufferAttribute(new Float32Array(count*size),size).setUsage(T.DynamicDrawUsage))
  add('idlePose',4)
  if(!flag){
    add('idleRight',3)
    add('idleLeft',3)
  }
}

export function writeIdle(mesh,i,{state,right,left}){
  const {idlePose,idleRight,idleLeft}=mesh.geometry.attributes
  state.toArray(idlePose.array,i*4)
  if(idleRight){
    right.toArray(idleRight.array,i*3)
    left.toArray(idleLeft.array,i*3)
  }
  if(i===0){
    idlePose.needsUpdate=true
    if(idleRight)idleRight.needsUpdate=idleLeft.needsUpdate=true
  }
}
