import { createBrowserChannels as createUpstreamBrowserChannels } from "@upstream-channels-browser";
import type { ChannelAdapter } from "@workbench/services/channels/runtime";
import type { ChannelModel, ModelChannel } from "@infinite-canvas/shared/channels";
import type { ModelCapability } from "@infinite-canvas/shared/models";
import {
    createModelChannel,
    createModelGroup,
    modelOptionsFromChannels,
    normalizeChannelModels,
    normalizeModelOptionValue,
    useConfigStore,
} from "@workbench/stores/use-config-store";
import { IS_EMBEDDED, notifyHostCanvasReady } from "./dokng-fs-bridge";

const HOST_ORIGIN = "oc://renderer";

type InjectedModelInput = string | { name: string; capability?: ModelCapability };

type InjectedChannel = {
    id: string;
    name?: string;
    baseUrl: string;
    apiKey: string;
    models?: InjectedModelInput[];
};

type CanvasConfigMessage = {
    type: "dokng:canvas-config";
    channels: InjectedChannel[];
    imageModel?: string;
    videoModel?: string;
    textModel?: string;
    audioModel?: string;
};

let injectedChannels: ModelChannel[] = [];
const injectedIds = new Set<string>();
let listenerRegistered = false;

function isCanvasConfigMessage(data: unknown): data is CanvasConfigMessage {
    if (!data || typeof data !== "object") return false;
    const msg = data as Record<string, unknown>;
    return msg.type === "dokng:canvas-config" && Array.isArray(msg.channels);
}

function inferCapability(name: string): ModelCapability {
    const lower = name.toLowerCase();
    if (/(sora|veo|kling|hailuo|vidu|wan|runway|luma|pika|seedance|video)/i.test(lower)) return "video";
    if (/(tts|whisper|audio|speech|cosyvoice|fish-speech)/i.test(lower)) return "audio";
    if (/(gpt-image|dall-e|flux|imagen|ideogram|recraft|midjourney|mj|sdxl|stable-diffusion|seedream|kolors|banana|image)/i.test(lower)) {
        return "image";
    }
    return "text";
}

function toChannelModels(raw: InjectedModelInput[] | undefined): ChannelModel[] {
    if (!Array.isArray(raw)) return [];
    const items: ChannelModel[] = [];
    for (const item of raw) {
        if (typeof item === "string") {
            const name = item.trim();
            if (name) items.push({ name, capability: inferCapability(name) });
        } else if (item && typeof item.name === "string" && item.name.trim()) {
            const name = item.name.trim();
            const cap = item.capability ?? inferCapability(name);
            items.push({ name, capability: cap });
        }
    }
    return normalizeChannelModels(items);
}

function isDokngManagedChannel(channel: ModelChannel): boolean {
    return injectedIds.has(channel.id) || channel.name.startsWith("Dokng:");
}

function isPlaceholderChannel(channel: ModelChannel): boolean {
    return channel.id === "default" && !channel.baseUrl.trim() && channel.groups.length === 0;
}

function mergeChannels(userChannels: ModelChannel[]): ModelChannel[] {
    const cleanUser = userChannels.filter((ch) => !isDokngManagedChannel(ch));
    if (injectedChannels.length === 0) return cleanUser;
    const keptUser = cleanUser.filter((ch) => !isPlaceholderChannel(ch));
    return [...injectedChannels, ...keptUser];
}

function applyInjectedMessage(msg: CanvasConfigMessage): void {
    const built = msg.channels
        .filter((entry) => entry && typeof entry.id === "string" && entry.id.trim())
        .map((entry) => {
            const id = entry.id.trim();
            const label = entry.name?.trim() || "Dokng:客户端渠道";
            injectedIds.add(id);
            return createModelChannel({
                id,
                name: label,
                baseUrl: entry.baseUrl,
                groups: [
                    createModelGroup({
                        // Keep group.id === channel.id so `${channelId}::${model}` from host matches 1-to-1.
                        id,
                        name: label,
                        apiKey: entry.apiKey,
                        hasApiKey: Boolean(entry.apiKey),
                        models: toChannelModels(entry.models),
                    }),
                ],
            });
        });

    injectedChannels = built;
    const current = useConfigStore.getState().config;
    const merged = mergeChannels(current.channels);
    if (merged.length === 0) return;

    const firstGroup = built[0]?.groups[0];
    useConfigStore.setState((state) => {
        const nextModels = modelOptionsFromChannels(merged);
        const pickSlot = (incoming: string | undefined, prev: string) => {
            if (incoming) {
                const normalized = normalizeModelOptionValue(incoming, merged);
                if (normalized) return normalized;
            }
            return normalizeModelOptionValue(prev, merged) || prev;
        };
        return {
            config: {
                ...state.config,
                channels: merged,
                models: nextModels,
                baseUrl: built[0]?.baseUrl || state.config.baseUrl,
                apiKey: firstGroup?.apiKey || state.config.apiKey,
                imageModel: pickSlot(msg.imageModel, state.config.imageModel),
                videoModel: pickSlot(msg.videoModel, state.config.videoModel),
                textModel: pickSlot(msg.textModel, state.config.textModel),
                audioModel: pickSlot(msg.audioModel, state.config.audioModel),
            },
        };
    });
}

function bindHostConfigListener(): void {
    if (!IS_EMBEDDED || listenerRegistered) return;
    listenerRegistered = true;
    window.addEventListener("message", (event: MessageEvent) => {
        if (event.origin !== HOST_ORIGIN || event.source !== window.parent) return;
        if (!isCanvasConfigMessage(event.data)) return;
        applyInjectedMessage(event.data);
    });
}

export function createBrowserChannels(): ChannelAdapter {
    const upstream = createUpstreamBrowserChannels();
    bindHostConfigListener();
    return {
        async load() {
            const saved = await upstream.load();
            if (IS_EMBEDDED) {
                queueMicrotask(notifyHostCanvasReady);
            }
            if (!saved) return injectedChannels.length > 0 ? [...injectedChannels] : null;
            return mergeChannels(saved);
        },
        async save(nextChannels) {
            const persistable = nextChannels.filter((ch) => !isDokngManagedChannel(ch));
            await upstream.save(persistable);
            return mergeChannels(persistable);
        },
        listModels: (channel, group, format, signal) => upstream.listModels(channel, group, format, signal),
    };
}
