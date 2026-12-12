// End-to-end loop against a local GitHub API stub: /vault backup → list →
// restore --yes → tamper detection. The stub (node:http) implements the exact
// REST surface gh.ts uses (/user, repo create/get, Contents GET/PUT); the
// plugin is pointed at it through $DSH_VAULT_GITHUB_API (the env override this
// suite exercises) so no request ever reaches api.github.com. DSH_HOME points
// at a scratch fixture so the restore write-back never touches a real home,
// and the fixture carries no profiles/ — reinstallProfiles stays a no-op and
// never spawns the dsh CLI.

import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../lib/index.js'
import { resolveApiBase } from '../lib/gh.js'
import { vaultMachineName } from '../lib/paths.js'

let failed = 0
let passed = 0
const check = async (name, fn) => {
  try {
    await fn()
    passed += 1
    console.log(`PASS ${name}`)
  } catch (error) {
    failed += 1
    console.error(`FAIL ${name}: ${error.message}`)
  }
}

// ---------------------------------------------------------------------------
// GitHub API stub: in-memory contents store over the REST surface gh.ts talks to.
// ---------------------------------------------------------------------------

const TOKEN = 'e2e-test-token'

function createStub() {
  const state = {
    repoExists: false,
    /** contents path → { content: base64, sha } */
    files: new Map(),
    requests: [],
  }

  const server = createServer((req, res) => {
    const chunks = []
    req.on('data', (c) => chunks.push(c))
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://stub.local')
      const segments = url.pathname.split('/').filter((s) => s !== '').map(decodeURIComponent)
      const body = Buffer.concat(chunks).toString('utf8')
      state.requests.push({ method: req.method, path: url.pathname })

      const reply = (status, json) => {
        res.writeHead(status, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(json))
      }

      if (req.headers.authorization !== `Bearer ${TOKEN}`) return reply(401, { message: 'Bad credentials' })

      // GET /user
      if (req.method === 'GET' && segments[0] === 'user' && segments.length === 1) {
        return reply(200, { login: 'e2e-user' })
      }
      // GET /repos/:owner/:repo
      if (req.method === 'GET' && segments[0] === 'repos' && segments.length === 3) {
        return state.repoExists ? reply(200, { full_name: segments.slice(1).join('/') }) : reply(404, { message: 'Not Found' })
      }
      // POST /user/repos
      if (req.method === 'POST' && segments[0] === 'user' && segments[1] === 'repos') {
        state.repoExists = true
        return reply(201, { full_name: `e2e-user/${JSON.parse(body).name}` })
      }
      // Contents API: /repos/:owner/:repo/contents/<path...>
      if (segments[0] === 'repos' && segments[3] === 'contents') {
        const key = segments.slice(4).join('/')
        if (req.method === 'GET' && key === 'machines') {
          if (!state.repoExists) return reply(404, { message: 'Not Found' })
          const machines = new Set()
          for (const path of state.files.keys()) {
            const m = /^machines\/([^/]+)\//.exec(path)
            if (m !== null) machines.add(m[1])
          }
          return reply(200, [...machines].map((name) => ({ name, path: `machines/${name}`, type: 'dir' })))
        }
        if (req.method === 'GET') {
          const hit = state.files.get(key)
          if (hit === undefined) return reply(404, { message: 'Not Found' })
          return reply(200, {
            name: key.split('/').at(-1),
            path: key,
            sha: hit.sha,
            type: 'file',
            content: hit.content,
            encoding: 'base64',
          })
        }
        if (req.method === 'PUT') {
          const parsed = JSON.parse(body)
          const existing = state.files.get(key)
          if (existing !== undefined && parsed.sha !== existing.sha) {
            return reply(409, { message: 'sha mismatch' })
          }
          const sha = randomUUID()
          state.files.set(key, { content: parsed.content, sha })
          return reply(201, { content: { path: key, sha } })
        }
      }
      return reply(404, { message: 'Not Found' })
    })
  })

  return {
    state,
    listen(port = 0) {
      return new Promise((resolve, reject) => {
        server.once('error', reject)
        server.listen(port, '127.0.0.1', () => resolve(server.address().port))
      })
    },
    close() {
      return new Promise((resolve) => server.close(resolve))
    },
  }
}

// ---------------------------------------------------------------------------
// Command harness (mirrors test/command.test.mjs's fake context).
// ---------------------------------------------------------------------------

/** Mimic a 0.1.7 volatile Config field: a live reference with .get(). */
const ref = (value) => ({ get: () => value })

