// [dokng] 画布内嵌宿主（待办 4 + 页面保活）。
//
// infinite-canvas（React 19 SPA）与宿主（SolidJS）框架异构，不能当组件嵌，只能 <iframe> 隔离。
// 画布产物构建期以 VITE_BASE=/canvas/ 打包、拷进 desktop 的 out/renderer/canvas/，经 oc:// 特权协议
// （已白名单整个 out/renderer 子树）以 oc://renderer/canvas/index.html 加载，主进程/preload/协议零改。
//
// —— 页面保活（keep-alive）——
// 本组件不再作为 /canvas 路由页渲染（那样切走即卸载、iframe 重建、画布内容与状态全丢）。
// 改为常驻挂载在 Shell 的 <main> 内容区（Titlebar 下方、跨路由不卸载的外壳）里，用 absolute
// inset-0 填满内容区承载：靠 useLocation() 判断是否在 /canvas，只切 display 显隐、绝不卸载 iframe。
// 首次进入 /canvas 才创建 iframe（懒挂载：没进过画布就不加载画布资源）；之后 iframe 常驻内存，
// 从画布切到别的页面再切回来，画布内容 / 缩放 / 选中态 / 未保存编辑全部原样保留。
//
// —— 顶栏 ——
// 画布只占 Titlebar 下方内容区、不盖顶栏，故壳的 Titlebar（会话 tab 条 + palette 画布入口 +
// 账户按钮）在画布内全程可见，来回切会话/画布都方便，无需再补返回/账户极简栏。切回会话点会话
// tab 即可；开账户 / 切四槽位模型走 Titlebar 右侧账户按钮（CxAccountLauncher）。
//
// 本组件职责：
//   1. 渲染填满内容区的 <iframe src="oc://renderer/canvas/index.html">（absolute inset-0，不盖 Titlebar）。
//   2. 把账户面板选中的 key（四槽位 image/video/text/audio）合成 channel 数组，postMessage 投给画布。
//      投递时机：① 画布发来 dokng:canvas-ready 握手回执后立即投；② 槽位/模型变化时重投（createEffect）。
//   3. targetOrigin 严格限 oc://renderer，杜绝把 key 投给非宿主 origin。
//
// 全部仅 desktop 生效（key 来自 desktop preload 的 window.api）；非 desktop 时进入 /canvas 显示占位提示。

import { createEffect, createMemo, createSignal, onCleanup, onMount, Show } from "solid-js"
import { useLocation, useNavigate } from "@solidjs/router"
import { Icon } from "@opencode/ui/icon"
import { IconButton } from "@opencode/ui/icon-button"
import { usePlatform } from "@/runtime/platform/platform"
import { loadChannelState, resolveKeyList, type ResolvedKey } from "@/components/cx-account/cx-account-api"
import {
  buildCanvasPayload,
  canvasAudioKeyId,
  canvasImageKeyId,
  canvasModelsVersion,
  canvasTextKeyId,
  canvasVideoKeyId,
} from "@/components/cx-account/cx-canvas-slots"

// 画布产物在 oc://renderer/canvas/ 下的入口；协议层已白名单 out/renderer 全子树。
const CANVAS_SRC = "oc://renderer/canvas/index.html"
// 画布 iframe 的 origin（oc 协议 + host=renderer）；postMessage 双向都严格用它，不用 "*"。
const CANVAS_ORIGIN = "oc://renderer"
// 画布路由路径：常驻宿主靠它切显隐。
const CANVAS_PATH = "/canvas"

// [dokng] 画布落盘桥的消息类型（画布侧 lib/host-fs-bridge.ts 与此一一对应）。
const CANVAS_FS_REQUEST = "dokng:canvas-fs-request"
const CANVAS_FS_RESPONSE = "dokng:canvas-fs-response"

// [dokng] 画布落盘桥：desktop preload 暴露的 canvas* 子集。
// app 包不 import desktop 类型（跨包类型缺口，同 cx-account-api 的处理），故本地重声明。
type CanvasFsApi = {
  canvasFileWrite: (key: string, base64: string, mime?: string) => Promise<boolean>
  canvasFileRead: (key: string) => Promise<string | null>
  canvasFileDelete: (keys: string[]) => Promise<number>
  canvasFileList: () => Promise<string[]>
  canvasStateRead: () => Promise<string | null>
  canvasStateWrite: (json: string) => Promise<boolean>
}

