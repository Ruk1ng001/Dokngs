import { mkdirSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { app } from "electron"
import { channelProviderId, readChannelKeysState, setChannelKeyModels } from "./channel-keys"

function envVal(name: string): string {
  const meta = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
  return meta?.[name] || process.env[name] || ""
}

export function getChannelConfigPath(): string {
  return join(app.getPath("userData"), "cx-channel-config.json")
}

function buildChannelConfig(): Record<string, unknown> | undefined {
  const state = readChannelKeysState()
  const builtinModel = envVal("NEWAPI_MODEL")
  const fallbackBaseURL = envVal("NEWAPI_BASE_URL")
  const fallbackApiKey = envVal("NEWAPI_API_KEY")

  function buildProvider(key: { id: string; label: string; key: string; baseURL: string; models?: string[] }) {
    const baseURL = key.baseURL || fallbackBaseURL
    const apiKey = key.key || fallbackApiKey
    if (!baseURL || !apiKey) return null

    const cached = key.models?.filter((m) => typeof m === "string" && m.length > 0) ?? []
    const modelList = cached.length > 0 ? cached : builtinModel ? [builtinModel] : []
    if (modelList.length === 0) return null

    const defaultModel = builtinModel && modelList.includes(builtinModel) ? builtinModel : modelList[0]
    const models = Object.fromEntries(modelList.map((id) => [id, { name: id }]))
    const providerId = channelProviderId(key.id)
    return {
      providerId,
      defaultModel,
      entry: {
        npm: "@ai-sdk/openai-compatible",
        name: `${key.label || "内置渠道"} (${key.id.slice(0, 8)})`,
        options: { baseURL, apiKey },
        models,
      },
    }
  }

  const provider: Record<string, unknown> = {}
  let topModel: string | undefined

  if (state.keys.length > 0) {
    for (const key of state.keys) {
      const built = buildProvider(key)
      if (!built) continue
      provider[built.providerId] = built.entry
      const isActive = key.id === state.activeKeyId
      if (isActive || !topModel) topModel = `${built.providerId}/${built.defaultModel}`
    }
  } else if (fallbackBaseURL && fallbackApiKey && builtinModel) {
    provider["newapi"] = {
      npm: "@ai-sdk/openai-compatible",
      name: "内置渠道",
      options: { baseURL: fallbackBaseURL, apiKey: fallbackApiKey },
      models: { [builtinModel]: { name: builtinModel } },
    }
    topModel = `newapi/${builtinModel}`
  }

  if (Object.keys(provider).length === 0 || !topModel) return undefined

  return {
    $schema: "https://opencode.ai/config.json",
    model: topModel,
    provider,
  }
}

export function writeChannelConfigFile(): boolean {
  const config = buildChannelConfig()
  const path = getChannelConfigPath()
  try {
    mkdirSync(dirname(path), { recursive: true })
    if (!config) {
      writeFileSync(path, "{}", "utf8")
      return false
    }
    writeFileSync(path, JSON.stringify(config, null, 2), "utf8")
    return true
  } catch {
    return false
  }
}

function deriveModelsUrl(baseURL: string): string {
  const trimmed = baseURL.trim().replace(/\/+$/, "")
  return /\/v1$/.test(trimmed) ? `${trimmed}/models` : `${trimmed}/v1/models`
}

async function fetchModelIds(baseURL: string, apiKey: string): Promise<string[]> {
  const base = baseURL || envVal("NEWAPI_BASE_URL")
  if (!base || !apiKey) return []
  try {
    const res = await fetch(deriveModelsUrl(base), {
      headers: { authorization: `Bearer ${apiKey}`, accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) return []
    const body = (await res.json()) as { data?: unknown } | unknown[]
    const list = Array.isArray(body)
      ? body
      : Array.isArray((body as { data?: unknown }).data)
        ? (body as { data: unknown[] }).data
        : []
    const ids = list
      .map((m) => (typeof m === "string" ? m : m && typeof m === "object" ? (m as { id?: unknown }).id : undefined))
      .filter((id): id is string => typeof id === "string" && id.length > 0)
    return Array.from(new Set(ids))
  } catch {
    return []
  }
}

export async function refreshKeyModelsAndReload(id: string): Promise<void> {
  const state = readChannelKeysState()
  const key = state.keys.find((k) => k.id === id)
  if (key) {
    const models = await fetchModelIds(key.baseURL, key.key)
    if (models.length > 0) setChannelKeyModels(id, models)
  }
  reloadChannelConfig()
}

export function reloadChannelConfig(): void {
  writeChannelConfigFile()
}

export function applyDokngServiceEnv(): { OPENCODE_CONFIG: string; PRODUCT_NAME: string } {
  writeChannelConfigFile()
  delete process.env.OPENCODE_CONFIG_CONTENT
  const configPath = getChannelConfigPath()
  const productName = envVal("PRODUCT_NAME") || "Dokng"
  process.env.OPENCODE_CONFIG = configPath
  process.env.PRODUCT_NAME = productName
  return { OPENCODE_CONFIG: configPath, PRODUCT_NAME: productName }
}
