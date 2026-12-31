#!/usr/bin/env bash
set -euo pipefail
script=$(cd "$(dirname "$0")" && pwd)/report-phone-app.sh
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# Stands in for gh: lists the open issues in a file as GitHub does, newest first, those that match a search up to a limit,
# and writes down what it is asked to change.
cat > "$work/gh" <<'GH'
#!/usr/bin/env bash
[ "$1 $2" = 'issue list' ] || { printf '%s\n' "$@" >> "$CHANGES"; exit; }
limit=30 search='' filter=.
while [ $# -gt 0 ]; do
  case "$1" in
    --limit) limit=$2 ;;
    --search) search=$(sed -E 's/^in:title "(.*)"$/\1/' <<< "$2") ;;
    --jq) filter=$2 ;;
  esac
  shift
done
jq --arg search "$search" --argjson limit "$limit" '[.[] | select(.title | ascii_downcase | contains($search | ascii_downcase))][:$limit]' "$OPEN_ISSUES" | jq -r "$filter"
GH
chmod +x "$work/gh"
export PATH="$work:$PATH" OPEN_ISSUES="$work/open.json" CHANGES="$work/changes" GH_TOKEN=test

report() { : > "$CHANGES"; echo "$1" > "$OPEN_ISSUES"; bash "$script" https://runs.test/1 abc123; }
expect() { if ! grep -qF -- "$2" "$CHANGES"; then echo "not ok - $1: no '$2' in:" >&2; cat "$CHANGES" >&2; exit 1; fi; echo "ok - $1"; }

report '[{"number":7,"title":"Something else"}]'
expect 'opens an issue when none is open' create
expect 'the issue links to the run' https://runs.test/1

report '[{"number":7,"title":"Something else"},{"number":9,"title":"The phone app fails its device test on Android"}]'
expect 'comments when one is open' comment
expect 'comments on that one' 9
if grep -qx create "$CHANGES"; then echo 'not ok - opened a second issue' >&2; exit 1; fi
echo 'ok - opens no second issue'

report "$(jq -nc '[range(300) | {number: (1000 - .), title: "Something newer"}] + [{number: 9, title: "The phone app fails its device test on Android"}]')"
expect 'comments on one with hundreds opened since' comment

report '[{"number":8,"title":"The phone app fails its device test on Android again"}]'
expect 'opens an issue when only a similar title is open' create

: > "$CHANGES"
if ! GH_TOKEN='' bash "$script" https://runs.test/1 abc123 | grep -q MONO_ISSUES_TOKEN; then echo 'not ok - says nothing of a missing token' >&2; exit 1; fi
if [ -s "$CHANGES" ]; then echo 'not ok - changed an issue without a token' >&2; exit 1; fi
echo 'ok - without a token, says which secret is missing'
