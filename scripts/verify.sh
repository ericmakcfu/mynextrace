#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" >/dev/null 2>&1 && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." >/dev/null 2>&1 && pwd)"
cd "${REPO_ROOT}"

RUN_INTEGRATION=0
RUN_BUILD=0
RUN_E2E=0

usage() {
  echo "Usage: $0 [--integration] [--build] [--e2e]"
}

for arg in "$@"; do
  case "$arg" in
    --integration) RUN_INTEGRATION=1 ;;
    --build) RUN_BUILD=1 ;;
    --e2e) RUN_E2E=1 ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "Unknown flag: $arg" >&2
      usage >&2
      exit 1
      ;;
  esac
done

if ! command -v pnpm >/dev/null 2>&1; then
  echo "Error: pnpm is required but was not found on PATH." >&2
  exit 1
fi

echo "==> Running fast verification checks (typecheck, lint, tests, canonical dataset)"
pnpm typecheck
pnpm lint
pnpm test
pnpm pipeline:check

if [ "$RUN_INTEGRATION" -eq 1 ]; then
  echo "==> Running integration checks"
  echo "Pipeline merge and CLI integration checks are covered by the Vitest suite (pnpm test)."
fi

if [ "$RUN_BUILD" -eq 1 ]; then
  echo "==> Running build check"
  pnpm build
fi

if [ "$RUN_E2E" -eq 1 ]; then
  echo "==> Running E2E checks"
  if [ ! -f "apps/web/dist/index.html" ]; then
    echo "==> Build output missing; building web app before E2E"
    pnpm build
  fi
  pnpm e2e
fi

echo "==> Verification passed"
