// The rules page: plates, diagrams and the combat table. Its text is plain HTML,
// so search engines and agents can read it without running this.
import {ROLES, fight} from './rules.js'
import {plate, token} from './plates.js'
{
const $ = id => document.getElementById(id)

for (const el of document.querySelectorAll('[data-role]')) el.insertAdjacentHTML('afterbegin', plate(el.dataset.role))

// Diagram: a small board. Pieces are [column, row, side, role or ''], marks are [column, row, kind].
const board = (el, w, h, pieces, marks = [], extra = '') => {
  el.style.setProperty('--w', w); el.style.setProperty('--h', h)
  const at = (x, y) => `style="grid-area:${y}/${x}"`
  el.innerHTML = marks.map(([x, y, k]) => `<i class="${k}" ${at(x, y)}></i>`).join('') +
    pieces.map(([x, y, s, r]) => `<b class="${s}" ${at(x, y)}>${r ? token(r) : ''}</b>`).join('') + extra
}
const rank = (y, s) => Array.from({length:10}, (_, i) => [i + 1, y, s, ''])
board($('d-setup'), 10, 10, [...rank(1, 'ord'), ...rank(2, 'ord'), ...rank(3, 'ord'), ...rank(4, 'ord'), ...rank(7, 'nov'), ...rank(8, 'nov'), ...rank(9, 'nov'), ...rank(10, 'nov')], [],
  '<img src="art/ridge.webp" alt="" style="grid-area:5/3/7/5;height:84%"><img src="art/hole.webp" alt="" style="grid-area:5/7/7/9">')
board($('d-step'), 5, 5, [[3, 3, 'nov', 'Captain'], [3, 4, 'nov', 'Warrior'], [4, 3, 'ord', '']], [[3, 2, 'go'], [2, 3, 'go'], [4, 3, 'hit']])
board($('d-scout'), 5, 5, [[2, 5, 'nov', 'Scout'], [2, 1, 'ord', ''], [4, 5, 'nov', 'Major']], [[2, 4, 'go'], [2, 3, 'go'], [2, 2, 'go'], [2, 1, 'hit'], [1, 5, 'go'], [3, 5, 'go']])

board($('d-block'), 5, 5, [[2, 5, 'nov', 'Scout'], [2, 1, 'ord', '']], [[2, 4, 'go'], [1, 5, 'go'], [3, 5, 'go'], [4, 5, 'go'], [5, 5, 'go']],
  '<img src="art/hole.webp" alt="" style="grid-area:2/2/4/4">')

// The full table comes from the game's own combat function.
const all = Object.keys(ROLES), word = {win:'Win', lose:'Loss', tie:'Both', flag:'Win'}
$('matrix').innerHTML = `<thead><tr><th scope="col">Attacker</th>${all.map(d => `<th scope="col" class="ord" title="${d}">${token(d)}<span class="sr">${d}</span></th>`).join('')}</tr></thead><tbody>` +
  all.filter(r => ROLES[r]).map(a => `<tr><th scope="row">${a} ${ROLES[a]}</th>${all.map(d => `<td class="${fight(a, d)}">${word[fight(a, d)]}</td>`).join('')}</tr>`).join('') + '</tbody>'

}
