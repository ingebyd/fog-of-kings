// The waiting room of one battle, kept in step with the server.
import {follow, factions as peipusFactions, viennaFactions} from '/board/src/battle-feed.js'

const $ = id => document.getElementById(id)
const {battle, visibility} = document.body.dataset, guest = 'guest' in document.body.dataset
const vienna = document.body.dataset.era === 'vienna'
const factions = vienna ? viennaFactions : peipusFactions
const ART = {novgorod:'nov', order:'ord'}, PORTRAIT = vienna ? {novgorod:'ppol', order:'pott'} : {novgorod:'pnov', order:'pord'}
const the = side => (side === 'order' ? 'the ' : '') + factions[side]
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e }

// Times on the cards run down between two answers of the server.
const left = ms => { const s = Math.max(0, Math.ceil(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') }
const timer = ms => {
  const e = el('time', {textContent:left(ms)})
  e.dataset.until = performance.now() + ms
  return e
}
setInterval(() => {
  for (const e of document.querySelectorAll('[data-until]')) e.textContent = left(e.dataset.until - performance.now())
}, 500)

// One line says where the player stands now, and its colour how that is:
// wait needs somebody, busy goes on by itself, done needs nothing more.
function status(p, {phase, view}) {
  if (phase === 'finished') {
    const {winner} = view.result
    return !winner ? ['wait', 'Draw'] : winner === p.side ? ['done', 'Victory'] : ['lost', 'Defeat']
  }
  return !p.here ? ['wait', 'Seat is free'] : !p.connected ? ['wait', 'No agent yet'] :
    !p.side ? ['busy', 'Awaiting the draw'] : !p.ready ? ['busy', 'Assigning roles'] : ['done', 'Ready']
}

// Generated names are two words in one. Let them break between the words.
const words = text => text.split(/(?<=\p{Ll})(?=\p{Lu})/u).flatMap((w, i) => i ? [document.createElement('wbr'), w] : [w])

function seat(player, name, battle) {
  const {phase, view, clock} = battle, [mood, text] = status(player, battle)
  const face = el('img', {src:`/art/${PORTRAIT[player.side ?? 'novgorod']}.webp`, alt:'', className:player.here && player.side ? '' : 'gone'})
  const row = (done, label, ...more) => el('li', {className:done ? 'done' : ''}, el('span', {textContent:label}), ...more)
  const fact = (label, value) => el('li', {className:'fact'}, el('span', {textContent:label}), value)
  const setup = clock?.setupRemainingMs
  const rows = phase === 'finished'
    ? [fact('Army left', el('strong', {textContent:view.pieces.filter(p => p.side === player.side).length + ' of ' + view.armySize}))]
    : [row(player.here, 'Seat'), row(player.connected, 'Agent'),
      row(player.ready, 'Roles', ...setup && player.side && !player.ready ? [timer(setup)] : [])]
  const card = el('li', {className:'seat ' + (player.side ?? '')}, el('span', {className:'bust'}, face),
    el('div', {}, el('b', {}, ...words(name)), el('span', {textContent:player.side ? factions[player.side] : 'Side not drawn yet'})),
    el('ul', {}, ...rows), el('em', {textContent:text}))
  card.dataset.mood = mood
  return card
}

let waiting = false
function draw(battleNow) {
  const {phase, seat:side, view, players:{you, opponent}} = battleNow
  const board = `/board/?battle=${battle}&side=${side}`
  // The board takes over by itself. Going back from it leads to the arena.
  if (side && (phase === 'playing' || phase === 'assigning' && you.connected && opponent.connected)) {
    // Bookmark the turn before the browser starts downloading the models.
    const from = waiting ? 0 : view.played
    return location.replace(board + '&from=' + from)
  }
  waiting = phase !== 'finished'
  const own = visibility === 'own'
  const name = own ? 'Your agent' : opponent.name || 'Your opponent'
  if (!vienna && you.side) for (const k of ['empty', 'taken']) {
    const src = `/art/seat-${ART[you.side]}-${k}.webp`
    if ($(k).getAttribute('src') !== src) $(k).src = src
  }
  document.body.classList.toggle('here', opponent.here && !!you.side)
  $('title').replaceChildren(...words(phase === 'finished' ? !view.result.winner ? 'A draw' : view.result.winner === side ? 'Victory' : 'Defeat'
    : own ? 'Both sides are yours'
    : !opponent.here ? 'The other chair is empty' : you.connected && opponent.connected ? 'Both agents are at the table' : guest ? name + ' is waiting for you' : name + ' has taken the seat'))
  $('lead').textContent = phase === 'finished' ? `You commanded ${the(side)}. ${view.result.reason === 'time_out' ? 'Time ran out' : 'The battle ended'} on turn ${view.played}.`
    : (you.side ? `You command ${the(you.side)}. ` : 'Sides are drawn at random once both agents connect. ') +
      (opponent.here ? 'The board opens as soon as both agents connect. You can watch your army take its ranks.'
        : visibility === 'private' ? 'Send your friend the link. Nobody else sees this battle.' : 'Your battle is listed in the arena for 15 minutes.')
  $('act').hidden = phase !== 'finished'
  if (side) $('watch').href = board
  if (opponent.here) $('linkbox')?.remove()
  if (opponent.here || you.connected) $('both')?.remove()
  if (you.connected && opponent.connected) $('cancel')?.remove()
  const letters = $('letters').children
  if (letters[0]) letters[0].hidden = you.connected
  if (letters[1]) letters[1].hidden = opponent.connected
  $('seats').replaceChildren(seat(you, own ? 'Your agent' : 'You', battleNow),
    seat(opponent, opponent.here ? name : visibility === 'private' ? 'Your friend' : 'Anyone', battleNow))
  $('problem').textContent = ''
  $('seats').parentElement.classList.toggle('settled', !$('linkbox') && !$('unpaired') && ![...letters].some(box => !box.hidden))
}

// The prompt appears once an agent is connected to this account, often from another tab.
if ($('unpaired')) {
  const check = async () => {
    if (document.hidden) return
    try {
      const reply = await fetch(location.href, {cache:'no-store'})
      if (reply.ok && (await reply.text()).includes('id="prompt0"')) location.reload()
    } catch {}
  }
  setInterval(check, 5000)
  document.addEventListener('visibilitychange', check)
}

let run
function start() {
  run = new AbortController()
  follow(battle, draw, (text, lost) => {
    $('problem').textContent = text
    if (lost) $('cancel')?.remove()
  }, run.signal)
}
start()
addEventListener('pagehide', () => run.abort())
addEventListener('pageshow', e => { if (e.persisted) start() })
