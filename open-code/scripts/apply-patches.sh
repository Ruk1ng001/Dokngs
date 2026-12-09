#!/usr/bin/env bash
# Thin CLI compatibility wrapper around scripts/apply-brand.py (zero .patch files).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

case "${1:-}" in
  -h|--help)
    cat <<'USAGE'
Usage:
  scripts/apply-patches.sh                 Apply zero-patch brand layer to opencode/
  scripts/apply-patches.sh --preflight     Validate brand assets without touching submodules
  scripts/apply-patches.sh --check         Test brand layer in a temporary worktree + check canvas anchors
  scripts/apply-patches.sh --check-canvas  Validate infinite-canvas wrapper anchors only
USAGE
    exit 0
    ;;
  --preflight)
    exec python3 "$SCRIPT_DIR/apply-brand.py" --preflight
    ;;
  --check|--check-3way)
    exec python3 "$SCRIPT_DIR/apply-brand.py" --check
    ;;
  --check-canvas)
    exec python3 "$SCRIPT_DIR/apply-brand.py" --check-canvas
    ;;
  "")
    exec python3 "$SCRIPT_DIR/apply-brand.py"
    ;;
  *)
    echo "[apply-patches] Unknown argument: $1" >&2
    exit 1
    ;;
esac
