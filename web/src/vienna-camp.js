import * as T from 'three'
import {drum,material,place,slab} from './objects.js'

const tau=2*Math.PI
const entranceBay=1,bays=6
const pavilionYaw=-T.MathUtils.degToRad(6)
const floor=-7.55
const footprint=1.65, rise=1.28
const vec=(...xyz)=>new T.Vector3(...xyz)
function cord(parent,points,width,mat){
  const curve=new T.CatmullRomCurve3(points.map(p=>vec(...p)))
  return place(parent,new T.TubeGeometry(curve,20,width,6),mat,0,0,0,false)
}

export function trestle(desk,wood,gold){
  const dark=material(0x341a0e,.02,.57,{map:wood})
  const grain=material(0xb18b78,0,.92,{map:wood,bumpMap:wood,bumpScale:.009})
  for(let i=-5;i<=5;i++){
    place(desk,slab(22,.63,1.666,.026),grain,0,-.33,i*1.67,false)
  }
  place(desk,slab(21.67,.32,18.11,.065),dark,0,-.72,0,false)
  for(const s of [-1,1]){
    place(desk,slab(21.93,.052,.042,.009),gold,0,-.46,s*9.18,false)
    place(desk,slab(.042,.052,18.29,.009),gold,s*10.99,-.46,0,false)
    place(desk,slab(21.61,.94,.31),grain,0,-1.31,8.64*s,false)
    for(const t of [-1,1]){
      place(desk,slab(1.07,6.44,1.28,.075),grain,9*s,-3.94,7.92*t,false)
      place(desk,slab(1.28,.21,1.51),dark,9*s,-1.95,7.92*t,false)
    }
  }
}

