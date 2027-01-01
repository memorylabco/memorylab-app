#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
script=$PWD/changed-paths.sh

failures=0
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

git() { command git -c user.name=ci -c user.email=ci@example.com -c init.defaultBranch=main -c advice.detachedHead=false "$@"; }

# GitHub's copy of the repository, which a run's checkout holds only the last commits of.
origin=$scratch/origin
git init -q "$origin"
git -C "$origin" config uploadpack.allowAnySHA1InWant true

commit() {
  local file=$1
  mkdir -p "$(dirname "$origin/$file")"
  echo "$file" > "$origin/$file"
  git -C "$origin" add -A
  git -C "$origin" commit -qm "$file"
}

checkout() {
  local dir
  dir=$(mktemp -d "$scratch/run.XXXX")
  git clone -q --depth "$1" "file://$origin" "$dir"
  echo "$dir"
}

expect() {
  local name=$1 expected=$2 dir=$3 actual
  shift 3
  actual=$(cd "$dir" && bash "$script" "$@" 2> "$scratch/err" | tr '\n' ' ' | sed 's/ $//') || actual="fails"
  if [ "$actual" != "$expected" ]; then
    echo "FAIL $name: expected '$expected', got '$actual'"
    cat "$scratch/err"
    failures=$((failures + 1))
  fi
}

commit package.json
commit ux/core/src/index.ts
base=$(git -C "$origin" rev-parse HEAD)
commit ux/mobileapp/first.ts
commit ux/website/second.ts
git -C "$origin" mv ux/core/src/index.ts ux/website/moved.ts
git -C "$origin" commit -qm 'move a file'

batch='ux/core/src/index.ts ux/mobileapp/first.ts ux/website/moved.ts ux/website/second.ts'
expect 'every commit of a merge queue batch since its base, a moved file as both its places' "$batch" "$(checkout 2)" merge_group "$base"
expect 'a batch whose base the checkout already has' "$batch" "$(checkout 10)" merge_group "$base"
expect "a batch whose base can't be found" fails "$(checkout 2)" merge_group 1111111111111111111111111111111111111111
expect 'a batch without a base' fails "$(checkout 2)" merge_group ''

git -C "$origin" switch -q -c branch "$base"
commit ux/agent/third.ts
commit ux/storage/fourth.ts
git -C "$origin" switch -q main
git -C "$origin" merge -q --no-ff -m 'merge the pull request' branch
expect "every commit of a pull request, and none of main's" 'ux/agent/third.ts ux/storage/fourth.ts' "$(checkout 2)" pull_request
expect 'a pull request whose base was not checked out' fails "$(checkout 1)" pull_request

base=$(git -C "$origin" rev-parse HEAD)
commit ux/webapp-v2/src/café.ts
commit 'ux/website/a "quoted" name.ts'
commit 'ux/website/tab	and \.ts'
expect 'names git would put in quotes, as they are' \
  'ux/webapp-v2/src/café.ts ux/website/a "quoted" name.ts ux/website/tab	and \.ts' "$(checkout 2)" merge_group "$base"

expect 'nothing for a push' '' "$(checkout 2)" push

if [ "$failures" -gt 0 ]; then
  echo "$failures case(s) failed"
  exit 1
fi
echo 'All changed path cases pass'
