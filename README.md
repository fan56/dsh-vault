<div align="center">
  <img src="icon.svg" width="72" height="72" alt="dsh-vault icon">

  # dsh-vault

  **Encrypted backup, one-command restore and cross-machine migration of your dsh home config — through your own private GitHub repo.**

  [![npm version](https://img.shields.io/npm/v/@aiwayds/dsh-vault.svg?label=npm)](https://www.npmjs.com/package/@aiwayds/dsh-vault)

  [English](README.md) | [简体中文](README.zh.md)
</div>

<div align="center">
  <h3>Found it useful? <a href="https://github.com/fan56/dsh-vault/stargazers">Give it a Star on GitHub</a><br>Follow the author on <a href="https://xhslink.cn/o/Qf1iWPJZiM">Xiaohongshu</a></h3>
</div>

## Highlights

- **Encrypted before it leaves the machine.** The whole config is packed into one blob and sealed with scrypt + AES-256-GCM — Node's built-in `crypto`, zero npm dependencies. A leaked GitHub token does not expose your snapshots.
- **Your own private vault.** Snapshots land in `dsh-backup-<you>`, a private repo under your GitHub account, auto-created on the first backup. No third-party service in between.
- **One command pulls a new machine flat.** `/vault restore` writes the config back and reinstalls every profile's plugins from the snapshot manifest — cross-machine restore doubles as migration.
- **You hold the key.** The passphrase is yours alone: inline in the command (never logged), `$DSH_VAULT_PASSPHRASE`, or the macOS keychain. A lost passphrase means the snapshot is unreadable — by design, there is no recovery.
- **Restore can't surprise you.** A plan preview first, `--yes` to execute; the current config is stashed locally (last 3 kept) before anything is overwritten; `.credentials.yaml` always comes back at mode 0600.
- **Every machine, one vault.** Each machine writes only into its own `machines/<hostname>/` folder; each keeps just its newest snapshot, and a plaintext manifest (no key material) drives the machine picker.
- **Hot config, no restart.** `/vault set repo | machine-desc | remember-passphrase` writes the profile patch and takes effect immediately.
- **Ask the agent instead of reading docs.** The bundled `dsh-vault-config` skill loads when you ask for help with backups, and walks repo / machine description / passphrase memory interactively.

## Install

Requires the dsh RC/stable line — check `peerDependencies` in [package.json](https://github.com/fan56/dsh-vault/blob/main/package.json) for the supported host range.

```bash
dsh plugin --profile <profile> add @aiwayds/dsh-vault
```

Restart dsh after installing. Run `/vault config` — a line starting with `dsh-vault` and the plugin version confirms the plugin is up.

## Turn it on

| Goal | What to do |
|---|---|
| First backup | Run `/vault backup <passphrase>` — the private repo is created on first run and an encrypted snapshot is pushed |
| Stop retyping the passphrase | Run `/vault set remember-passphrase on`, then do one backup with an inline passphrase — it is stored in the macOS keychain and reused automatically |
| Let the agent drive | Ask the agent "帮我配置备份" / "back up my dsh config" — the bundled `dsh-vault-config` skill collects repo, machine description and passphrase memory, then writes the config for you |
| Check state anytime | `/vault config` shows the version, vault repo, GitHub API endpoint, machine name and local backup-set size |

## More details

- **Configuration keys, `/vault` command reference, encryption format, backup-set boundary, uninstall leftovers, troubleshooting** — [English](docs/configuration.md) · [简体中文](docs/configuration.zh.md)
- **Design docs** — [CONTEXT.md](https://github.com/fan56/dsh-vault/blob/main/CONTEXT.md) (glossary) and [docs/adr/](https://github.com/fan56/dsh-vault/tree/main/docs/adr) (backup-set boundary, encryption scheme, latest-only snapshots, single-repo multi-machine layout)

<div align="center">
  <h3>Found it useful? <a href="https://github.com/fan56/dsh-vault/stargazers">Give it a Star on GitHub</a><br>Follow the author on <a href="https://xhslink.cn/o/Qf1iWPJZiM">Xiaohongshu</a></h3>
</div>

---

Licensed under the [Apache 2.0-NC License](./LICENSE) (identifier: LicenseRef-Apache-2.0-NC; NC = No Claude, not Non-Commercial). Source-available, not OSI-approved open source. The license text comes from [try-works/apachenc](https://github.com/try-works/apachenc) with its optional automated-agent notice removed. Copyright 2026 fan56.
