#!/usr/bin/env bash
set -euo pipefail

event=${1:?usage: ci-areas.sh <event> < changed-paths}

if [ "$event" != pull_request ] && [ "$event" != merge_group ]; then
  printf 'web_v2=true\nmobile=true\nwebsite=true\nweb_v2_every_browser=true\n'
  exit 0
fi

every_job='^(package\.json|package-lock\.json|\.github/workflows/ci\.yml)$|^\.github/scripts/'
web_v2='^ux/(webapp-v2|core|storage|agent)/'
mobile='^ux/(mobileapp|core|storage|agent)/'
website='^ux/(website|core)/'
# Browsers differ in storage, the tab locks and the messages between tabs. The private-window tests of v2's storage
# screens skip Chromium. Only WebKit loads Google's sign-in frame, under v2's content security policy.
every_browser='^ux/(storage/|core/src/sync)|^ux/webapp-v2/(src/(storage|sync|storageScreens|offline)/|src/notes/drafts\.tsx$|(.*/)?browser/|.*\.browser\.ts$|package\.json$|playwright\.config\.ts$|vite\.config\.ts$|staticwebapp\.config\.json$|\.env\.(production|staging)$)'

paths=$(cat)

needs() {
  if grep -Eq "$every_job|$1" <<<"$paths"; then echo true; else echo false; fi
}

echo "web_v2=$(needs "$web_v2")"
echo "mobile=$(needs "$mobile")"
echo "website=$(needs "$website")"
echo "web_v2_every_browser=$(needs "$every_browser")"
