# Observer

**The page said "Order failed". The order went through.**

So the customer orders again, or leaves. Observer compares what the customer saw with what the shop saved. When the two disagree, it flags the order and keeps a replay as proof.

**[Try it as a customer](https://observer-checkout.vercel.app/checkout?demo=lost-reply)** · [Home page](https://observer-checkout.vercel.app)

[![An order the page called failed, next to the ₹799 order the shop saved](web/public/order.png)](https://observer-checkout.vercel.app/checkout?demo=lost-reply)

**Who is it for?** Developers who run a checkout or booking page. Shoppers never see it.

**When would I open it?** A customer writes "it said failed, but my order came", and you need to see what they saw.

**Why not just use error alerts?** An alert says a request failed. It does not say whether the order was saved. In 10,000 test orders, with faults we planted, alerts fired on 525 and only 30 of those were wrong orders. Observer flagged all 100 wrong orders and nothing else.

**Why not just check the database?** That finds the wrong orders too. It cannot show you what was on the customer's screen.

**Can I add it to my own shop?** Not yet. This is a working demo on one sample shop.

## Run it

You need Docker with Compose v2.

```sh
docker compose up --build
```

Open http://127.0.0.1:3000 and choose **Try it as a customer**.

Observer also catches wrong prices: the customer saw ₹799 and the shop saved ₹999. To see that, start it with `FIXTURE=drop_coupon` and order from http://127.0.0.1:3000/checkout. The [40-second film](web/public/demo/checkout.mp4) shows the same case.

## How it works

![How one order moves through Observer](docs/how-an-order-moves.svg)

1. The page reports the total and the message it really showed.
2. The order is saved on its own connection. Evidence can fail without stopping a sale.
3. A worker compares both sides, and checks again when late evidence arrives.
4. Only orders that look wrong keep a replay. Private text never leaves the page.
5. For wrong prices, **Make a test** turns the order into a file that fails on the broken build and passes on the fixed one.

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
