# Observer

The screen said ₹799. The order saved ₹999. Every request passed.

Observer compares what a checkout showed with what the database saved.

[![An order that showed ₹799 and saved ₹999](web/public/demo/poster.webp)](web/public/demo/checkout.webm)

## Try it

You need Docker with Compose v2.

```sh
FIXTURE=drop_coupon docker compose up --build
```

Open http://127.0.0.1:3000, place an order, then choose **Inspect this order**.

## How it works

```mermaid
flowchart LR
  Page -- order --> API --> DB[(PostgreSQL)]
  Page -. what the shopper saw .-> API
  DB --> Worker -- verdict --> DB
```

1. The page reports the total and the message it really showed.
2. The order is saved on its own connection. Evidence can fail without stopping a sale.
3. A worker compares both sides, and checks again when late evidence arrives.
4. Only orders that look wrong keep a replay. Private text never leaves the page.
5. **Make a test** turns a wrong order into a file that fails on the broken build and passes on the fixed one.

If evidence is missing, the answer is **Unknown**. It never guesses.

## Results

10,000 real browser checkouts, 100 of them broken on purpose:

| | Wrong orders found | False alarms |
|---|---|---|
| Error alerts | 30 of 100 | 495 of 9,900 |
| Direct database check | 100 of 100 | 0 of 9,900 |
| **Observer** | **100 of 100** | **0 of 9,900** |

- Half of the wrong orders were found within 0.4 seconds of the click, 95% within 0.7.
- Replay storage fell from 100.6 MB to 5.7 MB, and every wrong order kept its clip.
- Recording added 2.7 ms to the median click.

A direct check finds just as many. Observer adds the replay, the history and the test.
[All numbers and limits](RESULTS.md)

## Check it yourself

```sh
bash scripts/check.sh all                      # every test
bash scripts/pair.sh case.json                 # one exported order, on both builds
bash scripts/bench.sh --smoke --seed 271226    # a short benchmark
bash scripts/record.sh                         # the demo film
```

## Folders

| | |
|---|---|
| `web` | Shop, order list and replay |
| `api` | Orders, evidence, `judge.py` with the rules, `worker.py` |
| `db` | Tables |
| `checks` | Browser tests |
| `bench` | Benchmark. It has its own answers and never imports the rules |

## Optional: let AI explain

**Why?** uses fixed rules. To let a model word the answer, put `ANTHROPIC_API_KEY` and `EXPLAIN_MODEL` in `.env`, then:

```sh
docker compose -f compose.yaml -f compose.ai.yaml up --build
```

It gets amounts and status codes only. It cannot change a verdict.

## Limits

- One sample shop, made-up orders and planted faults. It says nothing about how often real shops fail.
- No login. Run it on your own machine only.

## Credits

Replay uses [rrweb](https://github.com/rrweb-io/rrweb) and the buttons come from [shadcn/ui](https://github.com/shadcn-ui/ui), both MIT ([licences](licenses)).
The idea was inspired by [forge-sandboxed](https://github.com/someshwaranM/forge-sandboxed). No code was taken from it.
