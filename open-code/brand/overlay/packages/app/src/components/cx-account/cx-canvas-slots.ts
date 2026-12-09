// [dokng] 画布四槽位状态 + 投递 payload 合成（待办 4）。
//
// 账户面板每个 key 卡片有四个按钮，对应画布的四类模型能力：
//   - 生图槽 imageKeyId ← 点了「生图」的 key（供 image 类模型）
//   - 视频槽 videoKeyId ← 点了「视频」的 key（供 video 类模型）
//   - 文本槽 textKeyId  ← 点了「文本」的 key（供 text 类模型）
//   - 音频槽 audioKeyId ← 点了「音频」的 key（供 audio 类模型）
// 用户可自由组合：四类各选一个 key、同一个 key 占多个槽、只选部分。互不干扰。
//
// 本模块只管「哪个 key 在哪个槽」+「由槽位 + key 列表合成投给画布的 channel 数组」。
// 纯前端状态，模块级 signal 跨账户面板（写）与画布页（读+投递）共享，无副作用、无网络。
// 投递动作（postMessage）在 canvas-embed.tsx；本模块只提供状态与纯合成函数，便于单测与复用。

import { createSignal } from "solid-js"
import type { ResolvedKey } from "./cx-account-api"

// [dokng] 画布 config store 的 ModelCapability（见 infinite-canvas web/src/stores/use-config-store.ts）。
// 与画布侧保持一致的四类；宿主显式标注，避免画布 guessCapability 误判 new-api 自定义模型名。
export type CanvasModelCapability = "image" | "video" | "text" | "audio"

// [dokng] 投给画布的单个渠道模型（画布 ChannelModel 的子集：name + capability）。
export type CanvasInjectedModel = { name: string; capability: CanvasModelCapability }

// [dokng] 投给画布的单个渠道（画布 InjectedChannel：id/name/baseUrl/apiKey/models）。
export type CanvasInjectedChannel = {
  id: string
  name: string
  baseUrl: string
  apiKey: string
  models: CanvasInjectedModel[]
}

// [dokng] 完整投递消息（与画布 client-root-init.tsx 的 CanvasConfigMessage 对齐）。
export type CanvasConfigPayload = {
  type: "dokng:canvas-config"
  channels: CanvasInjectedChannel[]
  imageModel?: string
  videoModel?: string
  textModel?: string
  audioModel?: string
}

// ============================================================================
// 四槽位状态（模块级全局，跨组件共享，落 localStorage 跨重启保留）
// ============================================================================

// [dokng] 四槽位选择必须持久化：否则重启后账户面板四个按钮的选中态全丢（回到 null），
// 而画布侧 config 自身另存在画布的 localStorage 里仍在——两边状态源不一致，表现为
// 「画布有渠道但账户里四个按钮没选上」。此处把四个槽位的 keyId 落到宿主 localStorage，
// 初始化时读回，每次 toggle 后重写。降级风格同 cx-account-api 的 profile 缓存：
// localStorage 不可用（SSR / 隐私模式 / 写满）时读返回空、写为 no-op，绝不抛出。
const SLOTS_STORAGE_KEY = "cx-account:canvas-slots:v1"

type CanvasSlotsFile = {
  image: string | null
  video: string | null
  text: string | null
  audio: string | null
}

function readSlotsFile(): CanvasSlotsFile {
  const empty: CanvasSlotsFile = { image: null, video: null, text: null, audio: null }
  try {
    if (typeof localStorage === "undefined") return empty
    const raw = localStorage.getItem(SLOTS_STORAGE_KEY)
    if (!raw) return empty
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== "object") return empty
    const p = parsed as Record<string, unknown>
    const pick = (v: unknown): string | null => (typeof v === "string" && v.length > 0 ? v : null)
    return { image: pick(p.image), video: pick(p.video), text: pick(p.text), audio: pick(p.audio) }
  } catch {
    return empty
  }
}

function persistSlots(): void {
  try {
    if (typeof localStorage === "undefined") return
    const file: CanvasSlotsFile = {
      image: imageKeyId(),
      video: videoKeyId(),
      text: textKeyId(),
      audio: audioKeyId(),
    }
    localStorage.setItem(SLOTS_STORAGE_KEY, JSON.stringify(file))
  } catch {
    // localStorage 写满 / 隐私模式禁用 —— 静默降级，不影响槽位选择。
  }
}

