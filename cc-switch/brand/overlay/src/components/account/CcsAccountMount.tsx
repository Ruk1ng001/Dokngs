// [ccs] 账户功能唯一前端挂载点（挂于 src/main.tsx，对 App.tsx / Sidebar.tsx / icons/extracted 零侵入）。
//
// 职责：
//   1. 模块加载期动态注册 icons.dokng 与 iconMetadata.dokng；
//   2. 通过 MutationObserver + React Portal 将「账户」入口注入 Sidebar 底栏「设置」按钮之后
//      （收起/展开两态自适应）；若未来上游移除 data-tour="nav-settings" 且不在设置子目录内，
//      自动降级为左下角悬浮胶囊入口，确保升级永不阻断；
//   3. 托管账户面板 Dialog + 首启/无渠道自动弹出 + 托盘 "ccs-open-account" 事件 + 深链导入。

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { UserCircle } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { HoverTip } from "@/components/ui/hover-tip";
import { icons } from "@/icons/extracted";
import { iconMetadata } from "@/icons/extracted/metadata";
import { universalProvidersApi } from "@/lib/api";
import { cn } from "@/lib/utils";
import { AccountPanel } from "./AccountPanel";
import { useAccountImportDeeplink } from "./useAccountImportDeeplink";

const DOKNG_SVG = `<svg width="1em" height="1em" style="flex:none;line-height:1" viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg"><title>Dokng</title><defs><linearGradient id="dokng-bg" x1="4" y1="2" x2="44" y2="46" gradientUnits="userSpaceOnUse"><stop stop-color="#f8fafc"/><stop offset=".5" stop-color="#eff6ff"/><stop offset="1" stop-color="#e0e7ff"/></linearGradient><linearGradient id="dokng-main" x1="10" y1="8" x2="38" y2="40" gradientUnits="userSpaceOnUse"><stop stop-color="#06b6d4"/><stop offset=".5" stop-color="#3b82f6"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient><linearGradient id="dokng-sheen" x1="8" y1="6" x2="40" y2="42" gradientUnits="userSpaceOnUse"><stop stop-color="#ffffff" stop-opacity=".92"/><stop offset=".5" stop-color="#ffffff" stop-opacity=".18"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></linearGradient><radialGradient id="dokng-glow" cx="0.34" cy="0.28" r="0.8"><stop stop-color="#38bdf8" stop-opacity=".2"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient><filter id="dokng-soft" x="-35%" y="-35%" width="170%" height="170%"><feGaussianBlur stdDeviation=".8" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs><rect x="1.5" y="1.5" width="45" height="45" rx="14" fill="url(#dokng-bg)" stroke="#c7d2fe"/><rect x="1.5" y="1.5" width="45" height="45" rx="14" fill="url(#dokng-glow)"/><rect x="2.4" y="2.4" width="43.2" height="43.2" rx="13.1" fill="url(#dokng-sheen)" opacity=".55"/><rect x="2.8" y="2.8" width="42.4" height="42.4" rx="12.7" fill="none" stroke="#ffffff" stroke-opacity=".5" stroke-width=".75"/><circle cx="24" cy="24" r="17.6" fill="none" stroke="#e0e7ff" stroke-width=".85" stroke-dasharray="1.5 2.3"/><circle cx="24" cy="24" r="15.35" fill="none" stroke="#c7d2fe" stroke-width="1" opacity=".68"/><circle cx="24" cy="24" r="13.35" fill="none" stroke="#ddd6fe" stroke-width="1.1" opacity=".82"/><path d="M24 8.95 A15.05 15.05 0 0 1 38.05 17.05" fill="none" stroke="url(#dokng-main)" stroke-width="2.45" stroke-linecap="round" filter="url(#dokng-soft)"/><path d="M24 39.05 A15.05 15.05 0 0 1 9.95 30.95" fill="none" stroke="url(#dokng-main)" stroke-width="2.45" stroke-linecap="round" filter="url(#dokng-soft)"/><path d="M11.8 15 A15.05 15.05 0 0 1 17.7 9.2" fill="none" stroke="#67e8f9" stroke-width="1.1" stroke-linecap="round" opacity=".5"/><path d="M36.2 33 A15.05 15.05 0 0 1 30.3 38.8" fill="none" stroke="#c4b5fd" stroke-width="1.1" stroke-linecap="round" opacity=".5"/><g filter="url(#dokng-soft)"><circle cx="38.05" cy="17.05" r="2.35" fill="#06b6d4"/><circle cx="9.95" cy="30.95" r="2.35" fill="#8b5cf6"/></g><circle cx="38.05" cy="17.05" r="1" fill="#ecfeff"/><circle cx="9.95" cy="30.95" r="1" fill="#f5f3ff"/><circle cx="17.7" cy="9.2" r=".9" fill="#22d3ee" opacity=".65"/><circle cx="30.3" cy="38.8" r=".9" fill="#a78bfa" opacity=".65"/><path d="M17.2 21.5 C17.2 16 20 14 24 14 C28 14 30.8 16 30.8 21.5" fill="none" stroke="url(#dokng-main)" stroke-width="2.25" stroke-linecap="round"/><path d="M15.6 22 C13.1 22 13.4 26.6 15.3 27.8" fill="none" stroke="url(#dokng-main)" stroke-width="1.45" stroke-linecap="round" opacity=".4"/><path d="M32.4 22 C34.9 22 34.6 26.6 32.7 27.8" fill="none" stroke="url(#dokng-main)" stroke-width="1.45" stroke-linecap="round" opacity=".4"/><circle cx="20.2" cy="22.1" r="1.5" fill="#06b6d4"/><circle cx="20.2" cy="22.1" r=".52" fill="#ffffff" opacity=".75"/><circle cx="27.8" cy="22.1" r="1.5" fill="#8b5cf6"/><circle cx="27.8" cy="22.1" r=".52" fill="#ffffff" opacity=".75"/><ellipse cx="24" cy="28" rx="3.25" ry="2.4" fill="url(#dokng-main)"/><ellipse cx="24" cy="27.35" rx="1.35" ry=".6" fill="#ffffff" opacity=".65"/><circle cx="14.8" cy="12.4" r=".7" fill="#22d3ee" opacity=".55"/><circle cx="33.2" cy="35.6" r=".7" fill="#a78bfa" opacity=".55"/><path d="M9 24h1.8M37.2 24h1.8" stroke="#93c5fd" stroke-width=".8" stroke-linecap="round" opacity=".35"/></svg>`;

