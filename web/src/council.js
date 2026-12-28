import * as T from 'three'
import {batch,drum,material,painted,place,shade} from './objects.js'
import {noise} from './fire.js'
import {hall} from './council-hall.js?v=9'
import {sword} from './council-sword.js?v=9'

const tau=2*Math.PI
const chartWidth=22.4,chartDepth=20.1,chartAngle=.049
const lights=[
  [-7.65,-6.82,1.63,.34],[-6.48,-7.22,.88,.285],
  [5.87,-7.38,1.32,.33],[6.69,-6.64,.71,.24],
  [8.74,2.05,1.01,.29],[-5.12,6.31,.67,.24]
]
const pools=lights.map(([x,z,h])=>new T.Vector3(x,z,h))
const bronze=metal(0x87512b,.55)
const gilt=metal(0xe2ab57,.47)
const aged=metal(0x472521,.4)

function metal(color,metalness){
  return material(color,metalness,.36,{fog:false})
}
function group(parent,x,y,z,angle=0){
  const obj=new T.Group()
  obj.position.set(x,y,z)
  obj.rotation.y=angle
  parent.add(obj)
  return obj
}
function lathe(parent,profile,surface){
  const points=profile.map(([x,y])=>new T.Vector2(x,y))
  return place(parent,new T.LatheGeometry(points,48),surface,0,0,0,false)
}
function rim(parent,radius,y,width,surface=gilt){
  const ring=place(parent,new T.TorusGeometry(radius,width,8,64),surface,0,y,0,false)
  ring.rotation.x=Math.PI/2
  return ring
}
function shadow(parent,w,d,y=.006,x=0,z=0,opacity=.86){
  const mat=new T.MeshBasicMaterial({map:shade,transparent:true,depthWrite:false,opacity,fog:false})
  const plane=place(parent,new T.PlaneGeometry(w,d),mat,x,y,z,false)
  plane.rotation.x=-Math.PI/2
  return plane
}

