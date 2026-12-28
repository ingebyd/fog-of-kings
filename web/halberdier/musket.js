import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {material,painted} from '../src/objects.js'

// Follow the grain around the comb. The narrow end of the stock uses
// the same continuous walnut texture as the carved cheek.
function walnut(){
  const map=painted(256,1024,(ctx,w,h)=>{
    const pixels=ctx.createImageData(w,h)
    let seed=1683
    const noise=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)-.5
    const {sin,cos,exp}=Math
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const knot=exp(-(((x-99)/61)**2+((y-934)/81)**2))
      const u=x+7*sin(.019*y+.011*x)+3*sin(.044*y)+33*knot
      const vein=u+.8*sin(u*.2)+.9*cos(u*.43)+noise()*.28
      const shade=sin(.15*vein)+.55*cos(.47*vein)+.24*sin(1.31*vein)
      const light=1+.12*shade+.14*sin(.039*u)-.18*knot+.13*noise()
      const i=4*(y*w+x)
      pixels.data[i]=125*light+7
      pixels.data[i+1]=61*light+7
      pixels.data[i+2]=29*light+6
      pixels.data[i+3]=255
    }
    ctx.putImageData(pixels,0,0)
  })
  return material(0xdacbba,.02,.56,{map,bumpMap:map,bumpScale:.00018})
}