const initialSlots = readSlotsFile()

const [imageKeyId, setImageKeyId] = createSignal<string | null>(initialSlots.image)
const [videoKeyId, setVideoKeyId] = createSignal<string | null>(initialSlots.video)
const [textKeyId, setTextKeyId] = createSignal<string | null>(initialSlots.text)
const [audioKeyId, setAudioKeyId] = createSignal<string | null>(initialSlots.audio)

export const canvasImageKeyId = imageKeyId
export const canvasVideoKeyId = videoKeyId
export const canvasTextKeyId = textKeyId
export const canvasAudioKeyId = audioKeyId

// 点「生图」：切到该 key（再点同一个则取消，生图槽清空）。落盘。
export function toggleCanvasImageKey(id: string) {
  setImageKeyId((prev) => (prev === id ? null : id))
  persistSlots()
}

// 点「视频」：切到该 key（再点同一个则取消，视频槽清空）。落盘。
export function toggleCanvasVideoKey(id: string) {
  setVideoKeyId((prev) => (prev === id ? null : id))
  persistSlots()
}

// 点「文本」：切到该 key（再点同一个则取消，文本槽清空）。落盘。
export function toggleCanvasTextKey(id: string) {
  setTextKeyId((prev) => (prev === id ? null : id))
  persistSlots()
}

// 点「音频」：切到该 key（再点同一个则取消，音频槽清空）。落盘。
export function toggleCanvasAudioKey(id: string) {
  setAudioKeyId((prev) => (prev === id ? null : id))
  persistSlots()
}

// [dokng] key 被删除时清理其占用的所有槽位——否则删掉的 key 仍留在 localStorage 里，
// 重启后画布会拿到一个已不存在的 keyId，合成 payload 时 byId 查不到而静默丢弃，
// 但账户面板按钮也无从取消（卡片已没了）。删除 key 后由账户面板调用此函数收敛。
export function pruneCanvasSlots(validIds: Set<string>) {
  const drop = (v: string | null) => (v !== null && !validIds.has(v) ? null : v)
  setImageKeyId((prev) => drop(prev))
  setVideoKeyId((prev) => drop(prev))
  setTextKeyId((prev) => drop(prev))
  setAudioKeyId((prev) => drop(prev))
  persistSlots()
}

// 是否已选中任一槽位（决定「画布」入口是否可直接进入并投递有效渠道）。
export function hasAnyCanvasSlot(): boolean {
  return imageKeyId() !== null || videoKeyId() !== null || textKeyId() !== null || audioKeyId() !== null
}

// [dokng] 模型缓存版本号：key 的可用模型（/v1/models）只在「激活」或「选进画布槽位后按需拉取」时
// 才落盘到本地 store。落盘后 bump 此版本号，让画布页（canvas-embed 的 createEffect 订阅它）重新
// 从 store 读最新 key 列表并重投 payload —— 否则画布收到的 channel 带空 models、四类默认模型全空，
// 表现为「选了 key 但画布渠道/模型不联动」。仅作变化通知，不承载数据。
const [modelsVersion, setModelsVersion] = createSignal(0)
export const canvasModelsVersion = modelsVersion
export function bumpCanvasModels() {
  setModelsVersion((v) => v + 1)
}

// ============================================================================
// payload 合成（纯函数）
// ============================================================================

// [dokng] 关键字兜底判定：宿主拿到的 new-api 模型名多为自定义名，无 capability 元数据。
// 与画布 guessCapability 同源关键字，但在宿主侧显式判定后随 payload 下发，避免画布再猜一次。
const VIDEO_KEYWORDS = ["seedance", "video", "sora", "veo", "kling", "wan", "hailuo"]
const AUDIO_KEYWORDS = ["audio", "tts", "speech", "voice", "music", "sound"]
const IMAGE_KEYWORDS = [
  "seedream",
  "gpt-image",
  "image",
  "dall-e",
  "dalle",
  "imagen",
  "flux",
  "sdxl",
  "stable-diffusion",
  "midjourney",
]

function guessCapability(name: string): CanvasModelCapability {
  const value = name.toLowerCase()
  if (VIDEO_KEYWORDS.some((k) => value.includes(k))) return "video"
  if (AUDIO_KEYWORDS.some((k) => value.includes(k))) return "audio"
  if (IMAGE_KEYWORDS.some((k) => value.includes(k))) return "image"
  return "text"
}

