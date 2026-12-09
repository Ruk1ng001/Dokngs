import path from "node:path";
import { fileURLToPath } from "node:url";
import { workbenchViteConfig } from "../../infinite-canvas/packages/workbench/vite";

const brandCanvasDir = path.dirname(fileURLToPath(import.meta.url));
const canvasRoot = path.resolve(brandCanvasDir, "../../infinite-canvas");
const webRootUrl = new URL("../../infinite-canvas/apps/web/", import.meta.url);
const webEntryImporter = path.join(canvasRoot, "apps/web/src/main.tsx");
const workbenchImporter = path.join(canvasRoot, "packages/workbench/src/startup/browser.ts");

const upstreamChannelsBrowser = path.join(canvasRoot, "packages/workbench/src/services/channels/browser.ts");
const upstreamModelsBrowser = path.join(canvasRoot, "packages/workbench/src/services/api/models/browser.ts");
const upstreamStorageBrowser = path.join(canvasRoot, "packages/workbench/src/services/storage/browser.ts");

const dokngChannelsPath = path.join(brandCanvasDir, "dokng-channels.ts");
const dokngModelsPath = path.join(brandCanvasDir, "dokng-models.ts");
const dokngStoragePath = path.join(brandCanvasDir, "dokng-storage.ts");
const dokngRuntimePath = path.join(brandCanvasDir, "dokng-runtime.ts");

function norm(p: string): string {
    return p.split("?")[0]!.replaceAll("\\", "/");
}

const baseConfig = workbenchViteConfig(webRootUrl) as Record<string, any>;

const dokngCanvasPlugin = {
    name: "dokng-canvas-brand",
    enforce: "pre" as const,
    async resolveId(this: any, source: string, importer?: string) {
        if (source === "@upstream-channels-browser") return upstreamChannelsBrowser;
        if (source === "@upstream-models-browser") return upstreamModelsBrowser;
        if (source === "@upstream-storage-browser") return upstreamStorageBrowser;

        if (!importer) return null;
        const cleanImporter = norm(importer);
        const inBrandCanvas = cleanImporter.startsWith(norm(brandCanvasDir) + "/");

        if (inBrandCanvas && !source.startsWith(".") && !path.isAbsolute(source)) {
            const fromWorkbench = await this.resolve(source, workbenchImporter, { skipSelf: true });
            if (fromWorkbench) return fromWorkbench;
            return this.resolve(source, webEntryImporter, { skipSelf: true });
        }

        if (
            !inBrandCanvas &&
            !source.startsWith("\0") &&
            !importer.startsWith("\0") &&
            (source.includes("channels/browser") || source.includes("models/browser") || source.includes("storage/browser"))
        ) {
            const resolved = await this.resolve(source, importer, { skipSelf: true });
            if (!resolved) return null;
            const target = norm(resolved.id);
            if (target === norm(upstreamChannelsBrowser)) return dokngChannelsPath;
            if (target === norm(upstreamModelsBrowser)) return dokngModelsPath;
            if (target === norm(upstreamStorageBrowser)) return dokngStoragePath;
        }
        return null;
    },
    transform(code: string, id: string) {
        const cleanId = norm(id);

        if (cleanId.endsWith("/apps/web/src/router.tsx")) {
            if (code.includes("createBrowserRouter")) {
                return {
                    code: code.replaceAll("createBrowserRouter", "createHashRouter"),
                    map: null,
                };
            }
        }

        if (cleanId.endsWith("/apps/web/src/bootstrap.tsx")) {
            const runtimeImport = `import ${JSON.stringify(norm(dokngRuntimePath))};\n`;
            if (!code.includes("dokng-runtime")) {
                return {
                    code: runtimeImport + code,
                    map: null,
                };
            }
        }

        if (cleanId.endsWith("/services/api/prompt-source-runtime.ts")) {
            const helper = `const __dokngProxy = (u: string) => ((globalThis as Record<string, unknown>).__dokngProxyImageUrl as ((x: string) => string) | undefined)?.(u) ?? u;\n`;
            if (code.includes("absoluteUrl(source.url,") && !code.includes("__dokngProxy")) {
                const transformed =
                    helper +
                    code
                        .replace(
                            "const referenceImageUrls = stringArray(record.referenceImageUrls).map((url) => absoluteUrl(source.url, url));",
                            "const referenceImageUrls = stringArray(record.referenceImageUrls).map((url) => __dokngProxy(absoluteUrl(source.url, url)));",
                        )
                        .replace(
                            'const coverUrl = absoluteUrl(source.url, stringValue(record.coverUrl)) || referenceImageUrls[0] || "";',
                            'const coverUrl = __dokngProxy(absoluteUrl(source.url, stringValue(record.coverUrl))) || referenceImageUrls[0] || "";',
                        );
                return { code: transformed, map: null };
            }
        }

        return null;
    },
};

export default {
    ...baseConfig,
    base: process.env.VITE_BASE || "/canvas/",
    server: {
        ...baseConfig.server,
        fs: {
            ...baseConfig.server?.fs,
            allow: [canvasRoot, brandCanvasDir],
        },
    },
    plugins: [dokngCanvasPlugin, ...(baseConfig.plugins ?? [])],
};
