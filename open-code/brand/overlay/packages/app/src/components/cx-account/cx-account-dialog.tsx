// [cx] 账户面板（迁自 desktop 包 renderer/balance/balance-panel.tsx，US-005 → US-013）。
//
// 本文件是账户面板从 desktop 包迁入 @opencode/app 包的落地：改用原生 v2 组件
// （@opencode/ui 的 Dialog / Button / TextInput / IconButton / Badge）+
// useDialog() 外壳，配色全走 v2 语义变量（cx-account.css），跟随明暗主题、与原生设置页视觉统一。
// 不再自绘悬浮层 / 不再硬编码颜色（旧 desktop 面板 84 处硬编码金色内联样式已全部退役）。
//
// 数据层在 cx-account-api.ts（纯函数 + new-api 请求 + 本地 key 列表 + 跨包 __cxChannelApi 桥接）。
// 接线（标题栏账户按钮 dialog.show、dokng:// 深链）在 07 补丁的 cx-account-launcher.tsx；
// 本文件只导出面板组件。
//
// 低冲突：独立目录 packages/app/src/components/cx-account/，全部 Cx 前缀，对上游现有文件零改动。

import { createSignal, onCleanup, onMount, For, Show, Switch, Match } from "solid-js"
// [cx] 上游 v2 把 v1/v2 两条组件轨合并进 @opencode/ui：路径去掉 /v2 段，组件名去掉 V2 后缀
// （Button→Button、TextInput→TextInput、IconButton→IconButton、Tooltip→Tooltip），
// badge-v2 的 Tag 并入 ./badge 的 Badge（渲染出的 data-component="tag" 不变，css 选择器无需改）。
// props 面逐一核对过，与 v1 的 v2 轨一致（size/variant/placement/fit/closeLabel 全部保留）。
import { Dialog, DialogBody, DialogHeader, DialogTitle } from "@opencode/ui/dialog"
import { Button } from "@opencode/ui/button"
import { TextInput } from "@opencode/ui/text-input"
import { Badge } from "@opencode/ui/badge"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { Tooltip } from "@opencode/ui/tooltip"
import "./cx-account.css"
import {
  avatarInitial,
  channelProviderId,
  fetchModelsWith,
  fetchProfileWith,
  fetchTokenName,
  formatCurrency,
  formatExpiry,
  formatTokenCount,
  keyStatusLabel,
  keyUsedPercent,
  loadChannelState,
  maskKey,
  openTopup,
  pruneCachedProfiles,
  readCachedProfiles,
  resolveKeyList,
  resolveSiteUrl,
  resolveTopupUrl,
  saveCachedProfile,
  usedPercent,
  cxChannelApi,
  type KeyProfileState,
  type ResolvedKey,
} from "./cx-account-api"
// [dokng] 画布四槽位状态（待办 4）：账户面板写槽位，画布页读并投递。
import {
  bumpCanvasModels,
  canvasAudioKeyId,
  canvasImageKeyId,
  canvasTextKeyId,
  canvasVideoKeyId,
  pruneCanvasSlots,
  toggleCanvasAudioKey,
  toggleCanvasImageKey,
  toggleCanvasTextKey,
  toggleCanvasVideoKey,
} from "./cx-canvas-slots"

