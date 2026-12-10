#!/bin/sh
# Pins the cmpsr release the action runs: writes its version and the checksums
# of its archives to vendor/cmpsr.json.
#   scripts/vendor.sh          the latest release
#   scripts/vendor.sh 1.0.1    that one
set -e
mkdir -p vendor
version="${1:-$(curl -fsSL https://api.github.com/repos/compressor-app/compressor-cli/releases/latest | sed -n 's/.*"tag_name": *"v\([^"]*\)".*/\1/p')}"
sums="$(curl -fsSL "https://github.com/compressor-app/compressor-cli/releases/download/v$version/checksums.txt")"
{
    printf '{\n    "version": "%s",\n    "files": {\n' "$version"
    printf '%s\n' "$sums" | awk '{ printf "%s        \"%s\": \"%s\"", (NR > 1 ? ",\n" : ""), $2, $1 } END { print "" }'
    printf '    }\n}\n'
} > vendor/cmpsr.json
cat vendor/cmpsr.json
