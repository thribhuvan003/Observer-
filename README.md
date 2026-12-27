# Observer

The screen said ₹799. The order saved ₹999. Every request passed.

Observer compares what a checkout showed with what the database saved.

```sh
FIXTURE_DROP_COUPON=1 docker compose up --build   # http://127.0.0.1:3000
bash scripts/check.sh 1
```

Needs Docker with Compose v2. All orders are synthetic and stay on your machine.
