import {Vector3,MathUtils} from 'three'
import {ranks} from './duel-motion.js'

// Reuse the table's illustrated sword and hammered silver. The atlas is
// oriented with the pommel to the right, the duel mark with the pommel down.
const paints=`
  <defs>
    <image id="swordArt" href="art/peipus/novgorod-sword.webp" width="2172" height="724"/>
    <clipPath id="guardCut"><path d="M-28 36H-9V44L0 45 9 44V36H28V92H-28Z"/></clipPath>
    <pattern id="grain" width="128" height="128" patternUnits="userSpaceOnUse">
      <image href="art/spear-iron.webp" width="128" height="128"/>
    </pattern>
    <linearGradient id="alloy" x2=".24" y2="1">
      <stop stop-color="#e7d6b0"/><stop offset=".22" stop-color="#a07d57"/>
      <stop offset=".56" stop-color="#4f392b"/><stop offset=".81" stop-color="#f7d6a3"/>
      <stop offset="1" stop-color="#947454"/>
    </linearGradient>
    <linearGradient id="inlay" x2=".18" y2="1">
      <stop stop-color="#fffce6"/><stop offset=".3" stop-color="#ecd5ab"/>
      <stop offset=".47" stop-color="#fff9df"/><stop offset=".78" stop-color="#cba675"/>
      <stop offset="1" stop-color="#ffe8ba"/>
    </linearGradient>
    <radialGradient id="patina" cx=".38" cy=".32" r=".68">
      <stop stop-color="#9d9486" stop-opacity=".24"/>
      <stop offset=".74" stop-color="#160c06" stop-opacity=".33"/>
      <stop offset=".94" stop-color="#090602" stop-opacity=".64"/>
      <stop offset="1" stop-color="#010101" stop-opacity=".94"/>
    </radialGradient>
    <linearGradient id="bladeLight" gradientUnits="userSpaceOnUse" x1="-8" y1="-88" x2="12" y2="48">
      <stop stop-color="#a1b2ba"/><stop offset=".18" stop-color="#f7f5e7"/>
      <stop offset=".36" stop-color="#9ba4aa"/><stop offset=".63" stop-color="#edece6"/>
      <stop offset=".85" stop-color="#bcae97"/><stop offset="1" stop-color="#443934"/>
    </linearGradient>
    <linearGradient id="bladeShade" gradientUnits="userSpaceOnUse" x1="10" y1="-88" x2="-20" y2="48">
      <stop stop-color="#c3ccd0"/><stop offset=".22" stop-color="#556373"/>
      <stop offset=".49" stop-color="#bcc5c9"/><stop offset=".62" stop-color="#70757a"/>
      <stop offset=".8" stop-color="#55514c"/><stop offset=".94" stop-color="#bbb1a3"/>
      <stop offset="1" stop-color="#31241d"/>
    </linearGradient>
    <linearGradient id="fuller">
      <stop stop-color="#41403c"/><stop offset=".28" stop-color="#756e63"/>
      <stop offset=".8" stop-color="#c2b7a7"/><stop offset="1" stop-color="#faf7e9"/>
    </linearGradient>
    <path id="bladeShape" d="M0 -90 Q-4 -75 -4.7 -58L-7 48H7L4.7 -58Q4 -75 0 -90Z"/>
    <g id="blade">
      <use href="#bladeShape" fill="url(#bladeLight)" stroke="#222326" stroke-width="1.3"/>
      <path d="M0 -90Q4 -75 4.7 -58L7 48H0Z" fill="url(#bladeShade)"/>
      <path d="M0 -90Q-4 -75 -4.7 -58L-7 48H-5.5L-3.45 -58Z" fill="#fffef3"/>
      <path d="M0 -90Q4 -75 4.7 -58L7 48H5.65L3.65 -58Z" fill="#e1e7e8"/>
      <path d="M0 -72Q-1.8 -58 -2 40Q0 44 2 40Q1.8 -58 0 -72Z" fill="url(#fuller)"/>
      <use href="#bladeShape" fill="url(#grain)" opacity=".36" style="mix-blend-mode:overlay"/>
    </g>
    <clipPath id="bladeTip"><path d="M-9 -92H9V10L7 9 3 15 1 10 -3 17 -7 11 -9 12Z"/></clipPath>
    <clipPath id="bladeRoot"><path d="M-9 11L-7 10 -3 16 1 9 3 14 7 8 9 9V50H-9Z"/></clipPath>
    <clipPath id="coinEdge"><circle r="40"/></clipPath>
    <radialGradient id="flare">
      <stop stop-color="#fffef9"/><stop offset=".2" stop-color="#fff1ca" stop-opacity=".78"/>
      <stop offset="1" stop-color="#ffd593" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="fog">
      <stop stop-color="#fff5dc" stop-opacity=".86"/>
      <stop offset=".46" stop-color="#cedbea" stop-opacity=".58"/>
      <stop offset="1" stop-color="#91afcf" stop-opacity="0"/>
    </radialGradient>
    <filter id="wisps" x="-24%" y="-45%" width="148%" height="190%">
      <feTurbulence baseFrequency=".026 .043" numOctaves="3" seed="23" result="noise"/>
      <feDisplacementMap in="SourceGraphic" in2="noise" scale="37" xChannelSelector="R" yChannelSelector="G"/>
      <feGaussianBlur stdDeviation="1.6"/>
    </filter>
    <g id="vapor" filter="url(#wisps)" fill="url(#fog)">
      <ellipse rx="87" ry="52"/>
      <ellipse cx="-31" cy="-27" rx="38" ry="35"/>
      <ellipse cx="36" cy="-22" rx="45" ry="27"/>
      <ellipse cx="-27" cy="16" rx="59" ry="21"/>
      <path d="M-71 4 Q-40 -35 15 -8 T78 -9 Q57 18 2 0 T-71 4"
        fill="#fffae9" fill-opacity=".37"/>
    </g>
  </defs>`

