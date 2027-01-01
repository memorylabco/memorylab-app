#!/usr/bin/env bash
# A job the last one doesn't need could fail without holding a pull request or a batch.
set -euo pipefail
workflow=${1:-$(dirname "$0")/../workflows/ci.yml}

jobs=$(awk '/^jobs:/ { on = 1; next } on && /^  [A-Za-z0-9_-]+:$/ { gsub(/[ :]/, ""); print }' "$workflow" | grep -vx ci_passed | sort)
needed=$(awk '/^  ci_passed:$/ { on = 1 } on && /^    needs: \[/ { gsub(/^    needs: \[|\]$|,/, " "); print; exit }' "$workflow" | tr -s ' ' '\n' | grep . | sort || true)

if [ "$jobs" != "$needed" ]; then
  echo "FAIL CI passed needs every other job. The jobs, and those it needs:"
  diff <(echo "$jobs") <(echo "$needed") || true
  exit 1
fi
echo 'CI passed needs every other job'
