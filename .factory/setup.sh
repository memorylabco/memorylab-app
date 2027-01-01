#!/usr/bin/env bash
# Installs this repo's dependencies in a new worktree. The factory runs it at
# the top of the worktree, before a session starts there. It can't ask
# anything, and if it fails the session doesn't start.
set -euo pipefail

# The folders under ux/ are this package's workspaces, so this covers them.
npm ci
