# Results

Measured on 27 December 2026 at commit `630df50`, on 4 cores and 15.7 GB, with Chromium 161 and PostgreSQL 17.
Every order went through a real browser, API and database. No run was dropped or repeated to look better.

## 10,000 checkouts

1 in 100 was broken on purpose: 40 wrong totals, 30 lost replies, 30 false successes.

| | Found | False alarms |
|---|---|---|
| Error alerts | 30 of 100 | 495 of 9,900 |
| Direct check, at the end | 100 of 100 | 0 of 9,900 |
| Observer | 100 of 100 | 0 of 9,900 |

| Replay kept | Stored | Clips of wrong orders |
|---|---|---|
| Everything | 100.63 MB | 100 of 100 |
| Only failures on screen | 7.30 MB | 30 of 100 |
| Observer: problems and unknowns | 5.68 MB | 100 of 100 |

Time from the click to the right answer, for wrong orders: median 377 ms, p95 689 ms.

## 300 hard cases

Ten situations, ten prices, three delivery orders: in order, reversed and repeated.

| | Wrong orders found | False alarms | Unknown stays unknown |
|---|---|---|---|
| Error alerts | 90 of 150 | 30 of 90 | cannot say |
| Direct check, when the result appears | 120 of 150 | 0 of 90 | 60 of 60 |
| Direct check, at the end | 150 of 150 | 0 of 90 | 60 of 60 |
| Observer | 150 of 150 | 0 of 90 | 60 of 60 |

Half of these cases are broken, so replay storage only fell from 3.03 MB to 2.33 MB. The saving depends on how rare problems are.

## Cost to the shopper

| Click to visible result | Clicks | Median | p95 |
|---|---|---|---|
| Recorder on | 150 | 44.6 ms | 58.6 ms |
| Recorder off | 150 | 41.9 ms | 48.9 ms |

The three repeats differed by 7.5, -0.5 and 0.4 ms, so the median cost is close to the noise.

## Read this with care

- **A direct check ties.** If it waits long enough, one test that reads the page and the database finds the same orders. Observer adds replay, retry history and a test file, not extra finds.
- The orders are made up and the faults are planted. This says nothing about how often real shops fail.
- The cases are variations of ten situations, not separate bugs.
- "Error alerts" means any failed request, 5xx reply or page exception. It is not a measurement of any product.
- Every clip was recorded once, then each storage rule was applied to the same clips.
- A retry more than a second after a failure is not in the clip. Its records are still kept.

## Check the numbers

The raw lines are in `bench/runs`. This recomputes every figure and refuses a changed line:

```sh
bash scripts/check.sh 7
```

To measure again:

```sh
bash scripts/bench.sh --full --seed 271226
bash scripts/bench.sh --soak --count 10000 --seed 271226
```
