// Sparse frames from tools/regalia/rest.go. The two levels of detail
// share these attributes, as do all twenty copies of the same soldier.
export function armPose(geometry,buffer){
  const ids=new Uint32Array(buffer),frames=new Float32Array(buffer)
  const {position,normal,tangent}=geometry.attributes
  if(ids[0]!==position.count || (ids.length-1)%10!==0)throw Error('Incompatible arm pose')
  let raised=true
  return showBanner=>{
    if(raised===showBanner)return
    raised=showBanner
    // Swap values in place so the inverse pose needs no extra buffer.
    for(let start=1;start<ids.length;start+=10){
      const vertex=ids[start]
      let k=start+1
      for(const attr of [position,normal,tangent]){
        const offset=vertex*attr.itemSize
        for(let j=offset;j<offset+3;j++){
          const previous=attr.array[j]
          attr.array[j]=frames[k]
          frames[k++]=previous
        }
      }
    }
    position.needsUpdate=normal.needsUpdate=tangent.needsUpdate=true
    geometry.computeBoundingSphere()
    geometry.userData.detail?.computeBoundingSphere()
  }
}