function badge(x){
  return `<g transform="translate(${x} 0)">
    <g class="badge">
      <circle cy="1.6" r="40" fill="#251b14"/>
      <image href="art/peipus/silver.webp" x="-41" y="-41" width="164" height="164" clip-path="url(#coinEdge)"/>
      <circle r="33.5" fill="currentColor" stroke="url(#alloy)" stroke-width="2.4"/>
      <circle r="32.5" fill="url(#grain)" opacity=".45" style="mix-blend-mode:overlay"/>
      <circle r="32.5" fill="url(#patina)"/>
      <circle r="29.5" fill="none" stroke="url(#alloy)" stroke-width=".8"/>
      <g font-family="'Times New Roman',serif" font-size="52" text-anchor="middle" transform="translate(0 17)">
        <g stroke="#120c09" stroke-width="3" stroke-linejoin="round">
          <text id="rank-${x}"></text>
        </g>
        <use href="#rank-${x}" y="1.15" fill="#785331" stroke="#6a492d" stroke-width="1.1"/>
        <use href="#rank-${x}" fill="url(#inlay)" stroke="url(#inlay)" stroke-width=".85"/>
      </g>
    </g>
  </g>`
}

function sword(side){
  return `<g transform="scale(1.18) rotate(${-side*44})"
    style="filter:drop-shadow(1px 2px 1.5px #150f0bb0)">
    <g class="hilt">
      <use href="#blade" clip-path="url(#bladeRoot)"/>
      <g clip-path="url(#guardCut)">
        <use href="#swordArt" transform="translate(0 47) scale(.116) rotate(90) translate(-1793 -362)"/>
      </g>
      <path d="M-4.7 52L-4 73H4L4.7 52Z" fill="currentColor" opacity=".65" style="mix-blend-mode:color"/>
    </g>
    <g class="tip">
      <use href="#blade" clip-path="url(#bladeTip)"/>
    </g>
    <g class="snap" transform="translate(0 12)">
      <circle r="33" fill="url(#flare)"/>
      <ellipse rx="35" ry="3" fill="url(#flare)"/>
    </g>
  </g>`
}

