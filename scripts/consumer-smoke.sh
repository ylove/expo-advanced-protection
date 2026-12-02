#!/usr/bin/env bash
# Installs the packed package the way an app would (inside node_modules) and runs an app-style
# Jest test against it, with jest-expo's default transform settings and no transformIgnorePatterns.
# Catches a build an app's tests can't load, and files missing from the package.
#
# Run `npm run build` first. Uses this repo's node_modules for jest-expo, react and react-native.
set -euo pipefail

repo="$(cd "$(dirname "$0")/.." && pwd)"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

tarball="$(cd "$repo" && npm pack --ignore-scripts --silent --pack-destination "$work")"

package_dir="$work/node_modules/@ylove/expo-advanced-protection"
mkdir -p "$package_dir"
tar -xzf "$work/$tarball" -C "$package_dir" --strip-components=1

for entry in "$repo"/node_modules/* "$repo"/node_modules/.bin; do
  ln -s "$entry" "$work/node_modules/$(basename "$entry")"
done

cp -R "$repo/test/consumer/." "$work/"
cd "$work"
./node_modules/.bin/jest --ci --config ./jest.config.js
