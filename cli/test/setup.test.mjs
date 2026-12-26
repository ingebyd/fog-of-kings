import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parse as toml } from 'smol-toml'
import { parse as jsonc } from 'jsonc-parser'
import { choices, register } from '../setup.mjs'

const entry = { command: '/path with spaces/node', args: ['/my folder/bridge.mjs', 'serve', 'https://game.fogofkings.com', 'default'] }
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'fog of kings '))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  return root
}
const read = path => readFileSync(path, 'utf8')

test('select several clients, reject conflicting scopes and invalid client names', async () => {
  const settings = await choices(['--global','--client','claude,codex','--client','codex,opencode,gremlin'])
  assert.deepEqual(settings.selected, ['claude','codex','opencode','gremlin'])
  assert.equal(settings.folder, null)
  assert.equal(settings.origin, entry.args[2])
  await assert.rejects(choices(['--global','--local','--client','codex']))
  await assert.rejects(choices(['--global','--client','unknown']))
  await assert.rejects(choices(['--local','--client','claude','--skip-login','--reconnect']))
})

test('one-time command keeps client selection and rejects unusable codes before installation', async () => {
  const args = ['--local','--client','claude,codex','--code']
  const code = '02'.repeat(32)
  const options = await choices([...args,code])
  assert.equal(options.code, code)
  assert.deepEqual(options.selected, ['claude','codex'])
  await assert.rejects(choices([...args,'bad']), /Invalid setup code/)
  await assert.rejects(choices([...args,code,'--skip-login']), /skip-login/)
})

test('local settings respect existing entries, comments, shared clients and repeated setup', t => {
  const dir = fixture(t)
  const codex = join(dir, '.codex', 'config.toml')
  const open = join(dir, 'opencode.jsonc')
  const shared = join(dir, '.mcp.json')
  mkdirSync(join(dir, '.codex'))
  writeFileSync(codex, '# keep\n[mcp_servers.other]\ncommand = "other"\n')
  writeFileSync(open, '{\n// keep\n"mcp":{"other":{"enabled":false},},\n}')
  writeFileSync(shared, '{"mcpServers":{"other":{"command":"other"}}}')
  const run = () => { for (const key of ['claude','codex','opencode','gremlin']) register(key,dir,entry) }
  run()
  const configs = () => [codex,open,shared].map(read)
  const before = configs()
  run()
  assert.deepEqual(configs(),before)
  assert.match(read(codex),/# keep/)
  assert.match(read(open),/\/\/ keep/)
  assert.equal(toml(read(codex)).mcp_servers.other.command,'other')
  assert.deepEqual(toml(read(codex)).mcp_servers['fog-of-kings'].args,entry.args)
  assert.equal(jsonc(read(open)).mcp.other.enabled,false)
  assert.deepEqual(jsonc(read(open)).mcp['fog-of-kings'].command,[entry.command,...entry.args])
  assert.equal(existsSync(join(dir,'opencode.json')),false)
  const servers = JSON.parse(read(shared)).mcpServers
  assert.deepEqual(servers['fog-of-kings'],entry)
  assert.equal(servers.other.command,'other')
})

test('OpenCode preserves an existing nested server configuration', t => {
  const dir = fixture(t)
  const file = join(dir, 'opencode.json')
  writeFileSync(file, '{"mcp":{"servers":{"other":{"disabled":true}}}}')
  register('opencode', dir, entry)
  register('opencode', dir, entry)
  const { mcp } = JSON.parse(read(file))
  assert.equal(mcp['fog-of-kings'], undefined)
  assert.equal(mcp.servers.other.disabled, true)
  assert.deepEqual(mcp.servers['fog-of-kings'], {
    type: 'local', command: [entry.command, ...entry.args], disabled: false
  })
})

test('conflicting servers and malformed settings are left intact', t => {
  const dir = fixture(t)
  for (const [id,file,data] of [
    ['codex','.codex/config.toml','[mcp_servers.fog-of-kings]\ncommand="other"'],
    ['opencode','opencode.json','{"mcp":[]}'],
    ['gremlin','.mcp.json','{"mcpServers":{"fog-of-kings":{"command":"other"}}}'],
    ['claude','.mcp.json','{"mcpServers":{},"mcpServers":{}}'],
    ['claude','.mcp.json','{"mcpServers":'],
  ]) {
    mkdirSync(join(dir,'.codex'),{recursive:true})
    const path=join(dir,file)
    writeFileSync(path,data)
    assert.throws(()=>register(id,dir,entry))
    assert.equal(read(path),data)
  }
})

test('global registrations use user scope, native Gremlin and isolated config paths', t => {
  const dir = fixture(t)
  const original = process.env
  process.env = { ...original, CODEX_HOME:join(dir,'codex'), XDG_CONFIG_HOME:dir, GREMLIN_HOME:dir }
  t.after(()=>{process.env=original})
  for (const key of ['gremlin','claude']) {
    const calls = []
    const fake = (client, args) => {
      assert.equal(client,key)
      calls.push(args)
      if (args[1] === '--help') return {status:0,stdout:'gremlin mcp add'}
      if (args[1] === 'get') return {status:1,stdout:''}
      return {status:0}
    }
    register(key,null,entry,fake)
    assert.deepEqual(calls.at(-1),['mcp','add',...(key==='claude'?['--scope','user']:[]),'fog-of-kings','--',entry.command,...entry.args])
    const conflict = (_,args) => {
      assert.notEqual(args[1],'add')
      return {status:0,stdout:args[1]==='--help'?'gremlin mcp add':'other server'}
    }
    assert.throws(()=>register(key,null,entry,conflict),/unchanged/)
  }
  register('opencode',null,entry,assert.fail)
  register('codex',null,entry,assert.fail)
  assert(existsSync(join(dir,'opencode','opencode.json')))
  assert(existsSync(join(dir,'codex','config.toml')))
  writeFileSync(join(dir,'config.json'),'{"other":true}')
  register('gremlin',null,entry,()=>({status:1}))
  assert.deepEqual(JSON.parse(read(join(dir,'config.json'))).mcpServers['fog-of-kings'],entry)
})