icons.dokng = DOKNG_SVG;
iconMetadata.dokng = {
  name: "dokng",
  displayName: "Dokng",
  category: "ai-provider",
  keywords: ["dokng", "gateway", "relay", "claude", "codex", "gemini"],
  defaultColor: "#3b82f6",
};

// ── 模块级微 store：面板开关 ─────────────────────────────────
let panelOpen = false;
const listeners = new Set<() => void>();

function setPanelOpen(next: boolean): void {
  if (panelOpen === next) return;
  panelOpen = next;
  listeners.forEach((l) => l());
}

/** [ccs] 任意位置打开账户面板（按钮/托盘事件/首启逻辑共用）。 */
export function openAccountPanel(): void {
  setPanelOpen(true);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function usePanelOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => panelOpen,
    () => panelOpen,
  );
}

// ── 模块级微 store：列表刷新令牌 ─────────────────────────────
let reloadToken = 0;
const reloadListeners = new Set<() => void>();

function bumpReloadToken(): void {
  reloadToken += 1;
  reloadListeners.forEach((l) => l());
}

function subscribeReload(listener: () => void): () => void {
  reloadListeners.add(listener);
  return () => {
    reloadListeners.delete(listener);
  };
}

function useReloadToken(): number {
  return useSyncExternalStore(
    subscribeReload,
    () => reloadToken,
    () => reloadToken,
  );
}

const FIRST_RUN_KEY = "ccs-account-panel-seen";

type PortalState =
  | { kind: "none" }
  | { kind: "sidebar"; host: HTMLElement; collapsed: boolean }
  | { kind: "fallback" };

