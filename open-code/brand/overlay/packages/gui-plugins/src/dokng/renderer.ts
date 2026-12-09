import { TitlebarItem, type Plugin } from "@opencode/plugin/gui"
import { DokngIpc } from "./contract"
import type definition from "./index"

const BRIDGE_GLOBAL = "__cxChannelApi"

const setup: Plugin.Setup<typeof definition> = (ctx) => {
  if (!ctx.desktop) return

  const client = ctx.main(DokngIpc)

  ;(window as unknown as Record<string, unknown>)[BRIDGE_GLOBAL] = {
    canvasFileWrite: (key: string, base64: string, mime?: string) =>
      client.canvasFileWrite({ key, base64, ...(mime ? { mime } : {}) }),
    canvasFileRead: (key: string) => client.canvasFileRead({ key }),
    canvasFileDelete: (keys: string[]) => client.canvasFileDelete({ keys }),
    canvasFileList: () => client.canvasFileList(),
    canvasStateRead: () => client.canvasStateRead(),
    canvasStateWrite: (json: string) => client.canvasStateWrite({ json }),
    channelKeysList: () => client.channelKeysList(),
    channelKeysAdd: (input: { label: string; key: string; baseURL: string }) => client.channelKeysAdd(input),
    channelKeysRemove: (id: string) => client.channelKeysRemove({ id }),
    channelKeysUpdateLabel: (id: string, label: string) => client.channelKeysUpdateLabel({ id, label }),
    channelKeysSetActive: (id: string) => client.channelKeysSetActive({ id }),
    channelKeysSetModels: (id: string, models: string[]) => client.channelKeysSetModels({ id, models }),
    channelConfigRefreshKey: (id: string) => client.channelConfigRefreshKey({ id }),
    channelConfigReload: () => client.channelConfigReload(),
    openExternal: (url: string) => ctx.system.openExternal(url),
  }

  window.dispatchEvent(new Event("dokng:bridge-ready"))

  ctx.add(TitlebarItem, (): TitlebarItem => ({
    id: "canvas",
    label: ctx.t("canvas"),
    icon: "palette",
    run: () => {
      window.dispatchEvent(new Event("cx:open-canvas"))
    },
  }))
  ctx.add(TitlebarItem, (): TitlebarItem => ({
    id: "account",
    label: ctx.t("account"),
    icon: "user",
    run: () => {
      window.dispatchEvent(new Event("cx:open-account"))
    },
  }))
}

export default setup
