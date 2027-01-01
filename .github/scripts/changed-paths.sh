#!/usr/bin/env bash
# Lists the paths a pull request or a merge queue batch changes, and nothing for any other event.
set -euo pipefail

event=${1:?usage: changed-paths.sh <event> [<base commit of a batch>]}

case "$event" in
  # A pull request checks out its merge commit, whose first parent is the base branch.
  pull_request) base=HEAD^1 ;;
  merge_group)
    base=${2:?a merge queue batch needs its base commit}
    # The checkout holds only the last commits, and a batch can have more.
    git cat-file -e "$base^{commit}" 2> /dev/null || git fetch -q --no-tags --depth=1 origin "$base"
    ;;
  *) exit 0 ;;
esac

# Without --no-renames, a moved file lists only where it went, not where it came from.
# Without -z, git puts a name such as café.ts in quotes, which no rule matches the start of.
git diff --no-renames --name-only -z "$base" HEAD | tr '\0' '\n'