// Each section defines height, toe and heel coordinates, and half thickness.
// Round the transitions along the stock as well as across the cheek.
function carved(sections){
  const spine=new T.CatmullRomCurve3(sections.map(([y,l,r])=>new T.Vector3(l,y,r)))
  const depth=new T.CatmullRomCurve3(sections.map(([y,,,z])=>new T.Vector3(z,y,0)))
  const positions=[],uv=[],indices=[]
  const count=24,rows=(sections.length-1)*4
  const round=a=>Math.sign(a)*Math.pow(Math.abs(a),.72)
  for(let j=0;j<=rows;j++){
    const {x:l,y,z:r}=spine.getPoint(j/rows)
    const radius=depth.getPoint(j/rows).x
    for(let i=0;i<count;i++){
      const a=2*Math.PI*i/count
      const x=(l+r+(r-l)*round(Math.cos(a)))/2
      const z=radius*round(Math.sin(a))
      positions.push(x,y,z)
      uv.push((x+92-9*Math.sin(y*.012)+.23*z)/124,y/760)
      if(j===rows)continue
      const k=j*count+i,n=j*count+(i+1)%count
      indices.push(k,k+count,n,n,k+count,n+count)
    }
  }
  for(let i=1;i<count-1;i++){
    const end=rows*count
    indices.push(0,i,i+1,end,end+i+1,end+i)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

export function musket(root,{iron,steel,brass,wrap,inlay},place){
  const parts=new Map()
  function add(mat,g){
    if(!parts.has(mat))parts.set(mat,[])
    parts.get(mat).push(g.index?g.toNonIndexed():g)
  }
  function rod(mat,x,z,bottom,top,r,end=r,sides=16){
    add(mat,new T.CylinderGeometry(end,r,top-bottom,sides).translate(x,(top+bottom)/2,z))
  }
  function plate(mat,outline,depth,r,z){
    const path=new T.Shape(outline.map(([x,y])=>new T.Vector2(x,y)))
    const g=new T.ExtrudeGeometry(path,{depth,bevelThickness:r,bevelSize:r,bevelSegments:3})
    const {position,uv}=g.attributes
    for(let i=0;i<position.count;i++)uv.setXY(i,(position.getX(i)+80)/140,(position.getY(i)-80)/240)
    add(mat,g.translate(0,0,z-depth/2))
  }
  function curve(mat,r,points){
    const line=new T.CatmullRomCurve3(points.map(p=>new T.Vector3(...p)))
    add(mat,new T.TubeGeometry(line,Math.max(8,points.length*4),r,8))
  }
  function boss(mat,x,y,z,r){
    add(mat,new T.SphereGeometry(r,12,8).scale(1,1,.55).translate(x,y,z))
  }
  function screw(x,y,z,r){
    boss(brass,x,y,z,r)
    add(iron,new T.BoxGeometry(r*1.45,.72,.45).rotateZ(.42).translate(x,y,z-r*.51))
  }

  if(inlay){
    // Straight-sided Ottoman butt with a border and inset star medallions.
    add(walnut(),carved([
      [1,-59,-8,14],[9,-58,-8,15],[46,-51,-7,15],[90,-40,-6,15],
      [132,-31,-6,12],[152,-27,-3,11],[176,-28,4,13],[209,-27,6,14],
      [238,-24,5,13],[265,-20,1,11],[320,-18,0,10],[480,-16,0,9],[680,-14,0,8]
    ]))
    add(brass,carved([[0,-59,-8,14],[4,-60,-7,15],[8,-59,-7,15]]))
    for(const side of [-1,1]){
      const z=15*side
      curve(brass,.95,[[-47,10,z],[-41,47,z],[-30,89,z],[-23,106,z*.92],[-17,91,z],[-17,45,z],[-18,10,z]])
      for(const [x,y,r] of [[-32,27,9],[-29,54,7],[-25,77,5]]){
        const star=Array.from({length:16},(_,i)=>{
          const a=i*Math.PI/8,d=i%2?r*.5:r
          return [x+d*Math.cos(a),y+d*Math.sin(a)]
        })
        plate(inlay,star,1,.25,z)
        boss(brass,x,y,z+side*.7,r*.29)
      }
    }
  }else{
    // A dropped heel, rising comb and a narrow waist below the lock.
    add(walnut(),carved([
      [2,-79,-13,14],[14,-74,-11,16],[45,-56,-5,17],[81,-38,1,16],
      [104,-32,4,14],[115,-31,3,13],[121,-30,-4,12],[133,-29,-7,11],
      [155,-27,-3,11],[179,-28,4,13],[209,-27,6,14],[238,-24,5,13],
      [265,-20,1,11],[320,-18,0,10],[480,-16,0,9],[680,-14,0,8]
    ]))
    add(brass,carved([[0,-78,-14,13],[2,-80,-12,15],[6,-78,-12,15],[8,-76,-13,14]]))
    curve(brass,1.7,[[-13,4,0],[-11,16,0],[-5,45,0],[-3,58,0]])
    // Thin brass wire and a pinned lozenge on the cheek.
    curve(brass,.78,[[-59,14,-15],[-46,37,-15.8],[-29,80,-15],[-20,101,-14],
      [-20,81,-16],[-25,42,-16.8],[-28,14,-15]])
    plate(brass,[[-39,33],[-39,51],[-26,74],[-29,53]],.9,.48,-16.6)
    boss(iron,-34,51,-17.5,2.6)
  }
  // Blued octagonal breech, long round barrel, and recessed muzzle.
  rod(iron,2,0,197,345,11.6,9.6,8)
  rod(iron,2,0,344,741,9.3,7.6)
  for(const y of [247,339,345,735])rod(steel,2,0,y,y+2,y<250?11.7:y<350?9.8:8)
  const lip=[[7.6,739],[8.7,747],[8.7,755],[6,755],[6,738]]
  add(iron,new T.LatheGeometry(lip.map(([r,y])=>new T.Vector2(r,y)),24).translate(2,0,0))
  add(steel,new T.TorusGeometry(7.3,1.3,8,20).rotateX(Math.PI/2).translate(2,755,0))
  rod(iron,-17,0,253,721,2.4,2)
  rod(steel,-17,0,720,731,2.3,3.7)
  const bands=inlay?[[285,10,12.8],[401,7,12],[514,8,11.6],[635,7,11],[671,11,10.6]]:
    [[292,7,12.8],[486,6,11.6],[661,9,10.6]]
  for(const [y,w,r] of bands){
    for(const [at,width,lip] of [[y,w,0],[y-w/2,1.6,.6],[y+w/2,1.6,.6]]){
      add(brass,new T.CylinderGeometry(r+lip,r+lip,width,20).scale(1.5,1,1).translate(-4,at,0))
    }
    rod(brass,-17,0,y-w,y+w,3.8)
    boss(iron,-5,y,-r,1.7)
  }

  // Silhouetted lock furniture sits on the exposed side of the stock.
  const lock=[[-14,147],[-21,162],[-23,184],[-21,209],[-23,221],
    [-18,239],[-9,246],[0,243],[5,233],[4,213],[1,191],[-3,168]]
  plate(brass,lock,2,1.8,-13.3)
  plate(steel,lock,2,.55,-15.5)
  curve(iron,1,[[-14,157,-17],[-18,173,-17],[-18,197,-17],[-13,213,-17],[-18,230,-17]])
  for(const [x,y] of [[-12,166],[-14,204],[-8,233]])screw(x,y,-17,2.6)
  boss(iron,-6,183,-18,9)
  curve(iron,4.3,[[-6,183,-20],[5,186,-20],[12,180,-20],[19,180,-20],[26,192,-20],[27,203,-20]])
  curve(steel,1.35,[[-5,184,-24],[4,187,-24],[14,182,-24],[19,183,-24],[25,194,-24]])
  screw(-6,183,-23,5)
  plate(steel,[[18,197],[35,197],[35,202],[18,203]],8,.9,-20)
  plate(iron,[[19,203],[33,203],[27,215],[19,216]],6,.5,-20)
  plate(steel,[[15,205],[37,204],[38,208],[15,210]],9,.6,-20)
  add(iron,new T.CylinderGeometry(3,3,13,10).rotateZ(Math.PI/2).translate(36,203,-20))
  boss(brass,42,203,-20,3.8)
  curve(iron,2.8,[[2,239,-17],[11,232,-17],[13,222,-17],[24,221,-17],[31,229,-17]])
  boss(brass,5,221,-18,5.5)
  // Curled guard, trigger and finials.
  curve(brass,2.4,[[-30,126,0],[-30,145,0],[-34,155,0],[-47,166,0],
    [-48,185,0],[-44,198,0],[-28,206,0],[-25,229,0]])
  curve(iron,2.1,[[-26,193,0],[-36,186,0],[-38,176,0],[-36,172,0]])
  for(const [x,y] of [[-30,130],[-26,224]])boss(brass,x,y,0,4)
  if(wrap)for(const [y,length] of [[341,52],[509,31]]){
    plate(wrap,[[-17,y-8],[-12-length,y-8],[-17-length,y-4],
      [-17-length,y+4],[-12-length,y+8],[-17,y+8]],4,1,18)
    add(wrap,new T.BoxGeometry(10,14,27).translate(-11-length,y,30))
    add(brass,new T.TorusGeometry(7,1.9,8,16).rotateX(Math.PI/2).translate(-20,y,13))
    screw(-10-length,y,14,3)
  }
  for(const [mat,geometries] of parts)place(mat,mergeGeometries(geometries).applyMatrix4(root))
  const inverse=root.clone().invert()
  const stock=new T.Box3(new T.Vector3(-74,0,-24),new T.Vector3(46,245,24))
  const barrel=new T.Box3(new T.Vector3(-27,245,-16),new T.Vector3(17,757,16))
  return ray=>{
    const local=ray.clone().applyMatrix4(inverse)
    return local.intersectsBox(stock)||local.intersectsBox(barrel)
  }
}