function createFakeContext({ config = { repo: '', machineDescription: '', rememberPassphrase: false, apiBaseUrl: '' } } = {}) {
  const state = { definitions: [], mutations: [] }
  const settingsService = {
    async mutate(ns, ops) {
      state.mutations.push({ ns, ops })
    },
  }
  const ctx = {
    settings: settingsService,
    get: (name) => (name === 'settings' ? settingsService : undefined),
    logger: { info() {}, warn() {}, debug() {} },
    skills: {
      registerProvider() {
        return () => {}
      },
    },
    effect(fn) {
      return fn()
    },
    provide() {},
    inject(names, callback) {
      for (const name of names) if (ctx[name] === undefined) return
      callback(Object.create(ctx))
    },
    commands: {
      register(definition) {
        state.definitions.push(definition)
        return () => {}
      },
    },
  }
  ctx.state = state
  const runtimeConfig = {
    repo: ref(config.repo),
    machineDescription: ref(config.machineDescription),
    rememberPassphrase: ref(config.rememberPassphrase),
    apiBaseUrl: ref(config.apiBaseUrl),
  }
  return { ctx, state, runtimeConfig }
}

const handler = (ctx) => ctx.state.definitions.at(-1)?.handler

async function run(ctx, input) {
  const result = await handler(ctx)({ rawInput: input, signal: undefined, commandId: 'vault', agent: {}, attachments: [] })
  assert.ok(result, 'handler returned a result')
  return result
}

// ---------------------------------------------------------------------------
// Fixture home (no profiles/ → restore never spawns the dsh CLI).
// ---------------------------------------------------------------------------

function makeHome() {
  const home = join(mkdtempSync(join(tmpdir(), 'dsh-vault-e2e-')), 'home')
  mkdirSync(home)
  mkdirSync(join(home, 'agents'))
  writeFileSync(join(home, 'settings.yaml'), 'profiles:\n  default: main\n', { mode: 0o644 })
  writeFileSync(join(home, '.credentials.yaml'), 'hostToken: e2e-secret\n', { mode: 0o600 })
  writeFileSync(join(home, 'agents', 'AGENT.md'), '# e2e agent instructions\n', { mode: 0o644 })
  return home
}

function wipeHome(home) {
  for (const entry of readdirSync(home)) rmSync(join(home, entry), { recursive: true, force: true })
}

function readFileMode(path) {
  return statSync(path).mode & 0o777
}

// ---------------------------------------------------------------------------
// Suite
// ---------------------------------------------------------------------------

const machine = vaultMachineName()
const passphrase = 'e2e-passphrase-秘密'
const savedEnv = { ...process.env }
process.env.GITHUB_TOKEN = TOKEN
delete process.env.DSH_VAULT_PASSPHRASE

const stub = createStub()
const port = await stub.listen()
process.env.DSH_VAULT_GITHUB_API = `http://127.0.0.1:${port}/`

const home = makeHome()
process.env.DSH_HOME = home

