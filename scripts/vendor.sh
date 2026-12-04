#!/bin/sh
# Refreshes vendor/cmpsr.mjs from a checkout of compressor-cli (default: next to this repository).
set -e
cli="${1:-../compressor-cli}"
(cd "$cli" && npm ci && npm run build)
cp "$cli/dist/cli.js" vendor/cmpsr.mjs
node vendor/cmpsr.mjs --version