// Candle pools are confined to the desk and vellum. All sampling happens
// in table coordinates. No camera angle or screen position controls the set.
function surface(texture,paper=false){
  return new T.ShaderMaterial({
    uniforms:{grainMap:{value:texture},candles:{value:pools}},
    defines:paper?{VELLUM:1}:{},
    side:T.DoubleSide,
    vertexShader:`
      varying vec3 world;
      varying vec2 tex;
      void main(){
        tex=uv;
        world=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader:`
      uniform sampler2D grainMap;
      uniform vec3 candles[${lights.length}];
      varying vec2 tex;
      varying vec3 world;
      ${noise}
      void main(){
        vec2 p=world.xz;
        vec3 eye=normalize(cameraPosition-world);
        float edge=max(abs(p.x),abs(p.y))-5.20;
        float warmth=0.;
        float glint=0.;
        for(int i=0;i<${lights.length};i++){
          vec2 v=candles[i].xy-p;
          float h=candles[i].z;
          float d=dot(v,v);
          warmth+=h/(.75+d+.48*h*h);
          vec3 bounce=normalize(vec3(-v.x,h,-v.y));
          glint+=pow(max(dot(eye,bounce),0.),20.)/(1.+d*.41);
        }
        vec3 light=vec3(.25,.25,.29)+vec3(1.,.422,.128)*warmth;
        vec3 color;
        #ifdef VELLUM
          vec3 ink=texture2D(grainMap,tex).rgb;
          float warp=grain(vec3(p*1.03,9.));
          ink=mix(ink,vec3(dot(ink,vec3(.3,.5,.2))),.34);
          color=ink*(.68+.43*warp)*(.61*light+vec3(.072,.06,.048));
          color+=vec3(.049,.029,.017)*glint;
          color*=.54+.46*smoothstep(0.,.005,min(min(tex.x,1.-tex.x),min(tex.y,1.-tex.y)));
        #else
          float plank=p.y*.32;
          float board=floor(plank);
          float f=fract(plank);
          float gap=min(f,1.-f);
          vec2 st=vec2(p.x*.093+hash(vec3(board,3.,5.)),.022+f*.295);
          vec3 oak=texture2D(grainMap,st).rgb;
          float detail=texture2D(grainMap,vec2(st.x*2.,.04+.25*f)).r;
          float fibre=grain(vec3(p*vec2(.94,42.),5.));
          float pixel=fwidth(plank);
          float seam=smoothstep(.0005,.004+pixel*.58,gap);
          float contrast=1.-smoothstep(.019,.12,pixel);
          float oil=.68+.46*hash(vec3(board,1.,3.))+.24*fibre;
          vec3 wood=(oak*vec3(1.,1.42,1.86)+.18*detail)*oil;
          color=wood*light*2.16+vec3(.009,.009,.013);
          color+=vec3(.27,.113,.019)*glint*(.12+1.86*detail+.46*fibre);
          color+=vec3(.074,.055,.036)*light*(1.-smoothstep(.002,.009,gap))*contrast;
          color*=1.-.78*contrast*(1.-seam);
          color*=.68+.32*smoothstep(0.,.084,gap);
          // Project the parchment shadow into the same axes as the sheet.
          vec2 sheet=mat2(${Math.cos(chartAngle)},${Math.sin(chartAngle)},
            ${-Math.sin(chartAngle)},${Math.cos(chartAngle)})*(p-vec2(.05,.09));
          vec2 outside=abs(sheet)-vec2(${chartWidth/2},${chartDepth/2});
          color*=.23+.77*smoothstep(-.04,.23,max(outside.x,outside.y));
        #endif
        // Two contact shadows, one tight at the frame and one cast beyond it.
        vec2 q=abs(p-vec2(.17,.23))-5.18;
        float castEdge=max(q.x,q.y);
        color*=.21+.79*smoothstep(.0,.44,edge);
        color*=.44+.56*smoothstep(-.02,.28,castEdge);
        gl_FragColor=vec4(color,1.);
        #include <colorspace_fragment>
      }`
  })
}

function manuscript(parent,chart){
  const page=group(parent,0,0,0,chartAngle)
  const paper=new T.PlaneGeometry(chartWidth,chartDepth,192,128).rotateX(-Math.PI/2)
  const p=paper.attributes.position
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),z=p.getZ(i)
    // Keep the entire area under the props flat. Only the margins curl.
    const dx=chartWidth/2-Math.abs(x),dz=chartDepth/2-Math.abs(z)
    const lift=Math.max(0,1-Math.min(dx,dz)/.76)**2
    const wave=.05+.027*Math.sin(2.1*x+1.4*z)+.013*Math.sin(x*7-z*2)
    p.setXYZ(i,x+lift*.016*Math.sin(z*6),lift*(wave+.2*Math.max(0,1-dx-dz)),z+lift*.017*Math.sin(6*x))
  }
  place(page,paper,surface(chart,true),0,0,0,false)
}

export function candle(parent,[x,z,h,r],bloom){
  const holder=group(parent,x,0,z)
  shadow(holder,5.8*r,5.8*r,.009,0,.03)
  lathe(holder,[[0,0],[r*1.61,0],[r*1.7,.043],[r*1.78,.124],
    [r*1.67,.13],[r*1.48,.067],[r*1.13,.063],[r*1.12,.149],[0,.15]],bronze)
  rim(holder,1.73*r,.125,.018)
  rim(holder,1.12*r,.15,.024)
  const wax=material(0xffffff,.01,.84,{vertexColors:true,fog:false})
  const body=new T.LatheGeometry([[0,.14],[r*.98,.14],[r,.149],[r,h*.5],
    [r,h-.22],[r,h-.11],[r,h-.06],[r*.96,h],[r*.86,h+.008],
    [r*.68,h-.033],[r*.44,h-.081],[0,h-.076]].map(([u,v])=>new T.Vector2(u,v)),64)
  const p=body.attributes.position
  const col=[]
  for(let i=0;i<p.count;i++){
    const a=Math.atan2(p.getX(i),p.getZ(i)),y=p.getY(i)
    const wave=.024*Math.cos(4*a)+.009*Math.sin(11*a)+.02*Math.cos(2*a)
    p.setY(i,y+wave*T.MathUtils.smoothstep(y,h-.13,h))
    const k=T.MathUtils.smoothstep(y,h-.41,h)
    const c=new T.Color(0x955529).lerp(new T.Color(0xffba59),k)
    c.multiplyScalar(.80+.14*Math.sin(a*3+h)+.055*Math.sin(13*a))
    if(y>h-.09)c.lerp(new T.Color(0xffe59d),.85)
    c.toArray(col,3*i)
  }
  body.setAttribute('color',new T.Float32BufferAttribute(col,3))
  body.computeVertexNormals()
  wax.emissive.set(0xe35d09)
  wax.emissiveIntensity=.042
  place(holder,body,wax,0,0,0,false)
  const drops=[]
  for(let i=0;i<16;i++){
    const a=i*2.4+h
    const length=(h-.19)*(.082+.51*Math.pow(.5+.5*Math.sin(8.7*i+h*4),4))
    const w=.014+.020*(.5+.5*Math.sin(i*74.1))
    const dx=Math.cos(a)*(r-.009),dz=Math.sin(a)*(r-.009)
    drops.push({x:dx,y:h-.037-length*.5,z:dz,s:w,sy:length*.5})
    drops.push({x:dx,y:h-.032-length,z:dz,s:w*1.03,sy:w*1.41})
  }
  batch(holder,new T.SphereGeometry(1,8,8),material(0xea9d49,.02,.69,{fog:false,
    emissive:0x522207}),drops,false)
  place(holder,drum(.013,.019,.13,8),aged,0,h+.01,0,false).rotation.z=.17
  const flame=new T.ShaderMaterial({
    vertexShader:`varying float rise;
      void main(){
        vec3 p=position;
        rise=p.y/.342;
        p.x+=rise*rise*.054;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`varying float rise;
      void main(){
        vec3 c=mix(vec3(.86,.158,.014),vec3(1.,.998,.81),smoothstep(.0,.22,rise));
        c=mix(c,vec3(1.,.39,.038),smoothstep(.42,1.,rise));
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`
  })
  const tongue=lathe(holder,[[0,0],[.045,.018],[.063,.067],[.057,.117],[.031,.19],[.014,.256],[0,.342]],flame)
  tongue.position.y=h+.044
  tongue.scale.set(1.06,1.26,1.06)
  tongue.rotation.y=h*6
  const halo=new T.Sprite(new T.SpriteMaterial({map:bloom,transparent:true,depthWrite:false,
    blending:T.AdditiveBlending,fog:false,toneMapped:false}))
  halo.scale.setScalar(2.52)
  halo.position.set(0,h+.235,0)
  holder.add(halo)
}

// A single wound sheet, open at both ends. The seal and its ribbon sit
// above the outer turn, angled towards the player.
function dispatch(parent,oak){
  const scroll=group(parent,-2.32,0,6.95,-.07)
  const L=3.68,R=.284
  shadow(scroll,L*1.58,1.23,.004,.04,.04,.96)
  shadow(scroll,L*1.5,.47,.007,0,0,.95)
  const roll=group(scroll,0,R,0)
  const turns=3.25,steps=260,across=44
  const paper=new T.PlaneGeometry(1,1,across,steps)
  const {position:p,uv}=paper.attributes
  const cuts=[],faces=[]
  for(let i=0;i<p.count;i++){
    const u=uv.getX(i), v=uv.getY(i)
    const a=(v-1)*tau*turns-1.03
    const end=Math.pow(Math.abs(2*u-1),10)
    const ripple=.017*Math.sin(3.4*a+u*8)+.009*Math.sin(8.7*a)+.006*Math.sin(26*a+u)
    const r=R-.154*(1-v)+end*(.01*Math.sin(a*5+u*5)+.022*Math.pow(v,12))
    const x=(u-.5)*(L+.21*(1-v))+end*ripple
    const c=Math.cos(a),s=Math.sin(a)
    p.setXYZ(i,x,r*c,r*s)
    uv.setXY(i,.12+.64*u,.025+.263*v)
    // Follow the actual spiral on each end, leaving the core hollow.
    if(u===0 || u===1){
      const k=cuts.length/3
      cuts.push(x,r*c,r*s,x,(r-.017)*c,(r-.017)*s)
      if(k>=4)faces.push(k-4,k-3,k,k,k-3,k+1)
    }
  }
  paper.computeVertexNormals()
  const edges=new T.BufferGeometry()
  edges.setAttribute('position',new T.Float32BufferAttribute(cuts,3))
  edges.setIndex(faces)
  edges.computeVertexNormals()
  place(roll,edges,material(0xc89c61,0,.94,{side:T.DoubleSide,fog:false}),0,0,0,false)
  const sheet=material(0xffffff,0,.79,{map:oak,side:T.DoubleSide,fog:false})
  sheet.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      float pulp=texture2D(map,vMapUv).r;
      float edge=min(vMapUv.x-.12,.76-vMapUv.x);
      float line=max(.0006,fwidth(edge)*.6);
      float rule=smoothstep(.0017-line,.0017+line,abs(edge-.021));
      rule*=smoothstep(.0008-line,.0008+line,abs(edge-.028));
      float wear=smoothstep(.0,.017,edge+.009*(pulp-.15));
      diffuseColor.rgb*=mix(vec3(.15,.047,.014),vec3(.53,.307,.129),rule)
        *(.54+1.81*pulp)*mix(vec3(.43,.26,.15),vec3(1.),wear);
      if(gl_FrontFacing)diffuseColor.rgb*=.28;
      diffuseColor.rgb*=.5+.5*smoothstep(.12,.21,vMapUv.y);
    `)
  }
  place(roll,paper,sheet,0,0,0,false)
  const ribbon=material(0x501e1c,0,.81,{fog:false})
  const wax=material(0x69211c,0,.58,{fog:false})
  const band=place(roll,new T.CylinderGeometry(R+.008,R+.008,.33,48,1,true),ribbon,0,0,0,false)
  band.rotation.z=Math.PI/2
  for(const sign of [-1,1]){
    const thread=rim(roll,R+.01,0,.006)
    thread.position.x=sign*.14
    thread.rotation.set(0,Math.PI/2,0)
  }
  const imprint=group(roll,0,0,0)
  imprint.rotation.x=.53
  const seal=place(imprint,drum(.265,.286,.074,64),wax,0,R+.031,0,false)
  const a=seal.geometry.attributes.position
  for(let i=0;i<a.count;i++){
    const angle=Math.atan2(a.getX(i),a.getZ(i))
    const k=1+.046*Math.sin(angle*6)+.032*Math.sin(angle*11)
    a.setX(i,a.getX(i)*k)
    a.setZ(i,a.getZ(i)*k)
  }
  seal.geometry.computeVertexNormals()
  rim(imprint,.219,R+.073,.026,wax)
  rim(imprint,.167,R+.072,.009,wax)
  const petals=[]
  for(let i=0;i<8;i++){
    const t=i*tau/8
    petals.push({x:.093*Math.sin(t),z:.093*Math.cos(t),y:R+.071,ry:t,sx:.026,sy:.022,sz:.056})
  }
  batch(imprint,new T.SphereGeometry(1,10,7),wax,petals,false)
  place(imprint,drum(.037,.044,.025,16),wax,0,R+.08,0,false)
}

// Use the existing wine surface. A short wave train tilts the reflection
// normals and catches amber light from the candles on either side of the cup.
function wineSurface(age){
  const wine=material(0x350811,.14,.23,{fog:false})
  wine.onBeforeCompile=shader=>{
    shader.uniforms.rippleAge=age
    shader.vertexShader='varying vec2 winePos;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      winePos=(mat3(modelMatrix)*position).xz;
    `)
    shader.fragmentShader='varying vec2 winePos; uniform float rippleAge;\n'+shader.fragmentShader
      .replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        float glimmer=0.;
        if(rippleAge>0.){
          float r=length(winePos);
          vec2 radial=winePos/max(r,.001);
          float behind=rippleAge*1.16-r;
          float packet=smoothstep(-.09,.07,behind)*(1.-smoothstep(.07,.67,behind));
          float decay=smoothstep(0.,.09,r)*(1.-smoothstep(.77,.88,r))*exp(-1.22*rippleAge);
          float slope=sin(behind*25.)*packet*decay;
          vec3 tilt=vec3(radial.x,0.,radial.y)*slope;
          normal=normalize(normal+.18*mat3(viewMatrix)*tilt);
          float facing=dot(radial,vec2(.32,.947));
          glimmer=slope*slope*(.14+.86*facing*facing)*(.7+.3*sign(slope)*facing);
        }
      `).replace('#include <opaque_fragment>',`
        outgoingLight+=vec3(.64,.27,.095)*glimmer;
        #include <opaque_fragment>
      `)
  }
  return wine
}

function chalice(parent,embossing){
  const cup=group(parent,9,0,-2.55,.29)
  cup.name='Chased bronze drinking bowl'
  shadow(cup,3.08,2.86,.005,.14,.16)
  shadow(cup,2.13,2.02,.008,0,.018,.98)
  const metalwork=material(0x8a5731,.55,.49,{fog:false})
  const chased=material(0xffeed1,.36,.53,{fog:false,map:embossing,bumpMap:embossing,bumpScale:.064})
  embossing.wrapS=T.RepeatWrapping
  embossing.wrapT=T.ClampToEdgeWrapping
  embossing.repeat.x=3
  // A low splayed foot supports a broad, rounded bowl. Its chased band
  // uses its own UVs, so the pattern stays out of the lip and interior.
  lathe(cup,[[0,0],[.59,0],[.66,.024],[.67,.078],[.63,.106],[.56,.12],
    [.43,.191],[.394,.255],[.42,.292],[.59,.351],[.716,.411],[.783,.48],[0,.48]],metalwork)
  const band=lathe(cup,[[.776,.463],[.824,.533],[.878,.637],[.914,.748],
    [.933,.863],[.942,.981],[.948,1.09],[.97,1.175]],chased)
  band.rotation.y=Math.PI
  lathe(cup,[[.959,1.167],[.986,1.204],[1.004,1.249],[.983,1.274],[.936,1.266],
    [.9,1.186],[.866,.97],[.812,.68],[0,.515]],metalwork)
  for(const [r,y,t] of [[.652,.085,.022],[.405,.244,.031],[.782,.479,.024],
    [.965,1.17,.021],[.98,1.262,.024]])rim(cup,r,y,t,gilt)
  const rippleAge={value:0}
  lathe(cup,[[.884,1.062],[.861,1.048],[.81,1.045],[0,1.045]],wineSurface(rippleAge))
  rim(cup,.879,1.06,.009,metal(0x761b0c,.24))
  return rippleAge
}

function purse(parent,oak){
  const bag=group(parent,-8.92,0,-1.14,-.46)
  shadow(bag,3.84,3.18,.006,.15,.18,.95)
  shadow(bag,3.24,2.21,.009,0,0,.94)
  const hide=material(0x69361f,.02,.81,{fog:false,bumpMap:oak,bumpScale:.026,side:T.DoubleSide})
  hide.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 hidePos;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      hidePos=position;
    `)
    shader.fragmentShader='varying vec3 hidePos;\n'+noise+shader.fragmentShader.replace('#include <map_fragment>',`
      float pores=grain(hidePos*78.);
      float worn=grain(hidePos*7.)*.55+grain(hidePos*25.)*.45;
      diffuseColor.rgb*=.29+.79*pores+.62*worn;
      if(!gl_FrontFacing)diffuseColor.rgb*=.23;
    `)
  }
  const leather=lathe(bag,[[0,.008],[.64,.02],[.83,.085],[.943,.25],[.96,.44],
    [.91,.63],[.78,.84],[.63,1.02],[.45,1.19],[.32,1.27],[.3,1.36],
    [.4,1.48],[.54,1.69],[.52,1.71],[.37,1.48],[.22,1.36],[0,1.3]],hide)
  const {position:p,uv}=leather.geometry.attributes
  const colors=[]
  for(let i=0;i<p.count;i++){
    const y=p.getY(i),a=Math.atan2(p.getX(i),p.getZ(i))
    const fold=Math.sin(9*a+y*.75)+.42*Math.cos(13*a-y)+.37*Math.sin(5*a+y*2)
    const neck=T.MathUtils.smoothstep(y,.25,1.3)
    const k=1+.061*Math.cos(3*a+y)+(.027+.13*neck)*fold
    p.setXYZ(i,p.getX(i)*k*1.12-.12*neck,y+Math.max(0,y-1.4)*.27*fold,p.getZ(i)*k*.84)
    uv.setY(i,.02+.28*y/1.88)
    const v=(.78+.21*fold*neck)*(.64+.35*Math.sin(y*1.65))
    colors.push(v,v,v)
  }
  hide.vertexColors=true
  leather.geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  leather.geometry.computeVertexNormals()
  const cord=material(0x996032,0,.89,{fog:false})
  for(const y of [1.283,1.35,1.411]){
    const loop=rim(bag,.412,y,.044,cord)
    loop.position.x=-.12
    loop.scale.y=.85
  }
  for(const sign of [-1,1]){
    const path=new T.CatmullRomCurve3([[-.12,1.35,.34],[.18*sign-.1,1.19,.48],
      [.42*sign,.83,.67],[.36*sign,.46,.871],[sign*.49,.064,.99],
      [sign*.77,.051,1.21],[sign*1.09,.05,1.16]].map(v=>new T.Vector3(...v)))
    place(bag,new T.TubeGeometry(path,32,.033,8,false),cord,0,0,0,false)
    place(bag,drum(.048,.053,.17,12),bronze,sign*1.1,.05,1.16,false).rotation.z=Math.PI/2
  }
}

