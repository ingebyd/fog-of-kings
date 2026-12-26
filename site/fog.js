// Drifting fog. The hero layer has a hole that follows the pointer and slowly
// closes. The seam layers hide the joins between scenes.
import {layer} from './mist.js'
// The rules used to live on this page under #rules.
if (/^#rules(-|$)/.test(location.hash)) location.replace('/rules' + (location.hash === '#rules' ? '' : location.hash))
{
const hero = document.querySelector('.hero'), world = document.getElementById('world'), king = document.getElementById('king')
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches

const HERO = `void main(){vec2 p=vec2(v.x*s,v.y)*1.9;
vec2 w=vec2(b(p*1.6+t*.05),b(p*1.6-t*.04+9.));
float d=b(p*2.1+w*1.5+vec2(t*.06,0.));
float hole=texture2D(k,v+(w-.5)*.12).a;
float a=smoothstep(.93,.62,v.y+(d-.5)*.35)*smoothstep(-.12,.26,v.y)*mix(.80,1.,smoothstep(.3,.62,d));
a*=1.-smoothstep(.12,.85,hole);
vec3 c=mix(lo,hi,smoothstep(.28,.68,d));
c=mix(c,vec3(1.,.82,.74),smoothstep(.34,.5,v.y)*smoothstep(.72,.5,v.y)*.45);
gl_FragColor=vec4(c*a,a);}`
const SEAM = `void main(){vec2 p=vec2(v.x*s,v.y)*1.15;
vec2 w=vec2(b(p*1.5+t*.05),b(p*1.5-t*.04+9.));
float d=b(p*1.9+w*1.6+vec2(t*.07,0.));
float e=1.-abs(v.y-.5)*2.;
float a=smoothstep(.12,.95,e+(d-.5)*1.3)*smoothstep(0.,.45,e)*.94;
vec3 c=mix(lo,hi,smoothstep(.3,.74,d));
gl_FragColor=vec4(c*a,a);}`

const mask = document.createElement('canvas'), W = mask.width = 192, H = mask.height = 108, m = mask.getContext('2d')
const heroFog = layer(document.getElementById('fog'), HERO, [.70, .75, .88], [.97, .94, .94], mask)
const rgb = s => s.split(',').map(Number)
const seams = [...document.querySelectorAll('.seam canvas')].map((cv, i) => ({cv, i, on:false, draw:layer(cv, SEAM, rgb(cv.dataset.dark), rgb(cv.dataset.light))}))

let heroOn = false
const see = new IntersectionObserver(es => {
  for (const e of es) {
    if (e.target === hero) heroOn = e.isIntersecting
    else seams.find(s => s.cv === e.target).on = e.isIntersecting
  }
}, {rootMargin:'80px'})
see.observe(hero); for (const s of seams) see.observe(s.cv)

let px = .3, py = .5, tx = .3, ty = .5, touched = -1e9, last = 0
addEventListener('pointermove', e => {
  const r = hero.getBoundingClientRect()
  if (e.clientY > r.bottom) return
  tx = (e.clientX - r.left) / r.width; ty = (e.clientY - r.top) / r.height; touched = performance.now()
}, {passive:true})

function sweep(now, dt) {
  if (now - touched > 2600 && !calm) {       // Nobody is steering, so the wind does.
    tx = .5 + Math.sin(now * .00042 + 3.6) * .4; ty = .5 + Math.sin(now * .0009) * .07
  }
  const ease = 1 - Math.exp(-dt * 7), ox = px, oy = py
  px += (tx - px) * ease; py += (ty - py) * ease
  m.globalCompositeOperation = 'destination-out'
  m.fillStyle = `rgba(0,0,0,${dt * .75})`; m.fillRect(0, 0, W, H)
  m.globalCompositeOperation = 'source-over'
  const R = Math.max(22, 150 / hero.clientWidth * W)
  for (let i = 0; i < 4; i++) {
    m.save(); m.translate((ox + (px - ox) * i / 4) * W, (oy + (py - oy) * i / 4) * H)
    m.scale(1, hero.clientWidth / hero.clientHeight * H / W)
    const g = m.createRadialGradient(0, 0, 0, 0, 0, R)
    g.addColorStop(0, 'rgba(255,255,255,.34)'); g.addColorStop(1, 'rgba(255,255,255,0)')
    m.fillStyle = g; m.fillRect(-R, -R, R * 2, R * 2); m.restore()
  }
}
function frame(now) {
  requestAnimationFrame(frame)
  if (now - last < 15) return
  const dt = Math.min(.05, (now - last) / 1000), time = calm ? 20 : now / 1000; last = now
  for (const s of seams) if (s.on) s.draw(time + s.i * 31)
  if (!heroOn || !hero.clientWidth) return
  sweep(now, dt); heroFog(time)
  if (calm) return
  const sc = -hero.getBoundingClientRect().top
  world.style.transform = `translate3d(${(.5 - px) * 22}px,${sc * .22}px,0)`
  king.style.transform = `translate3d(${(.5 - px) * 70}px,${sc * -.12 + (.5 - py) * 14}px,0)`
}
requestAnimationFrame(frame)
}
