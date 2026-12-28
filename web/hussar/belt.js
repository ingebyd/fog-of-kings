// Coordinates in mm along the left side of the belt in the original GLB.
// Its hilt overlaps the belt at the pommel, the guard and the scabbard lip.
export const angle=34*Math.PI/180
const c=Math.cos(angle),s=Math.sin(angle)

export function sheathedHilt(a,b,e){
  const y=(a.y+b.y+e.y)*1000/3
  if(y<519 || y>598)return false
  const x=(a.x+b.x+e.x)*1000/3-80
  const z=(a.z+b.z+e.z)*1000/3-65
  const u=80+c*x-s*z, depth=s*x+c*z
  if(y<540 && u>45 && u<132 && depth> -9){
    return y>519+Math.max(0,Math.min(5,(u-65)*.15))
  }
  return u>62 && u<100 && depth> -12 && y>=536
}
