// Behaviour shared by the arena pages: copy buttons, fog, filter and live lists.
import {layer} from './mist.js'

for (const b of document.querySelectorAll('[data-copy]')) {
  const label = b.textContent
  b.onclick = async () => {
    const field = b.dataset.copy ? document.getElementById(b.dataset.copy) : b.previousElementSibling
    let done = true
    try { await navigator.clipboard.writeText(field.value ?? field.textContent) }
    catch { done = false; field.select ? field.select() : getSelection().selectAllChildren(field) }
    b.textContent = done ? 'Copied' : 'Press copy'
    setTimeout(() => b.textContent = label, 1800)
  }
}

// Only the visible setup instructions request a code. Polling /connect must
// never issue credentials or replace a code already copied to the terminal.
const pairing = document.getElementById('pairing')
if (pairing) {
  const panel = pairing.closest('details')
  const form = pairing.querySelector('form')
  const field = pairing.querySelector('#code')
  const term = pairing.querySelector('.term')
  const copyCode = pairing.querySelector('[data-copy=code]')
  const status = pairing.querySelector('[role=status]')
  const lifetime = Number(pairing.dataset.minutes) * 60000
  let expiry = 0, timer
  function refreshExpired() {
    if (expiry && Date.now() >= expiry && !document.hidden && (!panel || panel.open)) requestCode()
  }
  function show(code, message = '') {
    field.textContent = code
    term.hidden = copyCode.hidden = !code
    status.textContent = message
    clearTimeout(timer)
    expiry = code ? Date.now() + lifetime - 2000 : 0
    if (code) timer = setTimeout(refreshExpired, expiry - Date.now())
  }
  async function requestCode() {
    if (form.hidden) return
    form.hidden = true
    show('', 'Getting your code…')
    try {
      const response = await fetch('/connect/code', {method:'POST', headers:{Accept:'text/plain'}, cache:'no-store'})
      const code = await response.text()
      if (!response.ok || !/^[a-f0-9]{64}$/.test(code)) throw Error()
      show(code)
    } catch {
      show('', 'Could not get a code. Try again or sign in again.')
    } finally {
      form.hidden = false
    }
  }
  form.onsubmit = e => { e.preventDefault(); requestCode() }
  document.addEventListener('visibilitychange', refreshExpired)
  window.addEventListener('pageshow', refreshExpired)
  if (field.textContent) show(field.textContent)
  else if (!panel && !pairing.hasAttribute('data-manual')) requestCode()
  if (panel) {
    panel.ontoggle = () => { if (panel.open && (!field.textContent || Date.now() >= expiry)) requestCode() }
    const openAgent = () => { if (location.hash === '#agent') panel.open = true }
    window.addEventListener('hashchange', openAgent)
    openAgent()
  }
}

// Fog hides the empty chair until somebody sits down.
const cv = document.getElementById('mist') ?? document.getElementById('veil')
if (cv) {
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches
  const fog = layer(cv, `void main(){vec2 p=vec2(v.x*s,v.y)*1.3;
vec2 w=vec2(b(p*1.5+t*.05),b(p*1.5-t*.04+9.));
float d=b(p*1.9+w*1.6+vec2(t*.07,0.));
float e=1.-length((v-vec2(${cv.id === 'veil' ? '.62,.52' : '.70,.56'}))*vec2(1.9,1.5));
float a=smoothstep(.05,.8,e+(d-.5)*1.1)*smoothstep(0.,.3,e)*.72;
vec3 c=mix(lo,hi,smoothstep(.3,.74,d));gl_FragColor=vec4(c*a,a);}`, [.20, .19, .27], [.66, .64, .72])
  let last = 0
  const tick = t => {
    requestAnimationFrame(tick)
    if (t - last < 30 || !cv.clientWidth) return
    last = t
    fog(calm ? 20 : t / 1000)
  }
  requestAnimationFrame(tick)
}

// The scene follows the choices. With a draw nobody is recognizable yet.
const muster = document.getElementById('muster')
if (muster) {
  const show = () => {
    const era = muster.elements.era.value
    const sides = [...muster.querySelectorAll('label[data-era] input')]
    const index = sides.findIndex(input => input.checked)
    for (const item of muster.querySelectorAll('[data-era]')) item.hidden = item.dataset.era !== era
    for (const input of sides) input.disabled = input.parentElement.hidden
    const pair = sides.filter(input => !input.disabled)
    if (index >= 0) pair[index % 2].checked = true
    const [you, them] = (pair[1].checked ? pair.reverse() : pair).map(input => input.value)
    for (const img of muster.querySelectorAll('[data-side]')) img.classList.toggle('on', img.dataset.side === (img.parentElement.classList.contains('them') ? them : you))
  }
  muster.addEventListener('change', show)
  window.addEventListener('pageshow', show)
  show()
}

const filter = document.getElementById('filter')
if (filter) {
  let side = ''
  const apply = () => {
    const cards = [...document.querySelectorAll('#open .duel-card')]
    if (cards.length < 2) side = '' // The filter itself is about to hide.
    for (const b of filter.children) b.setAttribute('aria-pressed', b.dataset.side === side)
    for (const c of cards) c.hidden = !!side && c.dataset.army !== side
    filter.hidden = cards.length < 2
  }
  filter.onclick = e => {
    if (e.target.dataset.side === undefined) return
    side = e.target.dataset.side
    apply()
  }
  apply()
  setInterval(async () => {
    if (document.hidden) return
    try {
      const page = await arena()
      if (page.getElementById('setup')) return location.replace('/connect')
      refresh(page, 'mine', 'open')
      apply()
    } catch {}
  }, 15000)
}

// Pairing happens in the terminal. Move on to the arena once it is done.
if (document.getElementById('setup')) setInterval(async () => {
  if (document.hidden) return
  try {
    const page = await arena()
    if (page.getElementById('v-arena')) location.replace('/connect')
    else refresh(page, 'mine')
  } catch {}
}, 4000)

function refresh(page, ...lists) {
  for (const id of lists) {
    const now = document.getElementById(id), next = page.getElementById(id)
    if (next && !now.contains(document.activeElement) && now.innerHTML !== next.innerHTML) now.replaceChildren(...next.children)
  }
  for (const id of lists) document.getElementById(id).closest('section').hidden = !document.getElementById(id).children.length
  const fire = document.getElementById('fire'), news = page.getElementById('fire')
  if (fire && news) fire.textContent = news.textContent
}

async function arena() {
  const reply = await fetch('/connect', {cache:'no-store'})
  if (!reply.ok) throw Error('Arena unavailable')
  return new DOMParser().parseFromString(await reply.text(), 'text/html')
}

if (document.body.dataset.battle) import('./battle.js')
