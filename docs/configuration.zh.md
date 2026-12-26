# 配置与参考

dsh-vault 技术参考：配置入口、`/vault` 命令行为、口令与凭据解析、快照加密格式、备份集边界、恢复机制、卸载遗留与已知限制。事实与远端 `main` 分支一致（核实于 2026-12-21）。

## 环境要求

- 以 dsh 插件运行；支持的宿主范围声明在 [package.json](https://github.com/fan56/dsh-vault/blob/main/package.json) 的 `peerDependencies`（全部是可选 peer——缺宿主服务也能加载插件，但 `/vault` 命令注册需要宿主的 command registry）。
- Node engines：`^24.22.3 || >=26.13.1`。
- 零 npm 依赖：加密只用 Node 内置 `crypto`；GitHub 传输用全局 `fetch` 走 REST API。
- 恢复时的插件重装会在 shell 里执行 `dsh plugin --profile <name> install`，这一步要求 `dsh` CLI 与 `pnpm` 在 PATH 上。

## 配置入口（profile patch 的 `dsh-vault` 条目）

dsh 0.1.7 起，旧的 `settings.yaml` 只在启动时导入一次即改名 `settings.yaml.imported`，插件配置改存 profile patch。配置入口是 `~/.dsh/profiles/<profile>/cordis.patch.yml` 里的 `dsh-vault` 条目——与 `/vault set` 写回的是同一条目（全部字段 volatile：热生效，免重启）：

```yaml
- id: dsh-vault
  name: '@aiwayds/dsh-vault'
  config:
    repo: ""                        # owner/name 覆盖；空 = 默认 dsh-backup-<用户名>
    machineDescription: ""          # 写进快照清单的机器描述
    rememberPassphrase: false       # backup 时把口令存入 macOS 钥匙串
    apiBaseUrl: ""                  # GitHub API 端点覆盖（离线测试）；空 = api.github.com
```

| 键 | 默认值 | 说明 |
| --- | --- | --- |
| `repo` | `""` | Vault 仓库覆盖，形如 `owner/name`（校验 `^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+$`）；空 = 默认 `dsh-backup-<GitHub用户名>` |
| `machineDescription` | `""` | 写进快照清单的机器描述，跨机挑选快照时辨认用 |
| `rememberPassphrase` | `false` | 下一次带内联口令的 backup 把口令存入 macOS 钥匙串，restore 时自动复用 |
| `apiBaseUrl` | `""` | GitHub API 端点覆盖（高级：指向 stub/自建 API 做离线测试） |

这四个键同时就是插件的设置页面：宿主把 volatile 的 `Config` schema 投影成设置页，写入都落在这条 `dsh-vault` 条目里。

升级前的旧 `settings.yaml` 顶层 `vault:` 段**不会**自动迁移（entry id 是 `dsh-vault`，旧段名是 `vault`）——原文留在 `settings.yaml.imported`，用 `/vault set` 重新设置一次即可。

## `/vault set` 参考

| 命令 | 行为 |
| --- | --- |
| `/vault set repo <owner/name>` | 校验 `owner/name` 形状后写入 `repo`。`/vault set repo ""`（留空）恢复默认 `dsh-backup-<用户名>` |
| `/vault set machine-desc <描述>` | 写入 `machineDescription`；留空即清空（也接受别名 `description`） |
| `/vault set remember-passphrase on\|off` | 写入 `rememberPassphrase`。`off` 同时立刻删除钥匙串条目 |

写入走宿主 settings 服务，落在 `dsh-vault` 命名空间；三项都是热生效。

## 口令、凭据、API 端点

**口令来源优先级：** 命令内联参数 → `$DSH_VAULT_PASSPHRASE` 环境变量 → macOS 钥匙串（仅当 `rememberPassphrase` 开启且平台是 macOS）。命令以 `recordInput: false` 注册，内联口令不落会话日志。三种来源都没有时，命令报错并提示三种给法；`rememberPassphrase` 关闭时绝不会读钥匙串。

**GitHub 凭据：** 先 `$GITHUB_TOKEN`，否则用已登录的 `gh` CLI（`gh auth token`）。两者都缺 → 命令报错并指向 `gh auth login`；登录不在插件职责内。

**GitHub API 端点：** `$DSH_VAULT_GITHUB_API` 环境变量 > config 的 `apiBaseUrl` > 默认 `https://api.github.com`。结尾斜杠会被去掉。主要用于把备份/恢复流程指向本地 stub 做离线端到端测试；不配置时行为与现在完全一致。

## 命令

| 命令 | 行为 |
| --- | --- |
| `/vault`（裸命令） | 打印帮助 |
| `/vault backup [口令]` | 收集备份集 → 打包 envelope → 加密 → 加密自检（失败则中止，不推送任何数据）→ 推送 `snapshot.enc` + `manifest.json` 到 `machines/<hostname>/`。仓库不存在时自动创建（输出会注明）。输出文件数、blob 大小、profile 名与口令来源 |
| `/vault list` | 表格列出 Vault 里所有机器的备份：机器（带 `← 本机` 标记）、描述、快照时间、文件数、大小、插件版本。manifest 缺失/损坏的机器也会以一排 `-` 占位显示。空 Vault → 提示先备份 |
| `/vault restore` | 不带机器名 = 打印快照表与下一步提示 |
| `/vault restore <机器>` | 打印恢复计划：机器与描述、快照时间与插件版本、文件数与 profile 列表、暂存说明——不执行 |
| `/vault restore <机器> --yes [口令]` | 执行：暂存当前配置 → 写回快照（profile 清单优先）→ 重装各 profile 插件 → 对 `file:` 本地路径依赖给出警告。结尾提醒重启 dsh |
| `/vault restore <别的机器> --yes` | 同一流程恢复另一台机器的快照——即迁移 |
| `/vault config` | 打印插件版本、dsh home、Vault 仓库、解析后的 GitHub API 端点、机器名与描述、记住口令状态（及钥匙串状态）、本地备份集文件数与 profile |
| `/vault set <键> <值>` | 见上表；未知键报错并列出可选键 |

口令错误时解密以 GCM 认证失败的形式明确报错，不写任何文件。

## 快照加密格式

blob 布局（"vault format v1"，出处 `src/crypto.ts`）：

```
bytes 0..7    magic "DSHVAULT"
byte  8       format version (1)
bytes 9..12   scrypt N   (uint32 BE)
bytes 13..16  scrypt r   (uint32 BE)
bytes 17..20  scrypt p   (uint32 BE)
bytes 21..52  salt       (32 字节)
bytes 53..64  nonce      (12 字节)
bytes 65..    密文 + 16 字节 GCM tag
```

- 口令 → scrypt 派生密钥（默认 N=32768、r=8、p=1，32 字节密钥）→ 对整个备份 envelope 做 AES-256-GCM。KDF 参数随头部携带，快照按自己的参数解码。
- 明文 envelope 是单个 JSON 文档（`dsh-vault-backup`，version 1），文件内容 base64 编码——不引入 tar、不做流式处理。
- backup 前做加密自检（加密后立即解回核对），坏快照不会顶掉好快照；自检失败直接中止，什么都没推送。
- restore 时口令错误 = GCM 认证失败 → 明确报错，不写任何文件。

## 备份集

**进**（`src/backupset.ts`，全部可选——缺了就跳过）：

- dsh home 顶层文件：`settings.yaml`、`settings.yaml.imported`（0.1.7 前旧设置的存档，存在即备份）、`.credentials.yaml`（API keys）、`APPEND_SYSTEM.md`、`models-store.json`、home 级 `cordis.patch.yml`。
- `agents/` 递归收集，最多 4 层，跳过 `node_modules`。
- 每个 profile 的清单四件套：`package.json` / `pnpm-lock.yaml` / `pnpm-workspace.yaml` / `cordis.patch.yml`——0.1.7 起插件设置就住在 patch 里。profile 至少贡献了四件之一才算「被携带」。

**不进**（收集器根本不看——按缺省排除）：`sessions/`、`storages/`、一切 `node_modules`（按清单重装）、`cordis.yml`（宿主启动时无条件重写）、`.anonymous-user-id`、使用统计。

`.credentials.yaml` 按原 mode 存入快照，restore 时强制回 0600——宿主对更宽的权限直接报错。

## 恢复机制

1. **暂存** —— 当前备份集先暂存到 `~/.dsh/vault/stash/<时间戳>/`（尽力而为；暂存失败恢复照常进行）。保留最近 3 份。
2. **写回** —— 快照文件落回 dsh home：profile 清单先写（让接下来的安装有清单可用），其余随后。
3. **重装** —— 对快照携带的每个 profile 执行 `dsh plugin --profile <profile> install`（对 pnpm 的薄封装），每个最多 15 分钟。`dsh` CLI 不在 PATH 上时跳过并警告。
4. **本地路径警告** —— 快照 profile 清单里指向绝对本地路径的 `file:` 依赖在别的机器上无效；restore 会按 profile 列出，需手工处理。
5. **重启** —— 命令结尾提醒重启 dsh，恢复的配置才生效。

## 快照清单（manifest）

明文存放在加密快照旁（`machines/<hostname>/manifest.json`）——restore 的机器选择器不拿口令就能读它，其中绝不含密钥材料：

| 字段 | 含义 |
| --- | --- |
| `machine` | 净化后的主机名——该机器在 Vault 里的目录名 |
| `description` | `machineDescription` 标签 |
| `createdAt` | 快照时间（ISO） |
| `pluginVersion` / `nodeVersion` | 产出一个快照用的 dsh-vault 与 Node 版本 |
| `files` | 快照包含的备份集路径 |
| `profileNames` | 携带清单的 profile（restore 时重装） |
| `blobSize` / `blobSha256` | `snapshot.enc` 的大小与校验和 |

机器名是主机名净化到 `[A-Za-z0-9._-]` 的结果；两台主机名净化后相同的机器会互相覆盖快照。

## Vault 布局

```
dsh-backup-<github用户名>/          ← private，可 /vault set repo 覆盖
└── machines/<hostname>/
    ├── snapshot.enc               ← 加密快照（每机只留最新，覆盖式）
    └── manifest.json              ← 明文元数据（无密钥材料）
```

默认仓库名 `dsh-backup-<GitHub用户名>`，首次 backup 时以 private 创建（仅当 owner 是当前认证用户时才创建）。restore 永远不会创建仓库。每机只留最新快照是刻意为之（见 ADR 0003）——想加历史是格式级变更。

## 内置 skill

包内自带 `dsh-vault-config`：直接让 agent「帮我配置备份 / 做首次备份」，指南会自动加载。它先检查 GitHub 凭据，再用 `ask_user_question` 问答式收集仓库、机器描述、口令记忆，代写 `dsh-vault` 配置条目，然后引导首次备份——并守住两条规矩：口令由用户自定、由用户自己执行 `/vault backup <口令>`（内联参数不落日志；打在普通对话里会进 session 日志）。

## 卸载

```bash
dsh plugin --profile <name> remove @aiwayds/dsh-vault
```

宿主会自动清理 profile：`dsh.profile.bundles` 条目被摘除，插件的 patch 层随之卸下。但这是一个涉密/备份插件，有几样东西**在卸载后仍然留存**——`remove` 一概不碰，需自行处置：

1. **macOS 钥匙串条目**（service + account 均为 `dsh-vault`），存着记住的口令。卸载前先 `/vault set remember-passphrase off`（会顺带删掉条目），或卸载后在「钥匙串访问」里手工删除。
2. **GitHub 私有仓库 `dsh-backup-<用户名>`**（首次 backup 自动创建），存着加密快照——不需要就在 GitHub 上删除。
3. **`~/.dsh/vault/stash/`**——最多 3 份 restore 前的整包配置暂存（含 `.credentials.yaml`，权限 0600）。`rm -r ~/.dsh/vault` 清掉。
4. **profile patch（`cordis.patch.yml`）里的 `dsh-vault` 配置条目**，以及 `~/.dsh/settings.yaml.imported` 里存档的旧 `vault:` 段——手工删除相关行。

## 已知限制

- profile 清单里的 `file:` 绝对路径依赖（如本地 link 的插件）在别的机器上无效，restore 会警告，需手工处理。
- `.env`、`storages/`（含机器绝对路径）不迁移；会话历史不迁移。
- 每机只留最新快照（刻意为之，见 ADR 0003）。
- restore 的插件重装依赖 `dsh` CLI 与 `pnpm` 在 PATH 上。
- 主机名净化后撞名的两台机器共用一个 Vault 会互相覆盖快照。

## 开发

```bash
pnpm install && pnpm build && pnpm test   # 单测 + 离线 e2e
node scripts/smoke-boot.mjs               # 真宿主 boot 冒烟（scratch profile）
node scripts/e2e-host.mjs                 # 真 GitHub 回环（沙箱 home + scratch repo）
./e2e/run-e2e.sh                          # podman 容器 e2e（隔离 ~/.dsh）
```

`pnpm test` 跑 node:test 套件（crypto、备份集、manifest、表格、命令分发、skill），外加一条离线端到端链路——通过 `$DSH_VAULT_GITHUB_API` 指向本地 GitHub API stub，走 backup → list → restore `--yes`——以及一个打包升级回归测试（装已发布基线、升级到本地 pack 的 tarball）。

设计文档：[CONTEXT.md](https://github.com/fan56/dsh-vault/blob/main/CONTEXT.md)（术语表）与 [docs/adr/](https://github.com/fan56/dsh-vault/tree/main/docs/adr)（备份集边界、加密方案、覆盖式快照、单 repo 多机布局）。

---

本项目基于 [Apache 2.0-NC 许可证](../LICENSE) 发布（标识：LicenseRef-Apache-2.0-NC；NC 指 No Claude，不是 Non-Commercial）。该许可证为 source-available 许可，不是 OSI 认可的开源许可证。许可证文本取自 [try-works/apachenc](https://github.com/try-works/apachenc)，仅删去了其中可选的自动化代理提示段。Copyright 2026 fan56。
