/**
 * Optional Tier-A declarative UI integration for `ctx.uiSurface` (ADR-0015).
 *
 * Zero runtime dependencies: uses structural typing only so headless, web,
 * Feishu, and `dsh-tui-pi` hosts remain completely unaffected. When
 * `ctx.uiSurface` is absent, `mountUiSurface()` returns a safe no-op handle.
 *
 * Security invariant: snapshots and rendered blocks carry metadata only
 * (paths, sizes, modes, repo name, boolean/enum states, manifest summary) —
 * never passphrases, tokens, or file contents.
 *
 * @module @aiwayds/dsh-vault/ui-surface
 */

import type { BackupFileMeta } from './backupset.ts'
import { formatBytes, formatLocalTime } from './table.ts'

export type UiTone = 'base' | 'muted' | 'accent' | 'success' | 'warning' | 'danger' | 'code'

export interface UiDisposable {
  dispose(): void
}

export interface UiActionSpec {
  readonly id: string
  readonly label: string
  readonly tone?: 'primary' | 'ghost' | 'danger'
}

export interface UiStatusSpec {
  readonly id: string
  readonly text: string
  readonly tone?: UiTone
  readonly priority?: number
  readonly align?: 'left' | 'right'
}

export type UiBlockSpec =
  | { readonly type: 'text'; readonly text: string; readonly tone?: UiTone; readonly bold?: boolean }
  | { readonly type: 'badges'; readonly items: readonly { readonly label: string; readonly tone?: UiTone }[] }
  | { readonly type: 'kv'; readonly rows: readonly { readonly key: string; readonly value: string; readonly tone?: UiTone }[] }
  | { readonly type: 'progress'; readonly label?: string; readonly done: number; readonly total: number; readonly detail?: string }
  | { readonly type: 'table'; readonly columns: readonly string[]; readonly rows: readonly (readonly string[])[] }
  | { readonly type: 'tabs'; readonly activeId?: string; readonly tabs: readonly { readonly id: string; readonly title: string; readonly body: readonly UiBlockSpec[] }[] }

export interface UiPanelRegistration {
  readonly id: string
  readonly title: string
  readonly size?: 'medium' | 'large' | 'xlarge' | 'full'
  readonly blocks?: readonly UiBlockSpec[]
  readonly actions?: readonly UiActionSpec[]
  onAction?(actionId: string, payload?: unknown, sessionId?: string): unknown | Promise<unknown>
}

export interface UiSurfaceLike {
  forPlugin?(pluginId: string): UiSurfaceLike
  registerStatus(def: UiStatusSpec): UiDisposable
  registerPanel(def: UiPanelRegistration): UiDisposable
  openPanel(panelId: string, params?: Record<string, unknown>): void
  updatePanel(panelId: string, patch: { title?: string; blocks?: readonly UiBlockSpec[]; actions?: readonly UiActionSpec[] }): void
  toast(message: string, tone?: UiTone): void
}

export interface MountedUiSurface {
  readonly active: boolean
  refresh(): void
  openPanel(): void
  dispose(): void
}

export type KeychainStatus = 'stored' | 'empty' | 'unavailable' | 'unchecked'

export interface VaultLastManifestSummary {
  readonly machine: string
  readonly createdAt: string
  readonly fileCount: number
  readonly blobSize: number
  readonly pluginVersion: string
}

/** Non-secret snapshot rendered in the status pill, overview panel, and text fallback. */
export interface VaultUiSnapshot {
  readonly pluginVersion: string
  readonly repo: string
  readonly machine: string
  readonly machineDescription: string
  readonly rememberPassphrase: boolean
  readonly envPassphraseSet: boolean
  readonly keychainStatus: KeychainStatus
  readonly files: readonly BackupFileMeta[]
  readonly profileNames: readonly string[]
  readonly lastManifest?: VaultLastManifestSummary
}

const PLUGIN_ID = '@aiwayds/dsh-vault'
const PANEL_ID = 'overview'
const STATUS_ID = 'status'
const MAX_FILE_ROWS = 40

function formatMode(mode: number): string {
  return `0${(mode & 0o777).toString(8).padStart(3, '0')}`
}

function passphraseLabel(snapshot: VaultUiSnapshot): { text: string; tone: UiTone } {
  const parts: string[] = []
  if (snapshot.envPassphraseSet) parts.push('env set')
  if (snapshot.rememberPassphrase) {
    parts.push(`keychain: ${snapshot.keychainStatus}`)
  } else {
    parts.push(`remember off (keychain: ${snapshot.keychainStatus})`)
  }
  const ready = snapshot.envPassphraseSet || (snapshot.rememberPassphrase && snapshot.keychainStatus === 'stored')
  return {
    text: parts.join(' · '),
    tone: ready ? 'success' : 'muted',
  }
}

