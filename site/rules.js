// Fog of Kings rules. Mirrors /rules.md, no DOM here.
export const ROLES = {
  Spy:1, Scout:2, Trapper:3, Warrior:4, Lieutenant:5, Captain:6,
  Major:7, Colonel:8, General:9, King:10, Trap:0, Flag:0
}
export const COUNT = {
  Spy:1, Scout:8, Trapper:5, Warrior:4, Lieutenant:4, Captain:4,
  Major:3, Colonel:2, General:1, King:1, Trap:6, Flag:1
}
export const COMPACT_COUNT = {
  Spy:1, Scout:2, Trapper:2, Warrior:2, Lieutenant:2, Captain:2,
  Major:2, Colonel:1, General:1, King:1, Trap:3, Flag:1
}
export const other = s => s === 'nov' ? 'ord' : 'nov'
export const name = (f, r) => 'ABCDEFGHIJ'[f - 1] + r
export const blocked = (f, r) => (r === 5 || r === 6) && [3, 4, 7, 8].includes(f)
const mobile = role => ROLES[role] > 0
const DIRS = [[0, 1], [0, -1], [1, 0], [-1, 0]]

// First matching row of the combat matrix.
export function fight(att, def) {
  if (def === 'Flag') return 'flag'
  if (def === 'Trap') return att === 'Trapper' ? 'win' : 'lose'
  if (att === 'Spy' && def === 'King') return 'win'
  const d = ROLES[att] - ROLES[def]
  return d > 0 ? 'win' : d < 0 ? 'lose' : 'tie'
}

const SAMPLE = [
  ['Trapper','Trap','Lieutenant','Trap','Spy','King','Flag','Trapper','Trap','Lieutenant'],
  ['Trap','Scout','Trap','Trapper','Scout','Lieutenant','Warrior','Scout','Trap','Captain'],
  ['Scout','Captain','Trapper','Major','Colonel','Scout','Trapper','Warrior','Lieutenant','Scout'],
  ['Scout','Warrior','Captain','Major','General','Colonel','Captain','Major','Warrior','Scout']
]
const shuffle = a => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.random() * (i + 1) | 0
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
// Practice armies have four ranks and a rear Flag. A guard can be trapped too.
export function reachesMidfield(rows) {
  const pending = [[rows[0].indexOf('Flag'), 0]]
  const seen = new Set()
  for (const [x, y] of pending) {
    const key = y * 10 + x
    if (!rows[y]?.[x] || rows[y][x] === 'Trap' || seen.has(key)) continue
    if (y === 3 && !blocked(x + 1, 5)) return true
    seen.add(key)
    for (const [dx, dy] of DIRS) pending.push([x + dx, y + dy])
  }
  return false
}

export function randomRows() {
  let rows
  do { rows = dealRows() } while (!reachesMidfield(rows))
  return rows
}

function dealRows() {
  const rows = Array.from({length:4}, () => Array(10).fill(null))
  const [rear, second] = rows
  const f = Math.random() * 10 | 0
  rear[f] = 'Flag'
  second[f] = 'Trap'
  // Reserve one neighboring square for a mobile guard, including in corners.
  const guard = f === 0 ? 1 : f === 9 ? 8 : f + (Math.random() < .5 ? 1 : -1)
  const rest = []
  for (const r in COUNT) if (mobile(r)) for (let i = 0; i < COUNT[r]; i++) rest.push(r)
  rear[guard] = shuffle(rest).pop()
  if (f > 0 && f < 9) rear[2*f-guard] = 'Trap'
  const free = shuffle(rear.map((x, i) => x ? -1 : i).filter(i => i >= 0))
  rear[free[0]] = 'Trap'
  rest.push(...Array(COUNT.Trap - 1 - rear.filter(x => x === 'Trap').length).fill('Trap'))
  shuffle(rest)
  return rows.map(row => row.map(x => x || rest.pop()))
}

export function newGame(novRows = SAMPLE) {
  const ord = randomRows(), pieces = []
  for (let f = 1; f <= 10; f++) for (let k = 0; k < 4; k++) {
    // k 0 is the rear rank. Equipment belongs to the slot, never to the role.
    const gear = k % 2 ? 'shield' : k ? 'spear' : null
    pieces.push({id:'nov' + name(f, k + 1), side:'nov', f, r:k + 1, role:novRows[k][f - 1], gear:gear || (f === 3 || f === 6 ? 'banner' : 'spear')})
    pieces.push({id:'ord' + name(f, 10 - k), side:'ord', f, r:10 - k, role:ord[k][f - 1], gear:gear || (f === 3 || f === 7 ? 'banner' : 'spear')})
  }
  for (const p of pieces) Object.assign(p, {alive:true, known:false, moved:false, scouted:false})
  const g = {pieces, turn:1, side:'nov', quiet:0, seen:{}, over:null}
  g.seen[key(g)] = 1
  return g
}
const key = g => g.side + g.pieces.filter(p => p.alive)
  .map(p => name(p.f, p.r) + p.side[0] + p.role).sort().join()

export const at = (g, f, r) => g.pieces.find(p => p.alive && p.f === f && p.r === r)

