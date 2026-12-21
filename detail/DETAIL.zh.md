### 觉得有用？[去 GitHub 点个 Star](https://github.com/fan56/dsh-vault/stargazers) · 关注作者：[小红书](https://xhslink.cn/o/Qf1iWPJZiM)

![功能预览](preview.zh.svg)

把本机 dsh 配置加密备份到自己的 GitHub 私有仓库，新机器一条命令拉平——恢复配置、按清单重装插件，跨机恢复即迁移。

## 亮点

- **离开本机前就加密。** 整个配置打包成一个 blob，用 scrypt + AES-256-GCM 封死——只用 Node 内置 crypto，零 npm 依赖。GitHub token 泄露，快照也读不出来。
- **Vault 就在你自己的账号下。** 快照落在 `dsh-backup-<你>` 这个 GitHub 私有仓库里，首次备份自动创建。
- **新机器一条命令拉平。** `/vault restore` 把配置写回去，再按快照清单把每个 profile 的插件重装一遍——跨机恢复即迁移。
- **钥匙只在你手里。** 口令三种给法：命令内联（不落日志）、`$DSH_VAULT_PASSPHRASE`、macOS 钥匙串。口令遗失 = 快照永久不可解——刻意如此，插件不做找回。
- **恢复不会偷袭。** 先给恢复计划预览，`--yes` 才执行；覆盖前把当前配置暂存在本地（保留最近 3 份）。
- **配置热生效。** `/vault set repo | machine-desc | remember-passphrase` 立即生效，免重启。

## 安装

装完重启 dsh；`/vault config` 能打印出插件版本即安装成功。

```bash
dsh plugin --profile <profile> add @aiwayds/dsh-vault
```

## 开启

| 目标 | 做法 |
|---|---|
| 首次备份 | `/vault backup <口令>`——首次运行自动创建私有仓库并推送加密快照 |
| 不想每次输口令 | 先 `/vault set remember-passphrase on`，再做一次带口令的备份——口令存入 macOS 钥匙串 |
| 让 agent 代劳 | 说一句「帮我配置备份」——内置 `dsh-vault-config` skill 问答式收集仓库、机器描述、口令记忆，然后代写配置 |

配置键、命令参考、加密格式与卸载遗留：见 GitHub 上 README 指向的 docs/configuration.zh.md。
