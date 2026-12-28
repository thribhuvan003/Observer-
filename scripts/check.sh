#!/usr/bin/env bash
# bash scripts/check.sh 1    checks one part (1 to 7)
# bash scripts/check.sh all  checks everything
set -euo pipefail
cd "$(dirname "$0")/.."

part=${1:-}
[[ $part == all || $part =~ ^[1-7]$ ]] || { echo "usage: bash scripts/check.sh 1-7|all" >&2; exit 2; }

out=$PWD/results/s$part
rm -rf "$out"
mkdir -p "$out"
source scripts/lib.sh
failures=()

finish() {
  local code=$? list='' name
  trap - EXIT
  stop_all
  for name in "${failures[@]}"; do list+="${list:+, }\"$name\""; done
  printf '{"command":"bash scripts/check.sh %s","passed":%s,"failures":[%s]}\n' \
    "$part" "$([[ $code -eq 0 ]] && echo true || echo false)" "$list" | tee "$out/result.json"
  exit "$code"
}
trap finish EXIT

ok() { echo "  ok    $1"; }
bad() { echo "  FAIL  $1"; failures+=("$1"); }

expect() { # name, stack, folder, Playwright arguments
  local name=$1 dir="$out/$3" stack=$2
  shift 3
  if play "$stack" "$dir" "$@"; then
    ok "$name ($(grep -oE '[0-9]+ passed' "$dir/log.txt" | tail -1))"
  else
    bad "$name"
    tail -60 "$dir/log.txt"
  fi
}

has() { [[ " ${stacks[*]} " == *" $1 "* ]]; }
need() { has "$1" || start "$1" "$2" "${3:-selective}" || { bad "start $1"; exit 1; }; }
query() { compose "$1" exec -T db psql -U shop -d shop -Atc "$2"; }

part1() {
  echo "1. A wrong total behind a 201"
  need broken drop_coupon
  need clean none
  vars=(-e SAVED_PAISE=99900)
  expect "broken build saves 999, shows 799" broken broken checkout
  vars=(-e SAVED_PAISE=79900)
  expect "correct build agrees" clean clean checkout
  # The same test must fail when the build and the expectation differ.
  if play broken "$out/control" checkout --grep 'one click'; then
    bad "control passed but must fail"
  elif grep -q 'Error: saved in PostgreSQL' "$out/control/log.txt" ||
    grep -q 'The page and the order agree' "$out/control/log.txt"; then
    ok "control fails on the wrong total"
  else
    bad "control failed for another reason"
  fi
  vars=()
}

part2() {
  echo "2. Same screen, different outcome"
  need clean none
  need reject reject
  expect "lost replies, retries and tabs" clean retry retry
  expect "refused orders" reject reject controls
  if cmp -s "$out/retry/failure-screen.png" "$out/reject/failure-screen.png"; then
    ok "the two failure screens are identical, pixel for pixel"
  else
    bad "the failure screens differ"
  fi
  sleep 6 # Spans are printed in batches.
  local trace
  trace=$(head -1 "$out/retry/traces.txt")
  if [[ $(compose clean logs api 2>&1) == *"$trace"* ]]; then ok "trace $trace was printed"; else bad "trace not found"; fi
}

part3() {
  echo "3. Late, repeated and interrupted"
  need clean none
  local dir="$out/recovery" what
  mkdir -p "$dir"
  (
    for what in kill start; do
      until [[ -e $dir/$what.ask ]]; do sleep 0.1; done
      if [[ $what == kill ]]; then compose clean kill -s KILL worker; else compose clean start worker; fi
      touch "$dir/$what.done"
    done
  ) > /dev/null 2>&1 &
  local helper=$!
  expect "a killed reviewer loses nothing" clean recovery recovery
  kill "$helper" 2> /dev/null || true

  compose clean up -d --no-deps --no-recreate --scale worker=2 worker > /dev/null 2>&1
  expect "any delivery order, two reviewers" clean ordering ordering
  local answers="SELECT md5(string_agg(checkout_id || verdict || reasons::text, ',' ORDER BY checkout_id)) FROM reviews"
  local waiting="SELECT count(*) FROM reviews WHERE requested > completed"
  local two one
  until [[ $(query clean "$waiting") == 0 ]]; do sleep 0.2; done
  two=$(query clean "$answers")
  compose clean up -d --no-deps --no-recreate --scale worker=1 worker > /dev/null 2>&1
  query clean "UPDATE reviews SET requested = requested + 1, verdict = NULL" > /dev/null
  until [[ $(query clean "$waiting") == 0 ]]; do sleep 0.2; done
  one=$(query clean "$answers")
  if [[ $one == "$two" ]]; then ok "one reviewer and two give the same answers"; else bad "answers differ"; fi
  expect "stuck evidence never stops a sale" clean pressure pressure
}

