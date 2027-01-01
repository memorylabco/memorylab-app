#!/usr/bin/env bash
# A job the last one doesn't need could fail without holding a pull request or a batch.
set -euo pipefail

ruby -ryaml - "${1:-$(dirname "$0")/../workflows/ci.yml}" <<'RUBY'
jobs = YAML.load_file(ARGV[0]).fetch('jobs')
missing = jobs.keys - ['ci_passed'] - Array(jobs.fetch('ci_passed').fetch('needs'))
abort "FAIL CI passed doesn't need #{missing.join(', ')}" if missing.any?
puts 'CI passed needs every other job'
RUBY