// The two projected helmets determine screen order, including the reverse view.
export function battleMark(asOrder){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg')
  svg.id='battle-mark'
  svg.setAttribute('viewBox','-190 -80 380 160')
  svg.setAttribute('role','img')
  svg.innerHTML=paints+`
    <g class="mist"><use href="#vapor"/><use href="#vapor"/></g>`
    +[-1,1].map(side=>`<g class="duelist">${badge(126*side)}${sword(side)}</g>`).join('')+`
    <g class="glint">
      <circle r="42" fill="url(#flare)"/>
      <ellipse rx="61" ry="3" fill="url(#flare)"/>
    </g>`
  document.body.append(svg)
  const mist=svg.querySelector('.mist'),glint=svg.querySelector('.glint')
  const [left,right]=mist.children
  const parts=[...svg.querySelectorAll('.duelist')].map(group=>{
    const get=q=>group.querySelector(q)
    return {group,badge:get('.badge'),text:get('text'),tip:get('.tip'),hilt:get('.hilt'),snap:get('.snap')}
  })
  const blue=new Vector3(),white=new Vector3()
  let stage,result,previous,points
  function update(next,value,positions){
    points=positions
    stage=next
    result=value
    previous=null
    svg.style.display=next.opacity>0?'block':'none'
    svg.style.opacity=next.opacity
    // Transform two copies of the same cloud. Keep the noise itself still
    // so the fine detail drifts with the cloud and rewinds with the slider.
    const d=next.drift
    mist.style.display=next.mist?'inline':'none'
    if(next.mist){
      mist.setAttribute('opacity',next.mist)
      left.setAttribute('transform',`translate(${-79*d} ${20-63*d}) rotate(${25*d-12}) scale(${.88+.8*d} ${1+.96*d})`)
      right.setAttribute('transform',`translate(${86*d} ${16-43*d}) rotate(${17-39*d}) scale(${-.84-.78*d} ${1.08+.86*d})`)
    }
    glint.setAttribute('opacity',next.glint)
    glint.setAttribute('transform',`rotate(${d*20-10}) scale(${.55+.45*next.glint})`)
  }
  function place(camera){
    if(!stage?.opacity)return
    const z=asOrder ? -.5 : .5
    blue.set(points?.novgorod.x??.5,1.46,points?.novgorod.z??z).project(camera)
    white.set(points?.order.x??.5,1.46,points?.order.z??-z).project(camera)
    const width=Math.min(innerWidth*.86,MathUtils.clamp(innerHeight*.34,210,390))
    const height=width*160/380
    const x=(2+blue.x+white.x)*innerWidth/4
    const top=(1-Math.max(blue.y,white.y))*innerHeight/2
    const margin=innerWidth<=850?110:72
    const y=Math.max(margin,Math.min(innerHeight-height-108,top-height-14+25*(1-stage.rise)))
    svg.style.width=width+'px'
    svg.style.transform='translate('+MathUtils.clamp(x-width/2,0,innerWidth-width)+'px,'+y+'px) scale(' +(.74+.26*stage.rise)+')'
    const blueLeft=blue.x<white.x
    if(previous===blueLeft)return
    previous=blueLeft
    const labels=[]
    parts.forEach(({group,badge,text,tip,hilt,snap},i)=>{
      const side=i?1:-1
      const nov=(i===0)===blueLeft
      const faction=nov?'novgorod':'order'
      const show=i?stage.right:stage.left
      const f=stage.loser===faction || stage.loser==='both'?stage.broken:0
      group.style.color=nov?'#163557':'#681e24'
      badge.setAttribute('opacity',show*(1-.48*f))
      badge.setAttribute('transform','translate('+side*(show-1)*25+' 0) scale('+(.67+.33*show)+')')
      const number=show?(points?result:ranks[result])[faction]:''
      if(text.textContent!==String(number))text.textContent=number
      if(show)labels.push((nov?'Novgorod':'Order')+' '+number)
      // Split on a jagged seam just above the guard. The point tumbles
      // independently of the snapped hilt. All transforms are seekable.
      tip.setAttribute('transform',`rotate(${side*44}) translate(${-side*f*18} ${166*f*f-10*f}) rotate(${-side*(44+96*f)})`)
      tip.setAttribute('opacity',1-f*f)
      hilt.setAttribute('transform',`translate(${-side*9*f} ${13*f}) rotate(${side*19*f} 0 46)`)
      hilt.setAttribute('opacity',1-.45*f)
      snap.setAttribute('opacity',f>.28?0:Math.sin(Math.PI*f/.28))
    })
    svg.setAttribute('aria-label',labels.join(', ')||'Crossed swords')
  }
  return {update,place}
}
