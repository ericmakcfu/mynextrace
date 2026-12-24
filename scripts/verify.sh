#!/usr/bin/env bash
set -euo pipefail

RUN_INTEGRATION=0
RUN_BUILD=0
RUN_E2E=0

for arg in "$@"; do
  case "$arg" in
    --integration) RUN_INTEGRATION=1 ;;
    --build) RUN_BUILD=1 ;;
    --e2e) RUN_E2E=1 ;;
    -h|--help)
      echo "Usage: $0 [--integration] [--build] [--e2e]"
      exit 0
      ;;
    *)
      echo "Unknown flag: $arg" >&2
      exit 1
      ;;
  esac
done

echo "==> Running fast verification checks"
# Stage B: wire lint, typecheck, schema validation, and unit tests here.

# Stage B (Frontend): uncomment once UI files exist
# if command -v npx >/dev/null 2>&1; then
#   npx --yes impeccable detect --changed
# fi

if [ "$RUN_INTEGRATION" -eq 1 ]; then
  echo "==> Running integration checks"
  # Stage B: wire pipeline integration checks here.
fi

if [ "$RUN_BUILD" -eq 1 ]; then
  echo "==> Running build check"
  # Stage B: wire static site production build here.
fi

if [ "$RUN_E2E" -eq 1 ]; then
  echo "==> Running E2E checks"
  # Stage B: wire Playwright E2E tests here.
fi

echo "==> Verification passed"
