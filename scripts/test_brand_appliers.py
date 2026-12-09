"""Regression tests for zero-patch brand appliers (works with or without initialized submodules)."""

import importlib.util
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parent.parent
CCS_SCRIPT = REPO_ROOT / "cc-switch/scripts/apply-brand.py"
OC_SCRIPT = REPO_ROOT / "open-code/scripts/apply-brand.py"


def load_module(name: str, path: Path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class ZeroPatchArchitectureTests(unittest.TestCase):
    def test_zero_patch_files_in_repo_brand_dirs(self):
        patch_files = list((REPO_ROOT / "cc-switch/brand").rglob("*.patch")) + list(
            (REPO_ROOT / "open-code/brand").rglob("*.patch")
        )
        self.assertEqual(patch_files, [], f"Unexpected .patch files remaining: {patch_files}")

    def test_cc_switch_preflight_and_synthetic_hooks_idempotent(self):
        res = subprocess.run([sys.executable, str(CCS_SCRIPT), "--preflight"], capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stderr)

        ccs = load_module("ccs_apply_brand", CCS_SCRIPT)
        with tempfile.TemporaryDirectory(prefix="ccs-synth-") as tmp:
            root = Path(tmp)
            (root / "src-tauri/src").mkdir(parents=True)
            (root / "src").mkdir(parents=True)
            (root / "src-tauri/src/lib.rs").write_text(
                "fn handle_deeplink_url(app: &tauri::AppHandle, url_str: &str, focus_main_window: bool, source: &str) -> bool {\n    false\n}\n"
                "pub fn run() {\n    let _ = tauri::generate_handler![foo_cmd];\n}\n",
                encoding="utf-8",
            )
            (root / "src-tauri/src/tray.rs").write_text(
                "fn collect_model() {\n    let entries = build_menu_model(state);\n}\n"
                "pub fn handle_tray_menu_event(app: &tauri::AppHandle, event_id: &str) {\n}\n",
                encoding="utf-8",
            )
            (root / "src/main.tsx").write_text(
                'import App from "./App";\nexport const root = <App />;\n',
                encoding="utf-8",
            )
            ccs.hook_lib_rs(root)
            ccs.hook_tray_rs(root)
            ccs.hook_main_tsx(root)
            first_lib = (root / "src-tauri/src/lib.rs").read_text(encoding="utf-8")
            first_tray = (root / "src-tauri/src/tray.rs").read_text(encoding="utf-8")
            first_main = (root / "src/main.tsx").read_text(encoding="utf-8")

            # Idempotency check
            ccs.hook_lib_rs(root)
            ccs.hook_tray_rs(root)
            ccs.hook_main_tsx(root)
            self.assertEqual(first_lib, (root / "src-tauri/src/lib.rs").read_text(encoding="utf-8"))
            self.assertEqual(first_tray, (root / "src-tauri/src/tray.rs").read_text(encoding="utf-8"))
            self.assertEqual(first_main, (root / "src/main.tsx").read_text(encoding="utf-8"))

    def test_open_code_preflight_and_synthetic_canvas_check(self):
        res = subprocess.run([sys.executable, str(OC_SCRIPT), "--preflight"], capture_output=True, text=True)
        self.assertEqual(res.returncode, 0, res.stderr)

        oc = load_module("oc_apply_brand", OC_SCRIPT)
        with tempfile.TemporaryDirectory(prefix="canvas-synth-") as tmp:
            croot = Path(tmp)
            fixtures = {
                "packages/workbench/vite.ts": "export function workbenchViteConfig() {}",
                "apps/web/src/router.tsx": "createBrowserRouter([])",
                "apps/web/src/bootstrap.tsx": "createRoot(el)",
                "packages/workbench/src/services/channels/browser.ts": "export function createBrowserChannels() {}",
                "packages/workbench/src/services/api/models/browser.ts": "export function createBrowserModels() {}",
                "packages/workbench/src/services/storage/browser.ts": "export function createBrowserStorage() {}",
                "packages/workbench/src/stores/use-config-store.ts": "export const useConfigStore = {}",
                "packages/workbench/src/stores/canvas/use-canvas-store.ts": "export const useCanvasStore = {}",
                "packages/workbench/src/services/api/prompt-source-runtime.ts": "absoluteUrl(source.url, x)",
            }
            for rel, content in fixtures.items():
                fp = croot / rel
                fp.parent.mkdir(parents=True, exist_ok=True)
                fp.write_text(content, encoding="utf-8")
            oc.check_canvas_anchors(croot)

    def test_submodules_worktree_check_when_initialized(self):
        ccs_git = REPO_ROOT / "cc-switch/upstream/.git"
        if ccs_git.exists():
            res = subprocess.run([sys.executable, str(CCS_SCRIPT), "--check"], capture_output=True, text=True)
            self.assertEqual(res.returncode, 0, res.stderr)

        oc_git = REPO_ROOT / "open-code/opencode/.git"
        if oc_git.exists():
            res = subprocess.run([sys.executable, str(OC_SCRIPT), "--check"], capture_output=True, text=True)
            self.assertEqual(res.returncode, 0, res.stderr)


if __name__ == "__main__":
    unittest.main()
