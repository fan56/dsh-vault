# Changelog

## Unreleased

### Changed
- Switch license from MIT to Apache 2.0-NC (source-available, No Claude exclusion; see LICENSE).

## 0.9.5 (2026-12-23)

### Added

- **Optional Tier-A `ctx.uiSurface` integration (ADR-0015)** (`src/ui-surface.ts`): zero runtime dependencies, structural typing only, safe `ctx.get?.('uiSurface') ?? ctx.uiSurface` probe with `forPlugin?.('@aiwayds/dsh-vault')`, fail-open try/catch, and safe no-op handle when absent.
  - Registers right-aligned `status` pill showing vault repo and local backup-set readiness.
  - Registers `overview` panel (`Vault`) with non-secret KV summary (plugin version, repo, machine, passphrase/keychain status, last manifest, backup set summary), local backup-set files table (`statSync`-only via `collectBackupSetMetadata`, never reading `.credentials.yaml` or plaintext passphrases), and `refresh` action.
  - Wires `/vault ui` command (opens panel when `ctx.uiSurface` is active, otherwise returns plain-text non-secret summary) and clean disposal on plugin unload.
  - Adds unit tests in `test/ui-surface.test.mjs`.

## 0.9.1 (2026-12-16)

### Added

- **Configurable GitHub API base URL (issue #1)** — `src/gh.ts` `resolveApiBase(configured?)`: `$DSH_VAULT_GITHUB_API` env first, then the `apiBaseUrl` config value, then the official `https://api.github.com` endpoint; trailing slashes stripped. `GhClient` takes the config value as an optional third constructor argument; `apiBaseUrl` joins the volatile `Config` schema (default `''`), flows through `makeClient`, and `/vault config` prints the resolved base. Unset config + unset env behaves exactly as before.
- **Offline end-to-end backup → list → restore test** (`test/e2e-backup-restore.test.mjs`) — a `node:http` stub implements the exact REST surface `gh.ts` uses; with the override pointed at it, the suite drives the real command handler through backup → list → restore --yes into a wiped scratch `DSH_HOME` (byte-identical files, `.credentials.yaml` back at 0600) and proves tamper detection: a flipped mid-blob snapshot fails decryption and writes nothing. Also pins `resolveApiBase`'s unset-everything result to `https://api.github.com`.
- **Config-branch e2e coverage** — with `$DSH_VAULT_GITHUB_API` deleted, `apiBaseUrl` config points at the stub and asserts backup requests reach it through `cfgNow().apiBaseUrl → makeClient → new GhClient` (mutation-checked).
- **npm packaged upgrade regression test** (`test/packaged-upgrade.test.mjs`) — installs the published baseline release and upgrades it to the locally packed tarball, asserting the published manifest carries no `preinstall`/`install`/`postinstall` hook, that the upgrade emits no pnpm 11 unapproved-build report, and that the bundle patch and plugin entry still ship.
- README (en/zh) and the bundled `dsh-vault-config` skill document `$DSH_VAULT_GITHUB_API` / `apiBaseUrl`.

### Changed

- **0.3.0-rc.2 wave (host adaptation)**: devDependencies exact pins `0.3.0-rc.1` -> `0.3.0-rc.2`; peer ranges unchanged; CI/release host pins and canary PIN moved to `0.3.0-rc.2`; lockfile regenerated from origin/main for the rc.2 closure. No source changes in the adaptation commit itself.
- **Versioning**: this release supersedes the unpublished `0.8.4` draft; npm latest was `0.8.3` and the `v0.9.0` tag already existed on main, so the runtime features merged on main since 0.8.3 (configurable GitHub API base URL, offline e2e suite, packaged-upgrade test) are first published here as 0.9.1.

## 0.8.2 (2026-11-13)

### Fixed

- **The published package no longer carries an install lifecycle hook — the inline `postinstall` became `prepare` — so pnpm 11 updates stop failing with `ERR_PNPM_IGNORED_BUILDS` (fixing pnpm 11 strictDepBuilds update failures; see dsh-subagent-registry#10).** pnpm 11 defaults to `strictDepBuilds`: an install of a dependency declaring an unapproved `preinstall`/`install`/`postinstall` exits non-zero, and the dsh host plugin manager rolls the update back — with 0.8.1's `postinstall` every plugin update failed that gate. The hook was only ever a dev-machine convenience (the linker stands down outside a repo checkout, so it was already a no-op in consumer trees); npm and pnpm never run `prepare` for registry dependencies, and pnpm's gate set is exactly those three install hooks, so the published manifest is now hook-free while the dev closure linking keeps running from the root `prepare` hook (CI's explicit `node scripts/link-dsh-closure.mjs` step is unaffected).
- **The closure linker's stand-down guard also exits when `INIT_CWD` is set and is not the repo root** — npm runs `prepare` inside a throwaway clone when installing a git dependency, and a root install invoked from a subdirectory resolves here with an `INIT_CWD` elsewhere. `INIT_CWD` equal to the repo root (a normal root install) and an unset `INIT_CWD` (a direct `node scripts/link-dsh-closure.mjs` call) still link; a `realpathSync` failure exits 0. The boot smoke also locates its packed tarball by enumerating the pack destination instead of parsing `npm pack` stdout, which the `prepare` hook would now pollute.

### Changed

- **0.2.2-rc.2 closure ride**: devDeps pins `@deepseek-ai/dsh-commands` / `dsh-settings` / `dsh-skill` `0.2.2-rc.1` → `0.2.2-rc.2` (pnpm-lock re-resolved against registry.npmjs.org; `cordis` 4.1.0 / `schemastery` 3.19.0 pins unchanged). The lockfile advance also carries the transitive `zod` 4.4.3 → 4.6.6 drift from the rc.2 closure. Peer floors untouched: `>=0.2.0-rc.2` stays true on the new rc — the host preflight matches ranges with `includePrerelease`. Zero source changes. Verified against the rc.2 dev closure: e2e suite fully PASS on this branch's adapted state.

## 0.8.1 (2026-11-12)

### Fixed

- **0.8.0 tarball broken: postinstall declared but its script never shipped** — package.json declared `scripts.postinstall` (`node scripts/link-dsh-closure.mjs`) while the `files` whitelist never listed `scripts/`, so the published tarball had no such file and every consumer install died with MODULE_NOT_FOUND (taking the whole `pnpm add` batch down with it). Fixed in two layers: (1) `files` now ships `scripts/` — the whole dir, drift-proof against future postinstall additions (dev-only `e2e-host.mjs` / `smoke-boot.mjs` are inert in the tarball); (2) the postinstall hook is now an inline existence check that runs the linker only when the file actually shipped, and warns + exits 0 otherwise — even if `files` drifts again, consumer installs can no longer hard-fail. Also fixed the linker's consumer guard: it probed `src/` as the consumer-install signal, but `src` ships IN the tarball (the 0.8.0 manifest includes `package/src/*`), so with `scripts/` now shipped the old guard would have passed on consumer machines and `rm -rf`ed their `@deepseek-ai/*` into symlinks to a global dsh closure. The guard now probes `.git`, which npm never packs regardless of the `files` whitelist.

## 0.8.0 (2026-11-06)

### Changed

- **0.2.2-rc.1 closure ride**: devDeps pins `@deepseek-ai/dsh-commands` / `dsh-settings` / `dsh-skill` `0.2.1-rc.5` → `0.2.2-rc.1` (pnpm-lock re-resolved against registry.npmjs.org). `@deepseek-ai/cordis` moves `4.0.4` → `4.1.0` and `@deepseek-ai/schemastery` `3.18.4` → `3.19.0` — the rc.1 closure peers `~4.1.0` / `~3.19.0`, so the bump keeps one copy of each and one type graph. Peer floors untouched: `>=0.2.0-rc.2` stays true on the new rc — the host preflight matches ranges with `includePrerelease`. ci.yml already resolves newest-of(`latest`,`next`) with the prerelease-aware comparator; release.yml's leftover `sort -V` pick is now switched to the same compare (see below). Verified against the rc.1 dev closure: tsc check clean, 29 pass / 0 fail, real-host smoke boot PASS.
- **release.yml picks the host closure with ci.yml's prerelease-aware compare** — the leftover `sort -V` decision (which ranks an rc above a same-version stable once one lands on `latest`) is replaced by the same node comparator ci.yml uses, so the release gates against exactly the closure CI installs. Review hardening on top: the rc segments compare NUMERICALLY per dot segment (`rc.10` > `rc.2` — the plain string compare would pick the OLDER rc once an index reaches two digits; latent only, `latest` has always been a stable, and the pre-existing ci.yml copies keep the string form, so the two agree in practice today).
- **0.2.1 host-line adaptation (0.2.1-rc.2 closure)**: devDeps pins `@deepseek-ai/dsh-commands` / `dsh-settings` / `dsh-skill` `0.2.0-rc.2` → `0.2.1-rc.2` (pnpm-lock re-resolved against registry.npmjs.org; cordis 4.0.4 / schemastery 3.18.4 pins unchanged). Peer floors untouched: `>=0.2.0-rc.2` stays true on both host lines — the host preflight matches with `semver.satisfies(..., { includePrerelease: true })`, verified live on a 0.2.1-rc.2 scratch host (plugin composes into the profile tree, boots clean, the `/vault` command registers). ci.yml: the 2026-10-17 pin-tower hunk reverted — newest-of(`latest`,`next`) live selection restored. Zero source changes.
- **Raise dsh host floor to 0.2.0-rc.2**（peer floors：`dsh-commands` / `dsh-settings` / `dsh-skill` `>=0.2.0-rc.2`；dev 钉 exact `0.2.0-rc.2`，pnpm-lock 对 registry.npmjs.org 重解析；README 同步）。cordis 4.0.4 / schemastery 3.18.4 钉版保持不动；零源码改动，0.2.0 为消化波。
- dsh 支持下限抬到 `>= 0.1.7-rc.1`（peer floors：`dsh-commands` / `dsh-settings` / `dsh-skill`；README 同步）。dev 闭包随 0.1.7-rc.1 线，cordis 4.0.4 / schemastery 3.18.4 随动（满足新线 peer）。
- **备份集跟上 0.1.7 settings 新体系**：宿主启动时把旧 settings.yaml 导入一次后改名为 `settings.yaml.imported`，用户插件设置改存各 profile 的 `cordis.patch.yml`。备份目标相应扩展——`settings.yaml.imported`（存在即备份，旧值的唯一存档）进入备份集；profile patch 原本就在清单四件套里，无需改动；旧 `settings.yaml` 存在时照旧备份（向后兼容）。
- **自身配置迁到 0.1.7 settings 体系**（编译所需，`SettingsScope`/`register` 已删）：`Config` schema 以模块级导出声明（repo / machineDescription / rememberPassphrase，全部 volatile），`apply(ctx, config)` 经 volatile 引用读值；`/vault set` 写回的 ns 从旧命名空间 `vault` 改为 profile entry id `dsh-vault`。**旧 settings.yaml 的 `vault:` 段不会自动迁移**（段名 ≠ entry id），原文留在 `settings.yaml.imported`，用 `/vault set` 重设一次即可。SKILL.md 与 README 配置章节同步改写。
- Plugin Manager 展示元数据：新增 icon.svg 与 locale/{en,zh}.json（`meta.title`/`meta.description`，官方 readPluginMeta 约定），package.json 声明 `icon` 并将两者入包。

## 0.5.0

### Changed

- dsh 支持下限抬到 `>= 0.1.5-rc.2`（peer floors：`dsh-commands` / `dsh-settings` / `dsh-skill`；README 同步）。dev 闭包随 0.1.5-rc.2 线（0.1.5 是 rc.1 的纯版本重钉、代码零差异）。

## 0.4.1

### Changed

- 内置 skill 改名：`dsh-vault` → `dsh-vault-config`（生态统一：配置/使用指南类 skill 一律以 `-config` 结尾）。skill 为进程内注册、包外零落盘——升级即自动迁移：更新包并重启 dsh 后新名生效，旧斜杠名 `/dsh-vault` 不再解析，无任何手工清理项。README 内置技能节与 skill 路径同步更新。

## 0.4.0

### Added

- **内置技能（bundled skill）**：插件随包注册 `dsh-vault` skill（`skills/dsh-vault/SKILL.md`，经 `ctx.skills.registerProvider`，与 dsh-llm-proxy 同款机制）。用户在会话里问备份/迁移/配置 vault 时，agent 自动加载指南；指南核心是一段 ask_user_question 交互式配置向导——先查 `gh auth status`，再逐题收集（仓库 owner/name、机器描述、是否钥匙串记口令），代写 settings.yaml 的 `vault:` 段，并引导用户以 `/vault backup <口令>` 完成首次备份（口令不落会话日志、遗失不可解两条红线写进指南）。
- README（en/zh）新增「配置 / Configuration」一节：`vault:` 三键表格、口令来源优先级、GitHub 凭据来源，并指向内置 skill。
- 新增 `test/skill.test.mjs`：provider 注册、候选元数据（500 字符路由预算、resourceBase 指向打包的 skills/ 目录）、get() 去除 frontmatter、硬编码 description 与 SKILL.md frontmatter 反漂移断言、`stripFrontmatter` 边界。

## 0.3.1

### Changed

- README（en/zh）新增「卸载」一节：`dsh plugin remove` 命令、宿主自动清理范围（bundles 条目 + patch 层），以及四样卸载后仍留存的物件——钥匙串条目 `dsh-vault`（先 `/vault set remember-passphrase off` 或事后在钥匙串访问删除）、GitHub 私有仓库 `dsh-backup-<用户名>`、`~/.dsh/vault/stash/` 暂存（含 `.credentials.yaml`，`rm -r ~/.dsh/vault` 清除）、settings.yaml 的 `vault:` 段。
- boot 冒烟（`scripts/smoke-boot.mjs`）新增卸载环节：boot 证明之后执行 `dsh plugin --profile smoke remove`，并断言组合树已回到 stock 形态（再次 `--dump-config` 中插件 id 消失）。

## 0.3.0

### Changed

- **BREAKING — 只跟随 dsh RC/stable 线，alpha 线退役**：README 宣布本插件仅支持 rc/stable 宿主线，不再支持 alpha 线。
- **dsh host floor `>= 0.1.2-rc.1`**：peerDependencies 下限全部迁到 0.1.2-rc.1，devDependencies 闭包精确钉版 0.1.2-rc.1（原 0.1.2-alpha.4）。
- CI 与发版工作流安装 dsh CLI 改为运行时解析 `latest`（stable）/`next`（rc）dist-tag 中更新者（plain semver compare，stable 0.1.2+ 上线 `latest` 即自动胜出），不再读已退役的 `@alpha`。
- **BREAKING — dsh host floor `>= 0.1.2-alpha.3`, rc-line support dropped**: all pins move to the 0.1.2-alpha.3 host closure（peers cordis ^4.0.2、dsh-commands / dsh-settings >=0.1.2-alpha.3、schemastery ^3.18.2；devDependencies 精确钉版）。
- dsh-settings 0.1.2-alpha.3 移除了 `settingsNamespace()` 运行时助手：`vault` 命名空间改为普通字面量（类型级品牌校验 `SettingsNamespaceInput` + 宿主侧运行时校验）；通过 type-only side-effect import 保留 dsh-settings 对 cordis 的 ctx.settings 增强。

### Added

- CI 的 dsh CLI 安装改走滚动 `@alpha` dist-tag（latest 仍指向被放弃的 rc 线），并新增 `scripts/link-dsh-closure.mjs` 把 `node_modules/@deepseek-ai/*` 指到已装宿主的闭包，typecheck / 单测 / smoke 与宿主完全同源。

## 0.1.0

首个版本。

- `/vault backup [口令]`：打包备份集（settings、credentials、agents、profile 清单四件套、home 级 patch、models-store），scrypt + AES-256-GCM 整包加密后推送到 GitHub 私有仓库（默认 `dsh-backup-<github用户名>`，不存在则自动创建），按 hostname 分目录，只保留最新快照。
- `/vault restore [机器] --yes [口令]`：列出 Vault 中所有机器的快照（读明文 manifest，免解密），跨机选择即迁移；解密 → 本地暂存当前配置 → 覆盖写回 → 按 profile 清单执行 `dsh plugin --profile <name> install` 重装插件。
- `/vault config` / `/vault set repo|machine-desc|remember-passphrase <值>`：查看与修改设置（settings.yaml 的 `vault` 命名空间）。
- 口令来源三通道：命令内联（`recordInput: false` 不落会话日志）、`DSH_VAULT_PASSPHRASE` 环境变量、macOS 钥匙串（`remember-passphrase on` 时 backup 自动存入）。
- 零 npm 依赖：加密只用 Node 内置 `crypto`，GitHub 传输走 REST + `gh auth token`/`GITHUB_TOKEN`（GitHub 登录不在插件职责内）。
