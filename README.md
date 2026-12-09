# Dokngs

三个产品的 monorepo：两个上游仓库的零补丁（Zero-Patch）品牌化二开 + 一份官方客户端镜像。

| 目录 | 是什么 | 上游 |
|------|--------|------|
| [`cc-switch/`](cc-switch/) | Claude Code / Codex 配置切换器，品牌名 **CC Switch**（Tauri + pnpm） | [farion1231/cc-switch](https://github.com/farion1231/cc-switch) |
| [`open-code/`](open-code/) | AI 编码助手桌面端，品牌名 **Dokng**（Electron + Bun + 内嵌画布） | [anomalyco/opencode](https://github.com/anomalyco/opencode) + [basketikun/infinite-canvas](https://github.com/basketikun/infinite-canvas) |
| [`official/`](official/) | 官方客户端镜像同步（Claude Desktop / ChatGPT / Claude Code / Codex / Gemini CLI） | 各厂商官方分发 |

## 零 `.patch` 二开架构

全仓 **0 个 `.patch` 文件**。上游代码以只读 submodule 引入，自有功能收敛为独立模块，构建前通过幂等 Python 挂载器（`scripts/apply-brand.py`）和外部配置包装完成最小锚点接入，彻底消除行号上下文漂移引发的每日 rebase 冲突：

```
cc-switch/
  upstream/                  ← submodule，钉在 brand/BASE_SHA
  brand/
    BASE_TAG / BASE_SHA      ← 基线台账
    overlay/                 ← 自有 ccs_account 模块、托盘扩展、账户面板 UI
    i18n/ + updater.conf.json← 语义化 JSON 合并与自更新配置注入
  scripts/
    apply-brand.py           ← 零补丁幂等挂载器（仅 3 处语义锚点：lib.rs / tray.rs / main.tsx）
    apply-patches.sh         ← 统一入口包装（兼容 --preflight / --check）
    update.sh                ← 升级基线并自动校验挂载

open-code/
  opencode/                  ← submodule，钉在 brand/BASE_SHA
  infinite-canvas/           ← 画布 submodule，钉在 brand/CANVAS_BASE_SHA（零修改）
  brand/
    BASE_TAG / BASE_SHA / CANVAS_BASE_TAG / CANVAS_BASE_SHA
    overlay/                 ← 官方 GUI 插件 dokng（IPC/渠道密钥/画布落盘）+ 账户 UI + 画布宿主
    canvas/                  ← 外部 Vite 构建包装（vite.config.ts + 适配器委托，对 infinite-canvas 零改动）
    electron.vite.brand.ts   ← 构建期宏注入包装
    electron-builder.brand.ts← 打包身份/图标/协议覆盖
  scripts/
    apply-brand.py           ← 零补丁幂等挂载器 + 画布外部锚点校验（--check-canvas）
    build-canvas.ts          ← 调用外部 brand/canvas/vite.config.ts 构建画布并内嵌
    update.sh / update-canvas.sh
```

## 自动升级与自愈机制

- **自动推进与原子发版**：每日定时检测上游最新稳定 `vX.Y.Z` tag，云端完成零补丁挂载、TypeScript / Rust 编译检查后，由 `scripts/push-upgrade.py` 原子推送 `main` 与发布 tag。
- **缺失发布标签自动补偿（`--tag-only`）**：若 `main` 基线已由维护者更新但尚未创建对应 `-ccs.N` / `-dokng.N` 标签，下次自动升级会自动完成云端校验并补打 `.1` 标签触发出包，无需人工补跑。
- **单条滚动告警与恢复自动关单（`scripts/sync-upgrade-issue.py`）**：若上游重大重构导致锚点或类型检查失败，每个产品最多维护 **1 条**滚动更新的 `patch-conflict` Issue（绝不每晚重复刷屏），且一旦后续自动升级校验恢复通过即自动关闭历史告警 Issue。

## 发布：只打 tag，不发 Release

**本仓不创建 GitHub Release。** tag 是唯一的版本台账，
[Cloudflare R2](https://dl.dokng.com) 是唯一的分发与自更新源。

版本号方案（两个产品各自独立递增）：

| 产品 | 形如 | 含义 |
|------|------|------|
| cc-switch | `v4.0.51-ccs.1` | 上游 tag `v4.0.51` 的第 1 次 ccs 发布 |
| open-code | `v2.4.6-dokng.1` | 上游版本 `2.4.6` 的第 1 次 dokng 发布 |

### R2 布局

两个产品同构：**元数据在产品根固定 URL（禁缓存），安装包下沉版本子目录（immutable 长缓存）**。

```
dl.dokng.com/
  cc-switch/
    latest.json                  ← Tauri updater 轮询这个固定 URL（no-cache）
    4.0.51-ccs.1/                ← 安装包 + .sig（immutable）
  open-code/
    latest.yml, latest-mac.yml,
    latest-linux.yml             ← electron-updater 轮询（no-cache）
    2.4.6-dokng.1/               ← 安装包 + blockmap（immutable）
  official/
    <client>/VERSION             ← 镜像版本状态，也是官网展示的版本号
    <client>/<固定文件名>         ← 同名覆盖，文件名契约见 official/scripts/
  _staging/<product>/<run_id>/   ← 跨 job 产物中转，发布完即清；3 天前的陈旧前缀顺带回收
```

发布闸门顺序（三个产品一致，勿调换）：上传安装包 → 逐个 `head-object` 校验 → 才覆盖根元数据
→ 最后清理旧版本。

## Workflows

| 文件 | 触发 | 干什么 |
|------|------|--------|
| `brand-checks.yml` | 脚本 / brand / workflow 变更、PR / 手动 | 零补丁挂载器、Issue 自愈与发布事务单测回归 |
| `cc-switch-release.yml` | push tag `v*-ccs.*` / 手动 | 三平台出包 → 上传 R2 |
| `cc-switch-upgrade.yml` | 每日 16:37 UTC / 手动 | 自动升级 cc-switch 基线（含标签补偿与 Issue 自愈） |
| `open-code-release.yml` | push tag `v*-dokng.*` / 每日 16:23、17:47 UTC / 手动 | opencode 与画布自动升级 + 四平台出包 → 上传 R2 |
| `official-mirror.yml` | 每日 18:53 UTC / 手动 | 同步五个官方客户端到 R2 `official/` |
