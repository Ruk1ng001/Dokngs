import { createBrowserStorage as createUpstreamBrowserStorage } from "@upstream-storage-browser";
import { canvasDocumentSchema, type CanvasDocument } from "@infinite-canvas/shared/canvas/schema/canvas";
import type { StorageAdapter, StorageCollection } from "@infinite-canvas/shared/storage";
import {
    deleteHostFiles,
    IS_EMBEDDED,
    readHostFile,
    readHostState,
    writeHostFile,
    writeHostState,
} from "./dokng-fs-bridge";

const MIRROR_VERSION = "dokng-v1-projects";
const MIRROR_DEBOUNCE_MS = 120;

let mirrorTimer: ReturnType<typeof setTimeout> | null = null;
let pendingMirrorSnapshot: (() => Promise<void>) | null = null;

export function flushDokngStorageMirror(): void {
    if (mirrorTimer) {
        clearTimeout(mirrorTimer);
        mirrorTimer = null;
    }
    const task = pendingMirrorSnapshot;
    pendingMirrorSnapshot = null;
    if (task) void task();
}

function wrapBlobCollection(collection: StorageCollection): StorageCollection {
    if (!IS_EMBEDDED) return collection;
    return {
        ...collection,
        async getItem<T>(key: string): Promise<T | null> {
            const local = await collection.getItem<T>(key);
            if (local !== null) return local;
            const diskBlob = await readHostFile(key);
            if (!diskBlob) return null;
            await collection.setItem(key, diskBlob).catch(() => {});
            return diskBlob as unknown as T;
        },
        async setItem<T>(key: string, value: T): Promise<T> {
            const saved = await collection.setItem(key, value);
            if (value instanceof Blob) {
                await writeHostFile(key, value);
            }
            return saved;
        },
        async removeItem(key: string): Promise<void> {
            await collection.removeItem(key);
            void deleteHostFiles([key]);
        },
    };
}

function extractProjectsFromHostJson(raw: string): CanvasDocument[] {
    let parsed: unknown;
    try {
        parsed = JSON.parse(raw);
    } catch {
        return [];
    }
    if (!parsed || typeof parsed !== "object") return [];
    const obj = parsed as Record<string, unknown>;

    const candidates: unknown[] = [];
    if (obj.version === MIRROR_VERSION && obj.projects && typeof obj.projects === "object") {
        candidates.push(...Object.values(obj.projects as Record<string, unknown>));
    } else if (obj.state && typeof obj.state === "object") {
        const state = obj.state as Record<string, unknown>;
        if (Array.isArray(state.projects)) candidates.push(...state.projects);
        else if (state.projects && typeof state.projects === "object") {
            candidates.push(...Object.values(state.projects as Record<string, unknown>));
        }
    }

    const valid: CanvasDocument[] = [];
    for (const item of candidates) {
        const check = canvasDocumentSchema.safeParse(item);
        if (check.success) valid.push(check.data);
    }
    return valid;
}

export function createBrowserStorage(): StorageAdapter {
    const upstream = createUpstreamBrowserStorage();
    if (!IS_EMBEDDED) return upstream;

    const baseProjects = upstream.projects;
    let hydratePromise: Promise<void> | null = null;

    const hydrateFromHostOnce = (): Promise<void> => {
        if (hydratePromise) return hydratePromise;
        hydratePromise = (async () => {
            let hasAny = false;
            await baseProjects.iterate(() => {
                hasAny = true;
                return true;
            });
            if (hasAny) return;

            const raw = await readHostState();
            if (!raw) return;
            const docs = extractProjectsFromHostJson(raw);
            for (const doc of docs) {
                await baseProjects.setItem(doc.id, doc).catch(() => {});
            }
        })();
        return hydratePromise;
    };

    const scheduleMirror = () => {
        const snapshot = async () => {
            const all: Record<string, CanvasDocument> = {};
            await baseProjects.iterate<CanvasDocument, void>((doc, key) => {
                all[key] = doc;
            });
            await writeHostState(JSON.stringify({ version: MIRROR_VERSION, projects: all }));
        };
        pendingMirrorSnapshot = snapshot;
        if (mirrorTimer) clearTimeout(mirrorTimer);
        mirrorTimer = setTimeout(() => {
            mirrorTimer = null;
            const run = pendingMirrorSnapshot;
            pendingMirrorSnapshot = null;
            if (run) void run();
        }, MIRROR_DEBOUNCE_MS);
    };

    return {
        ...upstream,
        images: wrapBlobCollection(upstream.images),
        media: wrapBlobCollection(upstream.media),
        projects: {
            ...baseProjects,
            async getItem<T>(key: string): Promise<T | null> {
                await hydrateFromHostOnce();
                return baseProjects.getItem<T>(key);
            },
            async iterate<T, R>(iterator: (value: T, key: string, index: number) => R): Promise<R | void> {
                await hydrateFromHostOnce();
                return baseProjects.iterate<T, R>(iterator);
            },
            async setItem<T>(key: string, value: T): Promise<T> {
                await hydrateFromHostOnce();
                const res = await baseProjects.setItem<T>(key, value);
                scheduleMirror();
                return res;
            },
            async removeItem(key: string): Promise<void> {
                await hydrateFromHostOnce();
                await baseProjects.removeItem(key);
                scheduleMirror();
            },
            async clear(): Promise<void> {
                await hydrateFromHostOnce();
                await baseProjects.clear();
                scheduleMirror();
            },
        },
    };
}