function lastManifestLabel(manifest: VaultLastManifestSummary | undefined): string {
  if (!manifest) return 'none yet'
  return `${formatLocalTime(manifest.createdAt)} · ${manifest.machine} · ${manifest.fileCount} files · ${formatBytes(manifest.blobSize)}`
}

function readiness(snapshot: VaultUiSnapshot): { label: string; tone: UiTone } {
  if (snapshot.files.length === 0) return { label: 'Empty', tone: 'warning' }
  if (snapshot.repo !== '' && (snapshot.envPassphraseSet || snapshot.keychainStatus === 'stored')) {
    return { label: 'Ready', tone: 'success' }
  }
  return { label: 'Local Ready', tone: 'accent' }
}

/** Probe for an optional `ctx.uiSurface` service without declaring a hard inject. */
export function resolveUiSurface(ctx: unknown): UiSurfaceLike | undefined {
  if (ctx === null || typeof ctx !== 'object') return undefined
  const host = ctx as { get?(name: string): unknown; uiSurface?: unknown }
  let candidate: unknown
  try {
    candidate = host.get?.('uiSurface')
  } catch {
    candidate = undefined
  }
  if (candidate === undefined) {
    try {
      candidate = host.uiSurface
    } catch {
      candidate = undefined
    }
  }
  if (candidate === null || typeof candidate !== 'object') return undefined
  const svc = candidate as Partial<UiSurfaceLike>
  if (
    typeof svc.registerStatus !== 'function' ||
    typeof svc.registerPanel !== 'function' ||
    typeof svc.openPanel !== 'function' ||
    typeof svc.updatePanel !== 'function'
  ) {
    return undefined
  }
  if (typeof svc.forPlugin === 'function') {
    try {
      const scoped = svc.forPlugin(PLUGIN_ID)
      if (scoped && typeof scoped === 'object') return scoped
    } catch {
      // Fall back to unscoped service handle if scoping fails.
    }
  }
  return svc as UiSurfaceLike
}

/** Build the compact right-aligned status pill for vault repo / readiness state. */
export function buildVaultStatusSpec(snapshot: VaultUiSnapshot): UiStatusSpec {
  const state = readiness(snapshot)
  const repoLabel = snapshot.repo !== '' ? snapshot.repo : 'default'
  const text = snapshot.files.length === 0
    ? `Vault · ${repoLabel} (empty)`
    : `Vault · ${repoLabel} (${snapshot.files.length})`
  return {
    id: STATUS_ID,
    text,
    tone: state.tone,
    priority: 5,
    align: 'right',
  }
}

/** Build declarative `UiBlock` content for the Vault overview panel. */
export function buildVaultPanelBlocks(snapshot: VaultUiSnapshot): UiBlockSpec[] {
  const state = readiness(snapshot)
  const pass = passphraseLabel(snapshot)
  const totalBytes = snapshot.files.reduce((sum, f) => sum + f.size, 0)
  const repoDisplay = snapshot.repo !== '' ? snapshot.repo : 'default (dsh-backup-<github user>)'
  const machineDisplay = snapshot.machineDescription !== ''
    ? `${snapshot.machine} (${snapshot.machineDescription})`
    : snapshot.machine
  const backupSetDetail = snapshot.profileNames.length > 0
    ? `${snapshot.files.length} files · ${formatBytes(totalBytes)} · profiles: ${snapshot.profileNames.join(', ')}`
    : `${snapshot.files.length} files · ${formatBytes(totalBytes)}`

  const blocks: UiBlockSpec[] = [
    {
      type: 'badges',
      items: [
        { label: snapshot.repo !== '' ? 'Repo Configured' : 'Repo Default', tone: snapshot.repo !== '' ? 'accent' : 'muted' },
        { label: state.label, tone: state.tone },
        ...(snapshot.lastManifest ? [{ label: `Manifest ${snapshot.lastManifest.pluginVersion}`, tone: 'code' as const }] : []),
      ],
    },
    {
      type: 'kv',
      rows: [
        { key: 'Plugin', value: `${PLUGIN_ID} ${snapshot.pluginVersion}` },
        { key: 'Repo', value: repoDisplay, tone: snapshot.repo !== '' ? 'code' : 'muted' },
        { key: 'Machine', value: machineDisplay },
        { key: 'Passphrase / Keychain', value: pass.text, tone: pass.tone },
        { key: 'Last Manifest', value: lastManifestLabel(snapshot.lastManifest), tone: snapshot.lastManifest ? 'base' : 'muted' },
        { key: 'Backup Set', value: backupSetDetail },
      ],
    },
  ]

  if (snapshot.files.length > 0) {
    const sorted = [...snapshot.files].sort((a, b) => a.path.localeCompare(b.path))
    const shown = sorted.slice(0, MAX_FILE_ROWS)
    blocks.push({
      type: 'table',
      columns: ['File', 'Size', 'Mode'],
      rows: shown.map((file) => [file.path, formatBytes(file.size), formatMode(file.mode)]),
    })
    if (sorted.length > MAX_FILE_ROWS) {
      blocks.push({
        type: 'text',
        text: `Showing ${MAX_FILE_ROWS} of ${sorted.length} files.`,
        tone: 'muted',
      })
    }
  } else {
    blocks.push({
      type: 'text',
      text: 'No backup-set files found in the current dsh home.',
      tone: 'muted',
    })
  }

  return blocks
}

