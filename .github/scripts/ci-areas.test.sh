#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

failures=0

check() {
  local name=$1 expected=$2 actual=$3
  if [ "$actual" != "$expected" ]; then
    echo "FAIL $name: expected '$expected', got '$actual'"
    failures=$((failures + 1))
  fi
}

jobs_for() {
  local event=$1
  shift
  printf '%s\n' "$@" | ./ci-areas.sh "$event" | grep -E '^(web_v2|extension|mobile|website)=' | tr '\n' ' ' | sed 's/ $//'
}

every_browser_for() {
  local event=$1
  shift
  printf '%s\n' "$@" | ./ci-areas.sh "$event" | sed -n 's/^web_v2_every_browser=//p'
}

expect() {
  local name=$1 expected=$2
  shift 2
  check "$name" "$expected" "$(jobs_for pull_request "$@")"
}

expect_every_browser() {
  local name=$1 expected=$2
  shift 2
  check "every browser for $name" "$expected" "$(every_browser_for pull_request "$@")"
}

expect 'nothing changed' 'web_v2=false extension=false mobile=false website=false'
expect 'docs and agent instructions' 'web_v2=false extension=false mobile=false website=false' \
  docs/notes/a-finding.md AGENTS.md .claude/rules/testing.md
expect 'a deploy workflow' 'web_v2=false extension=false mobile=false website=false' .github/workflows/deploy-production.yml
expect 'a phone screen' 'web_v2=false extension=false mobile=true website=false' ux/mobileapp/src/app/capture.tsx
expect "the phone's editor extensions" 'web_v2=false extension=false mobile=true website=false' ux/mobileapp/editor-web/extensions/noteContent.js
expect 'phone dependencies' 'web_v2=false extension=false mobile=true website=false' ux/mobileapp/package.json
expect 'the phone Babel config' 'web_v2=false extension=false mobile=true website=false' ux/mobileapp/babel.config.js
expect 'storage' 'web_v2=true extension=false mobile=true website=false' ux/storage/src/content.ts
expect 'the sync client' 'web_v2=true extension=false mobile=true website=false' ux/storage/src/sync.ts
expect 'migrations' 'web_v2=true extension=false mobile=true website=false' ux/storage/drizzle/0001_sync_checkpoints.sql
expect 'storage dependencies' 'web_v2=true extension=false mobile=true website=false' ux/storage/package.json
expect 'the agent' 'web_v2=true extension=false mobile=true website=false' ux/agent/src/agent.ts
expect "the agent's Hermes check" 'web_v2=true extension=false mobile=true website=false' ux/agent/hermes/turn.ts
expect 'agent dependencies' 'web_v2=true extension=false mobile=true website=false' ux/agent/package.json
expect 'web app v2' 'web_v2=true extension=true mobile=false website=false' ux/webapp-v2/src/components/Button.tsx
expect "v2's sync" 'web_v2=true extension=true mobile=false website=false' ux/webapp-v2/src/sync/workerSync.ts
expect 'web app v2 dependencies' 'web_v2=true extension=true mobile=false website=false' ux/webapp-v2/package.json
expect 'the Chrome extension' 'web_v2=false extension=true mobile=false website=false' ux/extension/src/background.ts
expect 'the website' 'web_v2=false extension=false mobile=false website=true' ux/website/src/pages/index.astro
expect "the website's copy of v1's components" 'web_v2=false extension=false mobile=false website=true' ux/website/src/v1/revision/RevisionCore.jsx
expect 'core' 'web_v2=true extension=true mobile=true website=true' ux/core/src/index.ts
expect 'a fixture in core' 'web_v2=true extension=true mobile=true website=true' ux/core/fixtures/captured-note/stored.json
expect 'the root package' 'web_v2=true extension=true mobile=true website=true' package.json
expect 'the lockfile' 'web_v2=true extension=true mobile=true website=true' package-lock.json
expect 'the CI workflow' 'web_v2=true extension=true mobile=true website=true' .github/workflows/ci.yml
expect 'the CI scripts' 'web_v2=true extension=true mobile=true website=true' .github/scripts/ci-areas.sh
expect 'a file named like the root package, deeper down' 'web_v2=false extension=false mobile=false website=false' docs/package.json
expect 'a phone screen and the website' 'web_v2=false extension=false mobile=true website=true' \
  ux/mobileapp/src/app/capture.tsx ux/website/src/pages/index.astro
