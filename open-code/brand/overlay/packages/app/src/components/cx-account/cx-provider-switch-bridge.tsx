// [cx] 桥接组件：账户面板（CxDialogAccount，经 DialogProvider 挂在 opencode 组件树之外、
// 够不到 useLocal()）通过 window CustomEvent `cx:select-provider` 请求切换到某个 key 对应的
// provider/model；本组件挂在 LocalProvider 作用域内，收到事件后调用与原生 model 选择器同一个
// 入口 useLocal().model.set(...)，把当前会话切到该 provider —— 纯请求级、零重启，效果同原生
// 「闪一下」。detail: { providerID: string; modelID: string }
//
// 多 provider 改造总述（配合 03 的多 provider 注入 + 04 的 channelProviderId）：每个本地 key
// 被注入成一个独立 opencode provider（providerID = `newapi-<id前8位>`），内核启动时同时握有
// 全部 key 的 provider。在已注入的 key 之间切换是纯请求级（本桥的 model.set），零重启；只有
// 新增/删除 key 改变了 provider 集合，才需重启一次让新 provider 注册进内核。
//
// [cx] 上游 v2 重构：v1 本组件内联在 pages/directory-layout.tsx 里（DirectoryDataProvider）。
// v2 把该文件换成了 shell/routes/session-ui-provider.tsx（SessionUIProvider），LocalProvider
// 也从 @/context/local 迁到 @/providers/models/selection。这里独立成文件，对上游 v2 的侵入
// 压到「一行 import + 一行挂载」。

import { onCleanup } from "solid-js"
import { useLocal } from "@/providers/models/selection"

export const cxSelectProviderEvent = "cx:select-provider"

// [cx] 上游 v2 在 model.set 里新增了 validModel 守卫：provider 必须已在
// providers.all() 且在 connected() 里、且该 provider 下确有此 modelID，否则 set 静默 return。
// v1 无此守卫（直写），所以 v1 发完事件即生效。v2 下「刚新增一个 key 就切过去」会撞上时序：
// 写 config → 内核重建 provider → renderer 经 server 事件重新同步 provider/model 列表，
// 这几步完成前守卫不满足，请求会被静默丢掉。故这里做一次有界重试（轮询 model.list() 直到
// 目标 provider/model 出现），等到即切、等不到即放弃，不抛错也不阻塞 UI。
const RETRY_INTERVAL_MS = 300
const RETRY_TIMEOUT_MS = 10_000

export function CxProviderSwitchBridge() {
  const local = useLocal()
  // 只保留最后一次请求的重试计时器：用户连点两个 key 时，前一次重试必须让位，
  // 否则两个定时器会竞争、最终切到先满足守卫的那个（而非用户最后点的那个）。
  let timer: ReturnType<typeof setTimeout> | undefined

  const stop = () => {
    if (timer === undefined) return
    clearTimeout(timer)
    timer = undefined
  }

  const switchTo = (providerID: string, modelID: string) => {
    const deadline = Date.now() + RETRY_TIMEOUT_MS

    const attempt = () => {
      timer = undefined
      // 与 validModel 同一判据（provider 下确有该 model）；connected 由服务端 provider 列表
      // 决定，注入的 newapi-* 一旦注册进内核就同时进 all 与 connected，故查 list 足够。
      const ready = local.model.list().some((item) => item.provider.id === providerID && item.id === modelID)

      if (ready) {
        local.model.set({ providerID, modelID }, { recent: true })

        return
      }

      if (Date.now() >= deadline) return
      timer = setTimeout(attempt, RETRY_INTERVAL_MS)
    }

    attempt()
  }

  const handler = (event: Event) => {
    const detail = (event as CustomEvent).detail as { providerID?: unknown; modelID?: unknown } | undefined

    if (!detail) return
    const providerID = typeof detail.providerID === "string" ? detail.providerID : undefined
    const modelID = typeof detail.modelID === "string" ? detail.modelID : undefined

    if (!providerID || !modelID) return
    stop()
    switchTo(providerID, modelID)
  }

  window.addEventListener(cxSelectProviderEvent, handler)
  onCleanup(() => {
    stop()
    window.removeEventListener(cxSelectProviderEvent, handler)
  })

  return null
}
