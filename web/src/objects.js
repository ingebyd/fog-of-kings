import * as T from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'

let seed = 628
export function random() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
  return seed / 4294967296
}
export function material(color, metalness=0, roughness=.85, options={}) {
  return new T.MeshStandardMaterial({color, metalness, roughness, ...options})
}
export function place(group, geometry, surface, x=0,y=0,z=0, shadow=true) {
  const m = new T.Mesh(geometry, surface)
  m.position.set(x,y,z)
  m.castShadow = shadow
  m.receiveShadow = true
  group.add(m)
  return m
}
export const slab = (w,h,d,r=.018) => new RoundedBoxGeometry(w,h,d,1,r)
export const drum = (a,b,h,n=8) => new T.CylinderGeometry(a,b,h,n)
export const brass = material(0xd3a45d,.63,.37)
export const iron = material(0x322f31,.42,.53)
export const slate = material(0x514942,.12,.83)
export function batch(group,geo,mat,items,shadow=true) {
  const mesh = new T.InstancedMesh(geo,mat,items.length)
  const obj=new T.Object3D()
  items.forEach(({x=0,y=0,z=0,rx=0,ry=0,rz=0,s=1,sx=s,sy=s,sz=s,color},i)=>{
    obj.position.set(x,y,z)
    obj.scale.set(sx,sy,sz)
    obj.rotation.set(rx,ry,rz)
    obj.updateMatrix()
    mesh.setMatrixAt(i,obj.matrix)
    if(color!==undefined) mesh.setColorAt(i,new T.Color(color))
  })
  mesh.castShadow=shadow
  mesh.receiveShadow=true
  group.add(mesh)
  return mesh
}
export function painted(w,h,draw) {
  const c=document.createElement('canvas')
  c.width=w; c.height=h
  draw(c.getContext('2d'),w,h)
  const tex=new T.CanvasTexture(c)
  tex.colorSpace=T.SRGBColorSpace
  tex.anisotropy=4
  return tex
}
export const shade = painted(128,128,c=>{
  const g=c.createRadialGradient(64,64,0,64,64,64)
  g.addColorStop(0,'#0a0503ff')
  g.addColorStop(.56,'#0a050385')
  g.addColorStop(1,'#0a050300')
  c.fillStyle=g; c.fillRect(0,0,128,128)
})
export function contacts(group,items) {
  return batch(group,new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({map:shade,transparent:true,depthWrite:false}),
    items.map(i=>({...i,rx:-Math.PI/2,y:.005})),false)
}
