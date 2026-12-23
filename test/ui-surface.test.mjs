// Unit tests for optional Tier-A ctx.uiSurface integration (ADR-0015).
// Uses fake structural uiSurface hosts + isolated scratch DSH_HOME; never reads
// or logs plaintext passphrases or real secrets.

import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../lib/index.js'
import {
  buildVaultPanelBlocks,
  buildVaultStatusSpec,
  buildVaultTextSummary,
  mountUiSurface,
  resolveUiSurface,
} from '../lib/ui-surface.js'
import { collectBackupSetMetadata } from '../lib/backupset.js'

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

const ref = (value) => ({ get: () => value })

function createFakeUiSurface({ useForPlugin = true, throwOn = null } = {}) {
  const state = {
    pluginId: null,
    statuses: [],
    statusDisposed: 0,
    panels: [],
    panelDisposed: 0,
    updates: [],
    opened: [],
  }
  const makeApi = () => ({
    registerStatus(spec) {
      if (throwOn === 'registerStatus') throw new Error('boom registerStatus')
      state.statuses.push(spec)
      return { dispose() { state.statusDisposed += 1 } }
    },
    registerPanel(def) {
      if (throwOn === 'registerPanel') throw new Error('boom registerPanel')
      state.panels.push(def)
      return { dispose() { state.panelDisposed += 1 } }
    },
    updatePanel(panelId, patch) {
      if (throwOn === 'updatePanel') throw new Error('boom updatePanel')
      state.updates.push({ panelId, patch })
    },
    openPanel(panelId, params) {
      if (throwOn === 'openPanel') throw new Error('boom openPanel')
      state.opened.push({ panelId, params })
    },
    toast() {},
  })
  const service = makeApi()
  if (useForPlugin) {
    service.forPlugin = (pluginId) => {
      state.pluginId = pluginId
      return makeApi()
    }
  }
  return { service, state }
}

