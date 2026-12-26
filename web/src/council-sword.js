import * as T from 'three'
import {place,material} from './objects.js'

// The illustration is a plan view. Each section gives the longitudinal
// pixel, half-width and thickness radius. Sample the two faces separately
// from the same painted surface, keeping the ornament upright on top.
const sections=[
  // Gilt chape
  [10,1,1],[24,10,8],[51,21,14],[101,33,21],[153,41,24],
  [198,47,25],[207,48,25],[212,45,23],
  // Tooled leather, raised mount and locket
  [380,47,23],[840,54,25],[1270,59,28],[1492,62,30],
  [1498,68,33],[1506,68,33],[1511,66,32],[1579,66,32],[1584,68,33],
  [1591,68,33],[1597,63,30],[1723,63,31],[1730,67,33],[1742,67,33],
  [1749,64,31],[1777,68,33],[1798,65,31],
  // Leather grip
  [1815,47,45],[1825,45,44],[1838,44,43],[1844,41,40],
  [1936,38,38],[2015,36,36],[2027,37,37],
  // Fluted pommel and peen
  [2035,42,39],[2042,48,44],[2050,49,44],[2058,58,48],[2074,64,51],
  [2090,65,52],[2109,60,50],[2126,49,43],[2138,32,32],[2144,17,17],
  [2153,15,14],[2161,8,8],[2163,1,1]
]
const unit=.00655,origin=1086
const xAt=x=>(x-origin)*unit
const height=x=>(23+.014*(x-210)+6*T.MathUtils.smoothstep(x,1780,2050))*unit

function body(){
  const points=[],uv=[],indices=[],segments=48
  for(const [i,[x,w,h]] of sections.entries()){
    const center=362+2*(1-T.MathUtils.smoothstep(x,30,1250))
    for(let j=0;j<=segments;j++){
      const a=j*2*Math.PI/segments
      const z=w*Math.sin(a)
      points.push(xAt(x),height(x)+h*unit*Math.cos(a),z*unit)
      // Keep the sampling footprint clear of the source's alpha edge.
      uv.push(x/2172,1-(center+z*.94)/724)
      const k=i*(segments+1)+j
      if(i && j)indices.push(k-segments-2,k-segments-1,k,k-segments-2,k,k-1)
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(points,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  return geo
}

function crossguard(){
  const shape=new T.Shape()
  shape.moveTo(-.105,0)
  shape.bezierCurveTo(-.103,.61,-.112,1.01,-.265,1.27)
  shape.lineTo(-.04,1.304)
  shape.quadraticCurveTo(.111,.83,.107,0)
  shape.quadraticCurveTo(.111,-.83,-.04,-1.304)
  shape.lineTo(-.265,-1.27)
  shape.bezierCurveTo(-.112,-1.01,-.103,-.61,-.105,0)
  const g=new T.ExtrudeGeometry(shape,{depth:.186,bevelSegments:4,bevelSize:.02,bevelThickness:.041})
  const {position:p,uv}=g.attributes
  for(let i=0;i<p.count;i++){
    const z=p.getY(i)
    // Cross-section thickens towards the blade shoulder.
    const taper=1+.89*(1-T.MathUtils.smoothstep(Math.abs(z),.16,.74))
    const t=(p.getZ(i)-.093)*taper
    const x=p.getX(i)
    p.setXYZ(i,xAt(1795)+x,height(1795)+t,-z)
    const u=1795+112*x-8*Math.pow(z/1.3,2)
    uv.setXY(i,u/2172,.5+z*145/724)
  }
  g.computeVertexNormals()
  return g
}

export function sword(parent,shadow,atlas){
  const root=new T.Group()
  root.name='Novgorod sword in its scabbard'
  // Across the entrance side, hilt towards the friendly rank.
  root.position.set(-10.56,0,-.12)
  root.rotation.y=-1.39
  parent.add(root)
  atlas.wrapS=atlas.wrapT=T.ClampToEdgeWrapping
  const surface=material(0xfff7ec,.14,.66,{fog:false,map:atlas,bumpMap:atlas,bumpScale:.035})
  surface.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader
      .replace('#include <metalnessmap_fragment>',`
        float metalnessFactor=.035+.46*smoothstep(.08,.38,diffuseColor.r);
      `)
      .replace('#include <roughnessmap_fragment>',`
        float roughnessFactor=.79-.42*smoothstep(.045,.45,diffuseColor.r);
      `)
  }
  place(root,body(),surface,0,0,0,false)
  const steel=material(0x827a73,.6,.45,{fog:false})
  place(root,crossguard(),[surface,steel],0,0,0,false)
  for(const [x,w,d] of [[-4.77,6.9,.91],[-.43,8.3,1.25],[3.37,4.8,1.39],
    [4.59,.76,3.73],[5.65,2.96,1.03],[6.61,1.49,1.34]]){
    shadow(root,w,d,.006,x+.04,.041,.92)
    shadow(root,w,d*1.47,.004,x+.08,.14,.61)
  }
}
