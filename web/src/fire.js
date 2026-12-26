// Volumetric brazier from War of Light, src/crucible.ts and src/braziers.ts
import * as T from 'three'
export const noise = `
  float hash(vec3 p) {
    p = fract(p*vec3(.1031,.1030,.0973));
    p += dot(p,p.yxz+33.33);
    return fract((p.x+p.y)*p.z);
  }
  float grain(vec3 p) {
    vec3 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(
      mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),
          mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
      mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),
          mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);
  }
`
export function firelight(clock) {
  // Integrate through a small upright plume in world space. Looking straight
  // down still reveals the coals, without any camera-facing flame cards.
  return new T.ShaderMaterial({
    uniforms: { clock },
    transparent: true,
    side: T.FrontSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 world;
      void main(){
        world=(modelMatrix*vec4(position,1.)).xyz;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader:
      noise +
      `
      uniform mat4 modelMatrix;
      uniform float clock;
      varying vec3 world;
      void main(){
        vec3 center=vec3(modelMatrix[3]);
        vec3 dir=normalize(world-cameraPosition);
        vec3 p=world-center;
        float time=clock+dot(center,vec3(1.6,0.,.67));
        float depth=dot(p,dir);
        float span=sqrt(max(0.,.39*.39-dot(p,p)+depth*depth));
        vec3 start=p-dir*(depth+span);
        float stepSize=2.*span/16.;
        float fire=0.;
        for(int i=0;i<16;i++){
          vec3 q=start+dir*((float(i)+.5)*stepSize);
          float h=q.y+.264;
          if(h<-.045 || h>.59)continue;
          vec3 f=vec3(q.x*10.5,q.y*4.5-time*2.84,q.z*10.5);
          float billow=grain(f+vec3(time*.44,0.,0.));
          float detail=grain(f*2.32-vec3(0.,time*.87,0.));
          q.x-=h*(.16+.17*sin(12.*h-time*4.));
          q.z+=.066*sin(time*3.3+11.*h)*h;
          q.x+=.085*(detail-.5)+.041*sin(14.*h-time*5.)*billow;
          float width=.133-.245*h+.29*(billow-.5)+.11*(detail-.5);
          float tongues=.055-.19*h+.16*(detail-.5)-length(vec2(abs(q.x)-.104,q.z));
          float fuel=smoothstep(-.022,.052,max(width-length(q.xz),tongues));
          fire+=fuel*stepSize*5.6*smoothstep(-.046,.014,h)*(1.-smoothstep(.33,.577,h));
        }
        vec3 color=mix(vec3(1.,.062,.004),vec3(1.,.43,.018),smoothstep(.04,.51,fire));
        color=mix(color,vec3(1.,.975,.66),smoothstep(.42,1.11,fire));
        gl_FragColor=vec4(color,smoothstep(.006,.29,fire));
        #include <colorspace_fragment>
      }`,
  })
}
