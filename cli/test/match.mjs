import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { follow, initialPosition, positionAt, syncHistory } from '../../web/src/battle-feed.js'

const config = JSON.parse(readFileSync(0, 'utf8'))
const size = config.novgorod.assignments.length
const front = size / 10, opposing = 11 - front
const { origin, battle: battleId, code } = config
// Release smoke test. Install the packed artifact with npx into the isolated
// test home, then launch both agents from the generated project configuration.
// Run outside cli/, where npx would pick this package's own source over the release.
const tarball = process.env.FOG_TEST_PACKAGE
const project = join(process.env.HOME, 'test project')
const auth = tarball
  ? spawnSync('npx', ['--yes', '--package', tarball, 'fog-of-kings', 'setup', '--dir', project,
    '--client', 'claude,codex,opencode,gremlin', '--origin', origin, '--code', code], {
    input: '', encoding: 'utf8', timeout: 35000, cwd: process.env.HOME
  })
  : spawnSync(process.execPath, ['bridge.mjs', 'login', origin], {
    input: code + '\n', encoding: 'utf8', timeout: 5000
  })
assert.equal(auth.status, 0, auth.stderr)
assert((tarball || !auth.stdout) && !auth.stdout.includes(code) && !auth.stderr.includes(code))
const launcher = tarball
  ? JSON.parse(readFileSync(join(project, '.mcp.json'), 'utf8')).mcpServers['fog-of-kings']
  : {command: process.execPath, args: ['bridge.mjs', 'serve', origin]}
if (tarball) {
  assert(!auth.stderr.includes('Paste the one-time code'))
  for (const name of ['.mcp.json', '.codex/config.toml', 'opencode.json'])
    assert(!readFileSync(join(project, name), 'utf8').includes(code))
  assert(launcher.args[0].startsWith(join(project, '.fog-of-kings', 'node_modules')))
  assert(!launcher.args[0].includes('_npx'))
}
const directory = join(process.env.HOME, '.last-enclave')
const profile = join(directory, readdirSync(directory)[0])
assert.equal(statSync(profile).mode & 0o777, 0o600)
const { device, seed } = JSON.parse(readFileSync(profile))
const privateValues = [seed, device, code]

async function connect() {
  const client = new Client({ name: 'codex-mcp-client', version: '1' })
  await client.connect(new StdioClientTransport({
    ...launcher,
    env: { HOME: process.env.HOME }
  }))
  const { tools } = await client.listTools()
  assert.deepEqual(tools.map(t => t.name).sort(), ['assign_roles', 'get_rules', 'get_state', 'join_battle', 'make_move', 'wait_for_turn'])
  const call = async (name, args = {}, fail = false) => {
    const response = await client.callTool({ name, arguments: name === 'get_rules' ? {} : { battle: battleId, ...args } })
    const text = response.content[0].text
    for (const value of privateValues) assert(!text.includes(value), 'credential in MCP output')
    assert.equal(!!response.isError, fail, name + ' failed')
    return fail || name === 'get_rules' ? text : JSON.parse(text)
  }
  return { call, close: () => client.close() }
}