// [cx] US-008/US-009: 单条 key 列表项。按各自 key 独立展示 profile（loading/error/ready）；点击整行
// 切换激活，选中态由背景与强调边框表达，操作区只保留编辑 label / 删除（builtin 条目不可管理）。
function KeyCard(props: {
  entry: ResolvedKey
  state: KeyProfileState | undefined
  switching: boolean
  onActivate: (entry: ResolvedKey) => void
  onSaveLabel: (id: string, label: string) => void
  onRemove: (id: string) => void
  // [cx] 重新拉取该 key 的 profile（错误态就地重试，不必刷新全部）。
  onRetry: (entry: ResolvedKey) => void
  // [dokng] 刷新该 key 的模型列表（上游改了模型/名字后手动同步到内核 + 画布）。refreshing 期间禁用。
  onRefreshModels: (id: string) => void
  refreshingModels: boolean
  // [dokng] 画布四槽位（待办 4）：该 key 是否已选为生图/视频/文本/音频槽 + 切换回调。
  isImageSlot: boolean
  isVideoSlot: boolean
  isTextSlot: boolean
  isAudioSlot: boolean
  onToggleImageSlot: (id: string) => void
  onToggleVideoSlot: (id: string) => void
  onToggleTextSlot: (id: string) => void
  onToggleAudioSlot: (id: string) => void
}) {
  const state = () => props.state ?? ({ status: "loading" } as KeyProfileState)
  const [editing, setEditing] = createSignal(false)
  const [labelDraft, setLabelDraft] = createSignal("")
  const [confirmingDelete, setConfirmingDelete] = createSignal(false)

  const readyProfile = () => {
    const current = state()
    return current.status === "ready" ? current : undefined
  }
  const displayLabel = () => props.entry.label.trim() || readyProfile()?.tokenName.trim() || "未命名 key"
  // [cx] 分组名跟在 sk**** 身份行末尾（不再单独占一行 meta 徽标）；无分组返回空串。
  const groupTag = () => readyProfile()?.keyGroup?.trim() || ""

  // 徽标（状态/分组/动态倍率/过期）从身份列渲染，不再作为独立网格列，避免撑破卡片列布局。
  // 统一收敛为一个数组，JSX 用 <For> 渲染；每项带 data-slot 与可选 data-level。
  const metaTags = (): Array<{ slot: string; text: string; level?: string }> => {
    const p = readyProfile()
    if (!p) return []
    const tags: Array<{ slot: string; text: string; level?: string }> = []
    const status = keyStatusLabel(p.keyStatus)
    if (status) tags.push({ slot: "cx-status-tag", text: status, level: "danger" })
    // [cx] 分组标签已移到身份行（跟在 sk**** 后，见 groupTag()），此处不再作为 meta 徽标渲染。
    if (p.keyDynamicRatio) tags.push({ slot: "cx-dynamic-tag", text: "动态倍率" })
    const exp = formatExpiry(p.keyExpiresAt)
    if (exp.level !== "ok") tags.push({ slot: "cx-expiry-tag", text: exp.text, level: exp.level })
    return tags
  }

  function startEdit() {
    setLabelDraft(displayLabel() === "未命名 key" ? "" : displayLabel())
    setEditing(true)
  }
  function saveEdit() {
    props.onSaveLabel(props.entry.id, labelDraft().trim())
    setEditing(false)
  }

  const manageable = () => !props.entry.builtin
  const clickable = () => manageable() && !props.entry.isActive && !props.switching

  return (
    <article
      data-slot="cx-key-card"
      data-active={props.entry.isActive ? "" : undefined}
      data-clickable={clickable() ? "" : undefined}
      aria-current={props.entry.isActive ? "true" : undefined}
      aria-label={clickable() ? `切换到 ${displayLabel()}` : undefined}
      role={clickable() ? "button" : undefined}
      tabIndex={clickable() ? 0 : undefined}
      onClick={() => {
        // 仅在「非激活、可管理、未切换中、未处于内联编辑」时，点击列表项切换激活。
        if (clickable() && !editing()) props.onActivate(props.entry)
      }}
      onKeyDown={(event) => {
        if (!clickable() || editing() || (event.key !== "Enter" && event.key !== " ")) return
        event.preventDefault()
        props.onActivate(props.entry)
      }}
    >
      {/* [cx] 删除入口移到卡片右上角：常态显示叉，点击后原地展开确认（✓/✕）。 */}
      <Show when={manageable() && !editing()}>
        <div data-slot="cx-key-delete-corner" onClick={(e) => e.stopPropagation()}>
          <Show
            when={confirmingDelete()}
            fallback={
              <Tooltip value="删除 Key" placement="top">
                <IconButton
                  aria-label="删除 Key"
                  variant="neutral"
                  size="small"
                  onClick={() => setConfirmingDelete(true)}
                  icon={<Icon name="xmark-small" size="small" />}
                />
              </Tooltip>
            }
          >
            <Tooltip value="确认删除" placement="top">
              <IconButton
                data-slot="cx-delete-confirm-button"
                aria-label="确认删除"
                variant="neutral"
                size="small"
                onClick={() => {
                  setConfirmingDelete(false)
                  props.onRemove(props.entry.id)
                }}
                icon={<Icon name="check" size="small" />}
              />
            </Tooltip>
            <Tooltip value="取消删除" placement="top">
              <IconButton
                aria-label="取消删除"
                variant="neutral"
                size="small"
                onClick={() => setConfirmingDelete(false)}
                icon={<Icon name="close" size="small" />}
              />
            </Tooltip>
          </Show>
        </div>
      </Show>

      <header data-slot="cx-key-card-head">
        <div data-slot="cx-key-card-title">
          <Show
            when={editing()}
            fallback={
              <>
                <div data-slot="cx-key-label">{displayLabel()}</div>
                {/* [cx] sk**** 与分组标签同一行：分组不再单独占一行，紧跟打码 key 之后。 */}
                <div data-slot="cx-key-masked-row">
                  <span data-slot="cx-key-masked">{maskKey(props.entry.key)}</span>
                  <Show when={groupTag()}>
                    {(g) => <Badge data-slot="cx-group-tag">{g()}</Badge>}
                  </Show>
                </div>
              </>
            }
          >
            {/* 内联编辑 label —— 点击输入区不触发列表项切换。 */}
            <div onClick={(e) => e.stopPropagation()}>
              <TextInput
                value={labelDraft()}
                placeholder="key 名称"
                onInput={(e) => setLabelDraft(e.currentTarget.value)}
                aria-label="编辑 key 名称"
              />
            </div>
          </Show>
          {/* 状态 / 分组 / 倍率 / 过期 徽标行，随身份列渲染，不占独立网格列。 */}
          <Show when={!editing() && metaTags().length > 0}>
            <div data-slot="cx-key-meta">
              <For each={metaTags()}>
                {(tag) => (
                  <Badge data-slot={tag.slot} data-level={tag.level}>
                    {tag.text}
                  </Badge>
                )}
              </For>
            </div>
          </Show>
        </div>

        {/* [dokng] 画布四槽位入口（待办 4/6）：生图 / 视频 / 文本 / 音频，四类模型各一个按钮。
            移入身份行右侧——原先绝对定位钉在卡片右上角（right:44px），会压到右侧 io/指标数据上、
            且身份列 1fr 的富余留白没被利用（「前面还很宽」）。现改为身份列内 flex 横排、垂直居中，
            填掉那片留白、与右侧数据拉开距离，消除挤压；随容器断点自然重排，不再脱离流。
            选中态 variant="contrast" 高亮 + tooltip 说明。仅可管理 key 且非编辑/删除确认态显示。
            用户可自由组合：四类各选一个 key、同一 key 占多槽、只选部分。互不干扰。
            stopPropagation 阻止冒泡到卡片整行的切换激活。 */}
        <Show when={manageable() && !editing() && !confirmingDelete()}>
          <div data-slot="cx-canvas-slots" onClick={(e) => e.stopPropagation()}>
            <Tooltip value={props.isImageSlot ? "取消生图渠道" : "以此 key 启动生图"} placement="top">
              <IconButton
                aria-label={props.isImageSlot ? "取消生图渠道" : "以此 key 启动生图"}
                variant={props.isImageSlot ? "contrast" : "neutral"}
                size="small"
                onClick={() => props.onToggleImageSlot(props.entry.id)}
                icon={<Icon name="canvas-image" size="small" />}
              />
            </Tooltip>
            <Tooltip value={props.isVideoSlot ? "取消视频渠道" : "以此 key 启动视频"} placement="top">
              <IconButton
                aria-label={props.isVideoSlot ? "取消视频渠道" : "以此 key 启动视频"}
                variant={props.isVideoSlot ? "contrast" : "neutral"}
                size="small"
                onClick={() => props.onToggleVideoSlot(props.entry.id)}
                icon={<Icon name="canvas-video" size="small" />}
              />
            </Tooltip>
            <Tooltip value={props.isTextSlot ? "取消文本渠道" : "以此 key 启动文本"} placement="top">
              <IconButton
                aria-label={props.isTextSlot ? "取消文本渠道" : "以此 key 启动文本"}
                variant={props.isTextSlot ? "contrast" : "neutral"}
                size="small"
                onClick={() => props.onToggleTextSlot(props.entry.id)}
                icon={<Icon name="canvas-text" size="small" />}
              />
            </Tooltip>
            <Tooltip value={props.isAudioSlot ? "取消音频渠道" : "以此 key 启动音频"} placement="top">
              <IconButton
                aria-label={props.isAudioSlot ? "取消音频渠道" : "以此 key 启动音频"}
                variant={props.isAudioSlot ? "contrast" : "neutral"}
                size="small"
                onClick={() => props.onToggleAudioSlot(props.entry.id)}
                icon={<Icon name="canvas-audio" size="small" />}
              />
            </Tooltip>
          </div>
        </Show>
      </header>

      <Switch>
        <Match when={props.switching && !props.entry.isActive}>
          <div data-slot="cx-key-state">切换中…</div>
        </Match>

        <Match when={state().status === "loading"}>
          <div data-slot="cx-key-state">加载中…</div>
        </Match>

        <Match
          when={state().status === "error" ? (state() as Extract<KeyProfileState, { status: "error" }>) : undefined}
          keyed
        >
          {(err) => (
            // [cx] 错误态给出重试入口：原先只有一行「获取失败：xxx」死文案，用户唯一的出路是点
            // 顶部「刷新全部」（会重拉所有 key）。这里就地重试单个 key，失败原因仍然保留可读。
            <div data-slot="cx-key-state" data-error="">
              <span>获取失败：{err.message}</span>
              <button
                type="button"
                data-slot="cx-key-retry"
                onClick={(e) => {
                  e.stopPropagation()
                  props.onRetry(props.entry)
                }}
              >
                重试
              </button>
            </div>
          )}
        </Match>

        <Match
          when={state().status === "ready" ? (state() as Extract<KeyProfileState, { status: "ready" }>) : undefined}
          keyed
        >
          {(ready) => {
            // 有效模型数：白名单启用时取白名单长度，否则视为「全部」（不限模型）。
            // 优先用后端 profile 的白名单，回退到本地缓存的 models 数。
            const modelText = () =>
              ready.keyModelLimitsEnabled ? String(ready.keyModelLimits.length) : props.entry.models.length || "全部"
            return (
              <>
                {/* [cx] 输入/输出：独立块（自成一列，排在身份与「今日 Tokens」之间），上下两行、
                    无「输入/输出」标题——↑ 输入一行、↓ 输出一行，行高统一不挤压。 */}
                <div data-slot="cx-token-io-col">
                  <span>↑{formatTokenCount(ready.keyPromptTokensToday)}</span>
                  <span>↓{formatTokenCount(ready.keyCompletionTokensToday)}</span>
                </div>
                {/* [cx] 指标 4 格一组（今日 Tokens / 今日费用 / 累计费用 / 模型），宽度随内容变化不再等宽。 */}
                <div data-slot="cx-token-stats">
                  <div data-slot="cx-token-stat">
                    <span>今日 Tokens</span>
                    <strong>{formatTokenCount(ready.keyTokensUsedToday)}</strong>
                  </div>
                  <div data-slot="cx-token-stat">
                    <span>今日费用</span>
                    <strong>{ready.keyQuotaUsedToday === null ? "—" : formatCurrency(ready.keyQuotaUsedToday)}</strong>
                  </div>
                  <div data-slot="cx-token-stat">
                    <span>累计费用</span>
                    <strong>{formatCurrency(ready.keyUsedQuota)}</strong>
                  </div>
                  <div data-slot="cx-token-stat">
                    <span>模型</span>
                    <strong>{modelText()}</strong>
                  </div>
                </div>

                <div data-slot="cx-key-quota">
                  <Show when={!ready.keyUnlimitedQuota} fallback={<Badge data-slot="cx-unlimited-tag">额度不限</Badge>}>
                    <div data-slot="cx-key-bar-row">
                      <span>
                        额度 {keyUsedPercent(ready.keyUsedQuota, ready.keyRemainingQuota)}% · 剩余{" "}
                        {formatCurrency(ready.keyRemainingQuota)}
                      </span>
                      <div data-slot="cx-key-bar-track">
                        <div
                          data-slot="cx-key-bar-fill"
                          style={{ width: `${keyUsedPercent(ready.keyUsedQuota, ready.keyRemainingQuota)}%` }}
                        />
                      </div>
                    </div>
                  </Show>
                </div>
              </>
            )
          }}
        </Match>
      </Switch>

      {/* [cx] US-009: 操作固定在行末列。删除入口已移到卡片右上角（见 header 上方）。
          非编辑态显示「刷新模型 / 编辑名称」；编辑态显示保存 / 取消。刷新模型会热重载内核，
          建议用户在会话空闲时操作，按钮进行中禁用避免重复 dispose。 */}
      <Show when={manageable()}>
        <div data-slot="cx-key-actions" onClick={(e) => e.stopPropagation()}>
          <Show
            when={editing()}
            fallback={
              <>
                {/* [dokng] 刷新模型：对该 key 强制重拉 /v1/models（复用主进程 channelConfigRefreshKey，
                    无 CORS）→ 落盘 → 热重载内核 provider → reloadKeys 读回 → bump 通知画布重投。
                    一次同时刷新「内核会话可选模型」与「画布渠道模型」，解决上游改模型后老 key 不更新。 */}
                <Tooltip
                  value={props.refreshingModels ? "正在刷新模型…" : "刷新模型（会短暂重载内核，请在会话空闲时操作）"}
                  placement="top"
                >
                  <IconButton
                    aria-label="刷新模型"
                    variant="neutral"
                    size="small"
                    class={props.refreshingModels ? "cx-model-refresh-button" : undefined}
                    disabled={props.refreshingModels}
                    onClick={() => props.onRefreshModels(props.entry.id)}
                    icon={<Icon name="reset" size="small" />}
                  />
                </Tooltip>
                <Tooltip value="编辑名称" placement="top">
                  <IconButton
                    aria-label="编辑名称"
                    variant="neutral"
                    size="small"
                    onClick={startEdit}
                    icon={<Icon name="edit" size="small" />}
                  />
                </Tooltip>
              </>
            }
          >
            <Tooltip value="保存名称" placement="top">
              <IconButton
                aria-label="保存名称"
                variant="contrast"
                size="small"
                onClick={saveEdit}
                icon={<Icon name="check" size="small" />}
              />
            </Tooltip>
            <Tooltip value="取消编辑" placement="top">
              <IconButton
                aria-label="取消编辑"
                variant="neutral"
                size="small"
                onClick={() => setEditing(false)}
                icon={<Icon name="close" size="small" />}
              />
            </Tooltip>
          </Show>
        </div>
      </Show>
    </article>
  )
}

