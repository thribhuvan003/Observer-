#!/usr/bin/env bash
# bash scripts/record.sh
# Records the demo film on three real builds and saves it for the home page.
set -euo pipefail
cd "$(dirname "$0")/.."

out=$PWD/results/record
demo=$PWD/web/public/demo
rm -rf "$out"
mkdir -p "$out/pair" "$out/export/cases"
source scripts/lib.sh
trap stop_all EXIT

start broken drop_coupon
start correct none
start refusing reject

play broken "$out/export" export --grep 'one click' || { tail -30 "$out/export/log.txt"; exit 1; }
cp "$out/export/cases/one-click.json" "$out/pair/"
vars=(-v "$out/pair:/cases:ro")
play broken "$out/pair/broken" portable || true
play correct "$out/pair/corrected" portable
vars=()
node() { docker run --rm -v "$1:/work" --user "$RUN_UID:$RUN_GID" --entrypoint node "$run-broken-checks" "${@:2}"; }
node "$out/pair" pair.mjs /work/broken/report.json /work/corrected/report.json > "$out/pair/result.json"

networks=() rules=
for build in broken correct refusing; do
  networks+=(--network "$run-${build}_inner")
  address=$(docker inspect -f "{{(index .NetworkSettings.Networks \"$run-${build}_inner\").IPAddress}}" "$run-$build-web-1")
  networks+=(--add-host "$build.localhost:$address")
  rules+="${rules:+, }MAP $build.localhost $address"
done
docker run --rm "${networks[@]}" --user "$RUN_UID:$RUN_GID" -e FILM=1 -e HOST_RULES="$rules" \
  -v "$out:/out" -v "$out/pair:/pair:ro" "$run-broken-checks" film > "$out/log.txt" 2>&1 ||
  { tail -40 "$out/log.txt"; exit 1; }

cp "$out/checkout.webm" "$out/checkout.en.vtt" "$demo/"
cp "$out/poster.webp" "$demo/poster.webp"
sum() { sha256sum "$1" | cut -d' ' -f1; }
cat > "$demo/manifest.json" << JSON
{
  "run_id": "$run",
  "recorded_at": "$(date -u +%FT%TZ)",
  "revision": "$(git rev-parse HEAD)",
  "clip_sha256": "$(sum "$demo/checkout.webm")",
  "captions_sha256": "$(sum "$demo/checkout.en.vtt")",
  "fixture_sha256": "$(sum checks/film.spec.ts)",
  "cases": $(cat "$out/cases.json")
}
JSON
ls -la "$demo"