function createFakeContext({ uiSurface = undefined, config = {}, viaGet = true } = {}) {
  const state = {
    definitions: [],
    disposers: [],
  }
  const settingsService = {
    async mutate() {},
  }
  const ctx = {
    settings: settingsService,
    ...(uiSurface && !viaGet ? { uiSurface } : {}),
    get(name) {
      if (name === 'settings') return settingsService
      if (name === 'uiSurface' && viaGet) return uiSurface
      return undefined
    },
    skills: {
      registerProvider() {
        return () => {}
      },
    },
    effect(fn) {
      const disposer = fn()
      if (typeof disposer === 'function') state.disposers.push(disposer)
      return disposer
    },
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
  const runtimeConfig = {
    repo: ref(config.repo ?? ''),
    machineDescription: ref(config.machineDescription ?? ''),
    rememberPassphrase: ref(config.rememberPassphrase ?? false),
    apiBaseUrl: ref(config.apiBaseUrl ?? ''),
  }
  return { ctx, state, runtimeConfig }
}

const sampleSnapshot = (overrides = {}) => ({
  pluginVersion: '0.9.5',
  repo: 'fan56/dsh-backup-test',
  machine: 'dev-mac',
  machineDescription: 'work laptop',
  rememberPassphrase: true,
  envPassphraseSet: false,
  keychainStatus: 'stored',
  files: [
    { path: '.credentials.yaml', mode: 0o600, size: 128 },
    { path: 'profiles/default/package.json', mode: 0o644, size: 512 },
  ],
  profileNames: ['default'],
  lastManifest: {
    machine: 'dev-mac',
    createdAt: '2026-12-23T05:00:00.000Z',
    fileCount: 2,
    blobSize: 1024,
    pluginVersion: '0.9.5',
  },
  ...overrides,
})

await check('absent ctx.uiSurface returns safe no-op handle', async () => {
  assert.equal(resolveUiSurface(null), undefined)
  assert.equal(resolveUiSurface({}), undefined)
  assert.equal(resolveUiSurface({ get() { throw new Error('missing') } }), undefined)
  const mounted = mountUiSurface({
    ctx: { get: () => undefined },
    readSnapshot: () => sampleSnapshot(),
  })
  assert.equal(mounted.active, false)
  mounted.refresh()
  mounted.openPanel()
  mounted.dispose()
})

await check('probes ctx.uiSurface property fallback and scopes with forPlugin', async () => {
  const { service, state } = createFakeUiSurface({ useForPlugin: true })
  const { ctx } = createFakeContext({ uiSurface: service, viaGet: false })
  const resolved = resolveUiSurface(ctx)
  assert.ok(resolved)
  assert.equal(state.pluginId, '@aiwayds/dsh-vault')
})

await check('status pill and overview panel blocks render repo, readiness, manifest, and files without secrets', async () => {
  const snap = sampleSnapshot()
  const status = buildVaultStatusSpec(snap)
  assert.equal(status.id, 'status')
  assert.equal(status.align, 'right')
  assert.equal(status.tone, 'success')
  assert.ok(status.text.includes('fan56/dsh-backup-test'))
  assert.ok(status.text.includes('(2)'))

  const emptyStatus = buildVaultStatusSpec(sampleSnapshot({ files: [], repo: '' }))
  assert.equal(emptyStatus.tone, 'warning')
  assert.ok(emptyStatus.text.includes('empty'))

  const blocks = buildVaultPanelBlocks(snap)
  const badges = blocks.find((b) => b.type === 'badges')
  const kv = blocks.find((b) => b.type === 'kv')
  const table = blocks.find((b) => b.type === 'table')
  assert.ok(badges)
  assert.ok(kv)
  assert.ok(table)
  assert.ok(kv.rows.some((r) => r.key === 'Repo' && r.value === 'fan56/dsh-backup-test'))
  assert.ok(kv.rows.some((r) => r.key === 'Passphrase / Keychain' && r.value.includes('stored')))
  assert.ok(kv.rows.some((r) => r.key === 'Last Manifest' && r.value.includes('dev-mac')))
  assert.deepEqual(table.columns, ['File', 'Size', 'Mode'])
  assert.equal(table.rows.length, 2)
  assert.equal(table.rows[0][0], '.credentials.yaml')
  assert.equal(table.rows[0][2], '0600')
})

await check('refresh action updates status and panel blocks, and dispose cleans up handles', async () => {
  const { service, state } = createFakeUiSurface({ useForPlugin: true })
  let current = sampleSnapshot({ repo: 'fan56/initial', files: [] })
  const mounted = mountUiSurface({
    ctx: { get: (name) => (name === 'uiSurface' ? service : undefined) },
    readSnapshot: () => current,
  })
  assert.equal(mounted.active, true)
  assert.equal(state.pluginId, '@aiwayds/dsh-vault')
  assert.equal(state.statuses.length, 1)
  assert.equal(state.panels.length, 1)
  assert.equal(state.panels[0].id, 'overview')
  assert.equal(state.panels[0].title, 'Vault')

  current = sampleSnapshot({ repo: 'fan56/updated' })
  const result = await state.panels[0].onAction('refresh')
  assert.deepEqual(result, { refreshed: true })
  assert.equal(state.statusDisposed, 1)
  assert.equal(state.statuses.length, 2)
  assert.ok(state.statuses[1].text.includes('fan56/updated'))
  assert.equal(state.updates.length, 1)
  assert.equal(state.updates[0].panelId, 'overview')

  const ignored = await state.panels[0].onAction('unknown')
  assert.deepEqual(ignored, { ignored: 'unknown' })

  mounted.openPanel()
  assert.equal(state.opened.length, 1)
  assert.equal(state.opened[0].panelId, 'overview')

  mounted.dispose()
  mounted.dispose()
  assert.equal(state.statusDisposed, 3)
  assert.equal(state.panelDisposed, 1)
  mounted.refresh()
  mounted.openPanel()
  assert.equal(state.opened.length, 1)
})

await check('mountUiSurface fails open if host throws during registration', async () => {
  const { service, state } = createFakeUiSurface({ throwOn: 'registerPanel' })
  const mounted = mountUiSurface({
    ctx: { get: (name) => (name === 'uiSurface' ? service : undefined) },
    readSnapshot: () => sampleSnapshot(),
  })
  assert.equal(mounted.active, false)
  assert.equal(state.statusDisposed, 1)
})

await check('apply wires /vault ui with panel open, text fallback, no secret leak, and unload dispose', async () => {
  const scratchHome = mkdtempSync(join(tmpdir(), 'dsh-vault-ui-test-'))
  const savedHome = process.env.DSH_HOME
  const savedPass = process.env.DSH_VAULT_PASSPHRASE
  const sentinelSecret = 'SUPER_SECRET_SENTINEL_NEVER_SHOW'
  const sentinelCred = 'CREDENTIAL_FILE_BODY_NEVER_READ'
  try {
    process.env.DSH_HOME = scratchHome
    process.env.DSH_VAULT_PASSPHRASE = sentinelSecret
    const credPath = join(scratchHome, '.credentials.yaml')
    writeFileSync(credPath, sentinelCred, 'utf8')
    chmodSync(credPath, 0o600)
    mkdirSync(join(scratchHome, 'profiles', 'work'), { recursive: true })
    writeFileSync(join(scratchHome, 'profiles', 'work', 'package.json'), '{"name":"work"}', 'utf8')

    const meta = collectBackupSetMetadata(scratchHome)
    assert.equal(meta.files.length, 2)
    assert.deepEqual(meta.profileNames, ['work'])
    assert.ok(!JSON.stringify(meta).includes(sentinelCred))

    // With uiSurface active
    const ui = createFakeUiSurface({ useForPlugin: true })
    const withUi = createFakeContext({
      uiSurface: ui.service,
      config: { repo: 'fan56/my-vault', machineDescription: 'test-box' },
    })
    apply(withUi.ctx, withUi.runtimeConfig)
    const serialized = JSON.stringify({ statuses: ui.state.statuses, panels: ui.state.panels })
    assert.ok(!serialized.includes(sentinelSecret), 'passphrase env value must never appear in UI')
    assert.ok(!serialized.includes(sentinelCred), 'credential contents must never appear in UI')
    assert.ok(serialized.includes('env set'))
    assert.ok(serialized.includes('.credentials.yaml'))

    const uiCmd = withUi.state.definitions[0].handler
    const openRes = await uiCmd({ rawInput: 'ui', signal: undefined, commandId: 'vault', agent: {}, attachments: [] })
    assert.equal(openRes.kind, 'success')
    assert.equal(ui.state.opened.length, 1)
    assert.equal(ui.state.opened[0].panelId, 'overview')

    // Dispose on unload
    for (const d of withUi.state.disposers) d()
    assert.equal(ui.state.panelDisposed, 1)
    assert.ok(ui.state.statusDisposed >= 1)

    // Without uiSurface -> text fallback
    const withoutUi = createFakeContext({
      config: { repo: 'fan56/my-vault' },
    })
    apply(withoutUi.ctx, withoutUi.runtimeConfig)
    const fallbackHandler = withoutUi.state.definitions[0].handler
    const fallbackRes = await fallbackHandler({ rawInput: 'ui', signal: undefined, commandId: 'vault', agent: {}, attachments: [] })
    assert.equal(fallbackRes.kind, 'success')
    assert.ok(fallbackRes.text.includes('fan56/my-vault'))
    assert.ok(fallbackRes.text.includes('text summary'))
    assert.ok(!fallbackRes.text.includes(sentinelSecret))
    assert.ok(!fallbackRes.text.includes(sentinelCred))

    // Direct helper check
    const summary = buildVaultTextSummary(sampleSnapshot())
    assert.ok(summary.includes('Vault (0.9.5)'))
  } finally {
    if (savedHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = savedHome
    if (savedPass === undefined) delete process.env.DSH_VAULT_PASSPHRASE
    else process.env.DSH_VAULT_PASSPHRASE = savedPass
    rmSync(scratchHome, { recursive: true, force: true })
  }
})

console.log(`\nui-surface.test: ${passed} passed, ${failed} failed`)
if (failed > 0) process.exit(1)
