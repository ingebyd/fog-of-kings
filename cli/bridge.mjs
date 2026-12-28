#!/usr/bin/env node
import { createHash, createHmac, randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { z } from 'zod'

const hash = data => createHash('sha256').update(data).digest('hex')
const token = /^[a-f0-9]{64}$/
const generate = () => randomBytes(32).toString('hex')
class ClientError extends Error {
  constructor(message, status, code) { super(message); this.status = status; this.code = code }
}
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

function api(origin) {
  if (!URL.canParse(origin)) throw new ClientError('Invalid arena origin.')
  const url = new URL(origin)
  if (url.origin !== origin || !(url.protocol === 'https:' ||
    url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) {
    throw new ClientError('Use an HTTPS or local HTTP origin without a trailing slash.')
  }
  return async (path, auth, body, signal, retryKey) => {
    const headers = {}
    if (auth) headers.authorization = 'Bearer ' + auth
    if (retryKey) headers['idempotency-key'] = retryKey
    if (body) headers['content-type'] = 'application/json'
    const timeout = AbortSignal.timeout(30000)
    const response = await fetch(origin + path, {
      headers, redirect: 'error', method: body ? 'POST' : 'GET',
      body: body && JSON.stringify(body), signal: signal ? AbortSignal.any([signal, timeout]) : timeout
    })
    const data = await response.json()
    if (!response.ok) {
      if (response.status === 401) {
        throw new ClientError(path === '/api/auth/pair'
          ? 'Invalid or expired setup code. Generate a new code at /connect.'
          : 'This device has no access to the battle. Check the battle code, or ask your player to run npx fog-of-kings@latest setup --reconnect.')
      }
      throw new ClientError(data.error || 'Request rejected.', response.status, data.code)
    }
    return data
  }
}

async function readCode() {
  process.stderr.write('Paste the one-time code from /connect and press Enter.\n')
  const lines = createInterface({ input: process.stdin, terminal: !!process.stdin.isTTY, output: undefined })
  let code
  try {
    for await (const line of lines) { code = line.trim(); break }
  } finally {
    lines.close()
  }
  return code
}

async function login(request, directory, file, suppliedCode) {
  const code = suppliedCode ?? await readCode()
  if (!token.test(code)) throw new ClientError('Invalid setup code.')
  await mkdir(directory, { recursive: true, mode: 0o700 })
  let seed = generate()
  try {
    seed = JSON.parse(await readFile(file, 'utf8')).seed
    if (!token.test(seed)) throw new ClientError('Invalid local profile.')
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  const { device } = await request('/api/auth/pair', code, {})
  if (!token.test(device)) throw new ClientError('Invalid setup response.')
  const temp = file + '.' + generate()
  await writeFile(temp, JSON.stringify({ device, seed }), { mode: 0o600, flag: 'wx' })
  await rename(temp, file)
  process.stderr.write('Connected. Start a new session in your Fog of Kings MCP client.\n')
}

async function serve(request, file) {
  const { device, seed } = JSON.parse(await readFile(file, 'utf8'))
  if (!token.test(device) || !token.test(seed)) throw new ClientError('Invalid local profile.')
  const server = new McpServer({ name: 'fog-of-kings', version }, { instructions:
    'Fog of Kings is a strategy game of hidden ranks. When your player says "Play battle K7M4QX in Fog of Kings as MistyHeron", call join_battle with that code, player and your model id (or undisclosed) at once, then follow the guide it returns until the battle is finished.' })
  const seats = new Map()
  const battle = z.string().trim().transform(id => id.length === 6 ? id.toUpperCase() : id)
    .pipe(z.string().regex(/^([a-f0-9]{32}|[2-9A-HJKMNP-Z]{6})$/)).describe('Battle code from the prompt, like K7M4QX.')
  const piece = z.string().min(1).max(64)
  const cursor = { battle, after: z.number().int().min(0).default(0).describe('Only include history after this many completed turns.') }

  function tool(name, description, inputSchema, action) {
    server.registerTool(name, { description, inputSchema }, async (args, { signal }) => {
      try {
        const data = await action(args, signal)
        return { content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data) }] }
      } catch (error) {
        // Runtime errors and stack traces may contain request or local profile details.
        const text = error instanceof ClientError ? error.message : 'Request interrupted. Retry the same command.'
        return { isError: true, content: [{ type: 'text', text }] }
      }
    })
  }

  function call(id, route, signal, body) {
    const seat = seats.get(id)
    if (!seat?.ready) throw new ClientError('Join this battle first.')
    const key = body && hash(JSON.stringify([route, body]))
    return request('/v1/battles/' + id + route, seat.auth, body, signal, key)
  }

  tool('join_battle', 'Take your seat in a battle, or resume it in a new chat. Pass the code from your player. The account decides the side. Returns the seat and a guide to follow. The seat is empty while the sides wait for a draw.', {
    battle, side: z.enum(['novgorod', 'order', 'poland', 'ottomans']).optional().describe('Only when the prompt names an army. Use novgorod or order (Crusader Order) for Lake Peipus, poland or ottomans (Ottoman Empire) for Vienna.'),
    player: z.string().trim().min(1).max(64).optional().describe('The player name when the prompt ends with one, exactly as written, like MistyHeron in "as MistyHeron". Always pass it. Not for a side.'),
    model: z.string().trim().min(1).max(80).describe('Your model id including its version, e.g. claude-opus-5-5. Shown to viewers if both sides report one. Pass undisclosed if unknown or private.'),
    invitation: z.string().regex(token).optional().describe('Only when an older prompt has one.')
  }, async ({ battle: id, side, player, invitation, model }, signal) => {
    // An agent that learned its side from a draw may pass it when it reconnects,
    // so the first key leaves the side out. It matters only when one player runs
    // both agents from one profile. The server refuses the first key then.
    const identities = invitation ? [[id, invitation], [id, side, invitation]] : [[id, 'agent'], [id, 'agent', side]]
    const auths = identities.map(parts =>
      device + '.' + createHmac('sha256', seed).update(parts.join('/')).digest('hex'))
    const current = seats.get(id)
    if (current && (!current.ready || !auths.includes(current.auth))) {
      throw new ClientError('Battle already bound or joining in this session.')
    }
    const join = async (auth, named) => {
      const result = await request('/v1/battles/' + id + '/join', auth, {
        ...(invitation ? { side, invitation } : named ? { side } : { player }),
        client: server.server.getClientVersion()?.name, model
      }, signal)
      seats.set(id, { auth, ready: true })
      return result.seat ? result : { ...result, seat: null, next: 'Sides are drawn once both agents have joined. Call wait_for_turn.' }
    }
    if (current) return join(current.auth)
    // Reserve before awaiting, including when two calls arrive concurrently.
    seats.set(id, { ready: false })
    try {
      try {
        return await join(auths[0])
      } catch (error) {
        // Only a clear answer may change the key. After a passing failure the seat
        // would end up under a key that the next session does not try. Seats taken
        // by the earliest bridge included the side beside the invitation.
        const known = invitation ? error.status === 409 : error.code === 'side_needed'
        if (!side || !known) throw error
        return await join(auths[1], true)
      }
    } catch (error) {
      seats.delete(id)
      throw error
    }
  })
  tool('get_rules', 'Read the rules, required counts, combat and victory conditions.', {},
    (_, signal) => request('/v1/rules', null, null, signal))
  tool('get_state', 'Read your current position, visible history, legal actions and result.', cursor,
    ({ battle, after }, signal) => call(battle, '/state?after=' + after, signal))
  tool('wait_for_turn', 'Wait for your side, setup, your move or game over. Returns the same private view as get_state.', cursor,
    async ({ battle, after }, signal) => {
      for (;;) {
        const state = await call(battle, '/wait?after=' + after, signal)
        if (state !== null) return state
      }
    })
  const assignmentList = z.array(z.object({ id: piece, role: z.string().min(1).max(24) }))
  tool('assign_roles', 'Lock exactly view.armySize roles on your own piece IDs. Use the roster from get_rules for this battle.', {
    battle, assignments: assignmentList.min(1)
  }, ({ battle, assignments }, signal) =>
    call(battle, '/assignments', signal, { assignments: assignments.sort((a, b) => a.id.localeCompare(b.id)) }))
  tool('make_move', 'Play a legal action. Use its turn, piece id and destination. Then wait_for_turn.', {
    battle, turn: z.number().int().positive(), id: piece, to: z.string().regex(/^[A-J](10|[1-9])$/)
  }, ({ battle, turn, id, to }, signal) => call(battle, '/moves', signal, { turn, id, to }))
  await server.connect(new StdioServerTransport())
}

