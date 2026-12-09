import { Ipc } from "@opencode/plugin/gui"
import { Schema } from "effect"

export const ChannelKeySchema = Schema.Struct({
  id: Schema.String,
  label: Schema.String,
  key: Schema.String,
  baseURL: Schema.String,
  models: Schema.optionalKey(Schema.Array(Schema.String)),
})

export type ChannelKeyDto = typeof ChannelKeySchema.Type

export const ChannelKeysStateSchema = Schema.Struct({
  keys: Schema.Array(ChannelKeySchema),
  activeKeyId: Schema.NullOr(Schema.String),
})

export type ChannelKeysStateDto = typeof ChannelKeysStateSchema.Type

export const DokngIpc = Ipc.define({
  id: "dokng",
  methods: {
    channelKeysList: {
      output: ChannelKeysStateSchema,
    },
    channelKeysAdd: {
      input: Schema.Struct({
        label: Schema.String,
        key: Schema.String,
        baseURL: Schema.String,
      }),
      output: ChannelKeysStateSchema,
    },
    channelKeysRemove: {
      input: Schema.Struct({ id: Schema.String }),
      output: ChannelKeysStateSchema,
    },
    channelKeysUpdateLabel: {
      input: Schema.Struct({ id: Schema.String, label: Schema.String }),
      output: ChannelKeysStateSchema,
    },
    channelKeysSetActive: {
      input: Schema.Struct({ id: Schema.String }),
      output: ChannelKeysStateSchema,
    },
    channelKeysSetModels: {
      input: Schema.Struct({ id: Schema.String, models: Schema.Array(Schema.String) }),
      output: ChannelKeysStateSchema,
    },
    channelConfigRefreshKey: {
      input: Schema.Struct({ id: Schema.String }),
    },
    channelConfigReload: {},
    canvasFileWrite: {
      input: Schema.Struct({
        key: Schema.String,
        base64: Schema.String,
        mime: Schema.optionalKey(Schema.String),
      }),
      output: Schema.Boolean,
    },
    canvasFileRead: {
      input: Schema.Struct({ key: Schema.String }),
      output: Schema.NullOr(Schema.String),
    },
    canvasFileDelete: {
      input: Schema.Struct({ keys: Schema.Array(Schema.String) }),
      output: Schema.Number,
    },
    canvasFileList: {
      output: Schema.Array(Schema.String),
    },
    canvasStateRead: {
      output: Schema.NullOr(Schema.String),
    },
    canvasStateWrite: {
      input: Schema.Struct({ json: Schema.String }),
      output: Schema.Boolean,
    },
  },
})
