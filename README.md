# Observer

**A shopper sees ₹799. The database saves ₹999. The page says "Order placed" and no alert fires.**

Observer catches that. It compares what the shopper saw with what was saved, and keeps a replay as proof.

It happens for real: one shop [recorded $83.61 for an order its payment provider took as $83.60](https://github.com/coneyproductions/vms/issues/84).

[![Watch the film](web/public/demo/poster.webp)](web/public/demo/checkout.mp4)

**[Try it live](https://observer-checkout.vercel.app)** · [Watch the film](web/public/demo/checkout.mp4) (74 seconds, with sound)

## Run it

You need Docker with Compose v2.

```sh
FIXTURE=drop_coupon docker compose up --build
```

Open http://127.0.0.1:3000, place an order, then choose **Inspect this order**.

## How it works

![How one order moves through Observer](web/public/how-an-order-moves.svg)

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
bash scripts/record.sh                         # the demo film (needs ffmpeg)
```

## Folders

| | |
|---|---|
| `web` | Shop, order list and replay |
| `api` | Orders, evidence, `judge.py` with the rules, `worker.py` |
| `db` | Tables |
| `checks` | Browser tests |
| `film` | The demo film, drawn from real pictures of the app |
| `bench` | Benchmark. It has its own answers and never imports the rules |

## Optional: let Gemini explain

**Why?** uses fixed rules. To let Gemini word the answer, put `GEMINI_API_KEY` in `.env`, then:

```sh
docker compose -f compose.yaml -f compose.ai.yaml up --build
```

It gets amounts and status codes only. It cannot change a verdict.
An answer with an amount that is not in the order is thrown away. If Gemini is slow, busy or wrong, the fixed rule answers.

## The live copy

`vercel.json` puts `web` and `api` on Vercel. The tables live in a private Supabase schema ([setup](scripts/supabase.sql)).
Nothing runs in the background there, so an order is reviewed when someone opens it. Orders are deleted after a week.

## Limits

- One sample shop, made-up orders and planted faults. It says nothing about how often real shops fail.
- No login. Everyone sees the same made-up orders, so never put real ones in it.
- The speeds above are from one machine, not from the live copy.

## Credits

Music is "From Here" by [Tanner Helland](https://github.com/tannerhelland/free-music) (CC BY 4.0). Sounds are by [Kenney](https://kenney.nl) (CC0). [Details](film/CREDITS.md)
The typeface is [Schibsted Grotesk](https://github.com/schibsted/schibsted-grotesk) (OFL).
Replay uses [rrweb](https://github.com/rrweb-io/rrweb) and the buttons come from [shadcn/ui](https://github.com/shadcn-ui/ui), both MIT ([licences](licenses)).
The idea was inspired by [forge-sandboxed](https://github.com/someshwaranM/forge-sandboxed). No code was taken from it.
