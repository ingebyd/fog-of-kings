// The preview only assigns visible equipment. No strength or role data.
export function ottomanRanks(size=40){
  const rows=size===20?2:4
  // In the two-rank game the archers and musketeers share the rear rank.
  const lines=['sipahi','sipahi','archer','janissary']
  const lineSize=rows*10/lines.length
  const pieces=[]
  for(let row=0;row<rows;row++)for(let file=0;file<10;file++){
    const unit=lines[Math.floor((row*10+file)/lineSize)]
    const lowered=unit==='archer' && file%2===1
    // Shift the portraits between ranks so neighbours never share a face.
    const face=(file+2*row)%6
    pieces.push({x:file-4.5,z:rows-5.5-row,unit,face,lowered})
  }
  return pieces
}

export function polishRanks(study,size=40,near=false){
  const army=study==='poland'
  const rows=army && size===20?2:4
  const pieces=[]
  for(let row=0;row<rows;row++)for(let file=0;file<10;file++){
    const flank=Math.min(file,9-file)
    const centre=flank>=2
    const pancerny=army?centre && row<rows/2:study==='pancerni' && row===0
    const halberdier=army?centre && row>=rows/2:
      (study==='halberdiers'||study==='pancerni') && !pancerny && row<2
    const lance=!halberdier && !pancerny && (army?row>=rows/2:(file+row)%2===0)
    const pennon=lance && row===rows-1 && (!army || flank===0)
    const face=halberdier||pancerny?(file+4+row*3)%6:(file+[1,3,0,2][row])%4
    const sign=near?-1:1
    pieces.push({x:sign*(file-4.5),z:sign*(rows-5.5-row),yaw:near?Math.PI:0,pancerny,halberdier,lance,pennon,face})
  }
  return pieces
}
