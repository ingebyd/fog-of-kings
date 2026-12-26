import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {poleHeight} from './spear.js?v=5'

export const standardLift=poleHeight-1.123

// The GLB batches the embroidery with its edge cords, and the portrait
// studs with the pole fittings. Isolate the central panel between the seams.
// Dimensions follow field() and falconBanner() in tools/regalia.
function panelIndices(geometry,staffX,inside){
  const p=geometry.attributes.position,index=geometry.index.array
  const out=[]
  for(let i=0;i<index.length;i+=3){
    const x=Math.abs(p.getX(index[i])-(staffX-.151))
    const y=Math.abs(p.getY(index[i])-.832)
    if((x<.100 && y<.132)===inside)out.push(index[i],index[i+1],index[i+2])
  }
  return out
}

// Duplicate only the emblem, offset across the two fabric faces. Its UVs
// and drape stay in register with the front throughout the idle animation.
function embroiderBack(mesh,depth,indices){
  const front=mesh.geometry
  const back=front.clone().translate(0,0,-depth)
  if(indices)back.setIndex(indices)
  const index=back.index.array
  for(let i=0;i<index.length;i+=3){
    const a=index[i]
    index[i]=index[i+1]
    index[i+1]=a
  }
  const normals=back.attributes.normal.array
  for(let i=0;i<normals.length;i++)normals[i]*=-1
  mesh.geometry=mergeGeometries([front,back])
}

export function raiseStandard(model,novgorod){
  const standard=model.getObjectByName('Standard')
  const staffX=novgorod?-.149:-.153
  standard.position.y+=standardLift
  const parts=new Map(standard.children.map(m=>[m.material.name,m]))
  parts.get('Standard.Portrait').removeFromParent()
  const cross=parts.get('Standard.Cross')
  if(novgorod){
    for(const mesh of [cross,parts.get('Brass')]){
      mesh.geometry.setIndex(panelIndices(mesh.geometry,staffX,false))
    }
    embroiderBack(parts.get('Standard.Falcon'),2*(.00076+.00047))
  }else{
    parts.get('Standard.Reverse').material=parts.get('Standard.Linen').material
    embroiderBack(cross,2*(.00076+.00132),panelIndices(cross.geometry,staffX,true))
  }

  // Keep the foot and rings below the hand fixed. The upper assembly moves
  // together so the fabric still uses the original local wind coordinates.
  for(const name of ['Standard.Oak','Bronze','Brass','Gilt']){
    const geometry=parts.get(name).geometry
    const {position,uv}=geometry.attributes
    for(let i=0;i<position.count;i++){
      const y=position.getY(i)
      if(y>.8 || Math.abs(position.getX(i)-staffX)>.025)continue
      position.setY(i,y-standardLift)
      if(name==='Standard.Oak')uv.setY(i,uv.getY(i)-standardLift/.14)
    }
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
  }
}
