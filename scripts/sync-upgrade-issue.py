#!/usr/bin/env python3
"""Maintain at most one rolling upgrade-alert issue per product and auto-close on recovery."""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys

PRODUCTS = ("cc-switch", "open-code", "infinite-canvas")
LABEL = "patch-conflict"


def gh(*args: str, check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(["gh", *args], check=check, text=True, capture_output=True)


def marker_for(product: str) -> str:
    return f"<!-- dokng-auto-upgrade:{product} -->"


def title_for(product: str, tag: str) -> str:
    return f"[auto-upgrade:{product}] 品牌挂载层需适配上游 {tag}"


def matches_product(issue: dict, product: str) -> bool:
    title = (issue.get("title") or "").strip()
    body = issue.get("body") or ""
    if marker_for(product) in body:
        return True
    if title.startswith(f"[auto-upgrade:{product}]"):
        return True
    lower = title.lower()
    if product == "cc-switch":
        return lower.startswith("cc-switch")
    if product == "open-code":
        return lower.startswith("open-code") or lower.startswith("opencode")
    if product == "infinite-canvas":
        return title.startswith("画布") or "infinite-canvas" in lower
    return False


def render_failure_body(product: str, tag: str, run_url: str) -> str:
    header = f"{marker_for(product)}\n"
    run_line = f"**运行日志**：{run_url}\n" if run_url else ""
    if product == "cc-switch":
        steps = f"""1. 在 `cc-switch/` 下执行 `scripts/update.sh {tag}` 切换基线并自动运行 `scripts/apply-patches.sh --check`。
2. 根据报错锚点调整 `cc-switch/scripts/apply-brand.py` 或 `cc-switch/brand/overlay/`。
3. 提交并推送 `main`；下一次自动升级校验通过后会自动补打 `-ccs.1` 发布标签并自动关闭本 Issue。"""
    elif product == "open-code":
        steps = f"""1. 在 `open-code/` 下执行 `scripts/update.sh {tag}` 切换基线并自动运行 `scripts/apply-patches.sh --check`。
2. 根据报错锚点调整 `open-code/scripts/apply-brand.py` 或 `open-code/brand/overlay/`。
3. 提交并推送 `main`；下一次自动升级校验通过后会自动补打 `-dokng.1` 发布标签并自动关闭本 Issue。"""
    else:
        steps = f"""1. 在 `open-code/` 下执行 `scripts/update-canvas.sh {tag}` 切换画布基线并运行 `scripts/apply-patches.sh --check-canvas`。
2. 根据报错锚点调整 `open-code/brand/canvas/` 或 `open-code/scripts/apply-brand.py` 中的画布锚点。
3. 提交并推送 `main`；下一次画布自动升级校验通过后会自动关闭本 Issue（画布产物随下次 opencode 发布内嵌出包）。"""

    return (
        f"{header}"
        f"上游 `{product}` 发布了 `{tag}`，零补丁挂载校验或云端类型检查未通过，自动升级已安全中止（线上已发版本不受影响）。\n\n"
        f"{run_line}\n"
        f"### 处理步骤（零 `.patch` 架构）\n"
        f"{steps}\n"
    )


def list_open_issues(repo: str) -> list[dict]:
    res = gh(
        "issue",
        "list",
        "--repo",
        repo,
        "--state",
        "open",
        "--label",
        LABEL,
        "--limit",
        "200",
        "--json",
        "number,title,body",
    )
    return json.loads(res.stdout or "[]")


def sync_fail(repo: str, product: str, tag: str, run_url: str) -> None:
    issues = list_open_issues(repo)
    matching = sorted(
        [item for item in issues if matches_product(item, product)],
        key=lambda item: int(item["number"]),
        reverse=True,
    )
    title = title_for(product, tag)
    body = render_failure_body(product, tag, run_url)

    if matching:
        keep = int(matching[0]["number"])
        gh("issue", "edit", str(keep), "--repo", repo, "--title", title, "--body", body)
        print(f"Updated rolling issue #{keep} for {product} ({tag})")
        for stale in matching[1:]:
            num = int(stale["number"])
            gh(
                "issue",
                "close",
                str(num),
                "--repo",
                repo,
                "--comment",
                f"已合并至滚动跟踪 Issue #{keep}（当前待适配版本 `{tag}`）。",
                check=False,
            )
            print(f"Closed duplicate issue #{num}")
        return

    res = gh(
        "issue",
        "create",
        "--repo",
        repo,
        "--label",
        LABEL,
        "--title",
        title,
        "--body",
        body,
    )
    print(f"Created rolling issue for {product} ({tag}): {res.stdout.strip()}")


def sync_resolve(repo: str, product: str, tag: str) -> None:
    issues = list_open_issues(repo)
    matching = sorted(
        [item for item in issues if matches_product(item, product)],
        key=lambda item: int(item["number"]),
    )
    if not matching:
        print(f"No open {LABEL} issues to close for {product}.")
        return
    for item in matching:
        num = int(item["number"])
        gh(
            "issue",
            "close",
            str(num),
            "--repo",
            repo,
            "--comment",
            f"自动升级校验已通过（当前基线 `{tag}`），自动关闭历史告警 Issue。",
        )
        print(f"Closed resolved issue #{num} for {product} ({tag})")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mode", required=True, choices=("fail", "resolve"))
    parser.add_argument("--product", required=True, choices=PRODUCTS)
    parser.add_argument("--tag", required=True)
    parser.add_argument("--run-url", default="")
    parser.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY", ""))
    args = parser.parse_args()

    if not args.repo:
        parser.error("--repo or GITHUB_REPOSITORY is required")

    if args.mode == "fail":
        sync_fail(args.repo, args.product, args.tag, args.run_url)
    else:
        sync_resolve(args.repo, args.product, args.tag)
    return 0


if __name__ == "__main__":
    sys.exit(main())
