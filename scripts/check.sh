#!/usr/bin/env bash
# bash scripts/check.sh 1
# Builds fresh containers for each case, checks them, then removes them.
set -euo pipefail
cd "$(dirname "$0")/.."

slice=${1:-}
if [[ $slice != 1 ]]; then
  echo "usage: bash scripts/check.sh 1" >&2
  exit 2
fi

out=$PWD/results/s$slice
run="observer-s$slice-$$"
failures=()
projects=()

rm -rf "$out"
mkdir -p "$out"

export WEB_PORT=0 RUN_UID=$(id -u) RUN_GID=$(id -g)
export FIXTURE_DROP_COUPON=0 RELEASE_ID=r-none SAVED_PAISE=0 OUT_DIR=$out

finish() {
  local code=$? list='' name
  trap - EXIT
  for name in "${projects[@]}"; do
    docker compose -p "$name" --profile checks down -v --rmi local --timeout 2 > /dev/null 2>&1 || true
  done
  for name in "${failures[@]}"; do list+="${list:+, }\"$name\""; done
  [[ $code -eq 0 ]] && passed=true || passed=false
  printf '{"command":"bash scripts/check.sh %s","passed":%s,"failures":[%s]}\n' \
    "$slice" "$passed" "$list" > "$out/result.json"
  cat "$out/result.json"
  exit "$code"
}
trap finish EXIT

start() { # case, drop coupon, release label
  local project="$run-$1"
  mkdir -p "$out/$1"
  FIXTURE_DROP_COUPON=$2 RELEASE_ID=$3 timeout 600 \
    docker compose -p "$project" up -d --build --wait --wait-timeout 120 web > "$out/$1/up.txt" 2>&1 ||
    { tail -40 "$out/$1/up.txt"; return 1; }
  timeout 600 docker compose -p "$project" build checks >> "$out/$1/up.txt" 2>&1
}

check() { # case, folder, expected saved paise, extra Playwright arguments
  local project="$run-$1" dir="$out/$2" saved=$3
  shift 3
  mkdir -p "$dir"
  SAVED_PAISE=$saved OUT_DIR=$dir timeout 300 \
    docker compose -p "$project" run --rm --no-deps -T checks "$@" > "$dir/log.txt" 2>&1
}

sql() { # case
  docker compose -p "$run-$1" exec -T db psql -U shop -d shop -c \
    "SELECT o.checkout_id, c.release, s.amount_paise AS shown, o.total_paise AS saved, r.http_status
     FROM orders o JOIN checkouts c ON c.id = o.checkout_id
     LEFT JOIN observations s ON s.checkout_id = c.id AND s.kind = 'submit'
     LEFT JOIN observations r ON r.checkout_id = c.id AND r.kind = 'response'
     ORDER BY o.saved_at LIMIT 1" | tee "$out/$1/order.sql.txt"
}

projects=("$run-broken" "$run-clean")
start broken 1 r-4c1e || { failures+=("start broken"); exit 1; }
start clean 0 r-9b72 || { failures+=("start clean"); exit 1; }

for spec in "broken 99900" "clean 79900"; do
  read -r name saved <<< "$spec"
  echo "== $name build, expecting $saved paise saved"
  # Run the one click first, alone, so the first saved row is that order.
  if check "$name" "$name" "$saved" --workers=1; then
    grep -E '^ +[0-9]+ passed' "$out/$name/log.txt"
  else
    failures+=("$name")
    tail -60 "$out/$name/log.txt"
  fi
  sql "$name" || failures+=("$name sql")
done

echo "== control: the broken build must fail the clean expectation"
if check broken control 79900 --grep 'one click' --workers=1; then
  failures+=("control passed but must fail")
elif grep -q 'Error: saved in PostgreSQL' "$out/control/log.txt" && grep -q '99900' "$out/control/log.txt"; then
  echo "  failed on the saved amount, as it should"
else
  failures+=("control failed for the wrong reason")
  tail -40 "$out/control/log.txt"
fi

[[ ${#failures[@]} -eq 0 ]]