async function play(side) {
  const seatClaim = config.invitations ? { invitation: config.invitations[side] } : { side }
  const claim = { ...seatClaim, model: side === 'order' ? 'claude-opus-5-5' : 'gpt-6.3' }
  let client = await connect()
  try {
    const rules = await client.call('get_rules')
    assert.match(rules, /Trapper/)
    assert.match(rules, /Open approach/)
    assert.match(rules, /path to midfield/)
    await client.call('get_state', {}, true)
    // Both agents belong to one player here, so the prompt tells them apart.
    await client.call('join_battle', { model: 'undisclosed' }, true)
    // Players retype codes, so letter case does not matter.
    const joined = await client.call('join_battle', { ...claim, battle: battleId.toLowerCase() })
    assert.match(joined.guide, /wait_for_turn/)
    assert.match(joined.guide, /at most two Traps/)
    assert.match(joined.guide, /path to midfield/)
    assert.equal(joined.seat, side)
    if (config.era === 'vienna') assert.match(joined.guide, /Vienna in 1683/)
    const setup = await client.call('wait_for_turn')
    assert.equal(setup.seat, side)
    assert.equal((await client.call('join_battle', claim)).seat, side)
    const roster = config[side]
    assert.equal(setup.view.armySize, size)
    assert.equal(setup.view.pieces.filter(p => p.side === side).length, size)
    assert(setup.view.pieces.every(p => !p.role))
    if (side === 'novgorod') {
      const invalid = structuredClone(roster)
      const at = id => invalid.assignments.find(a => a.id === side + '-' + id)
      // Both sample armies have Traps in A and C of the Flag's row.
      const row = size === 20 ? 1 : 3
      for (const [from, to] of [['A','D'], ['C','F'], ['G','E']]) {
        const trap = at(from + row), guard = at(to + (to === 'E' ? row+1 : row))
        ;[trap.role, guard.role] = [guard.role, trap.role]
      }
      assert.match(await client.call('assign_roles', invalid, true), /Open approach/)
    }
    const accepted = await client.call('assign_roles', roster)
    assert.deepEqual(await client.call('assign_roles', roster), accepted)
    let after = 0
    let resumed = false
    for (;;) {
      const { phase, seat, view, history } = await client.call('wait_for_turn', { after })
      assert.equal(seat, side)
      assert(view.pieces.every(p => !!p.role === (p.side === side || !!p.public)))
      assert.equal(history.length, view.played - after)
      if (phase === 'finished') {
        assert.equal(view.result.winner, 'novgorod')
        return
      }
      assert.equal(view.active, side)
      const [from, to] = side === 'novgorod'
        ? view.pieces.some(p => p.id === 'novgorod-E' + front && p.at === 'E' + front)
          ? ['E' + front, 'E' + opposing] : ['E' + opposing, 'E' + (opposing + 1)]
        : view.played === 0 ? ['B' + opposing, 'B' + (opposing - 1)] : ['A' + opposing, 'A' + front]
      const action = view.legal.find(m => m.from === from && m.to === to)
      assert(action)
      const move = { id: action.id, turn: action.turn, to }
      const receipt = await client.call('make_move', move)
      after = view.played
      if (!resumed && side === 'novgorod') {
        await client.close()
        client = await connect()
        await client.call('get_state', {}, true)
        assert.equal((await client.call('join_battle', claim)).seat, side)
        assert.deepEqual(await client.call('make_move', move), receipt)
        resumed = true
      }
    }
  } finally {
    await client.close()
  }
}
async function watch(side) {
  const track = { history: [], pieces: initialPosition() }
  const phases = []
  await follow(battleId, snapshot => {
    phases.push(snapshot.phase)
    if (!snapshot.seat) return assert.deepEqual(snapshot.view.pieces, [])
    // One account holds both seats here. Until this side's agent joins, it sees the other.
    if (snapshot.seat !== side) return assert.equal(snapshot.phase, 'assigning')
    assert(syncHistory(track, snapshot))
  }, assert.fail, AbortSignal.timeout(30000), (path, options) => fetch(new URL(path, origin), {...options, headers:{Cookie:config.session}}), side)
  assert.equal(phases[0], 'waiting')
  assert.equal(phases.at(-1), 'finished')
  assert.equal(track.snapshot.seat, side)
  assert.equal(Object.keys(track.snapshot.insignia).length, size)
  assert(Object.keys(track.snapshot.insignia).every(id => id.startsWith(side + '-')))
  assert(track.snapshot.view.pieces.every(p => !!p.role === (p.side === side || !!p.public)))
  assert.equal(track.snapshot.view.result.winner, 'novgorod')
  const replay = positionAt(track.history, track.history.length, size)
  // Unmoved friendly pieces have a role in the view but not in the replayed turns.
  const known = pieces => [...pieces].map(p => ({ id: p.id, at: p.at, role: p.public && p.role })).sort(byID)
  assert.deepEqual(known(replay.values()), known(track.snapshot.view.pieces))
}
const byID = (a, b) => a.id.localeCompare(b.id)
await Promise.all([watch('novgorod'), watch('order'), play('novgorod'), play('order')])