try {
  await check('resolveApiBase: unset config + unset env = official endpoint, unchanged', async () => {
    const saved = process.env.DSH_VAULT_GITHUB_API
    delete process.env.DSH_VAULT_GITHUB_API
    try {
      assert.equal(resolveApiBase(), 'https://api.github.com')
      assert.equal(resolveApiBase(''), 'https://api.github.com')
      assert.equal(resolveApiBase(undefined), 'https://api.github.com')
      // config value (trimmed) is honored when env is unset
      assert.equal(resolveApiBase('  http://config.example/api  '), 'http://config.example/api')
      // env override wins over config; trailing slashes are stripped
      process.env.DSH_VAULT_GITHUB_API = 'http://127.0.0.1:9//'
      assert.equal(resolveApiBase('http://config.example'), 'http://127.0.0.1:9')
    } finally {
      if (saved !== undefined) process.env.DSH_VAULT_GITHUB_API = saved
      else delete process.env.DSH_VAULT_GITHUB_API
    }
  })

  await check('backup pushes encrypted snapshot + manifest through the stub', async () => {
    const { ctx, runtimeConfig } = createFakeContext()
    apply(ctx, runtimeConfig)
    const result = await run(ctx, `backup ${passphrase}`)
    assert.equal(result.kind, 'success', result.text)
    assert.ok(result.text.includes('✅ 已备份'), result.text)
    assert.ok(stub.state.repoExists, 'stub repo was auto-created')
    assert.ok(stub.state.files.has(`machines/${machine}/snapshot.enc`), `snapshot.enc stored (${result.text})`)
    assert.ok(stub.state.files.has(`machines/${machine}/manifest.json`), 'manifest.json stored')
    assert.ok(stub.state.requests.some((r) => r.method === 'GET' && r.path === '/user'), 'GET /user hit the stub')
  })

  // P1 regression: exercise the config branch end-to-end (cfgNow().apiBaseUrl →
  // makeClient → new GhClient(token, version, apiBase)) with the env override
  // unset, so a makeClient regression dropping the third argument can no longer
  // hide behind $DSH_VAULT_GITHUB_API.
  await check('backup honors apiBaseUrl config when the env override is unset', async () => {
    const saved = process.env.DSH_VAULT_GITHUB_API
    delete process.env.DSH_VAULT_GITHUB_API
    try {
      const requestsBefore = stub.state.requests.length
      const { ctx, runtimeConfig } = createFakeContext({
        config: { repo: '', machineDescription: '', rememberPassphrase: false, apiBaseUrl: `http://127.0.0.1:${port}/` },
      })
      apply(ctx, runtimeConfig)
      const result = await run(ctx, `backup ${passphrase}`)
      assert.equal(result.kind, 'success', result.text)
      assert.ok(result.text.includes('✅ 已备份'), result.text)
      assert.ok(stub.state.files.has(`machines/${machine}/snapshot.enc`), `snapshot.enc stored via config base (${result.text})`)
      assert.ok(stub.state.files.has(`machines/${machine}/manifest.json`), 'manifest.json stored via config base')
      // Env was unset for this case: requests reaching the stub now can only
      // originate from the apiBaseUrl config value.
      const newRequests = stub.state.requests.slice(requestsBefore)
      assert.ok(newRequests.some((r) => r.method === 'GET' && r.path === '/user'), 'GET /user hit the stub via config base')
      assert.ok(newRequests.some((r) => r.method === 'PUT' && r.path.includes('/contents/')), 'contents PUT hit the stub via config base')
    } finally {
      if (saved !== undefined) process.env.DSH_VAULT_GITHUB_API = saved
      else delete process.env.DSH_VAULT_GITHUB_API
    }
  })

  await check('list renders the backed-up machine from the stub', async () => {
    const { ctx, runtimeConfig } = createFakeContext()
    apply(ctx, runtimeConfig)
    const result = await run(ctx, 'list')
    assert.equal(result.kind, 'success', result.text)
    assert.ok(result.text.includes(machine), `machine row present: ${result.text}`)
    assert.ok(result.text.includes('3'), 'file count shown')
  })

  await check('config shows the resolved (stub) API base', async () => {
    const { ctx, runtimeConfig } = createFakeContext()
    apply(ctx, runtimeConfig)
    const result = await run(ctx, 'config')
    assert.equal(result.kind, 'success', result.text)
    const stubBase = process.env.DSH_VAULT_GITHUB_API.replace(/\/+$/, '')
    assert.ok(result.text.includes(`GitHub API： ${stubBase}\n`), result.text)
  })

  await check('restore --yes round-trips files byte-identical into a wiped home', async () => {
    const settingsBefore = 'profiles:\n  default: main\n'
    const credentialsBefore = 'hostToken: e2e-secret\n'
    const agentBefore = '# e2e agent instructions\n'
    wipeHome(home)

    const { ctx, runtimeConfig } = createFakeContext()
    apply(ctx, runtimeConfig)
    const result = await run(ctx, `restore ${machine} --yes ${passphrase}`)
    assert.equal(result.kind, 'success', result.text)
    assert.ok(result.text.includes('✅ 已恢复'), result.text)
    assert.ok(result.text.includes('3 个文件'), result.text)
    assert.equal(readFileSync(join(home, 'settings.yaml'), 'utf8'), settingsBefore)
    assert.equal(readFileSync(join(home, '.credentials.yaml'), 'utf8'), credentialsBefore)
    assert.equal(readFileSync(join(home, 'agents', 'AGENT.md'), 'utf8'), agentBefore)
    assert.equal(readFileMode(join(home, '.credentials.yaml')), 0o600, '.credentials.yaml restored 0600')
  })

  await check('tampered snapshot fails decryption and writes nothing', async () => {
    // Flip one base64 char mid-blob (not byte 0 — that is the magic header)
    // so the ciphertext itself corrupts and GCM auth must reject it.
    const entry = stub.state.files.get(`machines/${machine}/snapshot.enc`)
    const at = Math.floor(entry.content.length / 2)
    const flipped = entry.content.slice(0, at)
      + (entry.content[at] === 'A' ? 'B' : 'A')
      + entry.content.slice(at + 1)
    stub.state.files.set(`machines/${machine}/snapshot.enc`, { ...entry, content: flipped })
    wipeHome(home)

    const { ctx, runtimeConfig } = createFakeContext()
    apply(ctx, runtimeConfig)
    const result = await run(ctx, `restore ${machine} --yes ${passphrase}`)
    assert.equal(result.kind, 'error', `tampered restore must fail: ${result.text}`)
    assert.ok(result.text.includes('解密失败'), result.text)
    assert.equal(readdirSync(home).length, 0, 'no file written on tampered restore')
  })
} finally {
  stub.close()
  for (const key of Object.keys(process.env)) {
    if (!(key in savedEnv)) delete process.env[key]
    else process.env[key] = savedEnv[key]
  }
  rmSync(home, { recursive: true, force: true })
}

console.log(`\ne2e-backup-restore.test: ${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
