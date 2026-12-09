#!/usr/bin/env bash
# 画布跟随升级脚本：把 infinite-canvas/ submodule 更新到上游最新稳定 release tag，
# 刷新基线锁定文件（brand/CANVAS_BASE_TAG / brand/CANVAS_BASE_SHA），并把父仓库的
# submodule 指向（gitlink）暂存到更新后的 commit。实现对 basketikun/infinite-canvas
# 的可持续跟随。与 update.sh（opencode 侧）逻辑一致，只换上游 / 路径 / 基线文件。
#
# 用法：
#   scripts/update-canvas.sh              # 取上游最新稳定 tag，有新版本才更新（无则幂等退出）
#   scripts/update-canvas.sh v0.8.3       # 指定目标 tag（便于回滚 / 复现）
#   scripts/update-canvas.sh -h | --help
#
# 环境变量：
#   CANVAS_UPSTREAM_URL   上游仓库地址（默认从 .gitmodules 读，回退公开 HTTPS；
#                         避开 submodule origin 可能是 SSH 别名导致 CI 无凭据）
#
# 跟随策略：
#   - 只跟严格的 vX.Y.Z tag（grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$'）；
#     这一条同时排除预发布（含连字符后缀）与上游历史里的脏 tag `v.0.1.0`（多一个点，不匹配）；
#   - 按语义版本排序（sort -V）取最大者为「最新稳定版」。
#
# 幂等：不带参数且已是最新版本时，不改动任何文件、不 checkout，直接退出 0。
#
# 退出码：
#   0  已更新到目标 tag（或已是最新，无需更新）
#   非 0  网络不可达 / 无匹配 tag / 目标 tag 不存在 / 切换后校验失败（已回滚）
#
# 不变式：上游源码零手改。本脚本只切 submodule tag + 刷新基线 + 暂存 gitlink，不提交，
#         不改 infinite-canvas/ 内任何文件。定制走外部 Vite 包装 brand/canvas/（见 apply-brand.py --check-canvas）。
#
# 注意：升级后务必重放画布补丁并验证构建——
#   scripts/apply-patches.sh --check-canvas   # 校验外部画布挂载锚点
#   （构建验证：cd infinite-canvas/web && bun install && bun run build，见 open-code-release.yml 的 upgrade-canvas job）
#   构建期 vite.config.ts 读 infinite-canvas/VERSION 与 infinite-canvas/CHANGELOG.md（readFileSync 无
#   try/catch），切 tag 后这两文件随上游一起在位，勿单独删。
set -euo pipefail

# —— 路径解析（不依赖调用时 cwd）——
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
SRC_DIR="$PROJECT_ROOT/infinite-canvas"
BRAND_DIR="$PROJECT_ROOT/brand"
BASE_TAG_FILE="$BRAND_DIR/CANVAS_BASE_TAG"
BASE_SHA_FILE="$BRAND_DIR/CANVAS_BASE_SHA"

# —— 日志 ——
log()  { printf '\033[36m[canvas]\033[0m %s\n' "$*"; }
warn() { printf '\033[33m[canvas]\033[0m %s\n' "$*" >&2; }
err()  { printf '\033[31m[canvas]\033[0m %s\n' "$*" >&2; }
die()  { err "$*"; exit 1; }