part4() {
  echo "4. Replay only what matters"
  need broken drop_coupon
  need clean none
  need keep none all
  expect "replay in a new browser" broken replay replay
  vars=(-e RETENTION=all)
  expect "private text and bad clips" keep privacy privacy
  vars=(-e RETENTION=selective)
  expect "healthy orders upload nothing" clean healthy privacy
  vars=()
}

pair() { # name, folder of cases, expected exit code, extra variables
  local name=$1 cases=$2 want=$3 code=0 side
  shift 3
  vars=(-v "$cases:/cases:ro" "$@")
  for side in broken clean; do play "$side" "$out/pair/$side" portable || true; done
  vars=()
  OUT_DIR=$out/pair docker compose -p "$run-broken" --profile checks run --rm --no-deps -T --entrypoint node \
    checks pair.mjs /out/broken/report.json /out/clean/report.json > "$out/pair/$name.json" 2> /dev/null || code=$?
  if [[ $code == "$want" ]] && { [[ $want == 0 ]] || grep -q '"proven": 0,' "$out/pair/$name.json"; }; then ok "$name"; else bad "$name"; cat "$out/pair/$name.json"; fi
}

part5() {
  echo "5. From a wrong order to a test"
  need broken drop_coupon
  need clean none
  mkdir -p "$out/export/cases" "$out/pair" "$out/corrupt"
  expect "export" broken export export
  pair "both cases fail on the broken build and pass on the correct one" "$out/export/cases" 0
  pair "a page that will not open proves nothing" "$out/export/cases" 1 -e SHOP_PATH=/cases
  pair "a different item proves nothing" "$out/export/cases" 1 -e WRONG_ITEM=100
  sed 's/"place_order"/"run_code"/' "$out/export/cases/retry.json" > "$out/corrupt/step.json"
  head -c 40 "$out/export/cases/retry.json" > "$out/corrupt/cut.json"
  pair "a corrupt case proves nothing" "$out/corrupt" 1
}

part6() {
  echo "6. The pages"
  need broken drop_coupon
  need clean none
  expect "the demo: it said failed, but the order was saved" clean demo home --grep "looked failed"
  expect "home, keyboard and phone sizes" broken home home mobile --grep-invert "looked failed"
  expect "plain reasons without a model" broken reasons explain --grep rules
  # A stand-in for the model runs inside the test, so no key and no internet are needed.
  COMPOSE_FILE=compose.yaml:compose.ai.yaml GEMINI_API_KEY=test EXPLAIN_MODEL=stand-in \
    GOOGLE_GEMINI_BASE_URL=http://checks:9000 need model drop_coupon
  expect "a model can explain but not decide" model model explain --grep model
}

part7() {
  echo "7. The published numbers"
  local name dir python=(docker run --rm --network none --user "$RUN_UID:$RUN_GID" -e PYTHONDONTWRITEBYTECODE=1
    -v "$PWD/bench:/bench:ro" -v "$out:/out" python:3.13-slim-bookworm python)
  for name in full soak; do
    dir="$out/$name"
    mkdir -p "$dir"
    tar xzf "bench/runs/$name.tgz" -C "$dir"
    if "${python[@]}" /bench/grade.py "/out/$name" --verify > "$dir/log.txt" 2>&1; then
      ok "the $name numbers follow from the raw lines"
    else
      bad "the $name numbers"
      cat "$dir/log.txt"
    fi
  done
  "${python[@]}" /bench/report.py /out/soak
  if cmp -s "$out/soak/results.json" web/public/demo/results.json; then ok "the home page shows them"; else bad "home page numbers"; fi
  # One changed answer must be noticed.
  sed -i '1s/"verdict":"[a-z_]*"/"verdict":"unknown"/g' "$out/full/journeys.jsonl"
  if "${python[@]}" /bench/grade.py /out/full --verify > "$out/full/changed.txt" 2>&1; then
    bad "a changed line was accepted"
  else
    ok "a changed line is refused"
  fi
}

if [[ $part == all ]]; then
  for n in 1 2 3 4 5 6 7; do "part$n"; done
else
  "part$part"
fi
[[ ${#failures[@]} -eq 0 ]]