// 断言访问器：web 等无 preload 的平台返回 undefined，调用方一律可选链兜底。
function canvasFsApi() {
  return (window as unknown as { __cxChannelApi?: Partial<CanvasFsApi> }).__cxChannelApi
}

// 落盘请求的 op 白名单 → 各自的参数校验与转发。放在宿主而非画布侧：
// 画布 iframe 是不可信输入源，能触达的 IPC 面必须在这里收敛，不能由消息内容自由指定 channel。
async function runCanvasFsOp(op: string, args: unknown[]): Promise<unknown> {
  const api = canvasFsApi()
  if (!api) throw new Error("unavailable")
  const str = (v: unknown) => (typeof v === "string" ? v : null)
  switch (op) {
    case "fileWrite": {
      const key = str(args[0])
      const base64 = str(args[1])
      const mime = str(args[2]) ?? undefined
      if (!key || base64 === null) return false
      return (await api.canvasFileWrite?.(key, base64, mime)) ?? false
    }
    case "fileRead": {
      const key = str(args[0])
      if (!key) return null
      return (await api.canvasFileRead?.(key)) ?? null
    }
    case "fileDelete": {
      const keys = Array.isArray(args[0]) ? args[0].filter((k): k is string => typeof k === "string") : []
      if (keys.length === 0) return 0
      return (await api.canvasFileDelete?.(keys)) ?? 0
    }
    case "fileList":
      return (await api.canvasFileList?.()) ?? []
    case "stateRead":
      return (await api.canvasStateRead?.()) ?? null
    case "stateWrite": {
      const json = str(args[0])
      if (json === null) return false
      return (await api.canvasStateWrite?.(json)) ?? false
    }
    default:
      throw new Error("unsupported op")
  }
}

