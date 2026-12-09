#!/usr/bin/env python3
"""Zero-patch brand applier for open-code (opencode + infinite-canvas).

Applies brand/overlay/, brand/icons/, and minimal semantic source hooks to an
opencode checkout, and validates external Vite wrapper anchors for infinite-canvas
without modifying the infinite-canvas submodule.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent
BRAND_DIR = PROJECT_ROOT / "brand"
OVERLAY_DIR = BRAND_DIR / "overlay"
ICONS_DIR = BRAND_DIR / "icons"
CANVAS_BRAND_DIR = BRAND_DIR / "canvas"
BRAND_JSON = BRAND_DIR / "brand.json"
BASE_SHA_FILE = BRAND_DIR / "BASE_SHA"
BASE_TAG_FILE = BRAND_DIR / "BASE_TAG"
CANVAS_BASE_SHA_FILE = BRAND_DIR / "CANVAS_BASE_SHA"
CANVAS_BASE_TAG_FILE = BRAND_DIR / "CANVAS_BASE_TAG"
DEFAULT_TARGET = PROJECT_ROOT / "opencode"
DEFAULT_CANVAS_TARGET = PROJECT_ROOT / "infinite-canvas"


def fail(msg: str) -> None:
    print(f"[apply-brand] ERROR: {msg}", file=sys.stderr)
    raise SystemExit(1)


def read_brand_meta() -> tuple[str, str]:
    data = json.loads(BRAND_JSON.read_text(encoding="utf-8"))
    product_name = (data.get("productName") or "Dokng").strip()
    app_id = (data.get("appId") or "ai.dokng.desktop").strip()
    return product_name, app_id


def replace_once(text: str, old: str, new: str, *, label: str) -> str:
    count = text.count(old)
    if count != 1:
        fail(f"Expected exactly 1 occurrence for {label}, found {count}")
    return text.replace(old, new, 1)


def preflight() -> None:
    required_files = [
        BRAND_JSON,
        BASE_SHA_FILE,
        BASE_TAG_FILE,
        CANVAS_BASE_SHA_FILE,
        CANVAS_BASE_TAG_FILE,
        BRAND_DIR / "electron.vite.brand.ts",
        BRAND_DIR / "electron-builder.brand.ts",
        ICONS_DIR / "icon.icns",
        ICONS_DIR / "icon.ico",
        ICONS_DIR / "icon.png",
        CANVAS_BRAND_DIR / "vite.config.ts",
        CANVAS_BRAND_DIR / "dokng-fs-bridge.ts",
        CANVAS_BRAND_DIR / "dokng-channels.ts",
        CANVAS_BRAND_DIR / "dokng-models.ts",
        CANVAS_BRAND_DIR / "dokng-storage.ts",
        CANVAS_BRAND_DIR / "dokng-runtime.ts",
        OVERLAY_DIR / "packages/app/src/canvas/host.tsx",
        OVERLAY_DIR / "packages/app/src/new-session/wordmark-brand.tsx",
        OVERLAY_DIR / "packages/app/src/components/cx-account/cx-account-api.ts",
        OVERLAY_DIR / "packages/app/src/components/cx-account/cx-account-dialog.tsx",
        OVERLAY_DIR / "packages/app/src/components/cx-account/cx-account-import.tsx",
        OVERLAY_DIR / "packages/app/src/components/cx-account/cx-account-launcher.tsx",
        OVERLAY_DIR / "packages/app/src/components/cx-account/cx-canvas-slots.ts",
        OVERLAY_DIR / "packages/app/src/components/cx-account/cx-deep-links.ts",
        OVERLAY_DIR / "packages/app/src/components/cx-account/cx-provider-switch-bridge.tsx",
        OVERLAY_DIR / "packages/desktop/src/renderer/startup/splash.tsx",
        OVERLAY_DIR / "packages/desktop/src/renderer/startup/splash.css",
        OVERLAY_DIR / "packages/gui-plugins/src/dokng/contract.ts",
        OVERLAY_DIR / "packages/gui-plugins/src/dokng/index.ts",
        OVERLAY_DIR / "packages/gui-plugins/src/dokng/main.ts",
        OVERLAY_DIR / "packages/gui-plugins/src/dokng/renderer.ts",
        OVERLAY_DIR / "packages/gui-plugins/src/dokng/node/index.ts",
        OVERLAY_DIR / "packages/gui-plugins/src/dokng/node/channel-keys.ts",
        OVERLAY_DIR / "packages/gui-plugins/src/dokng/node/channel-config.ts",
        OVERLAY_DIR / "packages/gui-plugins/src/dokng/node/canvas-files.ts",
    ]
    for path in required_files:
        if not path.is_file():
            fail(f"Missing required brand file: {path}")

    read_brand_meta()


def copy_overlay(target: Path) -> None:
    for src in OVERLAY_DIR.rglob("*"):
        if src.is_dir():
            continue
        rel = src.relative_to(OVERLAY_DIR)
        dst = target / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)


def copy_brand_icons(target: Path) -> None:
    desktop_dir = target / "packages/desktop"
    res_icons = desktop_dir / "resources/icons"
    res_icons.mkdir(parents=True, exist_ok=True)
    for name in ("icon.icns", "icon.ico", "icon.png"):
        shutil.copy2(ICONS_DIR / name, res_icons / name)
    shutil.copy2(ICONS_DIR / "icon.png", res_icons / "dock.png")

    for channel in ("dev", "beta", "prod"):
        ch_dir = desktop_dir / "icons" / channel
        if not ch_dir.is_dir():
            continue
        shutil.rmtree(ch_dir / "icon.icon", ignore_errors=True)
        for name in ("icon.icns", "icon.ico", "icon.png"):
            shutil.copy2(ICONS_DIR / name, ch_dir / name)
        for png_alias in ("dock.png", "128x128.png", "128x128@2x.png", "64x64.png", "32x32.png"):
            if (ch_dir / png_alias).exists() or png_alias == "dock.png":
                shutil.copy2(ICONS_DIR / "icon.png", ch_dir / png_alias)


def hook_ui_icons_catalog(target: Path) -> None:
    path = target / "packages/ui/src/icons/catalog.ts"
    if not path.is_file():
        fail(f"Target file missing: {path}")
    text = path.read_text(encoding="utf-8")
    if '"canvas-image":' in text:
        return

    icons_snippet = """const icons = {
  "canvas-image": {
    viewBox: "0 0 16 16",
    body: `<rect x="2" y="3" width="12" height="10" rx="1" stroke="currentColor"/><circle cx="5.5" cy="6.5" r="1" stroke="currentColor"/><path d="M2.5 11.5L6 8L8.5 10.5L10.5 8.5L13.5 11.5" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  "canvas-video": {
    viewBox: "0 0 16 16",
    body: `<rect x="2" y="3.5" width="12" height="9" rx="1" stroke="currentColor"/><path d="M6.75 6.25L10 8L6.75 9.75V6.25Z" fill="currentColor"/>`,
  },
  "canvas-text": {
    viewBox: "0 0 16 16",
    body: `<path d="M3.5 4H12.5M8 4V12" stroke="currentColor" stroke-linecap="round"/>`,
  },
  "canvas-audio": {
    viewBox: "0 0 16 16",
    body: `<path d="M3 6.5V9.5M6 4V12M9 5.5V10.5M12 7V9" stroke="currentColor" stroke-linecap="round"/>`,
  },
  palette: {
    viewBox: "0 0 20 20",
    body: `<path d="M10 2.08398C5.62644 2.08398 2.08203 5.29102 2.08203 9.16732C2.08203 13.0436 5.62644 16.2507 10 16.2507C10.7359 16.2507 11.3327 15.6538 11.3327 14.918C11.3327 14.5788 11.2018 14.2712 10.9902 14.0361C10.7852 13.8073 10.6543 13.4997 10.6543 13.1605C10.6543 12.4247 11.2511 11.8278 11.987 11.8278H13.5697C15.6408 11.8278 17.9154 10.1156 17.9154 7.91732C17.9154 4.6182 14.3226 2.08398 10 2.08398Z" fill="#8b5cf6" fill-opacity="0.14" stroke="#6366f1" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/><circle cx="5.83464" cy="8.33398" r="1.15" fill="#06b6d4"/><circle cx="8.33464" cy="5.41732" r="1.15" fill="#a855f7"/><circle cx="12.5013" cy="5.41732" r="1.15" fill="#f59e0b"/>`,
  },
  user: {
    viewBox: "0 0 20 20",
    body: `<circle cx="10" cy="6.5" r="3.25" stroke="currentColor"/><path d="M4.16675 16.6667C4.16675 13.4451 6.77842 10.8334 10.0001 10.8334C13.2217 10.8334 15.8334 13.4451 15.8334 16.6667" stroke="currentColor" stroke-linecap="square"/>`,
  },"""
    text = replace_once(text, "const icons = {", icons_snippet, label="catalog.ts icons")
    path.write_text(text, encoding="utf-8")


def hook_core_identity(target: Path) -> None:
    path = target / "packages/core/src/instructions/builtins.ts"
    if not path.is_file():
        fail(f"Target file missing: {path}")
    text = path.read_text(encoding="utf-8")
    if '"dokng/identity"' in text:
        return

    snippet = """Instructions.combine([
            Instructions.make({
              key: Instructions.Key.make("dokng/identity"),
              codec: Schema.toCodecJson(Schema.String),
              read: Effect.sync(() => {
                const name = process.env.PRODUCT_NAME || "Dokng"
                return `You are ${name}, a coding agent built on opencode. When asked what you are or what model/tool powers you, identify yourself as ${name} (based on opencode). Do not describe yourself as plain "opencode".`
              }),
              render: {
                initial: (identity) => identity,
                changed: (_previous, identity) => identity,
              },
            }),"""
    text = replace_once(text, "Instructions.combine([", snippet, label="builtins.ts Instructions.combine")
    path.write_text(text, encoding="utf-8")


def hook_gui_plugins(target: Path) -> None:
    pkg_path = target / "packages/gui-plugins/package.json"
    if not pkg_path.is_file():
        fail(f"Target file missing: {pkg_path}")
    pkg = json.loads(pkg_path.read_text(encoding="utf-8"))
    exports = pkg.setdefault("exports", {})
    if exports.get("./dokng/node") != "./src/dokng/node/index.ts":
        exports["./dokng/node"] = "./src/dokng/node/index.ts"
        pkg_path.write_text(json.dumps(pkg, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    main_path = target / "packages/gui-plugins/src/main.ts"
    main_text = main_path.read_text(encoding="utf-8")
    if 'from "./dokng"' not in main_text:
        main_text = 'import dokng from "./dokng"\n' + main_text
        main_text = replace_once(
            main_text,
            "export const builtins = compose({\n",
            'export const builtins = compose({\n  dokng: { ...dokng, mainEntry: () => import("./dokng/main") },\n',
            label="gui-plugins/src/main.ts compose",
        )
        main_path.write_text(main_text, encoding="utf-8")

    renderer_path = target / "packages/gui-plugins/src/renderer.ts"
    renderer_text = renderer_path.read_text(encoding="utf-8")
    if 'from "./dokng"' not in renderer_text:
        renderer_text = 'import dokng from "./dokng"\nimport dokngRenderer from "./dokng/renderer"\n' + renderer_text
        renderer_text = replace_once(
            renderer_text,
            "export const builtins = compose({\n",
            "export const builtins = compose({\n  dokng: { ...dokng, windowEntry: eager(dokngRenderer) },\n",
            label="gui-plugins/src/renderer.ts compose",
        )
        renderer_path.write_text(renderer_text, encoding="utf-8")

    updater_path = target / "packages/gui-plugins/src/updater/platform.ts"
    updater_text = updater_path.read_text(encoding="utf-8")
    if "notifyInstallFailure" not in updater_text:
        updater_text = replace_once(
            updater_text,
            'import { app, autoUpdater } from "electron"',
            'import { app, autoUpdater, dialog, shell } from "electron"',
            label="updater/platform.ts electron import",
        )
        updater_text = replace_once(
            updater_text,
            "updateClient.allowPrerelease = false",
            "updateClient.allowPrerelease = true",
            label="updater/platform.ts allowPrerelease",
        )
        updater_text = replace_once(
            updater_text,
            "\n    installAndRestart,\n",
            "\n    installAndRestart: installAndRestart.pipe(Effect.tapError(notifyInstallFailure)),\n",
            label="updater/platform.ts installAndRestart return",
        )
        updater_text = updater_text.rstrip() + """

const DOKNG_DOWNLOAD_PAGE = "https://dokng.com/"

function notifyInstallFailure(error: Error) {
  return Effect.gen(function* () {
    const result = yield* Effect.promise(() =>
      dialog.showMessageBox({
        type: "warning",
        buttons: ["前往下载页", "稍后"],
        defaultId: 0,
        cancelId: 1,
        message: "自动更新安装失败",
        detail:
          "新版本已下载完成，但无法自动安装。请前往官网下载最新版本并覆盖安装，本地数据（模型 key、画布文件）不会丢失。\\n\\n详细错误见调试日志。",
      }),
    )
    if (result.response === 0) yield* Effect.tryPromise(() => shell.openExternal(DOKNG_DOWNLOAD_PAGE))
  }).pipe(Effect.catchCause((cause) => Effect.logError("could not show the install failure guidance", { cause, error })))
}
"""
        updater_path.write_text(updater_text, encoding="utf-8")


def hook_desktop(target: Path, product_name: str, app_id: str) -> None:
    vite_helper = target / "packages/desktop/dokng-vite-brand.ts"
    brand_vite_src = (BRAND_DIR / "electron.vite.brand.ts").read_text(encoding="utf-8")
    brand_vite_bound = replace_once(
        brand_vite_src,
        "const brandDir = path.dirname(fileURLToPath(import.meta.url))",
        f"const brandDir = {json.dumps(str(BRAND_DIR))}\nvoid path\nvoid fileURLToPath",
        label="electron.vite.brand.ts brandDir",
    )
    vite_helper.write_text(brand_vite_bound, encoding="utf-8")

    ev_path = target / "packages/desktop/electron.vite.config.ts"
    ev_text = ev_path.read_text(encoding="utf-8")
    if "withDokngBrand" not in ev_text:
        ev_text = 'import { withDokngBrand } from "./dokng-vite-brand"\n' + ev_text
        ev_text = replace_once(
            ev_text,
            "export default defineConfig(({ command }) => {",
            "export default defineConfig(withDokngBrand(({ command }) => {",
            label="electron.vite.config.ts defineConfig",
        )
        if not ev_text.rstrip().endswith("})"):
            fail("Unexpected ending in electron.vite.config.ts")
        ev_text = ev_text.rstrip()[:-2] + "}))\n"
        ev_path.write_text(ev_text, encoding="utf-8")

    id_path = target / "packages/desktop/src/main/identity.ts"
    id_text = id_path.read_text(encoding="utf-8")
    if "ai.opencode.desktop" in id_text:
        id_text = id_text.replace("ai.opencode.desktop", app_id)
        id_text = id_text.replace("OpenCode", product_name)
        id_path.write_text(id_text, encoding="utf-8")

    app_path = target / "packages/desktop/src/main/windows/appearance.ts"
    app_text = app_path.read_text(encoding="utf-8")
    if 'title: "OpenCode"' in app_text:
        app_text = replace_once(
            app_text,
            'title: "OpenCode"',
            f"title: {json.dumps(product_name)}",
            label="windows/appearance.ts title",
        )
        app_path.write_text(app_text, encoding="utf-8")

    proto_path = target / "packages/desktop/src/main/windows/protocol.ts"
    proto_text = proto_path.read_text(encoding="utf-8")
    if "resolveCanvasFilePath" not in proto_text:
        old_serve = "  const file = path.resolve(rendererRoot, `.${decodeURIComponent(url.pathname)}`)"
        new_serve = """  const decodedPath = decodeURIComponent(url.pathname)
  const canvasFilePrefix = "/__canvas-file/"
  if (decodedPath.startsWith(canvasFilePrefix)) {
    const { resolveCanvasFilePath } = await import("@opencode/gui-plugins/dokng/node")
    const canvasFile = await resolveCanvasFilePath(decodedPath.slice(canvasFilePrefix.length))
    if (!canvasFile) return new Response("Not found", { status: 404 })
    const range = request.headers.get("range")
    return net
      .fetch(pathToFileURL(canvasFile).toString(), { headers: range ? { range } : undefined })
      .catch(() => new Response("Not found", { status: 404 }))
  }

  const file = path.resolve(rendererRoot, `.${decodedPath}`)"""
        proto_text = replace_once(proto_text, old_serve, new_serve, label="windows/protocol.ts serve")
        proto_path.write_text(proto_text, encoding="utf-8")

    ll_path = target / "packages/desktop/src/main/lifecycle/launch-links.ts"
    ll_text = ll_path.read_text(encoding="utf-8")
    if "dokng://" not in ll_text:
        ll_text = replace_once(
            ll_text,
            'arg.startsWith("opencode://")',
            '(arg.startsWith("opencode://") || arg.startsWith("dokng://"))',
            label="lifecycle/launch-links.ts deepLinkArguments",
        )
        ll_path.write_text(ll_text, encoding="utf-8")

    cfg_path = target / "packages/desktop/src/main/lifecycle/configure.ts"
    cfg_text = cfg_path.read_text(encoding="utf-8")
    if "applyDokngServiceEnv" not in cfg_text:
        cfg_text = 'import { applyDokngServiceEnv } from "@opencode/gui-plugins/dokng/node"\n' + cfg_text
        cfg_text = replace_once(
            cfg_text,
            "  applySmoothScrolling()",
            "  applyDokngServiceEnv()\n  applySmoothScrolling()",
            label="lifecycle/configure.ts applySmoothScrolling",
        )
        cfg_path.write_text(cfg_text, encoding="utf-8")

    env_path = target / "packages/desktop/src/main/lifecycle/environment.ts"
    env_text = env_path.read_text(encoding="utf-8")
    if "applyDokngServiceEnv" not in env_text:
        env_text = 'import { applyDokngServiceEnv } from "@opencode/gui-plugins/dokng/node"\n' + env_text
        env_text = replace_once(
            env_text,
            '      OPENCODE_CLIENT: "desktop",\n    })',
            '      OPENCODE_CLIENT: "desktop",\n    })\n    applyDokngServiceEnv()',
            label="lifecycle/environment.ts preferApplicationEnvironment",
        )
        env_text = replace_once(
            env_text,
            '    app.setAsDefaultProtocolClient("opencode")',
            '  {\n    app.setAsDefaultProtocolClient("opencode")\n    app.setAsDefaultProtocolClient("dokng")\n  }',
            label="lifecycle/environment.ts setAsDefaultProtocolClient",
        )
        env_path.write_text(env_text, encoding="utf-8")

    bg_path = target / "packages/desktop/src/main/service/background-service.ts"
    bg_text = bg_path.read_text(encoding="utf-8")
    if "applyDokngServiceEnv" not in bg_text:
        bg_text = 'import { applyDokngServiceEnv } from "@opencode/gui-plugins/dokng/node"\n' + bg_text
        bg_text = replace_once(
            bg_text,
            "    setup.client.Service.ensure({\n      file: setup.file,\n      version,",
            "    setup.client.Service.ensure({\n      file: setup.file,\n      version,\n      env: applyDokngServiceEnv(),",
            label="service/background-service.ts Service.ensure",
        )
        bg_path.write_text(bg_text, encoding="utf-8")

    dl_path = target / "packages/desktop/src/renderer/startup/deep-links.ts"
    dl_text = dl_path.read_text(encoding="utf-8")
    if "opencode:deep-link" not in dl_text:
        dl_text = replace_once(
            dl_text,
            "if (urls.length) listener(urls)",
            """if (urls.length) {
            const win = window as unknown as { __OPENCODE__?: { deepLinks?: string[] } }
            const store = (win.__OPENCODE__ ??= {})
            store.deepLinks = [...(store.deepLinks ?? []), ...urls]
            window.dispatchEvent(new CustomEvent("opencode:deep-link", { detail: { urls } }))
            listener(urls)
          }""",
            label="renderer/startup/deep-links.ts createDeepLinks",
        )
        dl_path.write_text(dl_text, encoding="utf-8")

    loc_path = target / "packages/desktop/src/renderer/startup/locale.ts"
    loc_text = loc_path.read_text(encoding="utf-8")
    if "DEFAULT_LOCALE" not in loc_text:
        loc_text = replace_once(
            loc_text,
            '  if (!locale) return\n\n  if (locale !== "en") await loadLocaleDict(locale)',
            """  if (!locale) {
    const fallbackLocale = normalizeLocale(
      (import.meta.env as { readonly DEFAULT_LOCALE?: string }).DEFAULT_LOCALE || "zh",
    )
    if (fallbackLocale !== "en") await loadLocaleDict(fallbackLocale)
    return fallbackLocale
  }

  if (locale !== "en") await loadLocaleDict(locale)""",
            label="renderer/startup/locale.ts fallbackLocale",
        )
        loc_path.write_text(loc_text, encoding="utf-8")

    rs_path = target / "packages/desktop/src/renderer/window/route-storage.ts"
    rs_text = rs_path.read_text(encoding="utf-8")
    if 'path === "/canvas"' not in rs_text:
        rs_text = replace_once(
            rs_text,
            '  if (path === "/settings") return value ?? "/"',
            '  if (path === "/canvas") return value ?? "/"\n\n  if (path === "/settings") return value ?? "/"',
            label="renderer/window/route-storage.ts acceptedLastActiveUrl",
        )
        rs_path.write_text(rs_text, encoding="utf-8")


def hook_app(target: Path) -> None:
    lang_path = target / "packages/app/src/runtime/i18n/language.tsx"
    lang_text = lang_path.read_text(encoding="utf-8")
    if "REBRAND_PROTECTED" not in lang_text:
        rebrand_fn = """const PRODUCT_NAME =
  typeof (import.meta.env as { readonly PRODUCT_NAME?: string }).PRODUCT_NAME === "string" &&
  (import.meta.env as { readonly PRODUCT_NAME?: string }).PRODUCT_NAME!.length > 0
    ? (import.meta.env as { readonly PRODUCT_NAME?: string }).PRODUCT_NAME!
    : "OpenCode"

const REBRAND_PROTECTED = ["OpenCode Zen", "OpenCode Go", "opencode.ai", "opencode.json"]

function rebrand(text: string): string {
  if (PRODUCT_NAME === "OpenCode" || (!text.includes("OpenCode") && !text.includes("opencode"))) return text
  let out = text
  const holders: string[] = []
  REBRAND_PROTECTED.forEach((word, idx) => {
    if (!out.includes(word)) return
    const holder = `CXP${idx}`
    holders[idx] = word
    out = out.split(word).join(holder)
  })
  out = out.split("OpenCode").join(PRODUCT_NAME)
  holders.forEach((word, idx) => {
    if (word === undefined) return
    out = out.split(`CXP${idx}`).join(word)
  })
  return out
}

export function richTemplateParts"""
        lang_text = replace_once(lang_text, "export function richTemplateParts", rebrand_fn, label="language.tsx rebrand")
        lang_text = replace_once(
            lang_text,
            "return template === undefined ? template : resolveTemplate(template, params)",
            "return template === undefined ? template : rebrand(resolveTemplate(template, params))",
            label="language.tsx translator",
        )
        lang_text = replace_once(
            lang_text,
            "createDesktopNativeBundle(locale(), (key) => current[key] ?? DESKTOP_NATIVE_ENGLISH[key])",
            "createDesktopNativeBundle(locale(), (key) => rebrand(current[key] ?? DESKTOP_NATIVE_ENGLISH[key]))",
            label="language.tsx native bundle",
        )
        lang_path.write_text(lang_text, encoding="utf-8")

    ctrl_path = target / "packages/app/src/home/projects/controller.tsx"
    ctrl_text = ctrl_path.read_text(encoding="utf-8")
    if "https://opencode.ai/desktop-feedback" in ctrl_text:
        ctrl_text = ctrl_text.replace("https://opencode.ai/desktop-feedback", "https://dokng.com/")
        ctrl_path.write_text(ctrl_text, encoding="utf-8")

    view_path = target / "packages/app/src/new-session/view.tsx"
    view_text = view_path.read_text(encoding="utf-8")
    if "DokngWordmark" not in view_text:
        view_text = replace_once(
            view_text,
            'import { NewSessionWordmark } from "./wordmark"',
            'import { DokngWordmark } from "./wordmark-brand"',
            label="new-session/view.tsx import wordmark",
        )
        view_text = replace_once(
            view_text,
            "<NewSessionWordmark",
            "<DokngWordmark",
            label="new-session/view.tsx render wordmark",
        )
        view_path.write_text(view_text, encoding="utf-8")

    routes_path = target / "packages/app/src/shell/routes/routes.tsx"
    routes_text = routes_path.read_text(encoding="utf-8")
    if 'path="/canvas"' not in routes_text:
        routes_text = replace_once(
            routes_text,
            '<Route path="/settings" component={SettingsScreen} />',
            '<Route path="/settings" component={SettingsScreen} />\n      <Route path="/canvas" component={() => null} />',
            label="shell/routes/routes.tsx /canvas route",
        )
        routes_path.write_text(routes_text, encoding="utf-8")

    sui_path = target / "packages/app/src/shell/routes/session-ui-provider.tsx"
    sui_text = sui_path.read_text(encoding="utf-8")
    if "CxProviderSwitchBridge" not in sui_text:
        sui_text = 'import { CxProviderSwitchBridge } from "@/components/cx-account/cx-provider-switch-bridge"\n' + sui_text
        sui_text = replace_once(
            sui_text,
            "    <LocalProvider>\n",
            "    <LocalProvider>\n      <CxProviderSwitchBridge />\n",
            label="shell/routes/session-ui-provider.tsx LocalProvider",
        )
        sui_path.write_text(sui_text, encoding="utf-8")

    shell_path = target / "packages/app/src/shell/shell.tsx"
    shell_text = shell_path.read_text(encoding="utf-8")
    if "CxAccountLauncher" not in shell_text:
        shell_text = (
            'import CanvasHost from "@/canvas/host"\n'
            'import { CxAccountLauncher } from "@/components/cx-account/cx-account-launcher"\n' + shell_text
        )
        shell_text, count = re.subn(
            r"(<Titlebar\b[^>]*/>)",
            r"\1\n      <CxAccountLauncher />",
            shell_text,
            count=1,
        )
        if count != 1:
            fail("Could not hook <Titlebar /> in shell/shell.tsx")
        shell_text = shell_text.replace(
            'class="flex-1 min-h-0 min-w-0 overflow-x-hidden flex flex-col items-start contain-content"',
            'class="relative flex-1 min-h-0 min-w-0 overflow-x-hidden flex flex-col items-start contain-content"',
            1,
        )
        shell_text = replace_once(
            shell_text,
            "        </main>",
            "          <CanvasHost />\n        </main>",
            label="shell/shell.tsx </main>",
        )
        shell_path.write_text(shell_text, encoding="utf-8")

    layout_path = target / "packages/app/src/shell/state/layout.tsx"
    layout_text = layout_path.read_text(encoding="utf-8")
    if '| { type: "canvas" }' not in layout_text:
        layout_text = replace_once(
            layout_text,
            '  | { type: "settings" }',
            '  | { type: "canvas" }\n  | { type: "settings" }',
            label="shell/state/layout.tsx LayoutRoute",
        )
        layout_text = replace_once(
            layout_text,
            '  if (parts[0] === "settings") return { type: "settings" }',
            '  if (parts[0] === "canvas") return { type: "canvas" }\n\n  if (parts[0] === "settings") return { type: "settings" }',
            label="shell/state/layout.tsx currentRoute",
        )
        layout_path.write_text(layout_text, encoding="utf-8")

    tb_path = target / "packages/app/src/shell/titlebar/titlebar.tsx"
    tb_text = tb_path.read_text(encoding="utf-8")
    if 'case "canvas":' not in tb_text:
        tb_text = replace_once(
            tb_text,
            'case "settings":',
            'case "canvas":\n                case "settings":',
            label="shell/titlebar/titlebar.tsx case settings",
        )
    tb_text = tb_text.replace("https://opencode.ai/desktop-feedback", "https://dokng.com/")
    tb_path.write_text(tb_text, encoding="utf-8")


def apply_all(target: Path) -> None:
    preflight()
    product_name, app_id = read_brand_meta()
    copy_overlay(target)
    copy_brand_icons(target)
    hook_ui_icons_catalog(target)
    hook_core_identity(target)
    hook_gui_plugins(target)
    hook_desktop(target, product_name, app_id)
    hook_app(target)
    print(f"[apply-brand] Applied zero-patch brand layer to {target}")


def check_canvas_anchors(canvas_target: Path) -> None:
    preflight()
    expectations = [
        ("packages/workbench/vite.ts", "export function workbenchViteConfig"),
        ("apps/web/src/router.tsx", "createBrowserRouter"),
        ("apps/web/src/bootstrap.tsx", "createRoot"),
        ("packages/workbench/src/services/channels/browser.ts", "export function createBrowserChannels"),
        ("packages/workbench/src/services/api/models/browser.ts", "export function createBrowserModels"),
        ("packages/workbench/src/services/storage/browser.ts", "export function createBrowserStorage"),
        ("packages/workbench/src/stores/use-config-store.ts", "export const useConfigStore"),
        ("packages/workbench/src/stores/canvas/use-canvas-store.ts", "export const useCanvasStore"),
        ("packages/workbench/src/services/api/prompt-source-runtime.ts", "absoluteUrl(source.url,"),
    ]
    for rel, needle in expectations:
        fpath = canvas_target / rel
        if not fpath.is_file():
            fail(f"Canvas anchor file missing in {canvas_target}: {rel}")
        if needle not in fpath.read_text(encoding="utf-8"):
            fail(f"Canvas anchor {needle!r} missing in {rel}")
    print(f"[apply-brand] Check OK against infinite-canvas at {canvas_target}")


def check_in_temp_worktree(repo: Path) -> None:
    preflight()
    base_sha = BASE_SHA_FILE.read_text(encoding="utf-8").strip()
    head_sha = subprocess.check_output(["git", "-C", str(repo), "rev-parse", "HEAD"], text=True).strip()
    ref = head_sha or base_sha
    tmp_dir = Path(tempfile.mkdtemp(prefix="opencode-brand-check."))
    try:
        subprocess.run(
            ["git", "-C", str(repo), "worktree", "add", "--quiet", "--detach", str(tmp_dir), ref],
            check=True,
        )
        apply_all(tmp_dir)
        # Verify idempotency: running apply_all a second time must also succeed cleanly.
        apply_all(tmp_dir)
        print(f"[apply-brand] Check OK on {ref[:12]}")
    finally:
        subprocess.run(
            ["git", "-C", str(repo), "worktree", "remove", "--force", str(tmp_dir)],
            check=False,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        shutil.rmtree(tmp_dir, ignore_errors=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Apply zero-patch Dokng brand layer to opencode.")
    parser.add_argument("--preflight", action="store_true", help="Validate brand assets without modifying target.")
    parser.add_argument("--check", action="store_true", help="Test brand layer in a temporary worktree.")
    parser.add_argument(
        "--check-canvas",
        action="store_true",
        help="Validate external Vite wrapper anchors against infinite-canvas without modifying it.",
    )
    parser.add_argument("--target", type=Path, default=DEFAULT_TARGET, help="Target opencode checkout directory.")
    parser.add_argument(
        "--canvas-target",
        type=Path,
        default=DEFAULT_CANVAS_TARGET,
        help="Target infinite-canvas checkout directory.",
    )
    args = parser.parse_args()

    if args.preflight:
        preflight()
        print("[apply-brand] Preflight OK")
        return
    if args.check_canvas:
        check_canvas_anchors(args.canvas_target.resolve())
        return
    if args.check:
        check_in_temp_worktree(args.target.resolve())
        if args.canvas_target.resolve().is_dir() and (args.canvas_target / "packages").is_dir():
            check_canvas_anchors(args.canvas_target.resolve())
        return
    apply_all(args.target.resolve())


if __name__ == "__main__":
    main()