// Cut away only the side between the eye and the table. Use the orbit
// direction even while panning across the center of the pavilion.
function openSide(mat){
  mat.onBeforeCompile=s=>{
    s.vertexShader='varying float nearSide;\n'+s.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec2 heading=normalize(vec2(viewMatrix[0][2],viewMatrix[2][2]));
      nearSide=dot((modelMatrix*vec4(position,1.)).xz,heading);
    `)
    s.fragmentShader='varying float nearSide;\n'+s.fragmentShader.replace('#include <clipping_planes_fragment>',`
      #include <clipping_planes_fragment>
      if(nearSide>7.5)discard;
    `)
  }
}

function pavilion(scene,wood,linen,velvet,gold,panel){
  const canopy=new T.Group()
  // Scale from the ground so the pole feet and the hems stay planted.
  canopy.scale.set(footprint,rise,footprint)
  canopy.rotation.y=pavilionYaw
  canopy.position.y=floor*(1-rise)
  scene.add(canopy)
  const pole=material(0x875d48,.04,.65,{map:wood,fog:false})
  const rope=material(0xae854f,.04,.87,{fog:false})
  const trim=material(0xc7994f,.26,.49,{fog:false})
  // Roof triangles face down. Seen from above, their backs leave the board open.
  const awning=material(0xffffff,0,.95,{map:linen,fog:false})
  awning.onBeforeCompile=s=>{
    s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`
      vec2 st=(vMapUv-vec2(.506,.006))/.488;
      vec2 fabric=1.-abs(mod(st*vec2(7.,8.),2.)-1.);
      float weave=texture2D(map,vec2(.506,.006)+fabric*.488).r;
      float line=abs(fract(st.x*4.+.5)-.5);
      float feather=max(.002,fwidth(line));
      float gold=1.-smoothstep(.002,.002+feather,abs(line-.023));
      float rib=1.-smoothstep(.007,.007+feather,line);
      vec3 dye=mix(vec3(.009,.055,.065),vec3(.023,.106,.099),smoothstep(.02,.33,line));
      dye=mix(dye,vec3(.73,.38,.087),.81*gold+.64*rib);
      diffuseColor.rgb=dye*(.8+.39*weave)*(.72+.28*smoothstep(0.,.09,st.y));
    `)
  }
  const border=material(0xe7cf98,0,.8,{map:velvet,side:T.DoubleSide,fog:false})
  const gilding=gold.clone()
  const cloth=material(0xe7c8a0,0,.98,{map:panel,vertexColors:true,fog:false,side:T.DoubleSide})
  const curtain=material(0xffeed5,0,.88,{map:panel,vertexColors:true,side:T.DoubleSide,fog:false})
  const braid=material(0xd39d51,.18,.63,{fog:false})
  for(const mat of [pole,rope,trim,gilding,border,cloth,curtain,braid])openSide(mat)
  const cut=curtain.onBeforeCompile
  curtain.onBeforeCompile=s=>{
    cut(s)
    s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`
      vec3 threads=texture2D(map,vec2(vMapUv.x, .02+1.32*vMapUv.y)).rgb;
      vec3 dye=vec3(.009,.079,.073)*(.77+.5*threads.r);
      diffuseColor.rgb*=mix(threads,dye,smoothstep(.185,.199,vMapUv.y));
    `)
  }
  const radius=15.6,count=bays
  for(let i=0;i<count;i++){
    const a=(i+.5)*tau/count
    const post=new T.Group()
    canopy.add(post)
    post.position.set(radius*Math.sin(a),0,-radius*Math.cos(a))
    place(post,drum(.205,.265,17.7,20),pole,0,1.24,0,false)
    for(const y of [-1.23,3.84,6.82,8.69]){
      place(post,drum(.271,.271,.24,24),trim,0,y,0,false)
      for(const s of [-1,1])place(post,drum(.288,.288,.034,24),gilding,0,y+.12*s,0,false)
    }
    for(let j=0;j<7;j++){
      place(post,new T.TorusGeometry(.239,.041,6,24),rope,0,4.2+j*.078,0,false).rotation.x=Math.PI/2+.045
    }
    const bay=new T.Group()
    post.add(bay)
    bay.rotation.y=-a+Math.PI/6
    const half=radius*.5
    bay.position.set(-half*Math.cos(a-Math.PI/6),0,-half*Math.sin(a-Math.PI/6))
    if(i===entranceBay)entrance(bay,half,curtain,braid,trim)
    else wall(bay,half,cloth)
    // Sew the lining and valance to the same straight eave. All six
    // wedges have identical edge profiles up to their shared peak.
    const depth=radius*Math.cos(Math.PI/count)
    const eave=8.36
    cord(bay,[[-half,eave,.08],[0,eave,.08],[half,eave,.08]],.079,braid)
    for(const roof of [true,false]){
      const g=new T.PlaneGeometry(1,1,128,24)
      const {position,uv}=g.attributes
      for(let j=0;j<position.count;j++){
        const u=uv.getX(j),v=uv.getY(j),x=(2*u-1)*half
        const scallop=Math.sin(4*Math.PI*u)**2
        if(roof){
          const sag=(.54+.25*scallop)*Math.sin(v*Math.PI)
          position.setXYZ(j,x*(1-v),T.MathUtils.lerp(eave,15.42,v)-sag,depth*v)
        }else{
          const pleat=Math.sin(32*Math.PI*u)
          const drop=1.32+.49*scallop+.29*(x/half)**2
          position.setXYZ(j,x,eave-(1-v)*drop,(1-v)*(.24+.091*pleat))
        }
      }
      g.computeVertexNormals()
      place(bay,g,roof?awning:border,0,0,0,false)
    }
  }
}

export function camp(scene,panorama,grass,wood,linen,velvet,gold,panel){
  const outside=new T.Group()
  outside.rotation.y=pavilionYaw-entranceBay*tau/bays
  scene.add(outside)
  vista(outside,panorama,grass)
  pavilion(scene,wood,linen,velvet,gold,panel)
}

function wall(bay,half,cloth){
  const g=new T.PlaneGeometry(1,1,192,32)
  const {position,uv}=g.attributes
  const colors=[]
  for(let j=0;j<position.count;j++){
    const u=uv.getX(j),v=uv.getY(j)
    const edge=Math.sin(u*Math.PI)
    const pleat=Math.sin(67*u+1.7*v)+.48*Math.sin(113*u-3*v)+.21*Math.cos(199*u+6*v)
    const z=-.16-edge*(.24+Math.sin(Math.PI*v)*.45)+edge*pleat*.148
    position.setXYZ(j,(2*u-1)*(half+.05),T.MathUtils.lerp(floor-.12,8.85,v),z)
    uv.setX(j,2*u)
    const shade=(.18+.82*T.MathUtils.smoothstep(v,.04,.59))*(.78+.116*pleat)
      *(1-.54*T.MathUtils.smoothstep(v,.74,.993))*(.66+.34*edge)
    colors.push(shade,shade,shade)
  }
  g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  g.computeVertexNormals()
  place(bay,g,cloth,0,0,0,false)
}

function entrance(bay,half,curtain,braid,trim){
  // Pleats converge into a twisted cord on either side of the entrance.
  for(const sign of [-1,1]){
    const tie=1.17
    function point(u,y){
      const rise=Math.max(0,(y-tie)/(8.85-tie))
      const drop=Math.max(0,(tie-y)/(tie-floor))
      const inside=6.11-6.27*rise**2.42-2.54*drop**1.5
      const outside=7.48+.66*Math.min(1,Math.abs(y-tie)*.73)
      const fold=2*Math.PI*4.5*u+.42*Math.sin(u*11+y*.59)
      const wave=.31*Math.cos(fold)+.05*Math.cos(2*fold+.5)
      const depth=.25+.73*Math.min(1,Math.abs(y-tie)*.65)
      const z=.57+depth*(wave+.26*Math.sin(Math.PI*u))+.13*Math.cos(y+u)
      // The piping and curtain tuck under the same embroidered band.
      const tuck=T.MathUtils.smoothstep(y,5.83,6.91)
      return [sign*T.MathUtils.lerp(inside,outside,u),y,T.MathUtils.lerp(z,-.12,tuck)]
    }
    const g=new T.PlaneGeometry(1,1,88,88)
    const {position,uv}=g.attributes
    const colors=[]
    for(let j=0;j<position.count;j++){
      const u=uv.getX(j),v=uv.getY(j),y=T.MathUtils.lerp(floor-.08,8.85,v)
      position.setXYZ(j,...point(u,y))
      const shade=(.23+.77*T.MathUtils.smoothstep(v,.15,.6))*(.38+.7*T.MathUtils.smoothstep(position.getZ(j),.18,1.03))
      colors.push(shade,shade,shade)
      // A continuous woven border only along the leading edge.
      uv.setXY(j,2.4*v,u)
    }
    g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    g.computeVertexNormals()
    place(bay,g,curtain,0,0,0,false)
    const hem=Array.from({length:33},(_,i)=>point(0,T.MathUtils.lerp(floor,8.85,i/32)))
    cord(bay,hem,.045,trim)
    for(const shift of [-.086,0,.086]){
      const y=tie+shift
      cord(bay,[[sign*6.11,y+.07,.47],[sign*6.12,y,.9],[sign*6.7,y-.06,1.09],
        [sign*7.38,y+.05,1.01],[sign*7.85,y+.24,.16]],.054,braid)
    }
    for(const [x,length] of [[6.17,1.19],[6.43,.88]]){
      const y=tie-length
      cord(bay,[[sign*6.31,tie,.99],[sign*(x-.11),y+.44,1.26],[sign*x,y,1.19]],.042,braid)
      place(bay,new T.SphereGeometry(.128,16,10),trim,sign*x,y,1.19,false)
      place(bay,drum(.098,.213,.64,24),braid,sign*x,y-.42,1.19,false)
      place(bay,drum(.124,.141,.09,24),trim,sign*x,y-.21,1.19,false)
    }
  }
}

// Keep a flat painting at its original aspect behind the opening. Return
// the landscape around the sides for very wide windows and oblique orbits.
function vista(scene,map,field){
  const width=90,height=width*map.image.height/map.image.width
  const sky=new T.MeshBasicMaterial({map,toneMapped:false,fog:false,transparent:true,depthWrite:false})
  sky.onBeforeCompile=s=>{
    s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      diffuseColor.a*=smoothstep(.09,.22,vMapUv.y);
    `)
  }
  const panorama=new T.PlaneGeometry(width,height)
  map.wrapT=T.ClampToEdgeWrapping
  for(let i=0;i<4;i++){
    const angle=i*Math.PI/2
    const face=place(scene,panorama,sky,-9-width*.5*Math.sin(angle),4.45,-width*.5*Math.cos(angle),false)
    face.rotation.y=angle
    if(i%2)face.scale.x=-1
  }
  const turf=field.clone()
  turf.repeat.set(6,6)
  turf.needsUpdate=true
  const ground=material(0xb38a61,0,.98,{map:turf,fog:false})
  ground.onBeforeCompile=s=>{
    s.fragmentShader=s.fragmentShader.replace('#include <map_fragment>',`
      vec2 point=(vMapUv-3.)*vec2(20.,-20.);
      float sun=smoothstep(19.,31.,-point.y);
      float light=.08+.14*smoothstep(9.,23.,length(point))+.78*sun;
      diffuseColor.rgb*=texture2D(map,vMapUv).rgb*light;
    `)
  }
  place(scene,new T.PlaneGeometry(120,120),ground,0,floor,0,false).rotation.x=-Math.PI/2
}
