import * as T from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {material,painted} from '../src/objects.js'

import {angle} from './belt.js'

// Cover the fused areas with a leather suspension tab and a hollow brass
// throat. All parts share the figure pivot, including during inspection.
export function emptyScabbard(place,gold,drop){
  const transform=new T.Matrix4().makeTranslation(.08,-drop,.065)
    .multiply(new T.Matrix4().makeRotationY(angle))
    .scale(new T.Vector3(.001,.001,.001))
  const grain=painted(128,128,ctx=>{
    const pixels=ctx.createImageData(128,128)
    let seed=57
    for(let i=0;i<pixels.data.length;i+=4){
      seed=(Math.imul(seed,1664525)+1013904223)>>>0
      const tone=182+(seed>>>26)
      pixels.data.set([tone,tone,tone,255],i)
    }
    ctx.putImageData(pixels,0,0)
  })
  grain.wrapS=grain.wrapT=T.RepeatWrapping
  grain.repeat.set(.024,.024)
  const leather=material(0x855643,.04,.7,{map:grain,envMap:gold.envMap,envMapIntensity:.24})
  const lining=material(0x140c09,.01,.94,{side:T.DoubleSide})
  const fittings=[]
  function tab(points,depth,z){
    const shape=new T.Shape(points.map(([u,y])=>new T.Vector2(u-80,y)))
    return new T.ExtrudeGeometry(shape,{depth,bevelSegments:2,bevelSize:.9,bevelThickness:.75})
      .translate(0,0,z)
  }
  const hanger=tab([[59,596],[65,599],[94,599],[100,595],[105,532],[68,529]],14,-22)
  hanger.rotateX(-.11).translate(0,4,66)
  const backing=tab([[36,580],[46,595],[102,597],[114,582],[113,514],[38,511]],22,-33)
  place(backing.applyMatrix4(transform),material(0x43271d,0,.84))
  const strap=tab([[45,535],[50,539],[122,542],[131,535],[131,524],[125,518],[52,516],[45,521]],14,-14)
  // Curve the leather back around the hip and clear the rear of the slot.
  function curve(x){
    return 4-.004*(x+28)**2
  }
  const p=strap.attributes.position
  for(let i=0;i<p.count;i++)p.setZ(i,p.getZ(i)+curve(p.getX(i)))
  strap.computeVertexNormals()
  const seam=new T.CatmullRomCurve3([[-29,535],[-8,536],[16,537],[42,538]]
    .map(([x,y])=>new T.Vector3(x,y,curve(x)+.76)))
  const piping=new T.TubeGeometry(seam,24,.54,8)
  place(piping.applyMatrix4(transform),material(0xb07d50,.08,.59))
  place(mergeGeometries([hanger,strap]).applyMatrix4(transform),leather)
  for(const [x,y,z] of [[-12,591,-5],[10,591,-5],[-26,527,curve(-26)+1],[40,529,curve(40)+1]]){
    fittings.push(new T.SphereGeometry(2.5,12,8).scale(1,1,.54).translate(x,y,z))
  }
  // Oval section, rolled outer lip, recessed slot and blackened inner wall.
  const throat=new T.Matrix4().makeRotationZ(.17)
    .multiply(new T.Matrix4().makeRotationX(.25)).setPosition(11,529,8)
  function section(profile){
    return new T.LatheGeometry(profile.map(([r,y])=>new T.Vector2(r,y)),36)
      .scale(1,1,.59).applyMatrix4(throat)
  }
  fittings.push(section([[15,-13],[16,-8],[16,-5],[18,-4],[18.5,-2],[18,0],[16,1],[13,1],[12,0]]))
  const brass=mergeGeometries(fittings.map(g=>g.index?g.toNonIndexed():g))
  place(brass.applyMatrix4(transform),gold)
  place(section([[12,0],[11,-5],[0,-5]]).applyMatrix4(transform),lining)
}
