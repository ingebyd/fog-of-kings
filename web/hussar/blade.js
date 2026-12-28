import * as T from 'three'

// The hilt transform turns local X towards -Z. All four bevels meet at one tip.
export function blade(){
  const sections=48,guard=.048,length=.46,bow=.056
  const g=new T.BufferGeometry(),indices=[],points=[]
  const end=4*sections
  for(let j=0;j<sections;j++){
    const t=j/sections
    const taper=Math.min(1,(1-t)/.19)
    const w=.012*(1-.2*t)*taper*(1.55-.55*taper)
    const x=bow*t**3,y=guard+length*t
    points.push(x-w,y,0,x+w*.35,y,w*.28,x+w,y,0,x+w*.35,y,-w*.28)
    for(let k=0;k<4;k++){
      const a=4*j+k,b=4*j+(k+1)%4
      if(j===sections-1)indices.push(a,b,end)
      else indices.push(a,b,b+4,a,b+4,a+4)
    }
  }
  points.push(bow,guard+length,0)
  g.setAttribute('position',new T.Float32BufferAttribute(points,3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}
