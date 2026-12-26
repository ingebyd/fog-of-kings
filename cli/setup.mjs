import { spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { parseArgs, isDeepStrictEqual } from 'node:util'
import checkbox from '@inquirer/checkbox'
import select from '@inquirer/select'
import input from '@inquirer/input'
import { applyEdits, modify, parseTree, getNodeValue } from 'jsonc-parser'
import { parse as toml } from 'smol-toml'

const name = 'fog-of-kings'
const clients = { claude: 'Claude Code', codex: 'Codex', opencode: 'OpenCode', gremlin: 'Code Gremlin' }
const here = import.meta.dirname
const pkg = JSON.parse(readFileSync(join(here, 'package.json'), 'utf8'))
export class SetupError extends Error {}
function fail(message) { throw new SetupError(message) }

export async function choices(args) {
  let options
  try {
    options = parseArgs({ args, options: {
      local: { type: 'boolean' }, global: { type: 'boolean' }, dir: { type: 'string' },
      client: { type: 'string', multiple: true }, origin: { type: 'string' }, code: { type: 'string' },
      profile: { type: 'string' }, 'skip-login': { type: 'boolean' }, reconnect: { type: 'boolean' }
    } }).values
  } catch { fail('Invalid setup options. Run fog-of-kings --help.') }
  if (options.global && (options.local || options.dir !== undefined)) fail('Choose either --local or --global.')
  if (options.reconnect && options['skip-login']) fail('Choose --reconnect or --skip-login.')
  if (options.code !== undefined) {
    if (!/^[a-f0-9]{64}$/.test(options.code)) fail('Invalid setup code. Copy the full command from the arena.')
    if (options['skip-login']) fail('Choose --code or --skip-login.')
  }
  if (options.dir !== undefined && !options.dir.trim()) fail('Choose a project folder.')
  const interactive = process.stdin.isTTY && process.stdout.isTTY
  let scope = options.global ? 'global' : options.local || options.dir ? 'local' : ''
  if (!interactive && (!scope || !options.client)) fail('Specify --local or --global and --client in a non-interactive terminal.')
  if (!scope) scope = await select({ message: 'Where should Fog of Kings be installed?', choices: [
    { name: 'Local to a project folder', value: 'local' },
    { name: 'Global for this user', value: 'global' }
  ] })
  const local = scope === 'local'
  const path = local ? options.dir ?? (interactive && !options.local
    ? await input({ message: 'Project folder', default: process.cwd(), validate: v => !!v.trim() }) : '.') : null
  const folder = path && resolve(path.replace(/^~(?=\/|$)/, () => homedir()))
  if (local && !options.client) console.log('Claude Code and Code Gremlin share the project .mcp.json. Both can discover this entry.')
  const selected = options.client?.flatMap(value => value.split(',')) ?? await checkbox({
    message: 'Select your MCP clients', required: true,
    choices: Object.entries(clients).map(([value, name]) => ({ name, value }))
  })
  if (!selected.length || selected.some(key => !Object.hasOwn(clients, key))) fail('Use claude, codex, opencode or gremlin.')
  return { folder, selected: [...new Set(selected)], origin: options.origin ?? 'https://game.fogofkings.com',
    profile: options.profile ?? 'default', code: options.code, skip: options['skip-login'], reconnect: options.reconnect }
}

// Install exactly the code being run, including when trying an unpublished
// tarball. Never write an _npx cache path into a client configuration.
function npm(cwd, args) {
  const cli = process.env.npm_execpath?.replace(/npx-cli\.js$/, 'npm-cli.js') ||
    join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')
  const useNode = /[\\/]npm-cli\.js$/.test(cli) && existsSync(cli)
  if (!useNode && process.platform === 'win32') fail('Start setup with npx so it can locate npm.')
  const result = spawnSync(useNode ? process.execPath : 'npm', useNode ? [cli, ...args] : args, {
    cwd, encoding: 'utf8', timeout: 180000
  })
  if (result.status !== 0) fail('npm ' + args[0] + ' failed. Check npm permissions and connectivity, or try --local.')
  return result.stdout.trim()
}

function directory(path) {
  mkdirSync(path, { recursive: true, mode: 0o700 })
  if (!lstatSync(path).isDirectory()) fail('Expected a regular directory at ' + path)
}

export function install(folder) {
  const prefix = folder && join(folder, '.fog-of-kings')
  if (prefix) directory(prefix)
  const temp = mkdtempSync(join(tmpdir(), 'fog-of-kings-'))
  try {
    const root = prefix ? join(prefix, 'node_modules') : npm(temp, ['root', '--global'])
    const target = join(root, pkg.name)
    const bridge = join(target, 'bridge.mjs')
    if (resolve(here) === resolve(target)) return bridge
    if (prefix) {
      if (existsSync(join(prefix, 'package.json'))) fail('Choose a folder without an existing .fog-of-kings/package.json.')
      directory(root)
      const ignore = join(prefix, '.gitignore')
      if (!existsSync(ignore)) writeFileSync(ignore, '*\n', { flag: 'wx', mode: 0o600 })
    }
    npm(here, ['pack', '--ignore-scripts', '--silent', '--pack-destination', temp])
    npm(temp, ['install', ...(prefix ? ['--prefix', prefix, '--no-save', '--package-lock=false'] : ['--global']),
      '--ignore-scripts', '--no-fund', '--no-audit', './' + pkg.name + '-' + pkg.version + '.tgz'])
    if (!existsSync(bridge)) fail('npm did not install the MCP server in ' + target)
    return bridge
  } finally { rmSync(temp, { recursive: true, force: true }) }
}

function json(text, file) {
  const errors = []
  const tree = parseTree(text, errors, { allowTrailingComma: true })
  if (errors.length || tree?.type !== 'object') fail('Invalid settings in ' + file)
  function check(node) {
    if (node.type === 'object') {
      const keys = node.children.map(p => p.children[0].value)
      if (new Set(keys).size !== keys.length) fail('Duplicate settings in ' + file)
    }
    node.children?.forEach(check)
  }
  check(tree)
  return getNodeValue(tree)
}

// Preserve comments, ordering and unrelated servers, including JSONC and TOML.
function edit(file, section, entry) {
  const isToml = section === 'mcp_servers'
  const before = existsSync(file) ? readFileSync(file, 'utf8') : undefined
  const text = before ?? (isToml ? '' : '{}\n')
  const parse = value => isToml ? toml(value) : json(value, file)
  let servers = parse(text)[section]
  const path = [section]
  if (section === 'mcp' && servers?.servers && !servers.servers.type) {
    if (Object.hasOwn(servers, name)) fail('Conflicting MCP settings in ' + file)
    path.push('servers')
    servers = servers.servers
    entry = { type: 'local', command: entry.command, disabled: false }
  }
  if (servers !== undefined && (!servers || typeof servers !== 'object' || Array.isArray(servers))) fail('Invalid MCP section in ' + file)
  if (servers && Object.hasOwn(servers, name)) {
    if (isDeepStrictEqual({...servers[name]}, entry)) return
    fail('Existing fog-of-kings entry left unchanged in ' + file)
  }
  const next = isToml
    ? text + '\n[mcp_servers.fog-of-kings]\ncommand = ' + JSON.stringify(entry.command) + '\nargs = ' + JSON.stringify(entry.args) + '\n'
    : applyEdits(text, modify(text, [...path, name], entry, { formattingOptions: { insertSpaces: true, tabSize: 2 } }))
  const saved = path.reduce((obj, key) => obj?.[key], parse(next))
  if (!isDeepStrictEqual({...saved?.[name]}, entry)) fail('Cannot safely update ' + file)
  directory(dirname(file))
  if (existsSync(file) && (!lstatSync(file).isFile() || readFileSync(file, 'utf8') !== before)) fail('Settings changed or linked: ' + file)
  const temp = file + '.' + randomUUID()
  try {
    writeFileSync(temp, next, { flag: 'wx', mode: 0o600 })
    renameSync(temp, file)
  } finally { rmSync(temp, { force: true }) }
}

function native(client, entry, runCLI) {
  const run = args => runCLI(client, ['mcp', ...args], { encoding: 'utf8', timeout: 20000 })
  if (client === 'gremlin') {
    const help = run(['--help'])
    if (help.status !== 0 || !help.stdout.includes('gremlin mcp add')) {
      const file = join(process.env.GREMLIN_HOME || join(homedir(), '.code-gremlin'), 'config.json')
      if (!existsSync(file)) fail('Install the Code Gremlin CLI or use a project folder.')
      return edit(file, 'mcpServers', entry)
    }
  }
  const prev = run(['get', name])
  if (prev.status === 0) {
    if ((client !== 'claude' || /scope:\s*user/i.test(prev.stdout)) &&
        [entry.command, ...entry.args].every(arg => prev.stdout.includes(arg))) return
    fail('An existing fog-of-kings server was left unchanged. Check ' + client + ' mcp get fog-of-kings.')
  }
  const scope = client === 'claude' ? ['--scope', 'user'] : []
  if (prev.status !== 1 || run(['add', ...scope, name, '--', entry.command, ...entry.args]).status !== 0)
    fail('Check the ' + client + ' CLI and its MCP settings.')
}

export function register(client, folder, entry, runCLI = spawnSync) {
  if (client === 'codex') {
    const dir = folder ? join(folder, '.codex') : process.env.CODEX_HOME || join(homedir(), '.codex')
    return edit(join(dir, 'config.toml'), 'mcp_servers', entry)
  }
  if (client === 'opencode') {
    const dir = folder || join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'opencode')
    const file = join(dir, 'opencode.json')
    if (existsSync(file) && existsSync(file + 'c')) fail('Both opencode.json and opencode.jsonc exist. Choose one settings file first.')
    return edit(existsSync(file + 'c') ? file + 'c' : file, 'mcp', { type: 'local', command: [entry.command, ...entry.args], enabled: true })
  }
  if (folder) return edit(join(folder, '.mcp.json'), 'mcpServers', entry)
  return native(client, entry, runCLI)
}

export function configure({folder, selected, origin, profile}) {
  console.log('Installing Fog of Kings in ' + (folder || 'the global npm prefix') + '...')
  const bridge = install(folder)
  const entry = { command: process.execPath, args: [bridge, 'serve', origin, profile] }
  const failed = []
  for (const id of selected) {
    try {
      register(id, folder, entry)
      console.log(clients[id] + ' configured.')
    } catch (error) {
      failed.push(id)
      console.error(clients[id] + ': ' + (error instanceof SetupError ? error.message : 'Check file permissions and configuration syntax.'))
    }
  }
  if (failed.length) fail('Setup incomplete for ' + failed.join(', ') + '. Fix those clients and rerun setup.')
}