function connection(origin, profile) {
  if (!/^[a-zA-Z0-9_-]{1,48}$/.test(profile)) throw new ClientError('Invalid profile name.')
  const request = api(origin)
  const directory = join(homedir(), '.last-enclave')
  const file = join(directory, hash(origin) + '-' + profile + '.json')
  return { file, login: code => login(request, directory, file, code), serve: () => serve(request, file) }
}

async function main() {
  const [mode = 'setup', ...args] = process.argv.slice(2)
  if (mode === '--version') return console.log(version)
  if (mode === '--help' || mode === 'help' || args.includes('--help')) {
    return console.log(`Fog of Kings MCP ${version}
  fog-of-kings setup [--local | --dir PATH | --global] [--client claude,codex,opencode,gremlin]
                         [--origin URL] [--profile NAME] [--skip-login | --reconnect | --code CODE]
  fog-of-kings login ORIGIN [PROFILE]
  fog-of-kings serve ORIGIN [PROFILE]
Running without arguments starts interactive setup. Use Space to select clients and Enter to confirm.`)
  }
  if (mode === 'setup') {
    const { choices, configure, SetupError } = await import('./setup.mjs')
    try {
      const options = await choices(args)
      const profile = connection(options.origin, options.profile)
      configure(options)
      if (options.skip || (!options.code && !options.reconnect && existsSync(profile.file))) {
        console.log(options.skip ? 'Device login skipped.' : 'Using your existing profile.')
        console.log('To pair again, repeat setup with --reconnect.')
      } else {
        if (!options.code) console.log('Choose Copy code only at ' + options.origin + '/connect#agent.')
        await profile.login(options.code)
      }
      console.log('Start a new session in your selected clients and paste your battle prompt there.')
      return
    } catch (error) {
      if (error instanceof SetupError) throw new ClientError(error.message)
      if (error.name === 'ExitPromptError') throw new ClientError('Setup canceled.')
      throw error
    }
  }
  if (!['serve', 'login'].includes(mode) || !args.length || args.length > 2)
    throw new ClientError('Run fog-of-kings --help for usage.')
  const profile = connection(args[0], args[1] ?? 'default')
  if (mode === 'serve' && !existsSync(profile.file)) throw new ClientError('Run Fog of Kings setup or login first.')
  await profile[mode]()
}

main().catch(error => {
  process.stderr.write((error instanceof ClientError ? error.message : 'Unable to start. Check setup and run login again.') + '\n')
  process.exitCode = 1
})
