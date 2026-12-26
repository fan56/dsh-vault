<div align="center">
  <img src="icon.svg" width="72" height="72" alt="dsh-vault icon">

  # dsh-vault

  **把本机 dsh 配置加密备份到自己的 GitHub 私有仓库，新机器一条命令拉平——恢复配置、按清单重装插件，跨机恢复即迁移。**

  [![npm version](https://img.shields.io/npm/v/@aiwayds/dsh-vault.svg?label=npm)](https://www.npmjs.com/package/@aiwayds/dsh-vault)

  [English](README.md) | [简体中文](README.zh.md)
</div>

<div align="center">
  <h3>觉得有用？<a href="https://github.com/fan56/dsh-vault/stargazers">去 GitHub 点个 Star</a><br>关注作者：<a href="https://xhslink.cn/o/Qf1iWPJZiM">小红书</a></h3>
</div>

## 亮点

- **离开本机前就加密。** 整个配置打包成一个 blob，用 scrypt + AES-256-GCM 封死——只用 Node 内置 `crypto`，零 npm 依赖。GitHub token 泄露，快照也读不出来。
- **Vault 就在你自己的账号下。** 快照落在 `dsh-backup-<你>` 这个 GitHub 私有仓库里，首次备份自动创建，中间没有任何第三方服务。
- **新机器一条命令拉平。** `/vault restore` 把配置写回去，再按快照清单把每个 profile 的插件重装一遍——跨机恢复即迁移。
- **钥匙只在你手里。** 口令三种给法：命令内联（不落日志）、`$DSH_VAULT_PASSPHRASE` 环境变量、macOS 钥匙串。口令遗失 = 快照永久不可解——刻意如此，插件不做找回。
- **恢复不会偷袭。** 先给恢复计划预览，`--yes` 才执行；覆盖前把当前配置暂存在本地（保留最近 3 份）；`.credentials.yaml` 恢复后强制 0600 权限。
- **一个 Vault 放所有机器。** 每台机器只写自己的 `machines/<hostname>/` 目录，每机只留最新一份快照；明文 manifest（不含密钥材料）负责跨机挑选。
- **配置热生效，免重启。** `/vault set repo | machine-desc | remember-passphrase` 写回 profile patch，立即生效。
- **让 agent 替你读文档。** 内置 `dsh-vault-config` skill：一句「帮我配置备份」就会加载，问答式收集仓库、机器描述、口令记忆，然后代写配置。

## 安装

要求 dsh RC/stable 线——支持的宿主范围见 [package.json](https://github.com/fan56/dsh-vault/blob/main/package.json) 的 `peerDependencies`。

```bash
dsh plugin --profile <profile> add @aiwayds/dsh-vault
```

装完重启 dsh。运行 `/vault config`，看到以 `dsh-vault` 开头、带插件版本的那一行即安装成功。

## 开启

| 目标 | 做法 |
|---|---|
| 首次备份 | 运行 `/vault backup <口令>`——首次运行自动创建私有仓库并推送加密快照 |
| 不想每次输口令 | 先 `/vault set remember-passphrase on`，再做一次带口令的备份——口令存入 macOS 钥匙串，之后自动复用 |
| 让 agent 代劳 | 直接说「帮我配置备份」——内置 `dsh-vault-config` skill 会问答式收集仓库、机器描述、口令记忆，然后代写配置 |
| 随时查状态 | `/vault config` 显示版本、Vault 仓库、GitHub API 端点、机器名与本地备份集大小 |

## 更多细节

- **配置键、`/vault` 命令参考、加密格式、备份集边界、卸载遗留、排障** —— [简体中文](docs/configuration.zh.md) · [English](docs/configuration.md)
- **设计文档** —— [CONTEXT.md](https://github.com/fan56/dsh-vault/blob/main/CONTEXT.md)（术语表）与 [docs/adr/](https://github.com/fan56/dsh-vault/tree/main/docs/adr)（备份集边界、加密方案、覆盖式快照、单 repo 多机布局）

<div align="center">
  <h3>觉得有用？<a href="https://github.com/fan56/dsh-vault/stargazers">去 GitHub 点个 Star</a><br>关注作者：<a href="https://xhslink.cn/o/Qf1iWPJZiM">小红书</a></h3>
</div>

---

本项目基于 [Apache 2.0-NC 许可证](./LICENSE) 发布（标识：LicenseRef-Apache-2.0-NC；NC 指 No Claude，不是 Non-Commercial）。该许可证为 source-available 许可，不是 OSI 认可的开源许可证。许可证文本取自 [try-works/apachenc](https://github.com/try-works/apachenc)，仅删去了其中可选的自动化代理提示段。Copyright 2026 fan56。
