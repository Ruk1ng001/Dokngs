#!/usr/bin/env python3
"""Zero-patch brand applier for cc-switch.

Copies brand/overlay/, applies 3 minimal anchor hooks (lib.rs, tray.rs, main.tsx),
merges brand/i18n/, and injects brand/updater.conf.json.
"""

from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent
BRAND_DIR = PROJECT_ROOT / "brand"
OVERLAY_DIR = BRAND_DIR / "overlay"
I18N_DIR = BRAND_DIR / "i18n"
UPDATER_CONF = BRAND_DIR / "updater.conf.json"
BASE_SHA_FILE = BRAND_DIR / "BASE_SHA"
DEFAULT_TARGET = PROJECT_ROOT / "upstream"


def fail(msg: str) -> None:
    print(f"[apply-brand] ERROR: {msg}", file=sys.stderr)
    raise SystemExit(1)


def preflight() -> None:
    for required in (
        OVERLAY_DIR / "src-tauri/src/ccs_account/mod.rs",
        OVERLAY_DIR / "src-tauri/src/ccs_account/commands.rs",
        OVERLAY_DIR / "src-tauri/src/ccs_account/services.rs",
        OVERLAY_DIR / "src-tauri/src/ccs_account/deeplink.rs",
        OVERLAY_DIR / "src-tauri/src/tray/ccs_account.rs",
        OVERLAY_DIR / "src/components/account/CcsAccountMount.tsx",
        UPDATER_CONF,
        BASE_SHA_FILE,
    ):
        if not required.is_file():
            fail(f"Missing required brand file: {required}")

    json.loads(UPDATER_CONF.read_text(encoding="utf-8"))
    i18n_files = sorted(I18N_DIR.glob("account.*.json"))
    if not i18n_files:
        fail(f"No account.*.json files found in {I18N_DIR}")
    for f in i18n_files:
        json.loads(f.read_text(encoding="utf-8"))


def copy_overlay(target: Path) -> None:
    for src in OVERLAY_DIR.rglob("*"):
        if src.is_dir():
            continue
        rel = src.relative_to(OVERLAY_DIR)
        dst = target / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src, dst)


def hook_lib_rs(target: Path) -> None:
    path = target / "src-tauri/src/lib.rs"
    if not path.is_file():
        fail(f"Target file missing: {path}")
    text = path.read_text(encoding="utf-8")

    if "mod ccs_account;" not in text:
        text = text.rstrip() + "\n\nmod ccs_account;\n"

    if "ccs_account::deeplink::try_handle_account_deeplink" not in text:
        deeplink_pat = re.compile(
            r"(fn\s+handle_deeplink_url\s*\([^)]*\)\s*->\s*bool\s*\{)",
            re.DOTALL,
        )
        text, count = deeplink_pat.subn(
            r'\1\n    if crate::ccs_account::deeplink::try_handle_account_deeplink(app, url_str, focus_main_window) {\n        log::info!("✓ [ccs] 账户导入深链接已处理（来源 {source}）");\n        return true;\n    }',
            text,
            count=1,
        )
        if count != 1:
            fail("Could not hook fn handle_deeplink_url in src-tauri/src/lib.rs")

    if "ccs_account::commands::get_account_profile" not in text:
        handler_pat = re.compile(r"(tauri::generate_handler!\[\s*)")
        text, count = handler_pat.subn(
            r"\1ccs_account::commands::get_account_profile,\n            ccs_account::commands::get_account_models,\n            ccs_account::deeplink::take_pending_account_import,\n            ",
            text,
            count=1,
        )
        if count != 1:
            fail("Could not hook tauri::generate_handler! in src-tauri/src/lib.rs")

    path.write_text(text, encoding="utf-8")


