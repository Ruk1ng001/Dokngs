#!/usr/bin/env bun
// Build embedded infinite-canvas with external brand/canvas/vite.config.ts (0 modifications to infinite-canvas/).
import { $ } from "bun"
import { cp, rm } from "node:fs/promises"
import path from "node:path"

const root = path.resolve(import.meta.dir, "..")
const canvas = path.join(root, "infinite-canvas")
const webDist = path.join(canvas, "apps/web/dist")
const brandViteConfig = path.join(root, "brand/canvas/vite.config.ts")
const output = path.join(root, "opencode/packages/desktop/out/renderer/canvas")
const buildOnly = process.argv.includes("--build-only")

for (let attempt = 1; attempt <= 3; attempt++) {
  const res = await $`pnpm install --frozen-lockfile --ignore-scripts`.cwd(canvas).nothrow()
  if (res.exitCode === 0) break
  if (attempt === 3) {
    throw new Error(`pnpm install failed in infinite-canvas after 3 attempts (exit ${res.exitCode})`)
  }
  const waitSec = attempt * 15
  console.warn(`[dokng] pnpm install attempt ${attempt} failed; retrying in ${waitSec}s...`)
  await Bun.sleep(waitSec * 1000)
}

await rm(webDist, { recursive: true, force: true })
await $`pnpm --filter @infinite-canvas/web exec vite build --config ${brandViteConfig}`
  .cwd(canvas)
  .env({ ...process.env, VITE_BASE: "/canvas/" })

if (!(await Bun.file(path.join(webDist, "index.html")).exists())) {
  throw new Error("Canvas build did not produce apps/web/dist/index.html")
}

if (!buildOnly) {
  await rm(output, { recursive: true, force: true })
  await cp(webDist, output, { recursive: true })
  console.log("[dokng] Embedded canvas is ready at out/renderer/canvas")
} else {
  console.log("[dokng] Canvas standalone build check succeeded")
}
