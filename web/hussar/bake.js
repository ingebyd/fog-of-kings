import * as T from 'three'

// Pose the rig once, then draw the formation with two instanced LODs.
export function bake(body,rest,drop,drape){
  const g=new T.BufferGeometry()
  const v=new T.Vector3(),n=new T.Vector4()
  const {normal,uv}=body.geometry.attributes
  const pos=new T.BufferAttribute(new Float32Array(rest.length*3),3)
  const normals=new T.BufferAttribute(new Float32Array(rest.length*3),3)
  const bind=new T.BufferAttribute(new Float32Array(rest.length*3),3)
  rest.forEach((point,i)=>{
    point.toArray(bind.array,3*i)
    body.getVertexPosition(i,v).applyMatrix4(body.matrixWorld)
    drape(v,point)
    pos.setXYZ(i,v.x,v.y-drop,v.z)
    n.set(normal.getX(i),normal.getY(i),normal.getZ(i),0)
    body.applyBoneTransform(i,n)
    v.copy(n).transformDirection(body.matrixWorld).toArray(normals.array,i*3)
  })
  g.setAttribute('position',pos)
  g.setAttribute('normal',normals)
  g.setAttribute('bindPosition',bind)
  g.setAttribute('uv',uv)
  g.setIndex(body.geometry.index)
  return g
}
