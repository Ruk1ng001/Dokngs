import type { Plugin } from "@opencode/plugin/gui/main"
import { DokngIpc } from "./contract"
import {
  addChannelKey,
  canvasFileDelete,
  canvasFileList,
  canvasFileRead,
  canvasFileWrite,
  canvasStateRead,
  canvasStateWrite,
  readChannelKeysState,
  refreshKeyModelsAndReload,
  reloadChannelConfig,
  removeChannelKey,
  setActiveChannelKey,
  setChannelKeyModels,
  updateChannelKeyLabel,
} from "./node"

const setup: Plugin.MainSetup = (ctx) => {
  ctx.provide(DokngIpc, {
    channelKeysList: () => readChannelKeysState(),
    channelKeysAdd: (input) => {
      addChannelKey(input)
      return readChannelKeysState()
    },
    channelKeysRemove: ({ id }) => {
      removeChannelKey(id)
      return readChannelKeysState()
    },
    channelKeysUpdateLabel: ({ id, label }) => {
      updateChannelKeyLabel(id, label)
      return readChannelKeysState()
    },
    channelKeysSetActive: ({ id }) => {
      setActiveChannelKey(id)
      return readChannelKeysState()
    },
    channelKeysSetModels: ({ id, models }) => {
      setChannelKeyModels(id, [...models])
      return readChannelKeysState()
    },
    channelConfigRefreshKey: ({ id }) => refreshKeyModelsAndReload(id),
    channelConfigReload: () => {
      reloadChannelConfig()
    },
    canvasFileWrite: ({ key, base64, mime }) => canvasFileWrite(key, base64, mime),
    canvasFileRead: ({ key }) => canvasFileRead(key),
    canvasFileDelete: ({ keys }) => canvasFileDelete([...keys]),
    canvasFileList: () => canvasFileList(),
    canvasStateRead: () => canvasStateRead(),
    canvasStateWrite: ({ json }) => canvasStateWrite(json),
  })
}

export default setup