function coins(parent,silver){
  const stacks=[[-8.61,1.05,6],[-9.15,1.54,2],[-8.26,1.68,1],[-8.56,2.17,1],
    [-9.61,.92,1],[-9.61,2.12,1],[-8.26,.86,1],[8.66,-1.47,3],[9.29,-1.66,1],[8.44,-.83,1]]
  const minted=material(0xe5dcd0,.38,.52,{map:silver,bumpMap:silver,bumpScale:.028,fog:false})
  const piles=[[],[],[],[]]
  for(const [n,[x,z,count]] of stacks.entries()){
    shadow(parent,.84,.84,.007,x+.028,z+.027,.94)
    for(let i=0;i<count;i++){
      piles[(n+i)%4].push({x:x+.026*Math.sin(i*5),z:z+.03*Math.cos(i*3),y:.034*i,
        ry:x*i+z*4,sx:.96+.055*Math.sin(n),sz:1+.042*Math.sin(x)})
    }
  }
  // Sample one stamping per quadrant, including the bevel on the rim.
  piles.forEach((items,n)=>{
    const blank=new T.LatheGeometry([[.231,0],[.243,.006],[.244,.026],[.232,.034],[.205,.034],[0,.034]]
      .map(v=>new T.Vector2(...v)),56)
    const {position:p,uv}=blank.attributes
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),z=p.getZ(i),a=Math.atan2(x,z)
      const k=1+.02*Math.sin(5*a+n)+.009*Math.cos(17*a)+.024*Math.cos(3*a)
      uv.setXY(i,.25+(n%2)*.5+x,.75-Math.floor(n/2)*.5-z)
      p.setXYZ(i,x*k,p.getY(i)+.003*Math.sin(8*a)*Math.hypot(x,z),z*k)
    }
    blank.computeVertexNormals()
    batch(parent,blank,minted,items,false)
  })
}

export function council(scene,oak,chart,silver,winter,weapon,embossing){
  const desk=group(scene,0,-.49,0)
  desk.name='Council table'

  manuscript(desk,chart)
  dispatch(desk,oak)
  sword(desk,shadow,weapon)
  purse(desk,oak)
  const rippleAge=chalice(desk,embossing)
  coins(desk,silver)
  const halo=candleHalo()
  for(const site of lights)candle(desk,site,halo)
  hall(scene,desk,surface(oak),halo,candle,winter)
  return rippleAge
}

export function candleHalo(){
  return painted(256,256,c=>{
    const g=c.createRadialGradient(128,128,0,128,128,128)
    for(const [at,color] of [[0,'#fff8d2ff'],[.044,'#ffcb5ede'],[.102,'#ffa321aa'],
      [.23,'#ff7e1366'],[.52,'#ff610d29'],[1,'#f7550000']])g.addColorStop(at,color)
    c.fillStyle=g
    c.fillRect(0,0,256,256)
  })
}
