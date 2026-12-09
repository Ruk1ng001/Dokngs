import { randomUUID } from "node:crypto"
import { mkdir, readdir, readFile, rename, unlink, writeFile } from "node:fs/promises"
import { isAbsolute, join, relative } from "node:path"
import { app } from "electron"

const KINDS = ["image", "video", "audio", "file", "video-reference", "audio-reference"] as const
const STORAGE_KEY_PATTERN = new RegExp(`^(${KINDS.join("|")}):[A-Za-z0-9_-]{1,128}$`)

const ALLOWED_EXTENSIONS: readonly string[] = [
  "png",
  "jpg",
  "jpeg",
  "webp",
  "gif",
  "svg",
  "mp4",
  "webm",
  "mov",
  "mp3",
  "wav",
  "ogg",
  "opus",
  "aac",
  "flac",
  "bin",
]

const MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "image/svg+xml": "svg",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/ogg": "ogg",
  "audio/opus": "opus",
  "audio/aac": "aac",
  "audio/flac": "flac",
}

const MAX_FILE_BYTES = 256 * 1024 * 1024
const MAX_STATE_BYTES = 64 * 1024 * 1024
const FILES_DIR = "canvas-files"
const STATE_FILE = "canvas-state.json"

function filesDir(): string {
  return join(app.getPath("userData"), FILES_DIR)
}

function stateFile(): string {
  return join(app.getPath("userData"), STATE_FILE)
}

function sanitizeKey(storageKey: string): string {
  return storageKey.replace(":", "__")
}

function unsanitizeKey(baseName: string): string | null {
  const idx = baseName.indexOf("__")
  if (idx <= 0) return null
  const candidate = `${baseName.slice(0, idx)}:${baseName.slice(idx + 2)}`
  return STORAGE_KEY_PATTERN.test(candidate) ? candidate : null
}

function extensionFromMime(mime?: string): string {
  if (!mime) return "bin"
  const normalized = mime.split(";", 1)[0]?.trim().toLowerCase() ?? ""
  const ext = MIME_EXTENSIONS[normalized]
  return ext && ALLOWED_EXTENSIONS.includes(ext) ? ext : "bin"
}

function filePathFor(storageKey: string, ext: string): string | null {
  if (!STORAGE_KEY_PATTERN.test(storageKey)) return null
  if (!ALLOWED_EXTENSIONS.includes(ext)) return null
  const dir = filesDir()
  const file = join(dir, `${sanitizeKey(storageKey)}.${ext}`)
  const rel = relative(dir, file)
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) return null
  return file
}

async function findExistingFile(storageKey: string): Promise<string | null> {
  if (!STORAGE_KEY_PATTERN.test(storageKey)) return null
  const dir = filesDir()
  const prefix = `${sanitizeKey(storageKey)}.`
  const entries = await readdir(dir).catch(() => [] as string[])
  const match = entries.find((entry) => entry.startsWith(prefix) && !entry.endsWith(".tmp"))
  if (!match) return null
  return filePathFor(storageKey, match.slice(prefix.length))
}

async function writeAtomic(file: string, data: Buffer): Promise<void> {
  await mkdir(join(file, ".."), { recursive: true })
  const tmp = `${file}.${randomUUID()}.tmp`
  await writeFile(tmp, data)
  try {
    await rename(tmp, file)
  } catch (error) {
    await unlink(tmp).catch(() => {})
    throw error
  }
}

export async function canvasFileWrite(storageKey: string, base64: string, mime?: string): Promise<boolean> {
  const file = filePathFor(storageKey, extensionFromMime(mime))
  if (!file) return false
  let bytes: Buffer
  try {
    bytes = Buffer.from(base64, "base64")
  } catch {
    return false
  }
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_FILE_BYTES) return false
  try {
    await mkdir(filesDir(), { recursive: true })
    const stale = await findExistingFile(storageKey)
    await writeAtomic(file, bytes)
    if (stale && stale !== file) await unlink(stale).catch(() => {})
    return true
  } catch {
    return false
  }
}

export async function canvasFileRead(storageKey: string): Promise<string | null> {
  const file = await findExistingFile(storageKey)
  if (!file) return null
  const data = await readFile(file).catch(() => null)
  return data ? data.toString("base64") : null
}

export async function canvasFileDelete(storageKeys: string[]): Promise<number> {
  let removed = 0
  for (const storageKey of storageKeys) {
    if (typeof storageKey !== "string") continue
    const file = await findExistingFile(storageKey)
    if (!file) continue
    const ok = await unlink(file).then(
      () => true,
      () => false,
    )
    if (ok) removed += 1
  }
  return removed
}

export async function canvasFileList(): Promise<string[]> {
  const entries = await readdir(filesDir()).catch(() => [] as string[])
  const keys: string[] = []
  for (const entry of entries) {
    if (entry.endsWith(".tmp")) continue
    const dot = entry.lastIndexOf(".")
    if (dot <= 0) continue
    const key = unsanitizeKey(entry.slice(0, dot))
    if (key && STORAGE_KEY_PATTERN.test(key)) keys.push(key)
  }
  return keys
}

export async function canvasStateRead(): Promise<string | null> {
  const data = await readFile(stateFile(), "utf8").catch(() => null)
  return data ?? null
}

export async function canvasStateWrite(json: string): Promise<boolean> {
  if (typeof json !== "string") return false
  if (Buffer.byteLength(json, "utf8") > MAX_STATE_BYTES) return false
  try {
    await writeAtomic(stateFile(), Buffer.from(json, "utf8"))
    return true
  } catch {
    return false
  }
}

export async function resolveCanvasFilePath(tail: string): Promise<string | null> {
  if (!tail || tail.length > 256) return null
  const dot = tail.lastIndexOf(".")
  if (dot > 0) {
    const key = unsanitizeKey(tail.slice(0, dot))
    const ext = tail.slice(dot + 1).toLowerCase()
    if (key) {
      const file = filePathFor(key, ext)
      if (file) return file
    }
  }
  const key = tail.includes(":") ? tail : unsanitizeKey(tail)
  if (!key) return null
  return findExistingFile(key)
}
