### Found it useful? [Give it a Star on GitHub](https://github.com/fan56/dsh-vault/stargazers) · Follow the author on [Xiaohongshu](https://xhslink.cn/o/Qf1iWPJZiM)

![Example feature preview](preview.svg)

Encrypted backup, one-command restore and cross-machine migration of your dsh home config — through your own private GitHub repo.

## Highlights

- **Encrypted before it leaves the machine.** The whole config is packed into one blob and sealed with scrypt + AES-256-GCM — Node's built-in crypto, zero npm dependencies. A leaked GitHub token does not expose your snapshots.
- **Your own private vault.** Snapshots land in `dsh-backup-<you>`, a private repo under your GitHub account, auto-created on the first backup.
- **One command pulls a new machine flat.** `/vault restore` writes the config back and reinstalls every profile's plugins from the snapshot manifest — cross-machine restore doubles as migration.
- **You hold the key.** Passphrase: inline (never logged), `$DSH_VAULT_PASSPHRASE`, or the macOS keychain. A lost passphrase means the snapshot is unreadable — there is no recovery, by design.
- **Restore can't surprise you.** Plan preview first, `--yes` to execute; the current config is stashed locally (last 3 kept) before anything is overwritten.
- **Hot config.** `/vault set repo | machine-desc | remember-passphrase` takes effect immediately, no restart.

## Install

Restart dsh after installing; `/vault config` prints the plugin version when it is up.

```bash
dsh plugin --profile <profile> add @aiwayds/dsh-vault
```

## Turn it on

| Goal | What to do |
|---|---|
| First backup | `/vault backup <passphrase>` — the private repo is created on first run and an encrypted snapshot is pushed |
| Stop retyping the passphrase | `/vault set remember-passphrase on`, then do one backup with an inline passphrase — it lands in the macOS keychain |
| Let the agent drive | Ask "帮我配置备份" — the bundled `dsh-vault-config` skill collects repo, machine description and passphrase memory, then writes the config |

Configuration keys, command reference, encryption format and uninstall leftovers: see the README's docs/configuration.md on GitHub.
