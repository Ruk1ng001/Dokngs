"""Unit tests for rolling issue alert & auto-close synchronization."""

import importlib.util
import json
import subprocess
import unittest
from pathlib import Path
from unittest.mock import patch

HERE = Path(__file__).resolve().parent


def load_sync_module():
    spec = importlib.util.spec_from_file_location("sync_upgrade_issue", HERE / "sync-upgrade-issue.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


sync_mod = load_sync_module()


class SyncUpgradeIssueTests(unittest.TestCase):
    def test_fail_creates_single_issue_when_none_open(self):
        calls = []

        def fake_gh(*args, check=True):
            calls.append(args)
            if args[:2] == ("issue", "list"):
                return subprocess.CompletedProcess(["gh", *args], 0, "[]", "")
            if args[:2] == ("issue", "create"):
                return subprocess.CompletedProcess(["gh", *args], 0, "https://github.com/o/r/issues/80\n", "")
            raise AssertionError(f"Unexpected gh call: {args}")

        with patch.object(sync_mod, "gh", fake_gh):
            sync_mod.sync_fail("o/r", "cc-switch", "v4.0.52", "https://github.com/o/r/actions/runs/1")

        creates = [c for c in calls if c[:2] == ("issue", "create")]
        self.assertEqual(len(creates), 1)
        self.assertTrue(any("[auto-upgrade:cc-switch]" in a for a in creates[0]))

    def test_fail_updates_newest_and_closes_older_duplicates_only_for_same_product(self):
        open_issues = [
            {"number": 71, "title": "open-code 品牌补丁需 rebase 到上游 v2.4.4", "body": ""},
            {"number": 74, "title": "cc-switch 品牌补丁需 rebase 到上游 v4.0.49", "body": ""},
            {"number": 77, "title": "cc-switch 品牌补丁需 rebase 到上游 v4.0.51", "body": ""},
        ]
        calls = []

        def fake_gh(*args, check=True):
            calls.append(args)
            if args[:2] == ("issue", "list"):
                return subprocess.CompletedProcess(["gh", *args], 0, json.dumps(open_issues), "")
            return subprocess.CompletedProcess(["gh", *args], 0, "", "")

        with patch.object(sync_mod, "gh", fake_gh):
            sync_mod.sync_fail("o/r", "cc-switch", "v4.0.52", "https://github.com/o/r/actions/runs/2")

        edits = [c for c in calls if c[:2] == ("issue", "edit")]
        closes = [c for c in calls if c[:2] == ("issue", "close")]
        self.assertEqual(len(edits), 1)
        self.assertEqual(edits[0][2], "77")
        self.assertEqual([c[2] for c in closes], ["74"])

    def test_resolve_closes_all_matching_legacy_and_rolling_issues(self):
        open_issues = [
            {"number": 64, "title": "画布品牌补丁需 rebase 到上游 v1.0.0", "body": ""},
            {"number": 72, "title": "open-code 品牌补丁需 rebase 到上游 v2.4.5", "body": ""},
            {
                "number": 76,
                "title": "[auto-upgrade:open-code] 品牌挂载层需适配上游 v2.4.6",
                "body": "<!-- dokng-auto-upgrade:open-code -->\n...",
            },
        ]
        calls = []

        def fake_gh(*args, check=True):
            calls.append(args)
            if args[:2] == ("issue", "list"):
                return subprocess.CompletedProcess(["gh", *args], 0, json.dumps(open_issues), "")
            return subprocess.CompletedProcess(["gh", *args], 0, "", "")

        with patch.object(sync_mod, "gh", fake_gh):
            sync_mod.sync_resolve("o/r", "open-code", "v2.4.6")

        closes = [c[2] for c in calls if c[:2] == ("issue", "close")]
        self.assertEqual(closes, ["72", "76"])


if __name__ == "__main__":
    unittest.main()
