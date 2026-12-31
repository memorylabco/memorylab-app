#!/usr/bin/env bash
set -euo pipefail
script=$(cd "$(dirname "$0")" && pwd)/report-phone-app.sh
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# Stands in for gh: lists the open issues in a file, and writes down what it is asked to change.
cat > "$work/gh" <<'GH'
#!/usr/bin/env bash
case "$1 $2" in
  'issue list') jq -r "$(while [ "$1" != --jq ]; do shift; done; echo "$2")" "$OPEN_ISSUES" ;;
  *) printf '%s\n' "$@" >> "$CHANGES" ;;
esac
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

: > "$CHANGES"
if ! GH_TOKEN='' bash "$script" https://runs.test/1 abc123 | grep -q MONO_ISSUES_TOKEN; then echo 'not ok - says nothing of a missing token' >&2; exit 1; fi
if [ -s "$CHANGES" ]; then echo 'not ok - changed an issue without a token' >&2; exit 1; fi
echo 'ok - without a token, says which secret is missing'
