import * as T from 'three'

// A single strip cut on the diagonal. Bend its ends over the front and
// side edges of the planked table, keeping the woven border continuous.
export function runner(side){
  const g=new T.PlaneGeometry(22,3.7,280,68)
  const p=g.attributes.position
  const smooth=T.MathUtils.smoothstep
  for(let i=0;i<p.count;i++){
    const u=p.getX(i),v=p.getY(i)
    const across=v+.097*Math.sin(u*1.61+v+side)
    let x=7.35+.69*u-.724*across,z=5.2-.724*u-.69*across
    const front=u<0
    const over=front?z-9.183:x-11
    const hang=smooth(over,-.7,.45)
    const phase=v+.16*Math.sin(1.68*u+side)*(1-hang)+.094*Math.cos(2.9*v+side+.65*over)
    const fold=.20+.102*Math.cos(7*phase)+.051*Math.sin(12*phase+side)+.026*Math.cos(18*phase)
    const lift=fold*(hang+(1-hang)*smooth(1.85-Math.abs(v),0,.4))
    let y=.006+lift
    if(over>0){
      const radius=.085+lift
      const angle=Math.min(Math.PI/2,over/radius)
      const fall=Math.max(0,over-radius*Math.PI/2)
      const roll=radius*Math.sin(angle)+.046*Math.sin(3*phase+fall)*smooth(fall,0,1.2)
      y+=radius*(Math.cos(angle)-1)-fall*(front?1.27:1.08)
      if(front){
        // Let the leading tails turn down under their own weight before
        // they reach one another at the center of the table.
        x+=.953*over*(1-.94/(1+over*1.35))
        z=9.183+roll
      }else x=11+roll
    }
    p.setXYZ(i,side*x,y,z)
  }
  g.computeVertexNormals()
  return g
}
