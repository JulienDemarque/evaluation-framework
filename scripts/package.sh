#!/usr/bin/env bash
# Package the committed source only. Build outputs and local config stay outside.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
revision=$(git rev-parse --verify HEAD)
archive=evaluation-framework.tar.gz
mkdir -p dist
temporary=$(mktemp "$PWD/dist/.candidate.XXXXXX")
trap 'rm -f "$temporary"' EXIT

# Explicit inputs keep local tooling and repository administration out of the bundle.
inputs=(LICENSE package.json package-lock.json tsconfig.base.json .nvmrc README.md
        coverage.config.ts tests docs/guide docs/stories.json eslint.config.mjs playwright.config.ts apps e2e examples)
for directory in packages scripts; do
  if git cat-file -e "$revision:$directory" 2>/dev/null; then
    inputs+=("$directory")
  fi
done
for pattern in '.env*' '.npmrc' '*.pem' '*.key' '*.p12' '*.pfx' 'credentials*' '*secret*' '*.keystore' '.aws' '.ssh' '.netrc' '.trace-data' 'id_rsa' 'id_ed25519'; do
  inputs+=(":(exclude,icase)*/$pattern" ":(exclude,icase)*/$pattern/*")
done

# Git derives entry times from the commit. gzip -n omits wall time and filename.
git -c tar.umask=0022 archive --format=tar "$revision" -- "${inputs[@]}" | gzip -n > "$temporary"
tar -xOzf "$temporary" package-lock.json | cmp - <(git show "$revision:package-lock.json")
mv "$temporary" "dist/$archive"
cd dist
shasum -a 256 "$archive" > "$archive.sha256"
shasum -a 256 -c "$archive.sha256"
