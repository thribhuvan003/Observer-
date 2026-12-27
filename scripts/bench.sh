#!/usr/bin/env bash
# bash scripts/bench.sh --smoke --seed 271226
# bash scripts/bench.sh --full --seed 271226
# bash scripts/bench.sh --soak --count 10000 --seed 271226
# Add --resume results/<run> to finish an interrupted soak.
set -euo pipefail
cd "$(dirname "$0")/.."

usage() { sed -n '2,5s/^# //p' "$0" >&2; exit 2; }
mode='' seed='' count=0 folder='' pages=16
while [[ $# -gt 0 ]]; do
  case $1 in
    --smoke | --full | --soak) mode=${1#--} ;;
    --seed) seed=${2:-}; shift ;;
    --count) count=${2:-}; shift ;;
    --pages) pages=${2:-}; shift ;;
    --resume) folder=$(realpath -- "${2:-}"); shift ;;
    *) usage ;;
  esac
  shift
done
[[ -n $mode && $seed =~ ^[0-9]+$ && $count =~ ^[0-9]+$ && $pages =~ ^[1-9][0-9]*$ ]] || usage
[[ $mode != soak || $count -gt 0 ]] || usage
[[ -z $folder || ($mode == soak && -f $folder/manifest.json) ]] || usage

(cd bench && sha256sum --check --quiet manifest.sha256)
out=${folder:-$PWD/results/$(date -u +%Y%m%d-%H%M%S)-$mode}
mkdir -p "$out"
source scripts/lib.sh
export COMPOSE_FILE=compose.yaml:bench/compose.yaml
image="$run-bench"

finish() {
  local code=$?
  trap - EXIT
  docker rm -f "$image" > /dev/null 2>&1 || true
  stop_all
  docker rmi "$image" > /dev/null 2>&1 || true
  exit "$code"
}
trap finish EXIT

python() { # arguments for docker run, then --, then the script and its arguments
  local options=()
  while [[ $1 != -- ]]; do options+=("$1"); shift; done
  shift
  docker run --rm --init --name "$image" --user "$RUN_UID:$RUN_GID" --shm-size 2g \
    -v "$PWD/bench:/bench:ro" -v "$out:/results/$(basename "$out")" "${options[@]}" \
    "$image" python -u "/bench/$1" "${@:2}"
}

docker build -q -t "$image" bench > /dev/null
# Plain numbers as names, so nothing in a request hints at the build.
start 1 none all
start 2 drop_coupon all
start 3 reject all
projects=(--stack "none=$run-1" --stack "drop_coupon=$run-2" --stack "reject=$run-3")
if [[ $mode == full ]]; then
  start 4 none selective
  start 5 none off
  projects+=(--stack "recorder_on=$run-4" --stack "recorder_off=$run-5")
fi

networks=()
for stack in "${stacks[@]}"; do networks+=(--network "$run-${stack}_inner"); done
dirty=$([[ -z $(git status --porcelain) ]] && echo false || echo true)
inside=/results/$(basename "$out")
python "${networks[@]}" -e REVISION="$(git rev-parse --short HEAD)" -e DIRTY="$dirty" -- \
  run.py "$mode" "$inside" --seed "$seed" --count "$count" --pages "$pages" "${projects[@]}"
python --network none -- grade.py "$inside"
python --network none -- grade.py "$inside" --verify
python --network none -- report.py "$inside"
cat "$out/report.md"
echo "Saved in ${out#"$PWD"/}"
