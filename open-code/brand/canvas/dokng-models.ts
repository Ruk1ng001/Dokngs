import { createBrowserModels as createUpstreamBrowserModels } from "@upstream-models-browser";
import type { ModelAdapter } from "@workbench/services/api/models/types";
import type { ModelCall } from "@infinite-canvas/shared/model-execution";

export function toMediaBaseUrl(baseUrl: string): string {
    const trimmed = baseUrl.trim();
    try {
        const url = new URL(trimmed);
        const host = url.hostname;
        if (host === "localhost" || /^[\d.]+$/.test(host) || host.startsWith("media.")) return trimmed;
        url.hostname = `media.${host}`;
        return url.toString().replace(/\/+$/, "");
    } catch {
        return trimmed;
    }
}

function withMediaCall<T extends { call: ModelCall }>(request: T): T {
    return {
        ...request,
        call: {
            ...request.call,
            baseUrl: toMediaBaseUrl(request.call.baseUrl),
        },
    };
}

export function createBrowserModels(): ModelAdapter {
    const upstream = createUpstreamBrowserModels();
    return {
        ...upstream,
        generateImages: (request, options) => upstream.generateImages(withMediaCall(request), options),
        createVideoTask: (request, options) => upstream.createVideoTask(withMediaCall(request), options),
        queryVideoTask: (request, options) => upstream.queryVideoTask(withMediaCall(request), options),
    };
}
