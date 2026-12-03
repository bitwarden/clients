#!/bin/sh
# Moves the Firefox build out of apps/browser/build, where the Chrome build would overwrite it.
set -e
cd "$(dirname "$0")/../.."
mkdir -p .debug/e2e
rm -rf .debug/e2e/browser-build-firefox
mv apps/browser/build .debug/e2e/browser-build-firefox
