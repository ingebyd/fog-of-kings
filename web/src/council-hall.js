import * as T from 'three'
import {batch,drum,material,place,slab} from './objects.js'
import {noise} from './fire.js'

const width=27, depth=23.6

function table(parent,wood){
  const top=place(parent,new T.PlaneGeometry(width,depth),wood,0,-.04,0,false)
  top.rotation.x=-Math.PI/2
  const dark=material(0x281611,.1,.65,{fog:false})
  const walnut=material(0x492517,.06,.6,{fog:false})
  for(const surface of [dark,walnut]){
    surface.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 timber;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        timber=(modelMatrix*vec4(position,1.)).xyz;
      `)
      shader.fragmentShader='varying vec3 timber;\n'+noise+shader.fragmentShader.replace('#include <map_fragment>',`
        float figuring=grain(timber*vec3(2.,32.,2.))+.33*grain(timber*vec3(3.,120.,3.));
        diffuseColor.rgb*=.54+.67*figuring;
      `).replace('#include <opaque_fragment>',`
        outgoingLight=mix(vec3(.00368,.00273,.00335),outgoingLight,smoothstep(-11.,-2.,timber.y));
        #include <opaque_fragment>
      `)
    }
  }
  const brass=material(0xa9773f,.58,.45,{fog:false})
  place(parent,slab(width+.09,.94,depth+.09,.12),walnut,0,-.527,0,false)
  place(parent,slab(width-.28,.2,depth-.28,.06),dark,0,-1.04,0,false)
  place(parent,slab(width-.18,.19,depth-.18,.07),walnut,0,-1.19,0,false)
  place(parent,slab(width-.88,.92,depth-.88,.05),dark,0,-1.73,0,false)
  const nails=[]
  for(const sign of [-1,1]){
    for(const [offset,w] of [[.19,.055],[.29,.017]]){
      place(parent,slab(width-2*offset,.025,w,.008),brass,0,-.046,sign*(depth/2-offset),false)
      place(parent,slab(w,.025,depth-2*offset,.008),brass,sign*(width/2-offset),-.046,0,false)
    }
    for(let i=-8;i<=8;i++){
      nails.push({x:i*1.58,y:-.52,z:sign*(depth/2+.05),sz:.06,s:.092})
      nails.push({z:i*1.39,y:-.52,x:sign*(width/2+.05),sx:.06,s:.092})
    }
    for(const side of [-1,1]){
      const x=side*(width/2-1.32),z=sign*(depth/2-1.32)
      place(parent,slab(1.53,10,1.53,.1),dark,x,-7,z,false)
      place(parent,slab(1.74,.48,1.74,.08),walnut,x,-2.45,z,false)
    }
  }
  batch(parent,new T.SphereGeometry(1,10,6),brass,nails,false)
}

const lamp=new T.Vector3(-3.15,3.56,-16.95)
const radius=23, bays=12, arc=2*Math.PI/bays
const entranceAngle=2*arc

// One continuous canvas around the table. Each bay sags between poles.
// Only the far wall is drawn, so the camera can cross the near wall.
function fabric(parent,valance){
  const cloth=new T.PlaneGeometry(1,1,768,valance?12:36)
  const {position,uv}=cloth.attributes
  const tone=[]
  for(let i=0;i<position.count;i++){
    const u=uv.getX(i),v=uv.getY(i)
    const a=(u-.5)*Math.PI*2, panel=u*bays+.5
    const span=panel-Math.floor(panel)
    const drop=4*span*(1-span)
    const pleat=a*73+.48*Math.sin(a*17+v*2.8)+.24*Math.cos(a*11-v*3)
    const folds=Math.sin(pleat)+.24*Math.sin(pleat*2+.4)+.37*Math.cos(a*35+v)
    const gathering=.28*folds+.13*Math.sin(113*a+v*4.4)
    const r=radius+gathering-drop*.63-(valance?1.04-.38*v:0)
    const sag=Math.abs(a+entranceAngle)<arc/2 ? .63 : 2.83
    const y=valance?9-(1-v)*(3.82+sag*drop)+.094*folds: -12.5+v*23
    position.setXYZ(i,r*Math.sin(a),y,-r*Math.cos(a))
    tone.push(.83+.15*folds-.32*Math.exp(-Math.min(span,1-span)*25))
  }
  if(!valance){
    // Cut one bay between two uprights. Retain the header behind the trim.
    const opening=[]
    const index=cloth.index.array
    for(let i=0;i<index.length;i+=3){
      const u=(uv.getX(index[i])+uv.getX(index[i+1])+uv.getX(index[i+2]))/3
      const a=(u-.5)*Math.PI*2
      if(Math.abs(a+entranceAngle)<arc*.453 && position.getY(index[i])<6.6)continue
      opening.push(index[i],index[i+1],index[i+2])
    }
    cloth.setIndex(opening)
  }
  cloth.setAttribute('shade',new T.Float32BufferAttribute(tone,1))
  cloth.computeVertexNormals()
  const mat=new T.ShaderMaterial({
    uniforms:{flame:{value:lamp}},
    defines:valance?{TRIM:1}:{},
    vertexShader:`
      attribute float shade;
      varying vec3 point,n;
      varying float ao;
      varying vec2 st;
      void main(){
        point=position;
        ao=shade;
        n=normal;
        st=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform vec3 flame;
      varying vec3 point,n;
      varying float ao;
      varying vec2 st;
      ${noise}
      void main(){
        vec2 axis=normalize(point.xz);
        float facing=dot(axis,-vec2(viewMatrix[0][2],viewMatrix[2][2]));
        if(facing<-.18)discard;
        float side=smoothstep(-.18,.25,facing);
        float panel=st.x*${bays}.+.5;
        float span=fract(panel);
        float dip=4.*span*(1.-span);
        vec2 yarn=vec2(st.x*144.,point.y);
        float fibre=grain(vec3(24.*yarn,.5));
        float wear=grain(vec3(2.*yarn,1.5));
        float mottle=grain(vec3(.57*yarn,2.));
        vec3 delta=flame-point;
        float lit=max(.03,dot(normalize(n),normalize(delta)));
        float low=1.-smoothstep(0.,13.,abs(point.y+2.));
        vec3 light=vec3(.044,.041,.052)*(.55+.45*low);
        light+=vec3(1.,.412,.119)*21.*lit/(6.+dot(delta,delta));
        light+=vec3(.21,.088,.025)*low*exp(-abs(abs(point.x)-10.)*.25)*smoothstep(-2.,12.,-point.z);
        light+=vec3(.04,.054,.08)*max(0.,n.x)*(.35+.65*mottle);
        #ifdef TRIM
          vec3 dye=vec3(.049,.088,.14);
          float hem=st.y;
          float diamond=abs(fract(panel*15.)-.5)*2.+abs(hem-.132)*13.;
          float stitch=max(1.-smoothstep(.069,.118,abs(diamond-.83)),
            1.-smoothstep(.14,.22,diamond));
          float line=min(abs(hem-.032),abs(hem-.236));
          float braid=max(1.-smoothstep(.007,.014,line),stitch);
          dye=mix(dye,vec3(.85,.47,.143),braid);
          dye*=1.-.63*smoothstep(.43,1.,hem);
        #else
          vec3 dye=vec3(.52,.362,.22);
          float seam=abs(fract(panel*3.+.5)-.5);
          dye*=.63+.37*smoothstep(.004,.024,seam);
          float below=5.18-2.83*dip-point.y;
          dye*=.26+.74*smoothstep(-.05,1.2,below);
        #endif
        float loom=.6+.25*mottle+.24*wear+.33*fibre;
        vec3 c=dye*light*loom*ao*smoothstep(-12.5,-3.,point.y);
        gl_FragColor=vec4(vec3(.00368,.00273,.00335)+side*c,1.);
        #include <colorspace_fragment>
      }`
  })
  place(parent,cloth,mat,0,0,0,false)
}

function tentPoles(parent){
  const poles=[],bindings=[],ties=[]
  for(let i=-3;i<3;i++){
    const angle=(i+.5)*arc,x=21.6*Math.sin(angle),z=-21.6*Math.cos(angle)
    poles.push({x,z,y:-.98})
    for(const y of [-6,4.32,4.83,8.5])bindings.push({x,y,z})
    for(let j=0;j<6;j++)ties.push({x,z,y:4.33+j*.096,rx:Math.PI/2})
  }
  const bark=material(0x341c10,.1,.83,{fog:false})
  const trim=material(0x835429,.58,.49,{fog:false})
  const hemp=material(0x704625,0,.96,{fog:false})
  for(const surface of [bark,trim,hemp]){
    surface.onBeforeCompile=shader=>{
      shader.vertexShader=shader.vertexShader.replace('#include <project_vertex>',`
        #include <project_vertex>
        vec2 axis=normalize(instanceMatrix[3].xz);
        if(dot(axis,vec2(viewMatrix[0][2],viewMatrix[2][2]))>.18)
          gl_Position=vec4(2.,2.,2.,1.);
      `)
    }
  }
  batch(parent,drum(.215,.275,22,12),bark,poles,false)
  batch(parent,drum(.285,.285,.12,16),trim,bindings,false)
  batch(parent,new T.TorusGeometry(.246,.047,6,16),hemp,ties,false)
}

function hangingLight(parent,halo,candle){
  const holder=new T.Group()
  parent.add(holder)
  holder.position.copy(lamp)
  holder.position.y-=1.55
  const iron=material(0x36211b,.63,.45,{fog:false})
  const rim=material(0xad7338,.57,.43,{fog:false})
  const ring=(r,y,t,mat)=>place(holder,new T.TorusGeometry(r,t,8,48),mat,0,y,0,false)
  const turn=(r,y,t,mat)=>{ring(r,y,t,mat).rotation.x=Math.PI/2}
  candle(holder,[0,0,1.32,.317],halo)
  const body=[[0,-.47],[.14,-.42],[.21,-.29],[.62,-.14],[.77,-.016],[.78,.08],[.71,.11],[.62,.01],[0,0]]
  const cap=[[0,2.84],[.11,2.81],[.17,2.62],[.34,2.53],[.68,2.25],[.8,2.21],[.84,2.12],[0,2.12]]
  for(const shape of [body,cap.reverse()]){
    place(holder,new T.LatheGeometry(shape.map(v=>new T.Vector2(...v)),32),iron,0,0,0,false)
  }
  for(const [r,y,t] of [[.768,.06,.046],[.637,-.128,.025],[.19,-.32,.035],
    [.804,2.16,.039],[.661,2.256,.027],[.194,2.644,.03]])turn(r,y,t,rim)
  const uprights=[],dots=[]
  for(let i=0;i<8;i++){
    const a=Math.PI*(i+.5)/4,x=.674*Math.sin(a),z=.674*Math.cos(a)
    uprights.push({x,z,y:1.1})
    for(const y of [.18,2.03])dots.push({x,z,y,s:.067,sy:.091})
  }
  batch(holder,drum(.023,.027,2.14,8),iron,uprights,false)
  batch(holder,new T.SphereGeometry(1,10,8),rim,dots,false)
  const links=[]
  for(let i=0;i<29;i++)links.push({y:2.985+.305*i,ry:i*Math.PI/2,sy:1.72})
  batch(holder,new T.TorusGeometry(.132,.029,6,18),iron,links,false)
  const glow=new T.Sprite(new T.SpriteMaterial({map:halo,transparent:true,depthWrite:false,
    blending:T.AdditiveBlending,fog:false,toneMapped:false,opacity:.49}))
  glow.scale.setScalar(6.8)
  glow.position.y=1.51
  holder.add(glow)
}

function entrance(desk,winter){
  const gate=new T.Group()
  gate.rotation.y=entranceAngle
  desk.add(gate)
  // A distant arc beyond the tent gives the opening real depth. Keep
  // its horizon level in world space, including during lateral camera pans.
  const vista=new T.PlaneGeometry(1,1,96,1)
  const {position:p,uv}=vista.attributes
  for(let i=0;i<p.count;i++){
    const a=(uv.getX(i)-.5)*1.58
    p.setXYZ(i,30*Math.sin(a),23.7*(uv.getY(i)-.5)-1.86,-30*Math.cos(a))
  }
  winter.wrapS=winter.wrapT=T.ClampToEdgeWrapping
  // Keep the warm windows luminous while the unlit shore recedes into blue-black.
  const distant=new T.ShaderMaterial({
    uniforms:{panorama:{value:winter}},
    vertexShader:`
      varying vec2 st;
      void main(){
        st=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 st;
      uniform sampler2D panorama;
      void main(){
        vec3 lake=texture2D(panorama,st,-.55).rgb;
        float sky=smoothstep(.022,.34,dot(lake,vec3(.22,.52,.26)));
        vec3 night=vec3(.0015,.0022,.0046)+vec3(.008,.014,.032)*sky;
        float amber=max(lake.r-lake.b,0.);
        float buildings=smoothstep(.455,.49,st.y)*(1.-smoothstep(.558,.575,st.y));
        float windowLight=smoothstep(.008,.29,amber)*buildings;
        night+=vec3(1.,.39,.085)*windowLight;
        gl_FragColor=vec4(night,1.);
        #include <colorspace_fragment>
      }`
  })
  place(gate,vista,distant,0,0,0,false)

  const linen=new T.ShaderMaterial({
    side:T.DoubleSide,
    vertexShader:`
      varying vec2 st;
      varying vec3 n;
      void main(){
        st=uv;
        n=normal;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 st;
      varying vec3 n;
      ${noise}
      void main(){
        vec3 face=normalize(n);
        float edge=1.-smoothstep(.0,.085,st.x);
        float folds=pow(abs(face.z),1.7);
        float tie=abs(st.y-.57);
        vec3 light=mix(vec3(.043,.026,.017),vec3(.226,.132,.07),folds);
        light+=vec3(.027,.048,.095)*(edge+.25*(1.-folds));
        float piping=1.-smoothstep(.004,.009,abs(st.x-.037));
        float weave=.68+.24*grain(vec3(st*vec2(41.,89.),1.))+.3*grain(vec3(st*vec2(133.,529.),4.));
        light*=weave*(.35+.65*smoothstep(.0,.067,tie))*(.33+.67*smoothstep(0.,.55,st.y));
        light*=1.-smoothstep(.83,1.,st.y)*.88;
        gl_FragColor=vec4(mix(light,vec3(.29,.173,.064),piping),1.);
        #include <colorspace_fragment>
      }`
  })
  const cord=material(0x986735,.07,.77,{fog:false})
  const knot=material(0xcc9349,.43,.5,{fog:false})
  for(const sign of [-1,1]){
    const flap=new T.PlaneGeometry(1,1,80,72)
    const {position,uv}=flap.attributes
    for(let i=0;i<position.count;i++){
      const u=uv.getX(i),v=uv.getY(i)
      const y=-12.5+19*v
      const d=Math.abs(v-.57)
      const opening=v<.57 ? 4.72-5.4*d*d : 4.72-5.04*Math.pow(d/.43,1.34)
      const fold=25*u+.34*Math.sin(y*.83+sign)+.8*d
      const wave=Math.sin(fold)+.265*Math.sin(2*fold+.3)
      const scale=.11+.51*d+.045*Math.sin(8*u+y*.7)
      const x=opening+(6.39-opening)*u
      // Tuck the upper folds behind the embroidered edge, even at their peaks.
      const tuck=T.MathUtils.smoothstep(y,1.6,4.46)
      const z=-21.42+wave*scale+.37*Math.sin(Math.PI*u)-.62*d
      position.setXYZ(i,sign*x,y,T.MathUtils.lerp(z,-Math.sqrt(23.1**2-x*x)+wave*.14,tuck))
    }
    flap.computeVertexNormals()
    place(gate,flap,linen,0,0,0,false)
    for(let i=-1;i<=1;i++){
      const loop=place(gate,new T.TorusGeometry(.935,.078,8,40),cord,sign*5.53,-1.67+i*.15,-21.35,false)
      loop.scale.y=.64
      loop.rotation.set(Math.PI/2,sign*.23,0)
    }
    const x=sign*4.95
    const path=new T.CatmullRomCurve3([new T.Vector3(x,-1.82,-20.83),
      new T.Vector3(x-sign*.09,-2.13,-20.66),new T.Vector3(x,-2.87,-20.61)])
    place(gate,new T.TubeGeometry(path,13,.056,7,false),cord,0,0,0,false)
    place(gate,new T.SphereGeometry(.129,12,8),knot,x,-2.88,-20.61,false)
    place(gate,drum(.079,.205,.6,16),cord,x,-3.26,-20.61,false)
  }
}

export function hall(scene,desk,wood,halo,candle,winter){
  scene.background=new T.Color(0x0c090b)
  table(desk,wood)
  fabric(desk,false)
  fabric(desk,true)
  tentPoles(desk)
  entrance(desk,winter)
  hangingLight(desk,halo,candle)
}
