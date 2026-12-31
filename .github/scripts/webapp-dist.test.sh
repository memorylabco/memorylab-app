#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
script=$PWD/webapp-dist.sh

failures=0
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT

# A checkout's web app after its build: files given as path=content, relative to ux/webapp-v2.
app() {
  local dir
  dir=$(mktemp -d "$scratch/app.XXXX")
  mkdir -p "$dir/dist/assets"
  for file in "$@"; do
    mkdir -p "$dir/$(dirname "${file%%=*}")"
    printf '%s\n' "${file#*=}" > "$dir/${file%%=*}"
  done
  echo "$dir"
}

expect() {
  local name=$1 expected=$2 mode=$3 dir=$4 actual
  if WEBAPP_DIR=$dir bash "$script" "$mode" > "$scratch/out" 2>&1; then actual=ok; else actual=fail; fi
  if [ "$actual" != "$expected" ]; then
    echo "FAIL $name: expected $expected, got $actual"
    cat "$scratch/out"
    failures=$((failures + 1))
  fi
}

config='{"globalHeaders":{}}'
staging_env='VITE_CONTENT_API_URL=https://sync.staging.memorylab.co/api'

dir=$(app "dist/staticwebapp.config.json=$config" 'dist/assets/index.js=fetch("https://sync.memorylab.co/api")')
expect 'a production build with its config' ok production "$dir"

dir=$(app "staticwebapp.config.json=$config" 'dist/assets/index.js=fetch("https://sync.memorylab.co/api")')
expect 'a production build from before the build wrote its config' ok production "$dir"
if ! cmp -s "$dir/staticwebapp.config.json" "$dir/dist/staticwebapp.config.json"; then
  echo "FAIL a production build from before the build wrote its config: dist has no copy of the source's config"
  failures=$((failures + 1))
fi

dir=$(app 'dist/assets/index.js=fetch("https://sync.memorylab.co/api")')
expect 'a production build with no config anywhere' fail production "$dir"

dir=$(app ".env.staging=$staging_env" "dist/staticwebapp.config.json=$config" \
  'dist/assets/index.js=fetch("https://sync.staging.memorylab.co/api")')
expect "a staging build calling staging's content API" ok staging "$dir"

dir=$(app "staticwebapp.config.json=$config" 'dist/assets/index.js=fetch("https://sync.memorylab.co/api")')
expect 'a staging build of a commit from before staging existed' fail staging "$dir"

dir=$(app "dist/staticwebapp.config.json=$config" 'dist/assets/index.js=fetch("https://sync.memorylab.co/api")')
expect 'a staging build of a commit with no .env.staging' fail staging "$dir"

dir=$(app ".env.staging=$staging_env" "dist/staticwebapp.config.json=$config" \
  'dist/assets/index.js=fetch("https://sync.memorylab.co/api")')
expect "a staging build that doesn't call staging's content API" fail staging "$dir"

dir=$(app ".env.staging=$staging_env" "dist/staticwebapp.config.json=$config" \
  'dist/assets/index.js=fetch("https://sync.staging.memorylab.co/api"); fetch("https://sync.memorylab.co/api")')
expect "a staging build that still names production's content API" fail staging "$dir"

if [ "$failures" -gt 0 ]; then
  echo "$failures case(s) failed"
  exit 1
fi
echo 'All web app dist cases pass'
