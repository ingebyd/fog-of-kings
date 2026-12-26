import * as T from 'three'
import {place,material,batch} from './objects.js'
import {council} from './council.js?v=9'
import {pressureRidge,opening} from './peipus-ice.js?v=3'
import {frame} from './peipus-frame.js?v=4'


export async function peipus(scene,loader,combat=false,live=false){
  const [ice,oak,shore,chart,silver,winter,weapon,embossing]=await Promise.all(['ice','oak','shore','vellum','silver','winter-shore','novgorod-sword','chased-bronze'].map(async name=>{
    const tex=await loader.loadAsync('art/peipus/'+name+'.webp')
    tex.colorSpace=T.SRGBColorSpace
    tex.wrapS=tex.wrapT=T.MirroredRepeatWrapping
    tex.anisotropy=8
    return tex
  }))
  frame(scene,oak,ice)
  const reflection=field(scene,ice,combat,live)
  pressureRidge(scene,ice)
  opening(scene,ice,shore)
  const rippleAge=council(scene,oak,chart,silver,winter,weapon,embossing)
  return {reflection,rippleAge}
}

function field(scene,ice,combat,live){
  const reflection=new T.Vector4(100,0,0,0)
  const face=material(0xb5d1e0,.02,.64,{map:ice,bumpMap:ice,bumpScale:.048})
  // Reconstruct the scoring from board coordinates to retain a single
  // continuous ice sheet and clean intersections at grazing angles.
  face.onBeforeCompile=shader=>{
    shader.uniforms.carriedPiece={value:reflection}
    if(combat)shader.defines.SHIELD_DUEL=1
    if(live)shader.defines.LIVE_BOARD=1
    shader.fragmentShader='uniform vec4 carriedPiece;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
      vec2 uv=vMapUv;
      vec3 sheet=texture2D(map,uv).rgb;
      vec3 fine=texture2D(map,uv*2.81+.1).rgb;
      vec2 cell=uv*10.;
      vec2 width=max(fwidth(cell),vec2(.00001));
      vec2 line=abs(fract(cell+.5)-.5);
      vec2 score=clamp((.0055-line)/width+.5,0.,1.)*min(vec2(1.),.011/width);
      float seam=max(score.x,score.y);
      vec2 shadow=1.-smoothstep(.016-width*.55,.016+width*.55,line);
      float rim=smoothstep(4.78,5.0,max(abs(cell.x-5.),abs(cell.y-5.)));
      vec3 iceColor=(sheet*1.05+fine*.18)*vec3(1.35,1.02,.85);
      float powder=texture2D(map,uv*5.76+.37).r;
      iceColor+=.6*smoothstep(.236,.45,sheet.r+.42*fine.r);
      iceColor+=.72*smoothstep(.166,.294,powder+.26*fine.r);
      iceColor+=.5*smoothstep(.217,.32,texture2D(map,uv*9.8).g);
      // Frost scatters reflections. Integrate a soft silhouette through
      // each rank at three heights without drawing the full armies twice.
      vec2 world=vec2(cell.x-5.,5.-cell.y);
      vec2 slope=(world-cameraPosition.xz)/max(.1,cameraPosition.y);
      float reflection=0.;
      for(int i=0;i<3;i++){
        float h=.11+.24*float(i);
        vec2 q=world+h*slope;
        #ifdef LIVE_BOARD
        // Moving contact shadows replace the fixed starting-row silhouettes.
        float moved=distance(q+carriedPiece.w*slope,carriedPiece.xz);
        reflection+=1.-smoothstep(.09,.49+.17*h,moved);
        #elif defined(SHIELD_DUEL)
        vec2 d=vec2(distance(q,vec2(.5,carriedPiece.x)),distance(q,vec2(.5,carriedPiece.y)));
        reflection+=dot(carriedPiece.zw,1.-smoothstep(.09,.49+.17*h,d));
        #else
        vec2 nearest=sign(q)*clamp(floor(abs(q))+.5,vec2(.5,1.5),vec2(4.5));
        float d=distance(q,nearest);
        if(all(equal(nearest,carriedPiece.xy)))d=10.;
        float moved=distance(q+carriedPiece.w*slope,carriedPiece.xz);
        reflection+=1.-smoothstep(.09,.49+.17*h,min(d,moved));
        #endif
      }
      iceColor*=1.-reflection*.105;
      iceColor*=1.-.27*max(shadow.x,shadow.y)-.32*rim;
      diffuseColor.rgb=diffuseColor.rgb*iceColor*(1.-.75*seam)+vec3(.62,.72,.79)*seam;
    `)
  }
  place(scene,new T.PlaneGeometry(10,10),face,0,0,0,false).rotation.x=-Math.PI/2
  const dots=[]
  for(let i=-5;i<=5;i++)for(let j=-5;j<=5;j++){
    if(j===0 && Math.abs(i)===2)continue
    dots.push({x:i,z:j,y:.005,sy:.44})
  }
  batch(scene,new T.SphereGeometry(.031,10,6),material(0xffb954,.39,.31),dots,false)
  return reflection
}