/** Build a non-secret plain-text summary used when `ctx.uiSurface` is absent. */
export function buildVaultTextSummary(snapshot: VaultUiSnapshot): string {
  const pass = passphraseLabel(snapshot)
  const totalBytes = snapshot.files.reduce((sum, f) => sum + f.size, 0)
  const repoDisplay = snapshot.repo !== '' ? snapshot.repo : 'default (dsh-backup-<github user>)'
  const lines = [
    `Vault (${snapshot.pluginVersion}) — ${readiness(snapshot).label}`,
    `  Repo:        ${repoDisplay}`,
    `  Machine:     ${snapshot.machine}${snapshot.machineDescription !== '' ? ` (${snapshot.machineDescription})` : ''}`,
    `  Passphrase:  ${pass.text}`,
    `  Manifest:    ${lastManifestLabel(snapshot.lastManifest)}`,
    `  Backup set:  ${snapshot.files.length} files (${formatBytes(totalBytes)})`,
  ]
  if (snapshot.profileNames.length > 0) {
    lines.push(`  Profiles:    ${snapshot.profileNames.join(', ')}`)
  }
  lines.push('  (UI surface unavailable — showing text summary)')
  return lines.join('\n')
}

const NOOP_SURFACE: MountedUiSurface = Object.freeze({
  active: false,
  refresh() {},
  openPanel() {},
  dispose() {},
})

/**
 * Mount the status pill and Vault overview panel when `ctx.uiSurface` exists.
 * Always fails open: any host UI error is swallowed so vault commands keep working.
 */
export function mountUiSurface(options: {
  ctx: unknown
  readSnapshot: () => VaultUiSnapshot
}): MountedUiSurface {
  const surface = resolveUiSurface(options.ctx)
  if (!surface) return NOOP_SURFACE

  let statusHandle: UiDisposable | undefined
  let panelHandle: UiDisposable | undefined
  let disposed = false

  const safeRead = (): VaultUiSnapshot | undefined => {
    try {
      return options.readSnapshot()
    } catch {
      return undefined
    }
  }

  const refresh = (): void => {
    if (disposed) return
    const snapshot = safeRead()
    if (!snapshot) return
    try {
      statusHandle?.dispose()
      statusHandle = surface.registerStatus(buildVaultStatusSpec(snapshot))
      surface.updatePanel(PANEL_ID, {
        blocks: buildVaultPanelBlocks(snapshot),
      })
    } catch {
      // UI refresh must never interfere with vault commands.
    }
  }

  try {
    const snapshot = safeRead()
    if (!snapshot) return NOOP_SURFACE
    statusHandle = surface.registerStatus(buildVaultStatusSpec(snapshot))
    panelHandle = surface.registerPanel({
      id: PANEL_ID,
      title: 'Vault',
      size: 'large',
      blocks: buildVaultPanelBlocks(snapshot),
      actions: [{ id: 'refresh', label: 'Refresh', tone: 'primary' }],
      onAction(actionId) {
        if (actionId === 'refresh') {
          refresh()
          return { refreshed: true }
        }
        return { ignored: actionId }
      },
    })
  } catch {
    statusHandle?.dispose()
    panelHandle?.dispose()
    return NOOP_SURFACE
  }

  return {
    active: true,
    refresh,
    openPanel() {
      if (disposed) return
      refresh()
      try {
        surface.openPanel(PANEL_ID)
      } catch {
        // Ignore host open errors.
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      statusHandle?.dispose()
      panelHandle?.dispose()
    },
  }
}