// [dokng] 一个 key 的模型名列表 → 带 capability 的模型数组，按目标能力集过滤。
// 若过滤后为空（该 key 没有对应类型的模型），回退全量按各自 capability 下发，避免画布无模型可选。
function modelsForCapabilities(models: string[], wanted: CanvasModelCapability[]): CanvasInjectedModel[] {
  const all = models.map((name) => ({ name, capability: guessCapability(name) }))
  const filtered = all.filter((m) => wanted.includes(m.capability))
  return filtered.length > 0 ? filtered : all
}

// 四类能力的固定顺序，用于稳定遍历。
const CAPABILITIES: CanvasModelCapability[] = ["image", "video", "text", "audio"]

// [dokng] 四类能力的中文标签，用于合成画布渠道名（Dokng:出图|对话|…），让用户在画布渠道列表里
// 一眼看出「这条渠道 key 被指派了哪些用途」。顺序跟随 CAPABILITIES，保证名字稳定不抖动。
const CAPABILITY_LABELS: Record<CanvasModelCapability, string> = {
  image: "出图",
  video: "视频",
  text: "对话",
  audio: "音频",
}

// [dokng] 由四槽位 + 已解析 key 列表合成投递 payload。核心规则（按 keyId 分组）：
//   - 每个被选中的 key → 一个画布 channel（baseUrl + apiKey + 该 key 按其占用槽位并集过滤的 models）。
//   - 同一个 key 占多个槽：合并成一个 channel，models 取所占各能力的并集。
//   - 不同 key 占不同槽：各成一个 channel，只带对应类型模型。
//   - 都没选：channels 为空（画布保持自身默认，不被覆盖）。
// 同时给出各类默认模型选择（channelId::modelName），让画布切到刚接入的渠道模型。
export function buildCanvasPayload(
  keys: ResolvedKey[],
  imgId: string | null,
  videoId: string | null,
  textId: string | null,
  audioId: string | null,
): CanvasConfigPayload {
  const byId = new Map(keys.map((k) => [k.id, k]))
  const slotByCapability: Record<CanvasModelCapability, string | null> = {
    image: imgId,
    video: videoId,
    text: textId,
    audio: audioId,
  }

  // 按 keyId 归并：每个被选中的 key → 它占用了哪些能力槽。
  const capsByKey = new Map<string, CanvasModelCapability[]>()
  for (const cap of CAPABILITIES) {
    const id = slotByCapability[cap]
    if (!id || !byId.has(id)) continue
    const list = capsByKey.get(id) ?? []
    list.push(cap)
    capsByKey.set(id, list)
  }

  const encode = (channelId: string, models: CanvasInjectedModel[], cap: CanvasModelCapability): string | undefined => {
    const hit = models.find((m) => m.capability === cap)
    return hit ? `${channelId}::${hit.name}` : undefined
  }

  // [dokng] 画布渠道名：Dokng:出图|对话|… —— 前缀标明来自客户端，后接该 key 被指派的用途标签
  // （按 CAPABILITIES 固定顺序，用 | 连接），让用户在画布渠道列表里直接看出每条渠道的用途联动。
  const channelName = (caps: CanvasModelCapability[]) => {
    const labels = CAPABILITIES.filter((cap) => caps.includes(cap)).map((cap) => CAPABILITY_LABELS[cap])
    return labels.length > 0 ? `Dokng:${labels.join("|")}` : "Dokng:客户端渠道"
  }

  const channels: CanvasInjectedChannel[] = []
  const modelsByKey = new Map<string, CanvasInjectedModel[]>()

  for (const [id, caps] of capsByKey) {
    const key = byId.get(id)!
    const models = modelsForCapabilities(key.models, caps)
    channels.push({ id: key.id, name: channelName(caps), baseUrl: key.baseURL, apiKey: key.key, models })
    modelsByKey.set(id, models)
  }

  // 各类默认模型：取该能力所选 key 的 channel 里匹配该 capability 的第一个模型。
  const pick = (cap: CanvasModelCapability): string | undefined => {
    const id = slotByCapability[cap]
    if (!id) return undefined
    const models = modelsByKey.get(id)
    return models ? encode(id, models, cap) : undefined
  }

  return {
    type: "dokng:canvas-config",
    channels,
    imageModel: pick("image"),
    videoModel: pick("video"),
    textModel: pick("text"),
    audioModel: pick("audio"),
  }
}
