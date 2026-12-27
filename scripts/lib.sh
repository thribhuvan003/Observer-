# Shared by the scripts here. Each run gets its own containers and removes only those.
run="observer-$(basename "$0" .sh)-$$"
stacks=()

export WEB_PORT=0 RUN_UID=$(id -u) RUN_GID=$(id -g) OUT_DIR=$PWD/results

compose() { # stack, compose arguments
  local stack=$1
  shift
  docker compose -p "$run-$stack" --profile checks "$@"
}

start() { # stack, fixture, retention
  local log="$out/start-$1.txt"
  stacks+=("$1")
  FIXTURE=$2 RETENTION=${3:-selective} RELEASE_ID="r-$(cksum <<< "$run-$1" | cut -c1-6)" timeout 600 \
    docker compose -p "$run-$1" up -d --build --wait --wait-timeout 120 web > "$log" 2>&1 &&
    compose "$1" build checks >> "$log" 2>&1 || { tail -40 "$log"; return 1; }
}

play() { # stack, output folder, Playwright arguments. Set `vars` to pass variables.
  local stack=$1 dir=$2
  shift 2
  mkdir -p "$dir"
  OUT_DIR=$dir timeout 600 docker compose -p "$run-$stack" --profile checks \
    run --rm --no-deps --use-aliases -T "${vars[@]}" checks "$@" > "$dir/log.txt" 2>&1
}
vars=()

stop_all() {
  local stack
  for stack in "${stacks[@]}"; do
    compose "$stack" down -v --rmi local --timeout 2 > /dev/null 2>&1 || true
    docker rmi "$run-$stack-checks" > /dev/null 2>&1 || true
  done
}
