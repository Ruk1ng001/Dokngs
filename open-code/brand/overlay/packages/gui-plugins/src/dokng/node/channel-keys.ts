import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { app } from "electron"

export type ChannelKey = {
  id: string
  label: string
  key: string
  baseURL: string
  models?: string[]
}

export type ChannelKeysState = {
  keys: ChannelKey[]
  activeKeyId: string | null
}

const CHANNEL_KEYS_FILE = "dokng-channel-keys.json"
const LEGACY_SETTINGS_FILE = "opencode.settings"
const LEGACY_CHANNEL_KEYS_KEY = "channelKeys"

function keysFilePath(): string {
  return join(app.getPath("userData"), CHANNEL_KEYS_FILE)
}

function legacySettingsPath(): string {
  return join(app.getPath("userData"), LEGACY_SETTINGS_FILE)
}

function isChannelKey(value: unknown): value is ChannelKey {
  if (!value || typeof value !== "object") return false
  const record = value as Record<string, unknown>
  return (
    typeof record.id === "string" &&
    typeof record.label === "string" &&
    typeof record.key === "string" &&
    typeof record.baseURL === "string"
  )
}

function normalizeChannelKey(entry: ChannelKey): ChannelKey {
  if (!Array.isArray(entry.models)) {
    if (entry.models === undefined) return entry
    return { ...entry, models: undefined }
  }
  const cleaned = Array.from(new Set(entry.models.filter((m): m is string => typeof m === "string" && m.length > 0)))
  return { ...entry, models: cleaned }
}

function parseChannelKeysState(raw: unknown): ChannelKeysState {
  if (!raw || typeof raw !== "object") return { keys: [], activeKeyId: null }
  const record = raw as Partial<ChannelKeysState>
  const keys = Array.isArray(record.keys) ? record.keys.filter(isChannelKey).map(normalizeChannelKey) : []
  const activeKeyId =
    typeof record.activeKeyId === "string" && keys.some((item) => item.id === record.activeKeyId)
      ? record.activeKeyId
      : null
  return { keys, activeKeyId }
}

function writeChannelKeysState(state: ChannelKeysState): void {
  const file = keysFilePath()
  const tmp = `${file}.${randomUUID()}.tmp`
  mkdirSync(dirname(file), { recursive: true })
  try {
    writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8")
    renameSync(tmp, file)
  } catch (error) {
    try {
      unlinkSync(tmp)
    } catch {}
    throw error
  }
}

export function channelProviderId(keyId: string): string {
  return `newapi-${keyId.slice(0, 8)}`
}

export function readChannelKeysState(): ChannelKeysState {
  const file = keysFilePath()
  if (existsSync(file)) {
    try {
      return parseChannelKeysState(JSON.parse(readFileSync(file, "utf8")) as unknown)
    } catch {
      return { keys: [], activeKeyId: null }
    }
  }

  // Transparent one-time migration from legacy electron-store opencode.settings (.channelKeys).
  const legacyFile = legacySettingsPath()
  if (existsSync(legacyFile)) {
    try {
      const parsed = JSON.parse(readFileSync(legacyFile, "utf8")) as Record<string, unknown>
      const migrated = parseChannelKeysState(parsed?.[LEGACY_CHANNEL_KEYS_KEY])
      if (migrated.keys.length > 0) {
        try {
          writeChannelKeysState(migrated)
        } catch {}
        return migrated
      }
    } catch {}
  }

  return { keys: [], activeKeyId: null }
}

export function readActiveChannelKey(): ChannelKey | null {
  const state = readChannelKeysState()
  if (!state.activeKeyId) return null
  return state.keys.find((item) => item.id === state.activeKeyId) ?? null
}

export function addChannelKey(input: { label: string; key: string; baseURL: string }): ChannelKey {
  const state = readChannelKeysState()
  const entry: ChannelKey = {
    id: randomUUID(),
    label: input.label,
    key: input.key,
    baseURL: input.baseURL,
  }
  const keys = [...state.keys, entry]
  const activeKeyId = state.activeKeyId ?? entry.id
  writeChannelKeysState({ keys, activeKeyId })
  return entry
}

export function setChannelKeyModels(id: string, models: string[]): void {
  const state = readChannelKeysState()
  const cleaned = Array.from(new Set(models.filter((m): m is string => typeof m === "string" && m.length > 0)))
  const keys = state.keys.map((item) => (item.id === id ? { ...item, models: cleaned } : item))
  writeChannelKeysState({ keys, activeKeyId: state.activeKeyId })
}

export function removeChannelKey(id: string): void {
  const state = readChannelKeysState()
  const keys = state.keys.filter((item) => item.id !== id)
  const activeKeyId =
    state.activeKeyId === id
      ? (keys[0]?.id ?? null)
      : keys.some((item) => item.id === state.activeKeyId)
        ? state.activeKeyId
        : null
  writeChannelKeysState({ keys, activeKeyId })
}

export function updateChannelKeyLabel(id: string, label: string): void {
  const state = readChannelKeysState()
  const keys = state.keys.map((item) => (item.id === id ? { ...item, label } : item))
  writeChannelKeysState({ keys, activeKeyId: state.activeKeyId })
}

export function setActiveChannelKey(id: string): void {
  const state = readChannelKeysState()
  if (!state.keys.some((item) => item.id === id)) return
  writeChannelKeysState({ keys: state.keys, activeKeyId: id })
}
