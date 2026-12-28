import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {blade} from '../hussar/blade.js'

// Straight steel quillons with flared tips and a pointed langet on each face.
export function openSabre(env,brass,grip,place){
  const metal={envMap:env,envMapIntensity:.46}
  const steel=new T.MeshStandardMaterial({color:0xb0c3d2,metalness:.83,roughness:.4,...metal,side:T.DoubleSide})
  const iron=new T.MeshStandardMaterial({color:0x60707a,metalness:.72,roughness:.46,...metal})
  const hide=new T.MeshStandardMaterial({color:0x3b201a,metalness:.02,roughness:.78})
  const mount=grip.clone().multiply(new T.Matrix4().makeRotationY(Math.PI/2))
  function fit(mat,...parts){
    const pieces=parts.map(g=>g.index?g.toNonIndexed():g)
    place(mergeGeometries(pieces).applyMatrix4(mount),mat)
  }
  // Fitting outlines use thousandths of the figure height.
  function forge(outline,depth,bevel){
    const shape=new T.Shape(outline.map(([x,y])=>new T.Vector2(x,y)))
    return new T.ExtrudeGeometry(shape,{depth,bevelSize:bevel,bevelThickness:bevel,bevelSegments:2})
      .translate(0,0,-depth/2).scale(.001,.001,.001)
  }
  const top=[[-57,54],[-48,51],[-21,52],[0,56],[21,52],[48,51],[57,54]]
  const guard=forge([...top,...top.map(([x,y])=>[-x,96-y])],6,1.6)
  const langet=forge([[-13,48],[0,70],[13,48],[0,35]],11,1)
  const pommel=forge([[-6,-37],[6,-37],[7,-48],[4,-51],[-7,-52],[-14,-48],[-15,-45],[-10,-45],[-7,-43]],10,2)
  const trim=[langet],dark=[guard,pommel]
  for(const s of [-1,1]){
    trim.push(new T.CylinderGeometry(.008,.008,.003,12).translate(0,s*.036,0))
    trim.push(new T.BoxGeometry(.003,.015,.011).translate(s*.057,.048,0))
    trim.push(new T.SphereGeometry(.0035,12,8).scale(1,1,.5).translate(-.001,-.046,s*.007))
    dark.push(new T.SphereGeometry(.004,12,8).scale(1,1,.52).translate(0,.048,s*.0065))
  }
  fit(iron,...dark)
  fit(brass,...trim)
  fit(hide,new T.CylinderGeometry(.0068,.007,.081,16))
  place(blade().applyMatrix4(mount),steel)
}