export default function CanvasHost() {
  const platform = usePlatform()
  const navigate = useNavigate()
  const location = useLocation()

  // 是否处于画布路由（决定覆盖层显隐）。
  const isCanvas = createMemo(() => location.pathname === CANVAS_PATH)

  // 懒挂载：首次进入 /canvas 才创建 iframe；一旦创建就常驻（保活的关键——之后只切显隐不卸载）。
  const [mounted, setMounted] = createSignal(false)
  createEffect(() => {
    if (isCanvas()) setMounted(true)
  })

  // 返回：优先浏览器历史回退（保留来源上下文），无历史时兜底回根路由。
  // 保活下导航走后 iframe 只是 display:none、不卸载，画布状态全留。
  const goBack = () => {
    if (window.history.length > 1) navigate(-1)
    else navigate("/")
  }

  // 非 desktop：画布依赖 desktop 侧渠道 key。仅在进入 /canvas 时显示占位，其余时候不渲染任何东西。
  if (platform.platform !== "desktop") {
    return (
      <Show when={isCanvas()}>
        <div class="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-v2-background-bg-deep text-v2-text-text-muted">
          <span>画布仅在桌面客户端可用。</span>
          <IconButton
            type="button"
            variant="neutral"
            size="small"
            icon={<Icon name="arrow-left" size="small" />}
            onClick={goBack}
            aria-label="返回"
          />
        </div>
      </Show>
    )
  }

  let iframeRef: HTMLIFrameElement | undefined
  const [keys, setKeys] = createSignal<ResolvedKey[]>([])
  const [ready, setReady] = createSignal(false)

  // 向画布 iframe 投递当前槽位合成的渠道配置。画布未 ready 时不投（等握手），避免早投丢失。
  const post = () => {
    const win = iframeRef?.contentWindow
    if (!win || !ready()) return
    const payload = buildCanvasPayload(keys(), canvasImageKeyId(), canvasVideoKeyId(), canvasTextKeyId(), canvasAudioKeyId())
    win.postMessage(payload, CANVAS_ORIGIN)
  }

  // [dokng] 从本地 store 重新拉 key 列表（含账户面板选槽位时按需拉取并落盘的最新 models），
  // 再触发重投。账户面板 bumpCanvasModels() 后经 canvasModelsVersion 订阅走到这里，确保画布
  // 拿到刚落盘的模型（onMount 的一次性快照读不到之后缓存的 models）。
  const refreshKeys = () => {
    void loadChannelState().then((state) => setKeys(resolveKeyList(state)))
  }

  onMount(() => {
    // 加载本地 key 列表（供合成 payload）。异步、失败返回空列表，不抛出。
    refreshKeys()

    // 画布就绪握手：收到 dokng:canvas-ready 才认为可投递（画布 listener 已挂好）。
    // 同时承载落盘桥：画布 iframe 无 window.api（preload 不进子 frame，未开
    // nodeIntegrationInSubFrames），故读写磁盘必须 iframe → postMessage → 宿主 → IPC → 主进程。
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== CANVAS_ORIGIN) return
      const data = event.data as { type?: unknown } | null
      if (!data || typeof data !== "object") return
      if (data.type === "dokng:canvas-ready") {
        setReady(true)
        post()
        return
      }
      if (data.type === CANVAS_FS_REQUEST) {
        const req = data as { id?: unknown; op?: unknown; args?: unknown }
        // 只认来自画布 iframe 自身的 source，杜绝同 origin 下其他 frame 借道。
        if (event.source !== iframeRef?.contentWindow) return
        const id = typeof req.id === "string" ? req.id : null
        const op = typeof req.op === "string" ? req.op : null
        if (!id || !op) return
        const args = Array.isArray(req.args) ? req.args : []
        const reply = (payload: { ok: boolean; result?: unknown; error?: string }) => {
          // 回帖同样严格限 targetOrigin，且只回给发起的那个 window。
          const win = iframeRef?.contentWindow
          if (!win) return
          win.postMessage({ type: CANVAS_FS_RESPONSE, id, ...payload }, CANVAS_ORIGIN)
        }
        void runCanvasFsOp(op, args).then(
          (result) => reply({ ok: true, result }),
          // 不回传原始错误对象/路径：只给一个稳定短码，避免把 userData 绝对路径泄进画布侧。
          () => reply({ ok: false, error: "canvas-fs-failed" }),
        )
      }
    }
    window.addEventListener("message", onMessage)
    onCleanup(() => window.removeEventListener("message", onMessage))
  })

  // 账户面板选槽位按需拉到新 models 后 bump 版本 → 这里重新读 store 拿最新 models。
  // 与下方重投 effect 分离：本 effect 只负责刷新 keys（刷新完 keys() 变化会自然触发重投）。
  createEffect(() => {
    void canvasModelsVersion()
    refreshKeys()
  })

  // 槽位变化或 key 列表加载完成后重投（画布已 ready 时才实际发送）。
  createEffect(() => {
    // 显式订阅四槽位信号 + key 列表 + ready，任一变化触发重投。
    void canvasImageKeyId()
    void canvasVideoKeyId()
    void canvasTextKeyId()
    void canvasAudioKeyId()
    void keys()
    void ready()
    post()
  })

  // 常驻内容区层：mounted 前不渲染 iframe（省资源）；mounted 后常驻，靠 isCanvas 切 display。
  // 挂在 Shell 的 <main> 内容区（Titlebar 下方），用 absolute inset-0 填满内容区、不盖
  // Titlebar，故壳顶栏（会话 tab + palette 画布入口 + 账户按钮）画布内全程可见，切会话/画布都方便。
  // 无需再补返回/账户极简栏，也无需避让 macOS 红绿灯（红绿灯落在常驻可见的 Titlebar 上）。
  return (
    <Show when={mounted()}>
      <div
        class="absolute inset-0 z-10 flex flex-col bg-v2-background-bg-deep"
        style={{ display: isCanvas() ? undefined : "none" }}
        aria-hidden={isCanvas() ? undefined : "true"}
      >
        <iframe
          ref={iframeRef}
          src={CANVAS_SRC}
          title="画布"
          class="flex-1 min-h-0 min-w-0 w-full border-0"
          // 沙箱：允许脚本 / 同源（IndexedDB 持久化画布数据）/ 弹窗 / 下载（导出图片）。
          sandbox="allow-scripts allow-same-origin allow-popups allow-downloads allow-forms"
        />
      </div>
    </Show>
  )
}
