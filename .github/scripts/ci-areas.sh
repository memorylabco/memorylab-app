#!/usr/bin/env bash
set -euo pipefail

every_job='^(package\.json|package-lock\.json|\.github/workflows/ci\.yml)$|^\.github/scripts/'
web_v2='^ux/(webapp-v2|core|storage)/'
mobile='^ux/(mobileapp|core|storage)/'
website='^ux/(website|core)/'

paths=$(cat)

needs() {
  if grep -Eq "$every_job|$1" <<<"$paths"; then echo true; else echo false; fi
}

echo "web_v2=$(needs "$web_v2")"
echo "mobile=$(needs "$mobile")"
echo "website=$(needs "$website")"
