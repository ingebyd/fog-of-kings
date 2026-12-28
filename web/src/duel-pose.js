import * as T from 'three'

const hand=new T.Vector3(-.026,.692,.096)
const contact=new T.Vector3(.066,.47,.024)
const axis=new T.Vector3(1,0,0)
const pelvis=new T.Vector3(0,.505,-.015)
const hip=new T.Vector3()

// Rotate the shin towards the horizontal while the thigh swings the other way.
// The knee finishes one knee radius above the stone. The femur keeps its length.
export function joints(fall){
  const shin=1.62*fall,thigh=-.53*fall
  const y=.055+.218*Math.cos(shin)
  const z=-.015+.077*Math.sin(shin)
  const hipY=y+.232*Math.cos(thigh),hipZ=z+.232*Math.sin(thigh)
  // The other boot stays planted. Solve its raised knee from the same hip.
  const frontShin=.65*fall
  const frontY=.055+.218*Math.cos(frontShin)
  const frontThigh=-Math.acos(T.MathUtils.clamp((hipY-frontY)/.232,-1,1))
  const frontZ=hipZ-.232*Math.sin(frontThigh)
  return {shin,thigh,y,z,hipY,hipZ,frontShin,frontThigh,frontY,frontZ}
}

export function poseShield(shield,{fall,lean}){
  const {hipY,hipZ}=joints(fall)
  hip.set(0,hipY,hipZ)
  shield.rotation.set(.025*fall,-.24,T.MathUtils.degToRad(20)*(1-.85*fall),'YXZ')
  shield.position.copy(contact).applyQuaternion(shield.quaternion).negate()
    .add(hip).add(hand.clone().sub(pelvis).applyAxisAngle(axis,lean))
  shield.position.z+=.119*fall
  // The tip slides out as the bearer sinks behind the shield.
  shield.position.y=Math.max(.023,shield.position.y-.023*fall)
}

// Local bind coordinates are shared by the two static GLBs. Bone rotations
// and cloth folds run on the GPU for the colour and shadow passes alike.
const rig=`
uniform vec4 bends; // shin, thigh, chest and neck angles
uniform vec4 joints; // knee and hip in the YZ plane
uniform vec4 frontLeg; // shin angle, thigh angle, raised knee YZ
uniform float down;
mat2 pitch(float a){
  float c=cos(a),s=sin(a);
  return mat2(c,s,-s,c);
}
vec2 articulate(vec3 p,out float rotation){
  vec2 hips=joints.zw;
  vec2 restHip=vec2(.505,-.015);
  vec2 torso=hips+pitch(bends.z)*(p.yz-restHip);
  rotation=bends.z;
  #ifdef MANTLE
    float edge=1.-smoothstep(.07,.55,p.y);
    // The hanging cloth gathers behind the heels as the shoulders lower.
    vec2 cloth=vec2(max(.009,p.y*(hips.x/.505)),p.z);
    cloth.y-=edge*down*(.043+.004*sin(33.*p.y+7.*p.x));
    float hang=smoothstep(.32,.62,p.y);
    rotation*=hang;
    return mix(cloth,torso,hang);
  #else
    float neck=smoothstep(.802,.863,p.y);
    vec2 pivot=vec2(.83,0.);
    vec2 head=hips+pitch(bends.z)*(pivot-restHip+pitch(bends.w)*(p.yz-pivot));
    torso=mix(torso,head,neck);
    rotation+=neck*bends.w;
    // Drop the scabbard-side knee. Advance the shield over the raised knee.
    float grip=(1.-smoothstep(-.035,.04,p.x))*smoothstep(.048,.10,p.z)
      *smoothstep(.50,.59,p.y)*(1.-smoothstep(.71,.78,p.y));
    torso.y+=.119*down*grip;
    float side=1.-smoothstep(-.06,.052,p.x);
    vec2 angles=mix(bends.xy,frontLeg.xy,side);
    vec2 hinge=mix(joints.xy,frontLeg.zw,side);
    vec2 thigh=hips+pitch(angles.y)*(p.yz-restHip);
    vec2 shin=hinge+pitch(angles.x)*(p.yz-vec2(.273,-.015));
    vec2 ankle=frontLeg.zw+pitch(frontLeg.x)*vec2(-.218,0.);
    shin=mix(shin,p.yz+ankle-vec2(.055,-.015),side*(1.-smoothstep(.075,.145,p.y)));
    float knee=smoothstep(.237,.307,p.y);
    vec2 leg=mix(shin,thigh,knee);
    float waist=smoothstep(.438,.555,p.y);
    // Keep the free hand and the scabbard with the belt.
    float sword=smoothstep(.057,.105,p.x)*smoothstep(.014,.059,p.z)*smoothstep(.19,.28,p.y);
    float glove=smoothstep(.108,.142,p.x)*smoothstep(.373,.416,p.y);
    waist=max(waist,max(sword,glove));
    rotation=mix(mix(angles.x,angles.y,knee),rotation,waist);
    vec2 result=mix(leg,torso,waist);
    result.x=max(0.,result.x);
    return result;
  #endif
}
`

