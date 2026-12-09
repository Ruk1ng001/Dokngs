const HOST_ORIGIN = "oc://renderer";
const FS_REQUEST = "dokng:canvas-fs-request";
const FS_RESPONSE = "dokng:canvas-fs-response";
const REQUEST_TIMEOUT_MS = 60_000;

export const IS_EMBEDDED = typeof window !== "undefined" && window.parent !== window;

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void; timer: number };

const pending = new Map<string, Pending>();
let listenerBound = false;
let seq = 0;

function bindListener() {
    if (listenerBound || typeof window === "undefined") return;
    listenerBound = true;
    window.addEventListener("message", (event: MessageEvent) => {
        if (event.origin !== HOST_ORIGIN || event.source !== window.parent) return;
        const data = event.data as { type?: unknown; id?: unknown; ok?: unknown; result?: unknown } | null;
        if (!data || typeof data !== "object" || data.type !== FS_RESPONSE) return;
        const id = typeof data.id === "string" ? data.id : null;
        if (!id) return;
        const entry = pending.get(id);
        if (!entry) return;
        pending.delete(id);
        window.clearTimeout(entry.timer);
        if (data.ok === true) entry.resolve(data.result);
        else entry.reject(new Error("host-fs-failed"));
    });
}

function request(op: string, args: unknown[]): Promise<unknown> {
    if (!IS_EMBEDDED) return Promise.reject(new Error("not-embedded"));
    bindListener();
    const parent = window.parent;
    const id = `fs-${Date.now().toString(36)}-${(seq += 1).toString(36)}`;
    return new Promise<unknown>((resolve, reject) => {
        const timer = window.setTimeout(() => {
            pending.delete(id);
            reject(new Error("host-fs-timeout"));
        }, REQUEST_TIMEOUT_MS);
        pending.set(id, { resolve, reject, timer });
        parent.postMessage({ type: FS_REQUEST, id, op, args }, HOST_ORIGIN);
    });
}

function bytesToBase64(bytes: Uint8Array): string {
    const CHUNK = 0x8000;
    let binary = "";
    for (let i = 0; i < bytes.length; i += CHUNK) {
        binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
    }
    return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

export async function writeHostFile(storageKey: string, blob: Blob): Promise<boolean> {
    if (!IS_EMBEDDED) return false;
    try {
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const ok = await request("fileWrite", [storageKey, bytesToBase64(bytes), blob.type || ""]);
        return ok === true;
    } catch {
        return false;
    }
}

export async function readHostFile(storageKey: string, mimeType = "application/octet-stream"): Promise<Blob | null> {
    if (!IS_EMBEDDED) return null;
    try {
        const base64 = await request("fileRead", [storageKey]);
        if (typeof base64 !== "string" || !base64) return null;
        return new Blob([base64ToBytes(base64) as BlobPart], { type: mimeType });
    } catch {
        return null;
    }
}

export async function deleteHostFiles(storageKeys: string[]): Promise<number> {
    if (!IS_EMBEDDED || storageKeys.length === 0) return 0;
    try {
        const removed = await request("fileDelete", [storageKeys]);
        return typeof removed === "number" ? removed : 0;
    } catch {
        return 0;
    }
}

export async function readHostState(): Promise<string | null> {
    if (!IS_EMBEDDED) return null;
    try {
        const raw = await request("stateRead", []);
        return typeof raw === "string" && raw.length > 0 ? raw : null;
    } catch {
        return null;
    }
}

export async function writeHostState(json: string): Promise<boolean> {
    if (!IS_EMBEDDED) return false;
    try {
        const ok = await request("stateWrite", [json]);
        return ok === true;
    } catch {
        return false;
    }
}

export function notifyHostCanvasReady(): void {
    if (!IS_EMBEDDED) return;
    try {
        window.parent.postMessage({ type: "dokng:canvas-ready" }, HOST_ORIGIN);
    } catch {}
}
