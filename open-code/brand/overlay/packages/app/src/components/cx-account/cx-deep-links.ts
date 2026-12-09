// [cx] app 包侧的 deep-link 消费工具（US-013 一键导入深链需要）。
//
// 为什么要自带这两个函数：上游 v1 在 app 包里有 pages/layout/deep-links.ts（导出
// deepLinkEvent / drainPendingDeepLinks），因为 v1 的 layout.tsx 自己要消费 opencode://
// 的「打开项目」深链。v2 把这套消费逻辑整条移出了 app 包——app 包现在对 deep-link 零引用，
// 派发方只剩 desktop 的 renderer/startup/deep-links.ts：
//   window.__OPENCODE__.deepLinks = [...已有, ...新到]   // 启动缓冲（renderer 挂载前到达的）
//   window.dispatchEvent(new CustomEvent("opencode:deep-link", { detail: { urls } }))
// 协议名与缓冲字段都仍在，只是 app 侧没有读取者了。故本文件只重建「读取端」，与 desktop
// 派发端的两个契约（事件名、缓冲字段）对齐，不新造通路、不碰 desktop 侧代码。

/** desktop renderer 派发的 deep-link 事件名（与 renderer/startup/deep-links.ts 一致）。 */
export const deepLinkEvent = "opencode:deep-link"

type DeepLinkWindow = Window & {
  __OPENCODE__?: { deepLinks?: string[] }
}

/**
 * 取走并清空启动缓冲里的深链。
 *
 * 必要性：主进程可能在 renderer 挂载（本组件 onMount）之前就收到了深链（冷启动点链接、
 * second-instance），那批 URL 只进了 window.__OPENCODE__.deepLinks 缓冲，事件已经派发完了。
 * 故挂载时必须先排空缓冲，再订阅后续事件，两者缺一就会漏链接。
 */
export function drainPendingDeepLinks(target: Window): string[] {
  const store = (target as DeepLinkWindow).__OPENCODE__
  if (!store) return []
  const urls = store.deepLinks

  if (!urls?.length) return []
  store.deepLinks = []

  return urls
}