function SidebarAccountPortal({ label }: { label: string }) {
  const [portalState, setPortalState] = useState<PortalState>({ kind: "none" });

  useEffect(() => {
    if (typeof document === "undefined") return;
    let slotEl: HTMLSpanElement | null = null;

    const ensureSlot = (): HTMLSpanElement => {
      if (!slotEl) {
        slotEl = document.createElement("span");
        slotEl.setAttribute("data-ccs-account-slot", "true");
        slotEl.style.display = "contents";
      }
      return slotEl;
    };

    const sync = () => {
      const settingsBtn = document.querySelector<HTMLElement>(
        '[data-tour="nav-settings"]',
      );
      if (settingsBtn && settingsBtn.parentElement) {
        const host = ensureSlot();
        if (settingsBtn.nextElementSibling !== host) {
          settingsBtn.after(host);
        }
        const collapsed =
          settingsBtn.classList.contains("w-rail-item") ||
          settingsBtn.parentElement.classList.contains("flex-col");
        setPortalState((prev) =>
          prev.kind === "sidebar" &&
          prev.host === host &&
          prev.collapsed === collapsed
            ? prev
            : { kind: "sidebar", host, collapsed },
        );
        return;
      }

      if (slotEl?.isConnected) {
        slotEl.remove();
      }

      const hasNav = Boolean(document.querySelector("nav"));
      const inSettings = Boolean(
        document.querySelector('nav [role="group"]:not([data-tour="apps"])'),
      );
      const nextKind = hasNav && !inSettings ? "fallback" : "none";
      setPortalState((prev) =>
        prev.kind === nextKind ? prev : { kind: nextKind },
      );
    };

    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "data-tour"],
    });

    return () => {
      observer.disconnect();
      slotEl?.remove();
    };
  }, []);

  if (portalState.kind === "sidebar") {
    if (portalState.collapsed) {
      return createPortal(
        <HoverTip content={label} side="right" disableHoverableContent>
          <button
            type="button"
            onClick={openAccountPanel}
            aria-label={label}
            className="mx-auto flex h-8 w-rail-item shrink-0 items-center justify-center rounded-control transition-colors hover:bg-subtle"
          >
            <span aria-hidden="true" className="relative flex shrink-0 text-fg-2">
              <UserCircle className="h-5 w-5" />
            </span>
          </button>
        </HoverTip>,
        portalState.host,
      );
    }

    return createPortal(
      <button
        type="button"
        onClick={openAccountPanel}
        className={cn(
          "flex h-nav-row min-w-0 flex-auto shrink items-center gap-2 rounded-control px-2 text-start transition-colors hover:bg-subtle",
        )}
      >
        <span aria-hidden="true" className="relative flex shrink-0 text-fg-2">
          <UserCircle className="h-[18px] w-[18px]" />
        </span>
        <span className="min-w-0 flex-1 truncate">{label}</span>
      </button>,
      portalState.host,
    );
  }

  if (portalState.kind === "fallback") {
    return (
      <button
        type="button"
        onClick={openAccountPanel}
        aria-label={label}
        className="fixed bottom-3 start-3 z-40 flex h-8 items-center gap-1.5 rounded-full border border-border bg-surface px-3 text-body text-fg-1 shadow-v7-sm transition-colors hover:bg-subtle"
      >
        <UserCircle className="h-4 w-4 text-fg-2" />
        <span>{label}</span>
      </button>
    );
  }

  return null;
}

/** [ccs] 账户面板挂载点：侧栏入口注入 + Dialog 容器 + 自动弹出策略 + 托盘事件监听。 */
export function CcsAccountMount() {
  const { t } = useTranslation();
  const open = usePanelOpen();
  const reload = useReloadToken();
  const accountLabel = t("account.title", { defaultValue: "账户" });

  useAccountImportDeeplink({
    onOpenPanel: useCallback(() => setPanelOpen(true), []),
    onBound: useCallback(() => bumpReloadToken(), []),
    t,
  });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      let seen = false;
      try {
        seen = window.localStorage.getItem(FIRST_RUN_KEY) === "1";
      } catch {
        seen = true;
      }
      if (!seen) {
        try {
          window.localStorage.setItem(FIRST_RUN_KEY, "1");
        } catch {
          // 忽略写失败
        }
        if (!cancelled) setPanelOpen(true);
        return;
      }
      try {
        const providers = await universalProvidersApi.getAll();
        const hasKey = Object.values(providers).some(
          (p) => p.providerType === "newapi",
        );
        if (!cancelled && !hasKey) setPanelOpen(true);
      } catch {
        // 静默兜底
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;
    void (async () => {
      const { listen } = await import("@tauri-apps/api/event");
      const un = await listen("ccs-open-account", () => {
        setPanelOpen(true);
      });
      if (active) {
        unlisten = un;
      } else {
        un();
      }
    })();
    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  return (
    <>
      <SidebarAccountPortal label={accountLabel} />
      <Dialog open={open} onOpenChange={setPanelOpen}>
        <DialogContent className="w-[640px] max-w-[calc(100vw-2rem)] h-[680px] max-h-[calc(100vh-2rem)] p-0 gap-0 overflow-hidden">
          <AccountPanel
            onClose={() => setPanelOpen(false)}
            reloadToken={reload}
          />
        </DialogContent>
      </Dialog>
    </>
  );
}
