#!/usr/bin/env bash
# Opens an issue in memorylabco/mono for a failed run of the phone app's device test, or comments on the one already open.
set -euo pipefail

run=${1:?usage: report-phone-app.sh <run url> <commit>}
commit=${2:?usage: report-phone-app.sh <run url> <commit>}
if [ -z "${GH_TOKEN:-}" ]; then
  echo "::warning::Set the MONO_ISSUES_TOKEN secret, with write access to memorylabco/mono's issues, to have a failure reported there."
  exit
fi
repo=memorylabco/mono
title="The phone app fails its device test on Android"

open=$(gh issue list -R "$repo" --state open --search "in:title \"$title\"" --json number,title --jq ".[] | select(.title == \"$title\") | .number" | head -1)
if [ -n "$open" ]; then
  gh issue comment "$open" -R "$repo" --body "It failed again at memorylabco/memorylab-app@$commit: $run"
  exit
fi

gh issue create -R "$repo" --title "$title" --label bug --label P1 --milestone Backlog --body "## What happens

A Release build of the phone app on Android doesn't get through opening, signing in, asking Study AI for a note and saving it.

## What should happen

The device test passes on \`main\`.

## Evidence

- The run, whose artifact holds a picture of each step and the app's log: $run
- The commit: memorylabco/memorylab-app@$commit

## Reference

- \`ux/mobileapp/device-test/\` in memorylabco/memorylab-app holds the test.
- Opened by the \`Phone app opens\` workflow."