export function moves(g, p) {
  const out = []
  if (!p || !p.alive || !mobile(p.role)) return out
  for (const [df, dr] of DIRS) for (let n = 1; n < 10; n++) {
    const f = p.f + df * n, r = p.r + dr * n
    if (f < 1 || f > 10 || r < 1 || r > 10 || blocked(f, r)) break
    const q = at(g, f, r)
    if (q?.side === p.side) break
    out.push({f, r, hit:q?.id || null, n})
    if (q || p.role !== 'Scout') break
  }
  return out
}
export const allMoves = (g, side) => g.pieces
  .filter(p => p.alive && p.side === side).flatMap(p => moves(g, p).map(m => ({...m, id:p.id})))

export function apply(g, id, f, r) {
  const p = g.pieces.find(x => x.id === id), m = moves(g, p).find(x => x.f === f && x.r === r)
  if (g.over || p?.side !== g.side || !m) return null
  const from = {f:p.f, r:p.r}, q = m.hit && g.pieces.find(x => x.id === m.hit)
  const ev = {id, from, to:{f, r}, side:p.side, turn:g.turn, hit:m.hit, result:null}
  p.moved = true
  if (m.n > 1) p.scouted = true
  g.quiet++
  if (q) {
    p.known = q.known = true
    ev.result = fight(p.role, q.role)
    if (ev.result === 'lose' || ev.result === 'tie') p.alive = false
    if (ev.result !== 'lose') q.alive = false
    g.quiet = 0
  }
  if (p.alive) { p.f = f; p.r = r }
  g.side = other(g.side)
  g.turn++
  const k = key(g)
  g.seen[k] = (g.seen[k] || 0) + 1
  if (ev.result === 'flag') g.over = {win:p.side, why:'flag'}
  else if (!allMoves(g, g.side).length) g.over = {win:p.side, why:'stuck'}
  else if (g.seen[k] >= 3) g.over = {win:null, why:'repeat'}
  else if (g.quiet >= 80) g.over = {win:null, why:'quiet'}
  return ev
}

// Exact role odds for one piece, using only what its opponent has observed.
export function odds(g, q) {
  if (q.known) return {[q.role]:1}
  if (q.scouted) return {Scout:1}
  const left = {...COUNT}
  let still = 0
  for (const p of g.pieces) if (p.side === q.side) {
    if (p.known) left[p.role]--
    else if (p.scouted) left.Scout--
    else if (!p.moved) still++
  }
  const fixed = left.Trap + left.Flag
  let mob = 0
  for (const r in left) if (mobile(r)) mob += left[r]
  const out = {}, pm = q.moved ? 1 : 1 - fixed / still
  for (const r in left) {
    const v = mobile(r) ? (mob ? left[r] / mob * pm : 0) : q.moved ? 0 : left[r] / still
    if (v > 0) out[r] = v
  }
  return out
}
export function forecast(g, p, q) {
  const o = odds(g, q), s = {win:0, tie:0, lose:0}
  for (const r in o) { const x = fight(p.role, r); s[x === 'flag' ? 'win' : x] += o[r] }
  return s
}

// A small scripted bot. It reads odds(), never a hidden role.
const WORTH = {Spy:4, Scout:2, Trapper:5, Warrior:4, Lieutenant:5, Captain:6, Major:7.5, Colonel:9, General:11, King:14, Trap:3, Flag:200}
export function think(g) {
  const side = g.side, up = side === 'nov' ? 1 : -1
  const foes = g.pieces.filter(p => p.alive && p.side !== side)
  const threat = (p, f, r) => {
    let t = 0
    for (const q of foes) {
      if (Math.abs(q.f - f) + Math.abs(q.r - r) !== 1) continue
      const o = odds(g, q)
      for (const x in o) if (ROLES[x]) {
        const e = fight(x, p.role)
        if (e === 'win') t += o[x] * WORTH[p.role] * (q.known ? .8 : .25)
      }
    }
    return t
  }
  const pull = (p, f, r) => {
    let best = 0
    for (const q of foes) {
      const s = forecast(g, p, q), d = Math.abs(q.f - f) + Math.abs(q.r - r)
      const fl = odds(g, q).Flag || 0
      best = Math.max(best, (s.win * 3 - s.lose * 1.5 + fl * 12) / (d + 1))
    }
    return best
  }
  let top = null, score = -1e9
  for (const m of allMoves(g, side)) {
    const p = g.pieces.find(x => x.id === m.id)
    let v = Math.random() * .5
    if (m.hit) {
      const q = foes.find(x => x.id === m.hit), o = odds(g, q)
      for (const r in o) {
        const e = fight(p.role, r)
        v += o[r] * (e === 'lose' ? -WORTH[p.role] : e === 'tie' ? WORTH[r] - WORTH[p.role] : WORTH[r])
      }
      if (!q.known) v += 1.6 - ROLES[p.role] * .12
    } else {
      v += (m.r - p.r) * up * (p.role === 'Scout' ? .12 : .3)
      v += pull(p, m.f, m.r) - pull(p, p.f, p.r)
      if (p.last === name(m.f, m.r)) v -= 1.5
      if (p.role === 'King' || p.role === 'Spy') v -= .5
    }
    v += threat(p, p.f, p.r) - threat(p, m.f, m.r)
    if (v > score) { score = v; top = m }
  }
  if (top) { const p = g.pieces.find(x => x.id === top.id); p.last = name(p.f, p.r) }
  return top
}
