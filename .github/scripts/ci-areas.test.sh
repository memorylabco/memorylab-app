#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

failures=0

expect() {
  local name=$1 expected=$2
  shift 2
  local actual
  actual=$(printf '%s\n' "$@" | ./ci-areas.sh | tr '\n' ' ' | sed 's/ $//')
  if [ "$actual" != "$expected" ]; then
    echo "FAIL $name: expected '$expected', got '$actual'"
    failures=$((failures + 1))
  fi
}

expect 'nothing changed' 'web_v2=false mobile=false website=false'
expect 'docs and agent instructions' 'web_v2=false mobile=false website=false' \
  docs/notes/a-finding.md AGENTS.md .claude/rules/testing.md
expect 'a deploy workflow' 'web_v2=false mobile=false website=false' .github/workflows/deploy-production.yml
expect 'a phone screen' 'web_v2=false mobile=true website=false' ux/mobileapp/src/app/capture.tsx
expect "the phone's editor extensions" 'web_v2=false mobile=true website=false' ux/mobileapp/editor-web/extensions/noteContent.js
expect 'phone dependencies' 'web_v2=false mobile=true website=false' ux/mobileapp/package.json
expect 'the phone Babel config' 'web_v2=false mobile=true website=false' ux/mobileapp/babel.config.js
expect 'storage' 'web_v2=true mobile=true website=false' ux/storage/src/content.ts
expect 'the sync client' 'web_v2=true mobile=true website=false' ux/storage/src/sync.ts
expect 'migrations' 'web_v2=true mobile=true website=false' ux/storage/drizzle/0001_sync_checkpoints.sql
expect 'storage dependencies' 'web_v2=true mobile=true website=false' ux/storage/package.json
expect 'web app v2' 'web_v2=true mobile=false website=false' ux/webapp-v2/src/components/Button.tsx
expect "v2's sync" 'web_v2=true mobile=false website=false' ux/webapp-v2/src/sync/workerSync.ts
expect 'web app v2 dependencies' 'web_v2=true mobile=false website=false' ux/webapp-v2/package.json
expect 'the website' 'web_v2=false mobile=false website=true' ux/website/src/pages/index.astro
expect "the website's copy of v1's components" 'web_v2=false mobile=false website=true' ux/website/src/v1/revision/RevisionCore.jsx
expect 'core' 'web_v2=true mobile=true website=true' ux/core/src/index.ts
expect 'a fixture in core' 'web_v2=true mobile=true website=true' ux/core/fixtures/captured-note/stored.json
expect 'the root package' 'web_v2=true mobile=true website=true' package.json
expect 'the lockfile' 'web_v2=true mobile=true website=true' package-lock.json
expect 'the CI workflow' 'web_v2=true mobile=true website=true' .github/workflows/ci.yml
expect 'the CI scripts' 'web_v2=true mobile=true website=true' .github/scripts/ci-areas.sh
expect 'a file named like the root package, deeper down' 'web_v2=false mobile=false website=false' docs/package.json
expect 'a phone screen and the website' 'web_v2=false mobile=true website=true' \
  ux/mobileapp/src/app/capture.tsx ux/website/src/pages/index.astro
expect 'a file moved from the phone into storage, listed as its deletion and addition' 'web_v2=true mobile=true website=false' \
  ux/mobileapp/src/sync/sync.ts ux/storage/src/sync.ts
expect 'a file moved from core to the website, listed as its deletion and addition' 'web_v2=true mobile=true website=true' \
  ux/core/src/deckColors.ts ux/website/src/deckColors.ts

if [ "$failures" -gt 0 ]; then
  echo "$failures case(s) failed"
  exit 1
fi
echo 'All area cases pass'