def hook_tray_rs(target: Path) -> None:
    path = target / "src-tauri/src/tray.rs"
    if not path.is_file():
        fail(f"Target file missing: {path}")
    text = path.read_text(encoding="utf-8")

    if "mod ccs_account;" not in text:
        text = text.rstrip() + "\n\nmod ccs_account;\n"

    if "ccs_account::extend_menu(" not in text:
        collect_pat = re.compile(
            r"let\s+(?:mut\s+)?entries\s*=\s*build_menu_model\((?P<args>[^;]+)\);",
            re.DOTALL,
        )
        text, count = collect_pat.subn(
            r"let mut entries = build_menu_model(\g<args>);\n    ccs_account::extend_menu(&mut entries, &tray_language());",
            text,
            count=1,
        )
        if count != 1:
            # Fallback if upstream builds menu without collect_model wrapper
            ret_pat = re.compile(
                r"(fn\s+build_menu_model\b[\s\S]*?)(\n    menu\n\})",
                re.DOTALL,
            )
            text, count = ret_pat.subn(
                r"\1\n    ccs_account::extend_menu(&mut menu, &tray_language());\2",
                text,
                count=1,
            )
            if count != 1:
                fail("Could not hook menu builder in src-tauri/src/tray.rs")

    if "ccs_account::handle_event(" not in text:
        event_pat = re.compile(
            r"(pub\s+fn\s+handle_tray_menu_event\s*\(\s*app\s*:\s*&tauri::AppHandle\s*,\s*event_id\s*:\s*&str\s*\)\s*\{)"
        )
        text, count = event_pat.subn(
            r"\1\n    if ccs_account::handle_event(app, event_id) {\n        return;\n    }",
            text,
            count=1,
        )
        if count != 1:
            fail("Could not hook handle_tray_menu_event in src-tauri/src/tray.rs")

    path.write_text(text, encoding="utf-8")


def hook_main_tsx(target: Path) -> None:
    path = target / "src/main.tsx"
    if not path.is_file():
        fail(f"Target file missing: {path}")
    text = path.read_text(encoding="utf-8")

    import_stmt = 'import { CcsAccountMount } from "@/components/account/CcsAccountMount";'
    if import_stmt not in text:
        app_import_pat = re.compile(r'^(import\s+App\s+from\s+["\']\.\/App["\'];?\s*)$', re.MULTILINE)
        text, count = app_import_pat.subn(rf"\1\n{import_stmt}\n", text, count=1)
        if count != 1:
            fail("Could not hook App import in src/main.tsx")

    if "<CcsAccountMount />" not in text:
        app_jsx_pat = re.compile(r"<App\s*/>")
        matches = list(app_jsx_pat.finditer(text))
        if len(matches) != 1:
            fail(f"Expected exactly 1 <App /> in src/main.tsx, found {len(matches)}")
        text = app_jsx_pat.sub("<><App /><CcsAccountMount /></>", text, count=1)

    path.write_text(text, encoding="utf-8")


def apply_to_target(target: Path) -> None:
    preflight()
    copy_overlay(target)
    hook_lib_rs(target)
    hook_tray_rs(target)
    hook_main_tsx(target)

    subprocess.run(
        [
            sys.executable,
            str(SCRIPT_DIR / "merge-i18n.py"),
            "--brand-dir",
            str(I18N_DIR),
            "--locales-dir",
            str(target / "src/i18n/locales"),
        ],
        check=True,
    )
    subprocess.run(
        [
            sys.executable,
            str(SCRIPT_DIR / "inject-updater.py"),
            "--conf",
            str(UPDATER_CONF),
            "--target",
            str(target / "src-tauri/tauri.conf.json"),
        ],
        check=True,
    )


def run_check(repo: Path) -> None:
    preflight()
    base_sha = BASE_SHA_FILE.read_text(encoding="utf-8").strip()
    if not base_sha:
        fail(f"Empty BASE_SHA in {BASE_SHA_FILE}")
    head_sha = subprocess.check_output(["git", "-C", str(repo), "rev-parse", "HEAD"], text=True).strip()
    ref = head_sha or base_sha

    wt = Path(tempfile.mkdtemp(prefix="ccs-brand-check."))
    try:
        subprocess.run(
            ["git", "-C", str(repo), "worktree", "add", "--detach", str(wt), ref],
            check=True,
            capture_output=True,
            text=True,
        )
        apply_to_target(wt)
        apply_to_target(wt)
        print(f"[apply-brand] check OK on {ref[:12]}")
    finally:
        subprocess.run(
            ["git", "-C", str(repo), "worktree", "remove", "--force", str(wt)],
            check=False,
            capture_output=True,
        )
        shutil.rmtree(wt, ignore_errors=True)


def main() -> None:
    parser = argparse.ArgumentParser(description="Apply cc-switch brand layer without .patch files.")
    parser.add_argument("--preflight", action="store_true", help="Validate brand inputs without touching target")
    parser.add_argument("--check", action="store_true", help="Verify brand application on a detached worktree at BASE_SHA")
    parser.add_argument("--target", type=Path, default=DEFAULT_TARGET, help="Target upstream checkout directory")
    args = parser.parse_args()

    if args.preflight:
        preflight()
        print("[apply-brand] preflight OK")
        return

    if args.check:
        run_check(args.target)
        return

    target = args.target.resolve()
    apply_to_target(target)
    print(f"[apply-brand] applied brand layer to {target}")


if __name__ == "__main__":
    main()
