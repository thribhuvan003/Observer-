#!/usr/bin/env bash
# bash scripts/pair.sh case.json
# Repeats one exported case on the broken build and on the corrected build.
set -euo pipefail
cd "$(dirname "$0")/.."

file=${1:?usage: bash scripts/pair.sh case.json}
out=$PWD/results/pair
rm -rf "$out"
mkdir -p "$out/cases"
cp "$file" "$out/cases/"

source scripts/lib.sh
trap stop_all EXIT
start broken drop_coupon off
start corrected none off

vars=(-v "$out/cases:/cases:ro")
play broken "$out/broken" portable || true
play corrected "$out/corrected" portable || true
sha256sum "$out/cases/"* checks/portable.spec.ts | sed "s#$PWD/##"
OUT_DIR=$out docker compose -p "$run-broken" --profile checks run --rm --no-deps -T \
  --entrypoint node checks pair.mjs /out/broken/report.json /out/corrected/report.json