expect 'a file moved from the phone into storage, listed as its deletion and addition' 'web_v2=true extension=false mobile=true website=false' \
  ux/mobileapp/src/sync/sync.ts ux/storage/src/sync.ts
expect 'a file moved from core to the website, listed as its deletion and addition' 'web_v2=true extension=true mobile=true website=true' \
  ux/core/src/deckColors.ts ux/website/src/deckColors.ts

expect_every_browser 'a v2 screen' false ux/webapp-v2/src/notes/NoteScreen.tsx
expect_every_browser "a v2 screen's unit test" false ux/webapp-v2/src/notes/NoteScreen.test.tsx
expect_every_browser 'core outside sync' false ux/core/src/fsrs.ts
expect_every_browser 'the agent' false ux/agent/src/agent.ts
expect_every_browser "v2's storage worker" true ux/webapp-v2/src/storage/worker.ts
expect_every_browser "v2's storage harness" true ux/webapp-v2/src/storage/harness/app.tsx
expect_every_browser "v2's service worker" true ux/webapp-v2/src/offline/serviceWorker.ts
expect_every_browser "v2's sync" true ux/webapp-v2/src/sync/workerSync.ts
expect_every_browser 'storage' true ux/storage/src/content.ts
expect_every_browser "core's sync models" true ux/core/src/syncConflicts.ts
expect_every_browser "v2's screens for storage, whose private-window tests skip Chromium" true \
  ux/webapp-v2/src/storageScreens/NoStorageBanner.tsx
expect_every_browser "v2's drafts, which a tab holds by a Web Lock" true ux/webapp-v2/src/notes/drafts.tsx
expect_every_browser "a screen's browser test" true ux/webapp-v2/src/quiz/browser/quiz.browser.ts
expect_every_browser 'a browser test outside a browser folder' true ux/webapp-v2/src/pages/extract/extract.browser.ts
expect_every_browser "a browser test's helper" true ux/webapp-v2/src/studyAi/browser/fakeAiRoute.ts
expect_every_browser "a browser test's helper in v2's own browser folder" true ux/webapp-v2/src/browser/fixtures.ts
expect_every_browser "the browser tests' config" true ux/webapp-v2/playwright.config.ts
expect_every_browser "v2's build config, which bundles the storage worker" true ux/webapp-v2/vite.config.ts
expect_every_browser "v2's Static Web Apps config" true \
  ux/webapp-v2/staticwebapp.config.json
expect_every_browser "the content API address production's build names in its policy" true ux/webapp-v2/.env.production
expect_every_browser "the content API address staging's build names in its policy" true ux/webapp-v2/.env.staging
expect_every_browser "the dev server's settings" false ux/webapp-v2/.env.development
expect_every_browser 'web app v2 dependencies' true ux/webapp-v2/package.json
expect_every_browser 'the root package' true package.json
expect_every_browser 'the lockfile' true package-lock.json
expect_every_browser 'the CI workflow' true .github/workflows/ci.yml
expect_every_browser 'the CI scripts' true .github/scripts/ci-areas.sh
expect_every_browser 'a v2 screen and storage' true ux/webapp-v2/src/notes/NoteScreen.tsx ux/storage/src/content.ts

check 'jobs for a merge queue batch with a phone screen' 'web_v2=false extension=false mobile=true website=false' \
  "$(jobs_for merge_group ux/mobileapp/src/app/capture.tsx)"
check 'jobs for a merge queue batch with a phone screen and the website' 'web_v2=false extension=false mobile=true website=true' \
  "$(jobs_for merge_group ux/mobileapp/src/app/capture.tsx ux/website/src/pages/index.astro)"
check 'every browser for a merge queue batch with a v2 screen' false "$(every_browser_for merge_group ux/webapp-v2/src/notes/NoteScreen.tsx)"
check "every browser for a merge queue batch with v2's sync" true "$(every_browser_for merge_group ux/webapp-v2/src/sync/workerSync.ts)"

for event in push workflow_dispatch; do
  check "jobs for a $event" 'web_v2=true extension=true mobile=true website=true' "$(jobs_for $event ux/webapp-v2/src/notes/NoteScreen.tsx)"
  check "every browser for a $event" true "$(every_browser_for $event ux/webapp-v2/src/notes/NoteScreen.tsx)"
done

if [ "$failures" -gt 0 ]; then
  echo "$failures case(s) failed"
  exit 1
fi
echo 'All area cases pass'