// [cx] US-009: 新增 key 表单。粘贴 sk-…（必填）+ 可选 label。key 明文只在内存流转，
// 提交经 channelKeysAdd 写入本地 store；不打印、不写日志。
// [cx] FR-3.5: 不暴露 baseURL 输入——新增 key 的 baseURL 固定为空串，由构建期内置
// NEWAPI_BASE_URL 回退兜底；底层数据契约（channelKeysAdd 的 baseURL 参数）保持不变。
// [cx] US-011: startOpen —— 首启无 key 引导时直接展开表单（引导即进入新增流程），无需再点一次。
function AddKeyForm(props: {
  onAdd: (input: { label: string; key: string; baseURL: string }) => Promise<void>
  startOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
}) {
  const [localOpen, setLocalOpen] = createSignal(props.startOpen ?? false)
  const open = () => props.open ?? localOpen()
  const setOpen = (value: boolean) => {
    setLocalOpen(value)
    props.onOpenChange?.(value)
  }
  const [key, setKey] = createSignal("")
  const [label, setLabel] = createSignal("")
  const [error, setError] = createSignal("")
  const [saving, setSaving] = createSignal(false)

  function reset() {
    setKey("")
    setLabel("")
    setError("")
  }

  async function submit() {
    const k = key().trim()
    if (!k) {
      setError("请粘贴 API Key（sk-…）")
      return
    }
    setSaving(true)
    setError("")
    try {
      // [cx] FR-3.5: baseURL 输入不暴露给用户，固定为空串——底层 channelKeysAdd 收到空 baseURL
      // 时走构建期内置 NEWAPI_BASE_URL 回退（见 cx-account-api / 主进程 store）。数据契约不变。
      await props.onAdd({ label: label().trim(), key: k, baseURL: "" })
      reset()
      setOpen(false)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "添加失败，请稍后重试")
    } finally {
      setSaving(false)
    }
  }

  return (
    <Show
      when={open()}
      fallback={
        <Button variant="neutral" size="normal" icon="plus" class="cx-add-key-trigger" onClick={() => setOpen(true)}>
          新增 key
        </Button>
      }
    >
      <div data-slot="cx-add-form">
        <TextInput
          value={key()}
          type="password"
          autocomplete="off"
          autofocus
          placeholder="API Key（sk-…，必填）"
          onInput={(e) => setKey(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !saving()) void submit()
          }}
          aria-label="API Key"
        />
        <TextInput
          value={label()}
          placeholder="名称（可选）"
          onInput={(e) => setLabel(e.currentTarget.value)}
          aria-label="key 名称"
        />
        <Show when={error()}>
          <div data-slot="cx-form-error">{error()}</div>
        </Show>
        <div data-slot="cx-form-actions">
          <Button variant="contrast" size="normal" class="cx-flex-1" disabled={saving()} onClick={submit}>
            {saving() ? "保存中…" : "添加"}
          </Button>
          <Button
            variant="neutral"
            size="normal"
            onClick={() => {
              reset()
              setOpen(false)
            }}
          >
            取消
          </Button>
        </div>
      </div>
    </Show>
  )
}

