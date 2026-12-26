import test from 'node:test'
import assert from 'node:assert/strict'
import {unitTypes,sampleRows,portraits} from '../src/unit-types.js'

test('ranks 4 to 9 use one to three chevrons with a diamond for senior ranks',()=>{
  for(const {strength,path} of unitTypes.slice(3,9)){
    const shapes=path.split(' M')
    if(strength>=7)assert.match(shapes.pop(),/^50 /)
    assert.equal(shapes.length,(strength-4)%3+1)
    for(const chevron of shapes)assert.match(chevron,/^M?4 .* 96 .*V.*L50 .* 4 .*Z$/)
  }
})

test('all Trappers retain strength 3 and their own mark, distinct from the trap',()=>{
  const trappers=sampleRows.flat().filter(unit=>unit.name==='Trapper')
  assert.equal(trappers.length,5)
  for(const unit of trappers){
    assert.equal(unit.strength,3)
    assert.equal(unit.ability,'Disarms traps')
    assert.notEqual(unit.path,unitTypes.find(piece=>piece.name==='Trap').path)
  }
})

test('the ten ranks and two special pieces each have a distinct mark',()=>{
  assert.deepEqual(unitTypes.map(unit=>unit.strength),[1,2,3,4,5,6,7,8,9,10,null,null])
  assert.deepEqual(unitTypes.slice(-2).map(unit=>unit.name),['Trap','Flag'])
  assert.equal(new Set(unitTypes.map(unit=>unit.path)).size,12)
  assert.equal(new Set(unitTypes.map(unit=>unit.name)).size,12)
  assert.ok(unitTypes.every(unit=>unit.path.startsWith('M') && unit.path.endsWith('Z')))
})

test('the formation shows every insignia, one flag and six traps',()=>{
  assert.deepEqual(sampleRows.map(row=>row.length),[10,10,10,10])
  const units=sampleRows.flat()
  assert.deepEqual(units.filter(unit=>unit.strength===10).map(unit=>unit.name),['King'])
  assert.deepEqual(new Set(units),new Set(unitTypes))
  assert.equal(units.filter(unit=>unit.name==='Flag').length,1)
  assert.equal(units.filter(unit=>unit.name==='Trap').length,6)
  assert.deepEqual(portraits.map(unit=>unit.strength),[1,2,3,4,9,10,8,5,6,7])
})

test('the written rules agree with the rule module',async()=>{
  const {ROLES,COUNT,COMPACT_COUNT,fight}=await import('../../site/rules.js')
  const {readFileSync}=await import('node:fs')
  const page=readFileSync(new URL('../../site/rules.html',import.meta.url),'utf8')
  for(const r of Object.keys(ROLES))assert.ok(page.includes(`<b>${r}</b><span>${COMPACT_COUNT[r]} / ${COUNT[r]} per army</span>`),r)
  const says={win:'Attacker wins and takes',lose:'Attacker falls',tie:'Both fall',flag:'Attacker wins the battle'}
  const fights=[...page.matchAll(/class="nov" data-role="(\w+)".*class="ord" data-role="(\w+)".*<p>(.*)<\/p>/g)]
  assert.equal(fights.length,8)
  for(const [,a,d,text] of fights)assert.ok(text.startsWith(says[fight(a,d)]),`${a} attacks ${d}`)
})

test('practice armies leave a route past guards to an open midfield file',async()=>{
  const {randomRows,reachesMidfield}=await import('../../site/rules.js')
  const rows=Array.from({length:4},()=>Array(10).fill('Warrior'))
  rows[0].splice(0,4,'Trap','Warrior','Flag','Trap')
  rows[1][1]=rows[1][2]='Trap'
  assert.equal(reachesMidfield(rows),false)
  rows[1][1]='Warrior'
  assert.equal(reachesMidfield(rows),true)
  for(let i=0;i<100;i++)assert.ok(reachesMidfield(randomRows()))
})

test('the preview and practice game use the same full roster as the rulebook',async()=>{
  const {COUNT,COMPACT_COUNT,newGame,allMoves,randomRows}=await import('../../site/rules.js')
  const tally=names=>names.reduce((n,k)=>{n[k]=(n[k]??0)+1;return n},{})
  assert.deepEqual(tally(sampleRows.flat().map(u=>u.name)),COUNT)
  assert.equal(Object.values(COMPACT_COUNT).reduce((a,b)=>a+b),20)
  for(const rows of [undefined,randomRows()]){
    const g=newGame(rows)
    for(const side of ['nov','ord']){
      const army=g.pieces.filter(p=>p.side===side)
      assert.deepEqual(tally(army.map(p=>p.role)),COUNT)
      const flag=army.find(p=>p.role==='Flag')
      const adjacent=army.filter(p=>Math.abs(p.r-flag.r)+Math.abs(p.f-flag.f)===1)
      assert.ok(adjacent.some(p=>p.role!=='Trap'))
      assert.ok(adjacent.filter(p=>p.role==='Trap').length<=2)
      assert.equal(army.filter(p=>p.gear==='banner').length,2)
      assert.ok(allMoves(g,side).length)
    }
  }
})
