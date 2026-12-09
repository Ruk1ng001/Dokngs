import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

const brandDir = path.dirname(fileURLToPath(import.meta.url))

function parseEnvFile(filePath: string): Record<string, string> {
  if (!existsSync(filePath)) return {}
  const out: Record<string, string> = {}
  for (const rawLine of readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#")) continue
    const eq = line.indexOf("=")
    if (eq <= 0) continue
    const key = line.slice(0, eq).trim()
    let val = line.slice(eq + 1).trim()
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1)
    }
    out[key] = val
  }
  return out
}

function loadBrandDefines(): Record<string, string> {
  const brandJson = JSON.parse(readFileSync(path.join(brandDir, "brand.json"), "utf8")) as {
    productName?: string
    defaultLocale?: string
    defaultModel?: string
  }
  const fileEnv = parseEnvFile(path.join(brandDir, "channel.env"))
  const pick = (key: string, fallback = ""): string => process.env[key] ?? fileEnv[key] ?? fallback

  const productName = brandJson.productName?.trim() || "Dokng"
  const defaultLocale = brandJson.defaultLocale?.trim() || "zh"
  const baseUrl = pick("NEWAPI_BASE_URL")
  const apiKey = pick("NEWAPI_API_KEY")
  const model = pick("NEWAPI_MODEL", brandJson.defaultModel?.trim() || "")
  const topupUrl = pick("NEWAPI_TOPUP_URL")

  return {
    "import.meta.env.PRODUCT_NAME": JSON.stringify(productName),
    "import.meta.env.DEFAULT_LOCALE": JSON.stringify(defaultLocale),
    "import.meta.env.NEWAPI_BASE_URL": JSON.stringify(baseUrl),
    "import.meta.env.NEWAPI_API_KEY": JSON.stringify(apiKey),
    "import.meta.env.NEWAPI_MODEL": JSON.stringify(model),
    "import.meta.env.NEWAPI_TOPUP_URL": JSON.stringify(topupUrl),
  }
}

type ViteSection = {
  define?: Record<string, string>
  [key: string]: unknown
}

type ElectronViteConfigObject = {
  main?: ViteSection
  preload?: ViteSection
  renderer?: ViteSection
  [key: string]: unknown
}

export function withDokngBrand<T extends (env: { command: "build" | "serve"; mode: string }) => ElectronViteConfigObject>(
  factory: T,
): T {
  const defines = loadBrandDefines()
  return ((env: { command: "build" | "serve"; mode: string }) => {
    const config = factory(env)
    return {
      ...config,
      main: {
        ...config.main,
        define: {
          ...config.main?.define,
          ...defines,
        },
      },
      renderer: {
        ...config.renderer,
        define: {
          ...config.renderer?.define,
          ...defines,
        },
      },
    }
  }) as T
}
