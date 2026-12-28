#!/usr/bin/env bash
# bash scripts/record.sh
# Takes pictures of the real broken build, draws the demo film from them, and saves it for the home page.
# Needs Docker and ffmpeg.
set -euo pipefail
cd "$(dirname "$0")/.."

out=$PWD/results/record
demo=$PWD/web/public/demo
rm -rf "$out"
mkdir -p "$out"
source scripts/lib.sh
trap stop_all EXIT

start broken drop_coupon
vars=(-e FILM=1)
play broken "$out" film || { tail -40 "$out/log.txt"; exit 1; }

# Draw the film from those pictures and the raw benchmark lines.
cp "$demo/results.json" "$out/shots/"
tar xzOf bench/runs/soak.tgz scores.jsonl > "$out/shots/scores.jsonl"
docker build -q -t "$run-film" film > /dev/null
docker run --rm --network none --ipc host --user "$RUN_UID:$RUN_GID" -v "$out/shots:/shots:ro" -v "$out:/out" "$run-film"
docker rmi "$run-film" > /dev/null

sounds=()
while read -r file; do sounds+=(-i "film/$file"); done < "$out/inputs.txt"
ffmpeg -v error -y -framerate 30 -i "$out/frames/%05d.jpg" -i film/sounds/music.mp3 "${sounds[@]}" \
  -filter_complex_script "$out/mix.txt" -map 0:v -map '[a]' -c:v libx264 -preset slow -crf 20 -pix_fmt yuv420p \
  -c:a aac -b:a 192k -movflags +faststart -shortest "$out/checkout.mp4"
ffmpeg -v error -y -ss 9.3 -i "$out/checkout.mp4" -frames:v 1 -c:v libwebp -quality 88 "$out/poster.webp"

cp "$out"/checkout.{mp4,en.vtt} "$out/poster.webp" "$demo/"
sum() { sha256sum "$1" | cut -d' ' -f1; }
cat > "$demo/manifest.json" << JSON
{
  "run_id": "$run",
  "recorded_at": "$(date -u +%FT%TZ)",
  "revision": "$(git rev-parse HEAD)",
  "clip_sha256": "$(sum "$demo/checkout.mp4")",
  "captions_sha256": "$(sum "$demo/checkout.en.vtt")",
  "fixture_sha256": "$(sum checks/film.spec.ts)"
}
JSON
ls -la "$demo"
