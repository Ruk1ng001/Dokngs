// [cx] Shell 常驻处理深链、首启引导与命令；账户/画布按钮通过官方 TitlebarItem 扩展提供。
// 监听器不随标题栏布局重挂载，避免重复首启引导或漏掉 dokng:// 链接。

import { onMount } from "solid-js"
import { useNavigate } from "@solidjs/router"
import { useDialog } from "@opencode/ui/context/dialog"
import { makeEventListener } from "@solid-primitives/event-listener"
import { usePlatform } from "@/runtime/platform/platform"
import { useCommand } from "@/shell/commands/command"
import { deepLinkEvent, drainPendingDeepLinks } from "./cx-deep-links"

const ACCOUNT_LABEL = "账户"

function useOpenAccount() {
  const dialog = useDialog()

  return () => {
    void import("./cx-account-dialog").then((x) => {
      dialog.show(() => <x.CxDialogAccount />)
    })
  }
}

export function CxAccountLauncher() {
  const platform = usePlatform()
  const dialog = useDialog()
  const command = useCommand()
  const navigate = useNavigate()
  const openAccount = useOpenAccount()

  // 非 desktop（web 等）不渲染任何东西：账户面板经 desktop IPC 读写本地 key，web 端无此通道。
  if (platform.platform !== "desktop") return null

  // dokng:// 一键导入深链：解析出第一条有效链接后弹导入确认框（不静默写入，见 cx-account-import）。
  const handleDeepLinks = (urls: string[]) => {
    if (urls.length === 0) return
    void import("./cx-account-api").then((api) => {
      for (const url of urls) {
        const req = api.parseImportDeepLink(url)

        if (!req) continue
        void import("./cx-account-import").then((x) => {
          dialog.show(() => <x.CxDialogImport request={req} />)
        })

        break
      }
    })
  }

  // 常驻命令面板入口，支持键盘操作和侧栏收起时访问。
  command.register("cx-account", () => [
    {
      id: "cx.account.open",
      title: ACCOUNT_LABEL,
      // 不设则按 id 前缀归类，cx.* 落不到任何已知前缀、会兜底进 General——显式写出同一结果。
      section: "general",
      onSelect: openAccount,
    },
    { id: "cx.canvas.open", title: "画布", section: "general", onSelect: () => navigate("/canvas") },
  ])

  onMount(() => {
    // The brand GUI plugin contributes both titlebar layouts; keep dialog/router ownership here.
    makeEventListener(window, "cx:open-account", openAccount)
    makeEventListener(window, "cx:open-canvas", () => navigate("/canvas"))

    const handler = (event: Event) => {
      const detail = (event as CustomEvent<{ urls?: string[] }>).detail

      handleDeepLinks(detail?.urls ?? [])
    }

    // 先排空启动缓冲（挂载前到达的深链只进了缓冲、事件已派发完），再订阅后续事件，缺一会漏链接。
    handleDeepLinks(drainPendingDeepLinks(window))
    makeEventListener(window, deepLinkEvent, handler as EventListener)

    // [cx] FR-3.6: 首启无 key 引导。启动时读本地 key 列表，若为空则自动弹账户面板（AddKeyForm
    // 以 startOpen 展开，引导即进入新增流程）。仅触发一次：dialog.show 是一次性的，且添加后
    // keys 非空，本会话内不会重弹。
    void import("./cx-account-api").then(async (api) => {
      const state = await api.loadChannelState()

      if (api.resolveKeyList(state).length > 0) return
      openAccount()
    })
  })

  return null
}