function attach(material,kind,uniforms,depth){
  const before=material.onBeforeCompile.bind(material)
  const key=material.customProgramCacheKey()
  material.customProgramCacheKey=()=>key+'-duel-'+kind
  material.onBeforeCompile=shader=>{
    before(shader)
    Object.assign(shader.uniforms,uniforms)
    let v=shader.vertexShader
    if(kind!=='rigid'){
      const rotate=`
        float bendAngle;
        vec2 bent=articulate(position,bendAngle);
        objectNormal.yz=pitch(bendAngle)*objectNormal.yz;
        #ifdef USE_TANGENT
          objectTangent.yz=pitch(bendAngle)*objectTangent.yz;
        #endif
      `
      v=(kind==='mantle'?'#define MANTLE\n':'')+rig+v
      if(!depth)v=v.replace("#include <defaultnormal_vertex>",rotate+"\n#include <defaultnormal_vertex>")
      v=v.replace('#include <morphtarget_vertex>',`
        #include <morphtarget_vertex>
        ${depth?'float a; vec2 bent=articulate(position,a);':''}
        transformed.yz+=bent-position.yz;
      `)
    }
    shader.vertexShader='varying vec3 duelPoint;\n'+v.replace('#include <project_vertex>',`
      duelPoint=(modelMatrix*vec4(transformed,1.)).xyz;
      #include <project_vertex>
    `)
    shader.fragmentShader='varying vec3 duelPoint; uniform float vanish;\n'+shader.fragmentShader
      .replace('#include <clipping_planes_fragment>',`
        #include <clipping_planes_fragment>
        float edgeDistance=2.;
        if(vanish>0.){
          vec3 grain=fract(floor(duelPoint*155.)*vec3(.1031,.1030,.0973));
          grain+=dot(grain,grain.yzx+33.33);
          float noise=fract((grain.x+grain.y)*grain.z);
          edgeDistance=1.19-1.30*vanish-duelPoint.y+noise*.084;
          if(edgeDistance<0.)discard;
        }
      `).replace('#include <opaque_fragment>',`
        outgoingLight+=vec3(.56,.235,.067)*(1.-smoothstep(.0,.05,edgeDistance));
        #include <opaque_fragment>
      `)
  }
}

export function bindDissolve(material,vanish,depth=false){
  attach(material,'rigid',{vanish},depth)
}

export function bindCombat(figure,shield){
  const uniforms={bends:{value:new T.Vector4()},joints:{value:new T.Vector4()},
    frontLeg:{value:new T.Vector4()},down:{value:0},vanish:{value:0}}
  const depths=new Map(),seen=new Set()
  figure.traverseVisible(mesh=>{
    if(!mesh.isMesh)return
    const m=mesh.material
    const weapon=['Standard','Spear','Drawn sword'].includes(mesh.parent.name)
    const kind=weapon || mesh.parent===shield || m.name.startsWith('Base.')?'rigid':
      mesh.parent.name==='Cloak'?'mantle':'body'
    if(!seen.has(m)){
      attach(m,kind,uniforms,false)
      seen.add(m)
    }
    if(!depths.has(kind)){
      const depth=new T.MeshDepthMaterial({depthPacking:T.RGBADepthPacking})
      attach(depth,kind,uniforms,true)
      depths.set(kind,depth)
    }
    mesh.customDepthMaterial=depths.get(kind)
    mesh.frustumCulled=false
  })
  return ({fall,lean,nod,fade})=>{
    const {shin,thigh,y,z,hipY,hipZ,frontShin,frontThigh,frontY,frontZ}=joints(fall)
    uniforms.bends.value.set(shin,thigh,lean,nod)
    uniforms.joints.value.set(y,z,hipY,hipZ)
    uniforms.frontLeg.value.set(frontShin,frontThigh,frontY,frontZ)
    uniforms.down.value=fall
    uniforms.vanish.value=fade
  }
}