// [cx] 账户面板主体。经 useDialog().show(() => <CxDialogAccount/>) 弹出（接线在 07 的
// cx-account-launcher.tsx）。
// 用 v2 Dialog(size=large) 外壳组织账户摘要、token 统计与响应式紧凑 key 列表。
export function CxDialogAccount() {
  const [initializing, setInitializing] = createSignal(true)
  const [keys, setKeys] = createSignal<ResolvedKey[]>([])
  const [profiles, setProfiles] = createSignal<Record<string, KeyProfileState>>({})
  const [refreshingIds, setRefreshingIds] = createSignal<Set<string>>(new Set())
  const [switchingId, setSwitchingId] = createSignal<string | null>(null)
  // [dokng] 正在刷新模型列表的 key id 集合（「刷新模型」按钮点击期间禁用该 key 的按钮）。
  const [refreshingModelIds, setRefreshingModelIds] = createSignal<Set<string>>(new Set())
  const [addingKey, setAddingKey] = createSignal(false)
  // [cx] 通知条：带级别（info 常规反馈 / danger 失败）并自动消隐。
  // 旧实现是裸字符串、且只在下一次操作开始时才清空——「切换失败」这类红字会一直挂在面板上，
  // 用户重试成功后仍看到上一次的报错。现在按级别自动消失：成功类 4s，失败类 8s（留足阅读时间）。
  const [notice, setNotice] = createSignal<{ text: string; level: "info" | "danger" } | null>(null)
  let noticeTimer: ReturnType<typeof setTimeout> | undefined
  function showNotice(text: string, level: "info" | "danger" = "info"): void {
    if (noticeTimer) clearTimeout(noticeTimer)
    setNotice({ text, level })
    noticeTimer = setTimeout(() => setNotice(null), level === "danger" ? 8000 : 4000)
  }
  function clearNotice(): void {
    if (noticeTimer) clearTimeout(noticeTimer)
    setNotice(null)
  }
  // 面板关闭/卸载时清掉挂起的定时器，避免在已销毁的组件上 setState。
  onCleanup(() => {
    if (noticeTimer) clearTimeout(noticeTimer)
  })
  const requestVersions = new Map<string, number>()

  const activeEntry = () => keys().find((k) => k.isActive) ?? keys()[0]
  const activeProfile = (): KeyProfileState | undefined => {
    const entry = activeEntry()
    return entry ? profiles()[entry.id] : undefined
  }
  const accountProfile = (): Extract<KeyProfileState, { status: "ready" }> | undefined => {
    const active = activeProfile()
    if (active?.status === "ready") return active
    return Object.values(profiles()).find(
      (profile): profile is Extract<KeyProfileState, { status: "ready" }> => profile.status === "ready",
    )
  }
  const tokenSummary = () => {
    const ready = Object.values(profiles()).filter(
      (profile): profile is Extract<KeyProfileState, { status: "ready" }> => profile.status === "ready",
    )
    return {
      loaded: ready.length,
      unlimited: ready.filter((profile) => profile.keyUnlimitedQuota).length,
    }
  }

  const topupUrl = () => resolveTopupUrl(activeEntry()?.baseURL)
  const siteUrl = () => resolveSiteUrl(activeEntry()?.baseURL)
  const anyLoading = () => refreshingIds().size > 0

  async function loadProfile(entry: ResolvedKey, options: { preserve?: boolean } = {}): Promise<void> {
    const version = (requestVersions.get(entry.id) ?? 0) + 1
    requestVersions.set(entry.id, version)
    setRefreshingIds((prev) => new Set(prev).add(entry.id))
    if (!options.preserve || !profiles()[entry.id]) {
      setProfiles((prev) => ({ ...prev, [entry.id]: { status: "loading" } }))
    }
    const result = await fetchProfileWith(entry.baseURL, entry.key)
    if (requestVersions.get(entry.id) !== version || !keys().some((item) => item.id === entry.id)) return
    setProfiles((prev) => {
      // [cx] stale-while-revalidate 关键：后台刷新（preserve）失败时，别把已展示的 ready（陈旧）
      // 卡片打成「获取失败」——陈旧数据比红色报错更有用，也才是缓存的意义。仅当没有可保留的 ready
      // 数据时（首次加载 / 非 preserve）才落 error。ready 结果永远直接覆盖。
      const existing = prev[entry.id]
      if (result.status === "error" && options.preserve && existing?.status === "ready") return prev
      return { ...prev, [entry.id]: result }
    })
    // [cx] 成功拉到就落缓存，供下次打开面板瞬时填充（stale-while-revalidate）；error/loading 不写。
    saveCachedProfile(entry.id, result)
    setRefreshingIds((prev) => {
      const next = new Set(prev)
      next.delete(entry.id)
      return next
    })
  }

  function refreshAll(): void {
    for (const entry of keys()) void loadProfile(entry, { preserve: true })
  }

  async function reloadKeys(
    options: { loadMissing?: boolean; preserveCached?: boolean } = {},
  ): Promise<ResolvedKey[]> {
    const state = await loadChannelState()
    const next = resolveKeyList(state)
    const valid = new Set(next.map((entry) => entry.id))
    setKeys(next)
    setProfiles((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => valid.has(id))))
    // [cx] 同步清理已删 key 的缓存快照，避免缓存无限增长 / 下次误填已删 key 的旧数据。
    pruneCachedProfiles(next.map((entry) => entry.id))
    // [dokng] 同步收敛画布四槽位：删掉的 key 不再占槽（落盘），避免重启后画布拿到已不存在的 keyId。
    pruneCanvasSlots(valid)
    setInitializing(false)
    if (options.loadMissing) {
      for (const entry of next) {
        // preserveCached：缓存已把该 key 填成 ready（陈旧），此处仍要后台刷新，但用 preserve 语义
        // 保住已填的卡片、不闪回「加载中…」；只有真正缺数据的 key 才走普通 loading 态加载。
        if (options.preserveCached) void loadProfile(entry, { preserve: true })
        else if (!profiles()[entry.id]) void loadProfile(entry)
      }
    }
    return next
  }

  onMount(() => {
    // [cx] stale-while-revalidate：先用上次落盘的缓存瞬时填充卡片（陈旧但可读），消除「点开先白屏
    // 几秒」；随后 reloadKeys(loadMissing) 后台逐 key 拉最新数据覆盖。loadProfile 带 preserve 语义，
    // 已有缓存填充时不会先把卡片打回「加载中…」，而是原地静默刷新。
    const cached = readCachedProfiles()
    if (Object.keys(cached).length > 0) setProfiles(cached)
    void reloadKeys({ loadMissing: true, preserveCached: true })
  })

  // [cx] 新增 key —— 写入本地列表 → 主进程拉模型 + 热重载（provider 出现），不重启进程。
  // [cx] 未填名称时：新增后用该 key 在 new-api 侧的 token 名称（/api/app/profile 的 token_name）
  // 一次性回填本地 label（后续不再与远端同步）；取名失败 / 远端也没名字时保持「未命名 key」占位。
  async function handleAdd(input: { label: string; key: string; baseURL: string }): Promise<void> {
    clearNotice()
    const addKey = cxChannelApi()?.channelKeysAdd
    if (!addKey) throw new Error("当前环境无法保存 Key，请在桌面客户端中重试")

    // channelKeysAdd 返回最新 ChannelKeysState（v2 的 RPC 回类型化对象，不再是 JSON 字符串），
    // 从中取出新条目 id（按明文 key 反向匹配）。
    let addedId: string | undefined
    try {
      const state = await addKey(input)
      const list = Array.isArray(state?.keys) ? (state.keys as Array<{ id: string; key: string }>) : []
      addedId = [...list].reverse().find((k) => k.key === input.key)?.id
    } catch {
      throw new Error("Key 保存失败，请检查桌面客户端状态后重试")
    }
    if (!addedId) throw new Error("未能确认新增的 Key，请重试")
    const confirmedId = addedId

    // [cx] 只同步本地 key 元数据，保留既有 profile 缓存（其它 key 不重拉）。
    await reloadKeys()
    setAddingKey(false)

    // 本地写入成功后立即结束提交，让表单即时收起；远端名称、模型和 profile 在后台同步，
    // 避免网络慢时用户点击「添加」长时间看不到反馈。
    showNotice(`已添加 ${input.label.trim() || "新 Key"}，账户数据正在同步。`)
    const entrySnapshot = keys().find((k) => k.id === confirmedId)
    void (async () => {
      if (!input.label.trim() && entrySnapshot) {
        const remoteName = await fetchTokenName(entrySnapshot.baseURL, entrySnapshot.key)
        if (remoteName) {
          try {
            await cxChannelApi()?.channelKeysUpdateLabel?.(confirmedId, remoteName)
            await reloadKeys()
          } catch {
            // 回填失败不阻断：卡片仍显示「未命名 key」占位，可手动改名。
          }
        }
      }

      try {
        await cxChannelApi()?.channelConfigRefreshKey?.(confirmedId)
      } catch {
        // 热重载失败不阻断；下次启动时文件配置仍会生效。
      }
      const refreshedEntry = keys().find((k) => k.id === confirmedId) ?? entrySnapshot
      if (refreshedEntry) void loadProfile(refreshedEntry)
    })()
  }

  // [cx] US-009: 保存 label —— 只更新本地列表，不重拉 profile（账户/token 数据未变）。
  async function handleSaveLabel(id: string, label: string): Promise<void> {
    try {
      await cxChannelApi()?.channelKeysUpdateLabel?.(id, label)
    } catch {
      // 忽略：不让面板崩溃。
    }
    await reloadKeys()
  }

  // [cx] 删除 key（二次确认在卡片内完成）。删激活项时主进程侧激活回退首项/置空。
  async function handleRemove(id: string): Promise<void> {
    try {
      await cxChannelApi()?.channelKeysRemove?.(id)
    } catch {
      // 忽略：不让面板崩溃。
    }
    // [cx] reloadKeys 已按存活 key 过滤 profile 缓存，无需额外清理。
    await reloadKeys()
    try {
      await cxChannelApi()?.channelConfigReload?.()
    } catch {
      // 热重载失败不阻断；下次启动时文件配置仍会生效。
    }
  }

  // [cx] 点击卡片切换激活 key —— 零重启。派发 cx:select-provider 事件，由 07 的桥接组件
  // 接住 → useLocal().model.set 切到该 provider。providerID 规则须与 server.ts 完全一致。
  async function handleActivate(entry: ResolvedKey): Promise<void> {
    if (entry.builtin || entry.isActive || switchingId()) return
    setSwitchingId(entry.id)
    clearNotice()
    try {
      await cxChannelApi()?.channelKeysSetActive?.(entry.id)
      // 拉该 key 的可用模型并落盘（供 provider 的可选模型）。失败返回空数组，不阻断切换。
      const models = await fetchModelsWith(entry.baseURL, entry.key)
      if (models.length > 0) {
        try {
          await cxChannelApi()?.channelKeysSetModels?.(entry.id, models)
        } catch {
          // 忽略：模型缓存写入失败不阻断切换。
        }
      }
      const providerId = channelProviderId(entry.id)
      // 默认 model：优先刚拉到的 models 首个；否则用 entry 已缓存的 models 首个；都没有则不派发
      // 事件（仅更新激活项，避免切到一个没有 model 的 provider）。
      const modelId = models.length > 0 ? models[0] : entry.models?.[0]
      if (modelId) {
        window.dispatchEvent(
          new CustomEvent("cx:select-provider", { detail: { providerID: providerId, modelID: modelId } }),
        )
      }
      // [cx] 只同步本地 active/models 元数据，保留全部 profile 缓存（账户级数据同源，不重拉）。
      const next = await reloadKeys()
      // 目标 key 若尚无 profile 缓存（例如刚导入未拉过），才补一次请求。
      const target = next.find((k) => k.id === entry.id)
      if (target && !profiles()[entry.id]) void loadProfile(target)
    } catch {
      showNotice("切换失败，请检查本地配置后重试。", "danger")
    } finally {
      setSwitchingId(null)
    }
  }

  // [dokng] 画布槽位按需拉模型：把 key 选进画布槽位 ≠ 激活它，而模型列表（fetchModelsWith）原本
  // 只在激活时才拉落盘。若被选 key 尚无 models 缓存，投给画布的 channel 会是空模型 → 画布显示了
  // 渠道却无模型可联动。故选中槽位（非取消）时，若该 key 无 models，就按需拉一次 /v1/models 落盘，
  // reloadKeys 刷新本地列表，再 bumpCanvasModels 通知画布页重投带模型的 payload。builtin 条目跳过。
  async function ensureKeyModels(id: string): Promise<void> {
    const entry = keys().find((k) => k.id === id)
    if (!entry || entry.builtin || entry.models.length > 0) return
    try {
      const models = await fetchModelsWith(entry.baseURL, entry.key)
      if (models.length === 0) return
      await cxChannelApi()?.channelKeysSetModels?.(id, models)
      await reloadKeys()
      bumpCanvasModels()
    } catch {
      // 拉取失败静默：画布仍收到渠道（只是无模型），不阻断槽位选择。
    }
  }

  // [dokng] 槽位切换统一封装：先 toggle 槽位（即时更新 UI + 触发画布重投），再对「选中」态按需拉模型。
  // 取消（toggle 后该槽不再是本 key）时不拉模型。
  function handleToggleSlot(toggle: (id: string) => void, isSelectedAfter: (id: string) => boolean, id: string): void {
    toggle(id)
    if (isSelectedAfter(id)) void ensureKeyModels(id)
  }

  // [dokng] 手动刷新某 key 的模型列表：上游改了模型/新增/改名后，模型列表不会自动同步（无轮询）。
  // 此按钮一次同步两条链路——复用主进程现成的 channelConfigRefreshKey：它在主进程侧拉该 key 的
  // /v1/models（无 CORS）→ 落盘 store → 重写内核 config + POST /global/dispose 热重载内核（会话可选
  // 模型即时刷新）。再 reloadKeys 让面板读回新 models，bumpCanvasModels 通知画布页重投带新模型的 payload。
  // dispose 会中断进行中的流式回复（同原生加/连 provider），故建议会话空闲时点。builtin 条目无需刷新。
  async function handleRefreshModels(id: string): Promise<void> {
    const entry = keys().find((k) => k.id === id)
    if (!entry || entry.builtin || refreshingModelIds().has(id)) return
    setRefreshingModelIds((prev) => new Set(prev).add(id))
    clearNotice()
    try {
      const refreshKey = cxChannelApi()?.channelConfigRefreshKey
      if (!refreshKey) throw new Error("客户端刷新接口不可用")
      await refreshKey(id)
      await reloadKeys()
      bumpCanvasModels()
      showNotice("模型刷新请求已完成；opencode 与画布渠道已重新同步。")
    } catch {
      showNotice("刷新模型失败，请检查该 key 的渠道地址后重试。", "danger")
    } finally {
      setRefreshingModelIds((prev) => {
        const next = new Set(prev)
        next.delete(id)
        return next
      })
    }
  }

  return (
    <Dialog size="x-large" class="cx-account-dialog">
      <DialogHeader closeLabel="关闭">
        <DialogTitle>账户</DialogTitle>
      </DialogHeader>
      <DialogBody class="cx-account-body">
        <Switch>
          <Match when={initializing()}>
            <div data-slot="cx-state-box">正在加载…</div>
          </Match>

          {/* [cx] US-011: 首启无 key 引导。 */}
          <Match when={keys().length === 0}>
            <div data-slot="cx-onboard">
              <div data-slot="cx-onboard-icon">
                <Icon name="plus" />
              </div>
              <div data-slot="cx-onboard-title">连接你的 Dokng 账户</div>
              <div data-slot="cx-onboard-desc">
                先在 Dokng 控制台创建 API Key，再将它粘贴到下方。Key 只保存在本机，并会自动读取账户余额与可用模型。
              </div>
              <Show when={siteUrl()}>
                <Button variant="neutral" size="normal" class="cx-site-button" onClick={() => openTopup(siteUrl())}>
                  前往 Dokng 获取 API Key
                  <Icon name="outline-square-arrow" size="small" />
                </Button>
              </Show>
              <div data-slot="cx-onboard-divider">
                <span>已有 API Key</span>
              </div>
              <AddKeyForm onAdd={handleAdd} startOpen />
            </div>
          </Match>

          {/* [cx] 账户工作台：摘要、真实指标与 key 管理。 */}
          <Match when={keys().length > 0}>
            <div data-slot="cx-dashboard">
              <div data-slot="cx-dashboard-head">
                <Switch>
                  <Match when={(activeProfile()?.status ?? "loading") === "loading"}>
                    <div data-slot="cx-account-head" data-loading="">
                      <div data-slot="cx-account-avatar-fallback">…</div>
                      <div data-slot="cx-account-copy">
                        <div data-slot="cx-account-name">正在读取账户</div>
                        <div data-slot="cx-account-subtitle">正在连接当前激活的 key</div>
                      </div>
                    </div>
                  </Match>
                  <Match when={(activeProfile()?.status ?? "loading") === "error"}>
                    <div data-slot="cx-account-head">
                      <div data-slot="cx-account-avatar-fallback" data-error="">
                        !
                      </div>
                      <div data-slot="cx-account-copy">
                        <div data-slot="cx-account-name">账户数据不可用</div>
                        <div data-slot="cx-account-subtitle">key 仍可管理，刷新后将重新请求</div>
                      </div>
                    </div>
                  </Match>
                  <Match
                    when={
                      activeProfile()?.status === "ready"
                        ? (activeProfile() as Extract<KeyProfileState, { status: "ready" }>)
                        : undefined
                    }
                    keyed
                  >
                    {(ready) => (
                      <div data-slot="cx-account-head">
                        <Show
                          when={ready.avatar}
                          fallback={
                            <div data-slot="cx-account-avatar-fallback">
                              {avatarInitial(ready.displayName || ready.username)}
                            </div>
                          }
                        >
                          <img src={ready.avatar} alt="头像" data-slot="cx-account-avatar" />
                        </Show>
                        <div data-slot="cx-account-copy">
                          <div data-slot="cx-account-name">{ready.displayName || ready.username || "未命名用户"}</div>
                          <div data-slot="cx-account-subtitle">
                            {ready.displayName && ready.username ? `@${ready.username} · ` : ""}当前使用{" "}
                            {activeEntry()?.label || ready.tokenName || "未命名 key"}
                          </div>
                        </div>
                        <Badge data-slot="cx-connection-tag">已连接</Badge>
                      </div>
                    )}
                  </Match>
                </Switch>
                <div data-slot="cx-dashboard-actions">
                  {/* [cx] 刷新中给出进行中反馈：原先只是 disabled，按钮变灰但没有任何「正在刷新」
                      的信号，慢网络下看起来像点击没生效。现在图标旋转 + tooltip 文案同步切换。 */}
                  <Tooltip value={anyLoading() ? "正在刷新账户数据…" : "刷新全部账户数据"} placement="bottom">
                    <IconButton
                      data-slot="cx-refresh-button"
                      data-spinning={anyLoading() ? "" : undefined}
                      aria-label="刷新全部账户数据"
                      variant="neutral"
                      size="normal"
                      disabled={anyLoading()}
                      onClick={refreshAll}
                      icon={<Icon name="reset" size="small" />}
                    />
                  </Tooltip>
                  <Show when={siteUrl()}>
                    <Button variant="neutral" size="normal" onClick={() => openTopup(siteUrl() + "/dashboard")}>
                      控制台
                      <Icon name="outline-square-arrow" size="small" />
                    </Button>
                  </Show>
                  <Button
                    variant="contrast"
                    size="normal"
                    disabled={!topupUrl()}
                    onClick={() => openTopup(topupUrl())}
                  >
                    充值
                  </Button>
                </div>
              </div>

              {/* [cx] 账户余额与真实模型 Token 用量总览。始终渲染以固定布局，数据未就绪时展示占位，
                   避免「打开时缺失、数据回来才撑出」导致的抖动。API Key 数量只作为同步状态，绝不当作 token 消耗。 */}
              {(() => {
                const ready = accountProfile()
                const pct = ready ? usedPercent(ready.accountUsedQuota, ready.accountTotalQuota) : 0
                return (
                  <section data-slot="cx-summary" aria-label="账户用量总览" data-pending={ready ? undefined : ""}>
                    <div data-slot="cx-usage-visual">
                      <div
                        data-slot="cx-usage-ring"
                        style={`--cx-used: ${pct}`}
                        role="img"
                        aria-label={ready ? `账户额度已使用 ${pct}%` : "账户额度加载中"}
                      >
                        <div data-slot="cx-usage-ring-inner">
                          <strong>{ready ? `${pct}%` : "—"}</strong>
                          <span>账户额度已用</span>
                        </div>
                      </div>
                      <div data-slot="cx-usage-copy">
                        <span>可用余额</span>
                        <strong>{ready ? formatCurrency(ready.accountRemainingQuota) : "—"}</strong>
                        <small>账户总额 {ready ? formatCurrency(ready.accountTotalQuota) : "—"}</small>
                      </div>
                    </div>

                    <div data-slot="cx-overview-metrics">
                      <div data-slot="cx-overview-head">
                        <span>用量概览</span>
                        <small>
                          已同步 {tokenSummary().loaded} / {keys().length} 个 Key
                          <Show when={tokenSummary().unlimited > 0}> · {tokenSummary().unlimited} 个额度不限</Show>
                        </small>
                      </div>
                      <div data-slot="cx-overview-grid">
                        <div data-slot="cx-overview-item">
                          <span>今日 Tokens</span>
                          <strong>{ready ? formatTokenCount(ready.accountTokensUsedToday) : "—"}</strong>
                        </div>
                        <div data-slot="cx-overview-item">
                          <span>输入 / 输出</span>
                          <strong>
                            {ready
                              ? `${formatTokenCount(ready.accountPromptTokensToday)} / ${formatTokenCount(ready.accountCompletionTokensToday)}`
                              : "—"}
                          </strong>
                        </div>
                        <div data-slot="cx-overview-item">
                          <span>今日费用</span>
                          <strong>
                            {ready
                              ? ready.accountQuotaUsedToday === null
                                ? "—"
                                : formatCurrency(ready.accountQuotaUsedToday)
                              : "—"}
                          </strong>
                        </div>
                        <div data-slot="cx-overview-item">
                          <span>累计费用</span>
                          <strong>{ready ? formatCurrency(ready.accountUsedQuota) : "—"}</strong>
                        </div>
                      </div>
                    </div>
                  </section>
                )
              })()}

              {/* [cx] 通知条：level 决定配色（danger 走 v2 危险色描边），role 让读屏播报。 */}
              <Show when={notice()} keyed>
                {(current) => (
                  <div
                    data-slot="cx-notice"
                    data-level={current.level}
                    role={current.level === "danger" ? "alert" : "status"}
                  >
                    {current.text}
                  </div>
                )}
              </Show>

              <div data-slot="cx-key-col">
                <div data-slot="cx-key-col-head">
                  <div data-slot="cx-key-col-copy">
                    <span data-slot="cx-key-col-title">API Keys</span>
                    <span data-slot="cx-key-count">{keys().length}</span>
                    <div data-slot="cx-key-col-tip">管理凭据、查看实际 Token 用量与模型能力</div>
                  </div>
                  {/* [cx] 新增按钮放在标题行右侧；展开表单在标题下、紧凑列表上方。 */}
                  <Button variant="neutral" size="small" icon="plus" onClick={() => setAddingKey((prev) => !prev)}>
                    新增 key
                  </Button>
                </div>
                <Show when={addingKey()}>
                  <div data-slot="cx-key-col-form">
                    <AddKeyForm onAdd={handleAdd} open onOpenChange={setAddingKey} />
                  </div>
                </Show>
                <div data-slot="cx-key-list">
                  <For each={keys()}>
                    {(entry) => (
                      <KeyCard
                        entry={entry}
                        state={profiles()[entry.id]}
                        switching={switchingId() === entry.id}
                        onActivate={(e) => void handleActivate(e)}
                        onSaveLabel={(id, label) => void handleSaveLabel(id, label)}
                        onRemove={(id) => void handleRemove(id)}
                        onRetry={(e) => void loadProfile(e)}
                        isImageSlot={canvasImageKeyId() === entry.id}
                        isVideoSlot={canvasVideoKeyId() === entry.id}
                        isTextSlot={canvasTextKeyId() === entry.id}
                        isAudioSlot={canvasAudioKeyId() === entry.id}
                        onToggleImageSlot={(id) => handleToggleSlot(toggleCanvasImageKey, (x) => canvasImageKeyId() === x, id)}
                        onToggleVideoSlot={(id) => handleToggleSlot(toggleCanvasVideoKey, (x) => canvasVideoKeyId() === x, id)}
                        onToggleTextSlot={(id) => handleToggleSlot(toggleCanvasTextKey, (x) => canvasTextKeyId() === x, id)}
                        onToggleAudioSlot={(id) => handleToggleSlot(toggleCanvasAudioKey, (x) => canvasAudioKeyId() === x, id)}
                        onRefreshModels={(id) => void handleRefreshModels(id)}
                        refreshingModels={refreshingModelIds().has(entry.id)}
                      />
                    )}
                  </For>
                </div>
              </div>
            </div>
          </Match>
        </Switch>
      </DialogBody>
    </Dialog>
  )
}
