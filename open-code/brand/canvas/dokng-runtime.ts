import { useCanvasStore } from "@workbench/stores/canvas/use-canvas-store";
import { IS_EMBEDDED, notifyHostCanvasReady } from "./dokng-fs-bridge";
import { flushDokngStorageMirror } from "./dokng-storage";

const IMAGE_PROXY = "https://images.weserv.nl/?url=";

export function dokngToCdnUrl(url: string): string {
    return url.replace(
        /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)(\/.*)?$/i,
        "https://cdn.jsdelivr.net/gh/$1/$2@$3$4",
    );
}

export function dokngProxyImageUrl(url: string): string {
    if (!url) return url;
    if (/^https:\/\/raw\.githubusercontent\.com\//i.test(url)) return dokngToCdnUrl(url);
    if (!/^https?:\/\//i.test(url)) return url;
    if (url.startsWith(IMAGE_PROXY) || /^https:\/\/cdn\.jsdelivr\.net\//i.test(url)) return url;
    return `${IMAGE_PROXY}${encodeURIComponent(url.replace(/^https?:\/\//i, ""))}`;
}

if (typeof window !== "undefined") {
    (window as unknown as Record<string, unknown>).__dokngToCdnUrl = dokngToCdnUrl;
    (window as unknown as Record<string, unknown>).__dokngProxyImageUrl = dokngProxyImageUrl;

    const nativeFetch = window.fetch.bind(window);
    window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
        if (typeof input === "string" && /^https:\/\/raw\.githubusercontent\.com\//i.test(input)) {
            return nativeFetch(dokngToCdnUrl(input), init);
        }
        if (input instanceof URL && /^https:\/\/raw\.githubusercontent\.com\//i.test(input.href)) {
            return nativeFetch(dokngToCdnUrl(input.href), init);
        }
        return nativeFetch(input, init);
    };

    if (IS_EMBEDDED) {
        const style = document.createElement("style");
        style.setAttribute("data-dokng-embed", "true");
        style.textContent = `
[data-application-action="builtin:theme"],
[data-application-action="builtin:version"],
[data-application-action="builtin:github"] {
  display: none !important;
}
`;
        document.head.appendChild(style);

        const flushAll = () => {
            try {
                const state = useCanvasStore.getState() as { flush?: () => unknown };
                void state.flush?.();
            } catch {}
            flushDokngStorageMirror();
        };

        window.addEventListener("pagehide", flushAll);
        window.addEventListener("beforeunload", flushAll);
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "hidden") flushAll();
        });

        notifyHostCanvasReady();
    }
}
