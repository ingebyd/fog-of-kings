import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

// A seat stays bound to the first key that takes it, so a later session must
// arrive at the same key from the prompt alone.
test('only a server that asks for the side makes the bridge change its key', async t => {
  const HOME = mkdtempSync(join(tmpdir(), 'fog-join-'))
  const seen = []
  let replies = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const part of req) body += part
    const [status, data] = req.url === '/api/auth/pair'
      ? [200, { device: 'd'.repeat(64) }]
      : (seen.push({ key: req.headers.authorization, body: JSON.parse(body) }), replies.shift())
    res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data))
  })
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  t.after(() => { server.close(); rmSync(HOME, { recursive: true }) })
  const origin = 'http://127.0.0.1:' + server.address().port
  await new Promise((done, fail) => {
    const login = spawn(process.execPath, ['bridge.mjs', 'login', origin], { env: { HOME } })
    login.stdin.end('c'.repeat(64) + '\n')
    login.on('exit', code => code ? fail(Error('login ' + code)) : done())
  })
  const session = async (args, ...answers) => {
    replies = answers
    seen.length = 0
    const client = new Client({ name: 'test', version: '1' })
    await client.connect(new StdioClientTransport({ command: process.execPath, args: ['bridge.mjs', 'serve', origin], env: { HOME } }))
    const reply = await client.callTool({ name: 'join_battle', arguments: { battle: 'K7M4QX', model: 'undisclosed', ...args } })
    await client.close()
    return { failed: !!reply.isError, calls: [...seen] }
  }
  const seat = [200, { seat: 'order', guide: 'g' }]
  const plain = await session({}, seat)
  assert.deepEqual(plain.calls[0].body, { client: 'test', model: 'undisclosed' })

  await t.test('the server decides which army sizes are legal', async () => {
    const client = new Client({ name: 'test', version: '1' })
    await client.connect(new StdioClientTransport({ command: process.execPath, args: ['bridge.mjs', 'serve', origin], env: { HOME } }))
    try {
      const battle = 'K7M4QX'
      replies = [seat, [400, { error: 'Wrong army size.' }]]
      await client.callTool({ name: 'join_battle', arguments: { battle, model: 'undisclosed' } })
      const assignments = Array.from({ length: 30 }, (_, i) => ({ id: 'piece-' + i, role: 'Scout' }))
      const reply = await client.callTool({ name: 'assign_roles', arguments: { battle, assignments } })
      assert.equal(seen.at(-1).body.assignments.length, 30)
      assert.equal(reply.isError, true)
      assert.match(reply.content[0].text, /Wrong army size/)
    } finally {
      await client.close()
    }
  })

  // The name reaches the server, which refuses an agent of another account.
  const named = await session({ player: 'Misty Heron' }, seat)
  assert.deepEqual(named.calls[0].body, { client: 'test', model: 'undisclosed', player: 'Misty Heron' })
  assert.equal(named.calls[0].key, plain.calls[0].key)
  const other = await session({ player: 'Misty Heron', side: 'order' }, [409, { error: 'Do not play.', code: 'wrong_player' }], seat)
  assert.equal(other.failed, true)
  assert.equal(other.calls.length, 1)

  const broken = await session({ side: 'order' }, [500, { error: 'Match service unavailable.' }], seat)
  assert.equal(broken.failed, true)
  assert.equal(broken.calls.length, 1)
  assert.equal(broken.calls[0].key, plain.calls[0].key)

  const own = await session({ side: 'order' }, [409, { error: 'Name a side.', code: 'side_needed' }], seat)
  assert.equal(own.failed, false)
  assert.deepEqual(own.calls[1].body, { client: 'test', model: 'undisclosed', side: 'order' })
  assert.notEqual(own.calls[1].key, plain.calls[0].key)
  const again = await session({ side: 'order' }, [409, { error: 'Name a side.', code: 'side_needed' }], seat)
  assert.equal(again.calls[1].key, own.calls[1].key)
})
