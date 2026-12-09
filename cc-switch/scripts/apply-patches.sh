#!/usr/bin/env bash
# Thin CLI compatibility wrapper around scripts/apply-brand.py (zero .patch files).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

case "${1:-}" in
  -h|--help)
    cat <<'USAGE'
Usage:
  scripts/apply-patches.sh              Apply brand layer (overlay + hooks + i18n + updater) to upstream/
  scripts/apply-patches.sh --preflight  Validate brand assets without touching upstream/
  scripts/apply-patches.sh --check      Test brand layer in a temporary worktree at BASE_SHA
USAGE
    exit 0
    ;;
  --preflight)
    exec python3 "$SCRIPT_DIR/apply-brand.py" --preflight
    ;;
  --check|--check-3way)
    exec python3 "$SCRIPT_DIR/apply-brand.py" --check
    ;;
  "")
    exec python3 "$SCRIPT_DIR/apply-brand.py"
    ;;
  *)
    echo "[apply-patches] Unknown argument: $1" >&2
    exit 1
    ;;
esac
