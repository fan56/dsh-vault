# Configuration and reference

Technical reference for dsh-vault: the config entry, `/vault` command behavior, passphrase and credential resolution, the snapshot encryption format, the backup-set boundary, restore mechanics, uninstall leftovers and known limitations. Facts match the remote `main` branch (verified 2026-12-21).

## Requirements

- Runs as a dsh plugin; the supported host range is declared in `peerDependencies` of [package.json](https://github.com/fan56/dsh-vault/blob/main/package.json) (all peers optional — hosts without them still load the plugin, but `/vault` registration needs the host's command registry).
- Node engines: `^24.22.3 || >=26.13.1`.
- Zero npm dependencies: encryption uses only Node's built-in `crypto`; GitHub transfer uses the global `fetch` against the REST API.
- Restore's plugin reinstall shells out to `dsh plugin --profile <name> install`, so the `dsh` CLI and `pnpm` must be on PATH for that step.

## Configuration entry (`dsh-vault` in the profile patch)

Since dsh 0.1.7 a legacy `settings.yaml` is imported once at boot and renamed `settings.yaml.imported`; plugin settings live in the profile patch instead. The config entry is `dsh-vault` in `~/.dsh/profiles/<profile>/cordis.patch.yml` — the same entry `/vault set` writes back to (all fields volatile: hot, no restart):

```yaml
- id: dsh-vault
  name: '@aiwayds/dsh-vault'
  config:
    repo: ""                        # owner/name override; empty = default dsh-backup-<login>
    machineDescription: ""          # human label recorded in the snapshot manifest
    rememberPassphrase: false       # store the passphrase in the macOS keychain on backup
    apiBaseUrl: ""                  # GitHub API base override (offline tests); empty = api.github.com
```

| Key | Default | Description |
| --- | --- | --- |
| `repo` | `""` | Vault repo override as `owner/name` (validated `^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$`); empty = default `dsh-backup-<github login>` |
| `machineDescription` | `""` | Human label recorded in the snapshot manifest, for identification when picking across machines |
| `rememberPassphrase` | `false` | On the next backup with an inline passphrase, store it in the macOS keychain; reuse on restore |
| `apiBaseUrl` | `""` | GitHub API base override (advanced: point at a stub/self-hosted API for offline testing) |

The same four keys are the plugin's settings-page surface: the host projects the volatile `Config` schema onto the settings page, and writes land in this entry.

A pre-upgrade top-level `vault:` section in `settings.yaml` does **not** migrate automatically (the entry id is `dsh-vault`, the old section was `vault`) — the original lines survive in `settings.yaml.imported`; re-enter them with `/vault set`.

## `/vault set` reference

| Command | Behavior |
| --- | --- |
| `/vault set repo <owner/name>` | Validates the `owner/name` shape, writes `repo`. `/vault set repo ""` (empty) restores the default `dsh-backup-<login>` |
| `/vault set machine-desc <desc>` | Writes `machineDescription`; empty clears it (`description` is accepted as an alias) |
| `/vault set remember-passphrase on\|off` | Writes `rememberPassphrase`. `off` also deletes the keychain entry right away |

Writes go through the host settings service against the `dsh-vault` namespace; all three are hot.

## Passphrase, credentials, API base

**Passphrase sources, in priority order:** inline command argument → `$DSH_VAULT_PASSPHRASE` env → the macOS keychain (only when `rememberPassphrase` is on and the platform is macOS). The command is registered with `recordInput: false`, so an inline passphrase never lands in session logs. With no source available the command fails with a hint listing the three options; the keychain is never consulted when `rememberPassphrase` is off.

**GitHub credentials:** `$GITHUB_TOKEN` first, else the logged-in `gh` CLI (`gh auth token`). Neither present → the command fails with a pointer to `gh auth login`; login is not this plugin's job.

**GitHub API endpoint:** `$DSH_VAULT_GITHUB_API` env wins over the `apiBaseUrl` config value, which wins over the default `https://api.github.com`. Trailing slashes are stripped. Mainly for pointing the backup/restore flow at a local stub for offline end-to-end testing; unset, behavior is unchanged.

## Commands

| Command | What it does |
| --- | --- |
| `/vault` (bare) | Prints the help text |
| `/vault backup [passphrase]` | Collects the backup set, builds the envelope, encrypts it, runs the encrypt-then-decrypt self-check (a failed check aborts before anything is pushed), then pushes `snapshot.enc` + `manifest.json` into `machines/<hostname>/`. Creates the private repo when missing (reported in the output). Reports file count, blob size, profile names and the passphrase source |
| `/vault list` | Table of every machine's backup in the vault: 机器 (with `← 本机` marker), 描述, 快照时间, 文件, 大小, 插件 version. Machines with a missing/corrupt manifest still get a row of dashes. Empty vault → a hint to back up first |
| `/vault restore` | No machine name = print the snapshot table plus the next-step hint |
| `/vault restore <machine>` | Prints the restore plan: machine + description, snapshot time and plugin version, file count and profile list, stash note — without executing |
| `/vault restore <machine> --yes [passphrase]` | Executes: stashes the current config, writes the snapshot back (profile manifests first), reinstalls each profile's plugins, warns on `file:` local-path deps. Ends with a reminder to restart dsh |
| `/vault restore <other-machine> --yes` | Same flow from a different machine's snapshot — this is migration |
| `/vault config` | Prints plugin version, dsh home, vault repo, resolved GitHub API base, machine name + description, remember-passphrase state (and keychain state), local backup-set file count and profiles |
| `/vault set <key> <value>` | See the table above; unknown keys fail with the accepted key list |

Wrong-passphrase decryption fails closed with a dedicated message (GCM auth failure) and writes nothing.

## Snapshot encryption format

Blob layout ("vault format v1", verified in `src/crypto.ts`):

```
bytes 0..7    magic "DSHVAULT"
byte  8       format version (1)
bytes 9..12   scrypt N   (uint32 BE)
bytes 13..16  scrypt r   (uint32 BE)
bytes 17..20  scrypt p   (uint32 BE)
bytes 21..52  salt       (32 bytes)
bytes 53..64  nonce      (12 bytes)
bytes 65..    ciphertext + 16-byte GCM tag
```

- Passphrase → scrypt-derived key (defaults N=32768, r=8, p=1, 32-byte key) → AES-256-GCM over the whole backup envelope. KDF parameters travel in the header, so snapshots decode with their own parameters.
- The plaintext envelope is a single JSON document (`dsh-vault-backup`, version 1) with base64-encoded file contents — no tar, no streaming.
- Before backup, an encrypt-then-decrypt self-check ensures a bad snapshot never replaces a good one; a failed self-check aborts with nothing pushed.
- Wrong passphrase on restore = GCM authentication failure → explicit error, nothing written.

## Backup set

**In** (`src/backupset.ts`, all optional — missing files are simply skipped):

- Top-level dsh-home files: `settings.yaml`, `settings.yaml.imported` (the archived pre-0.1.7 settings; backed up when present), `.credentials.yaml` (API keys), `APPEND_SYSTEM.md`, `models-store.json`, the home-level `cordis.patch.yml`.
- `agents/` recursively, up to depth 4, skipping `node_modules`.
- Each profile's manifest four-pack: `package.json` / `pnpm-lock.yaml` / `pnpm-workspace.yaml` / `cordis.patch.yml` — the patch is where 0.1.7+ plugin settings live. A profile counts as "carried" only if it contributed at least one of the four.

**Out** (excluded by omission — the collector never looks at them): `sessions/`, `storages/`, every `node_modules` (reinstalled from the manifest), `cordis.yml` (unconditionally rewritten by the host at startup), `.anonymous-user-id`, usage stats.

`.credentials.yaml` is stored with its original mode and forced back to 0600 on restore — the host hard-errors on wider perms.

## Restore mechanics

1. **Stash** — the current backup set is stashed to `~/.dsh/vault/stash/<timestamp>/` (best effort; restore proceeds even if the stash fails). The last 3 stashes are kept.
2. **Write back** — snapshot files land in the dsh home, profile manifests first (so the following installs run against them), then everything else.
3. **Reinstall** — for each profile carried in the snapshot: `dsh plugin --profile <profile> install` (a thin pnpm forward), up to 15 minutes each. Skipped with a warning when the `dsh` CLI is not on PATH.
4. **Local-path warnings** — `file:` dependencies in snapshot profile manifests that point at absolute local paths cannot resolve on another machine; restore lists them per profile for manual handling.
5. **Restart** — the command ends with a reminder to restart dsh for the restored config to take effect.

## Snapshot manifest

Stored plaintext next to the encrypted snapshot (`machines/<hostname>/manifest.json`) — the machine picker reads it without the passphrase, and it must never contain key material:

| Field | Meaning |
| --- | --- |
| `machine` | Sanitized hostname — the machine's directory name in the vault |
| `description` | The `machineDescription` label |
| `createdAt` | Snapshot time (ISO) |
| `pluginVersion` / `nodeVersion` | Which dsh-vault and Node produced it |
| `files` | Backup-set paths contained in the snapshot |
| `profileNames` | Profiles whose manifests are included (reinstalled on restore) |
| `blobSize` / `blobSha256` | Size and checksum of `snapshot.enc` |

Machine names are hostnames sanitized to `[A-Za-z0-9._-]`; two machines whose hostnames sanitize to the same directory will overwrite each other's snapshots.

## Vault layout

```
dsh-backup-<github username>/          ← private; override with /vault set repo
└── machines/<hostname>/
    ├── snapshot.enc               ← encrypted snapshot (latest only, overwrite by design)
    └── manifest.json              ← plaintext metadata (no key material)
```

The default repo name is `dsh-backup-<github login>`, created private on the first backup (only created when the owner is the authenticated user). Restore never creates a repo. Latest-only per machine is deliberate (see ADR 0003) — adding history would be a format-level change.

## Bundled skill

The package ships `dsh-vault-config`: asking the agent to configure backups or run a first backup loads the guide automatically. It checks GitHub credentials first, then collects repo / machine description / passphrase memory via `ask_user_question`, writes the `dsh-vault` config entry, and hands over to the first backup — with the rule that the user picks the passphrase and runs `/vault backup <passphrase>` themselves (inline arguments are never logged; typing it into ordinary chat would be).

## Uninstall

```bash
dsh plugin --profile <name> remove @aiwayds/dsh-vault
```

The host cleans up the profile automatically: the `dsh.profile.bundles` entry is spliced and the plugin's patch layer drops. This is a secrets/backup plugin, so be explicit about what **outlives** the removal — none of it is touched by `remove`:

1. **The macOS Keychain item** (service + account `dsh-vault`) holding a remembered passphrase. Turn it off before uninstalling with `/vault set remember-passphrase off` (which also deletes the entry), or delete the item afterwards in Keychain Access.
2. **The private GitHub repo `dsh-backup-<login>`** holding your encrypted snapshots (auto-created on first backup) — delete it on GitHub if unwanted.
3. **`~/.dsh/vault/stash/`** — up to 3 pre-restore stashes of the full config, including `.credentials.yaml` (mode 0600). Purge with `rm -r ~/.dsh/vault`.
4. **The `dsh-vault` config entry in the profile patch (`cordis.patch.yml`)** and the archived `vault:` section inside `~/.dsh/settings.yaml.imported` — remove the lines by hand.

## Known limitations

- `file:` absolute-path deps in a profile manifest (locally linked plugins) are invalid on another machine; restore warns about them and you handle those manually.
- `.env` and `storages/` (machine-absolute paths) don't migrate; session history doesn't migrate.
- Only the latest snapshot per machine is kept (deliberate, see ADR 0003).
- Restore's plugin reinstall needs the `dsh` CLI and `pnpm` on PATH.
- Hostname collisions (after sanitization) mean two machines sharing a vault can overwrite each other.

## Development

```bash
pnpm install && pnpm build && pnpm test   # unit + offline e2e suites
node scripts/smoke-boot.mjs               # real-host boot smoke (scratch profile)
node scripts/e2e-host.mjs                 # real GitHub round-trip (sandbox home + scratch repo)
./e2e/run-e2e.sh                          # podman container e2e (isolated ~/.dsh)
```

`pnpm test` runs the node:test suites (crypto, backup set, manifest, table, command dispatch, skill) plus an offline end-to-end loop — backup → list → restore `--yes` against a local GitHub API stub through `$DSH_VAULT_GITHUB_API` — and a packaged-upgrade regression test that installs the published baseline and upgrades it to a locally packed tarball.

Design docs: [CONTEXT.md](https://github.com/fan56/dsh-vault/blob/main/CONTEXT.md) (glossary) and [docs/adr/](https://github.com/fan56/dsh-vault/tree/main/docs/adr) (backup-set boundary, encryption scheme, overwrite snapshots, single-repo multi-machine layout).

---

Licensed under the [Apache 2.0-NC License](../LICENSE) (identifier: LicenseRef-Apache-2.0-NC; NC = No Claude, not Non-Commercial). Source-available, not OSI-approved open source. The license text comes from [try-works/apachenc](https://github.com/try-works/apachenc) with its optional automated-agent notice removed. Copyright 2026 fan56.
