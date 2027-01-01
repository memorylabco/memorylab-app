#!/usr/bin/env bash
# Run after building ux/webapp-v2 for a mode, before uploading dist. Deploy to production runs the workflow from its
# branch, which can build an older commit, so this stops a build that isn't what the mode's target must serve.
set -euo pipefail

mode=${1:?usage: webapp-dist.sh <production|staging>}
app=${WEBAPP_DIR:-ux/webapp-v2}
dist=$app/dist

fail() {
  echo "::error::$1"
  exit 1
}

[ -f "$dist/staticwebapp.config.json" ] || fail "This commit's $mode build has no staticwebapp.config.json. Deploy a commit whose build writes it."

# A browser that can't fetch /sw.js keeps the service worker it has, which then can't be updated or switched off.
[ -f "$dist/sw.js" ] || fail "This commit's $mode build has no sw.js. Deploy a commit whose build writes it."

if [ "$mode" != production ]; then
  api=$(sed -n 's/^VITE_CONTENT_API_URL=//p' "$app/.env.$mode" 2> /dev/null || true)
  [ -n "$api" ] || fail "This commit has no VITE_CONTENT_API_URL in $app/.env.$mode."
  grep -rqF "$api" "$dist" || fail "This commit's $mode build doesn't call $api."
  if grep -rqF 'https://sync.memorylab.co' "$dist"; then
    fail "This commit's $mode build names production's content API, https://sync.memorylab.co."
  fi
fi