usage() { sed -n '2,32p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; }

read_base_tag() { tr -d '[:space:]' < "$BASE_TAG_FILE" 2>/dev/null || true; }
read_base_sha() { tr -d '[:space:]' < "$BASE_SHA_FILE" 2>/dev/null || true; }

# 解析上游仓库 URL：优先 CANVAS_UPSTREAM_URL，其次 .gitmodules 里 infinite-canvas 的 url，
# 最后回退公开 HTTPS。绝不用 submodule 的 origin（可能是 SSH 别名）。
resolve_upstream_url() {
  if [ -n "${CANVAS_UPSTREAM_URL:-}" ]; then
    printf '%s\n' "$CANVAS_UPSTREAM_URL"; return 0
  fi
  local u
  u="$(git -C "$PROJECT_ROOT" config -f .gitmodules submodule.infinite-canvas.url 2>/dev/null || true)"
  if [ -n "$u" ]; then printf '%s\n' "$u"; return 0; fi
  printf '%s\n' "https://github.com/basketikun/infinite-canvas.git"
}

# 查询上游最新稳定 release tag（vX.Y.Z）。
#   grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$'  只留纯三段语义版本 —— 排除预发布后缀，
#   也天然排除脏 tag `v.0.1.0`（v 后紧跟点，不匹配 v<数字>）。
latest_stable_tag() {
  local url="$1" tags
  tags="$(git ls-remote --tags --refs "$url" 'v*' 2>/dev/null \
            | awk '{print $2}' | sed 's#^refs/tags/##' \
            | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' \
            | sort -V || true)"
  [ -n "$tags" ] && printf '%s\n' "$tags" | tail -1
  return 0
}

# 校验目标 tag 在上游存在并取其指向的 commit SHA（annotated tag 优先取 peeled 行）。
resolve_tag_sha() {
  local url="$1" tag="$2" peeled plain
  peeled="$(git ls-remote --tags "$url" "refs/tags/${tag}^{}" 2>/dev/null | awk '{print $1}' | head -1 || true)"
  if [ -n "$peeled" ]; then printf '%s\n' "$peeled"; return 0; fi
  plain="$(git ls-remote --tags "$url" "refs/tags/${tag}" 2>/dev/null | awk '{print $1}' | head -1 || true)"
  [ -n "$plain" ] && printf '%s\n' "$plain"
  return 0
}

main() {
  case "${1:-}" in
    -h|--help) usage; exit 0 ;;
  esac

  [ -d "$SRC_DIR/.git" ] || [ -f "$SRC_DIR/.git" ] \
    || die "找不到已初始化的 submodule：${SRC_DIR}（先 git submodule update --init）。"
  [ -f "$BASE_TAG_FILE" ] || die "找不到基线文件：$BASE_TAG_FILE"
  [ -f "$BASE_SHA_FILE" ] || die "找不到基线文件：$BASE_SHA_FILE"

  local requested_tag="${1:-}" explicit=0
  [ -n "$requested_tag" ] && explicit=1

  local url; url="$(resolve_upstream_url)"

  # —— 更新前状态（用于对比 + 失败回滚）——
  local orig_tag orig_sha orig_head
  orig_tag="$(read_base_tag)"
  orig_sha="$(read_base_sha)"
  orig_head="$(git -C "$SRC_DIR" rev-parse HEAD 2>/dev/null || echo "$orig_sha")"

  if [ -n "$(git -C "$SRC_DIR" status --porcelain 2>/dev/null)" ]; then
    err "infinite-canvas/ 有未提交的改动，拒绝切换 tag（定制应在外部 brand/canvas/ 完成）。"
    git -C "$SRC_DIR" status --short >&2
    exit 1
  fi

  # —— 1. 确定目标 tag ——
  local target_tag
  if [ "$explicit" -eq 1 ]; then
    target_tag="$requested_tag"
    log "指定目标 tag：${target_tag}（当前基线 ${orig_tag}）"
  else
    log "查询上游最新稳定 release tag：$url"
    target_tag="$(latest_stable_tag "$url")"
    [ -n "$target_tag" ] || die "查询上游最新稳定 tag 失败（网络不可达或无匹配 tag）。"
    log "上游最新稳定 release：${target_tag}（当前基线 ${orig_tag}）"
  fi

  # —— 幂等短路 ——
  if [ "$target_tag" = "$orig_tag" ] && [ "$explicit" -eq 0 ]; then
    log "已是最新版本 ${orig_tag}，无需更新。"
    printf '版本对比：%s → %s（无变化）\n' "$orig_tag" "$orig_tag"
    exit 0
  fi

  # —— 2. 校验目标 tag 存在并取其 commit SHA ——
  local target_sha
  target_sha="$(resolve_tag_sha "$url" "$target_tag")"
  [ -n "$target_sha" ] || die "目标 tag 不存在于上游：$target_tag"

  # —— 3. 把 submodule 切到目标 tag ——
  rollback() {
    warn "回滚：恢复 brand/CANVAS_BASE_TAG、brand/CANVAS_BASE_SHA 与 infinite-canvas/ 到更新前状态。"
    printf '%s\n' "$orig_tag" > "$BASE_TAG_FILE"
    printf '%s\n' "$orig_sha" > "$BASE_SHA_FILE"
    git -C "$SRC_DIR" checkout -f "$orig_head" >/dev/null 2>&1 || true
    git -C "$SRC_DIR" clean -fd >/dev/null 2>&1 || true
    git -C "$PROJECT_ROOT" add infinite-canvas >/dev/null 2>&1 || true
  }

  log "拉取并切换 infinite-canvas/ 到 ${target_tag}（${target_sha}）"
  git -C "$SRC_DIR" fetch --force "$url" \
    "refs/tags/${target_tag}:refs/tags/${target_tag}" >/dev/null 2>&1 \
    || { err "从上游拉取 tag $target_tag 失败：$url"; exit 1; }
  git -C "$SRC_DIR" checkout -f "refs/tags/${target_tag}" >/dev/null 2>&1 \
    || { err "checkout tag $target_tag 失败。"; rollback; exit 1; }
  git -C "$SRC_DIR" clean -fd >/dev/null 2>&1 || true

  local new_sha
  new_sha="$(git -C "$SRC_DIR" rev-parse HEAD)"
  if [ "$new_sha" != "$target_sha" ]; then
    err "切换后 infinite-canvas/ HEAD ($new_sha) 与 tag $target_tag 指向的 SHA ($target_sha) 不符。"
    rollback
    exit 1
  fi

  # —— 4. 刷新基线锁定文件（保持末尾换行）——
  printf '%s\n' "$target_tag" > "$BASE_TAG_FILE"
  printf '%s\n' "$new_sha" > "$BASE_SHA_FILE"

  # —— 5. 把父仓库的 submodule 指向暂存到新 commit（不提交）——
  git -C "$PROJECT_ROOT" add infinite-canvas >/dev/null 2>&1 || true

  log "已刷新基线：brand/CANVAS_BASE_TAG=$target_tag  brand/CANVAS_BASE_SHA=$new_sha"

  # —— 6. 输出更新前后版本对比 ——
  if [ "$orig_tag" = "$target_tag" ]; then
    printf '版本对比：%s → %s（重放到同一 tag，无版本变化）\n' "$orig_tag" "$target_tag"
  else
    printf '版本对比：%s → %s\n' "$orig_tag" "$target_tag"
  fi
  printf '  SHA：%s → %s\n' "$orig_sha" "$new_sha"
  log "infinite-canvas/ 已切到 ${target_tag}，gitlink 已暂存。"

  # —— 7. 立即验证画布补丁在新基线上可 strict 重放（与 CI/发布同判据，临时 worktree、零副作用）——
  # 不通过时**不回滚基线**：以非 0 退出给出明确信号，避免「升级后要等 CI 才发现补丁冲突」。
  log "验证外部画布包装锚点在新基线上的兼容性（apply-patches.sh --check-canvas）…"
  if "$SCRIPT_DIR/apply-patches.sh" --check-canvas; then
    log "画布补丁在 ${target_tag} 上 strict 重放零冲突。"
    log "确认无误后提交：git commit brand/CANVAS_BASE_TAG brand/CANVAS_BASE_SHA infinite-canvas"
  else
    err "画布补丁在新基线 ${target_tag} 上无法干净重放（基线已更新、未回滚）。请先 rebase 画布补丁："
    err "  请检查 brand/canvas/vite.config.ts 与 scripts/apply-brand.py 的画布锚点。"
    exit 1
  fi
}

main "$@"
