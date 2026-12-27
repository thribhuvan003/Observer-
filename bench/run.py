"""Click through checkouts in a real browser and write down what happened.

This file never decides what is right. It only records. grade.py does the scoring.
"""
import argparse
import asyncio
import gzip
import hashlib
import json
import os
import platform
import random
import time
import uuid
from collections.abc import Iterator
from dataclasses import asdict, dataclass
from datetime import UTC, datetime
from importlib.metadata import version
from pathlib import Path

import psycopg
from playwright.async_api import APIRequestContext, Browser, BrowserContext, Error, Page, Route, async_playwright

HERE = Path(__file__).parent
SHOP = "http://shop.localhost:3000"
DEADLINE_MS = 10_000
LATE_COMMIT_MS = 1_500
SETTLE_MS = 1_000
OVERHEAD_REPEATS, OVERHEAD_CLICKS, WARMUP_CLICKS = 3, 50, 10

# Times the click and the drawn result inside the page, where the harness adds no delay.
PROBE = """
const probe = (window.__probe = { clicks: [], results: [], long_ms: 0 })
addEventListener('click', () => probe.clicks.push(performance.now()), true)
let shown = false
new MutationObserver(() => {
  const now = document.querySelector('[data-result]') !== null
  if (now && !shown) requestAnimationFrame(() => probe.results.push(performance.now()))
  shown = now
}).observe(document, { childList: true, subtree: true })
new PerformanceObserver((list) => {
  for (const task of list.getEntries()) probe.long_ms += task.duration
}).observe({ type: 'longtask', buffered: true })
"""


@dataclass(frozen=True)
class Plan:
    index: int
    kind: str  # journey, control or overhead
    case: str
    build: str
    order: str
    tries: int
    price: int
    think_ms: int
    retry_ms: int
    repetition: int = 0
    drop: str | None = None
    delivery: str | None = None  # None leaves the browser records alone


@dataclass
class Stack:
    """One running copy of the app, reached by container name."""
    url: str
    api: APIRequestContext
    db: psycopg.AsyncConnection
    browser: Browser


class Journey:
    def __init__(self, stack: Stack, plan: Plan, page: Page, files: Path | None = None):
        self.stack, self.plan, self.page, self.files = stack, plan, page, files
        self.checkout = str(uuid.uuid4())
        self.zero = 0.0
        self.tries: list[list[int | None]] = []
        self.clicks: list[dict] = []
        self.screens: list[dict] = []
        self.records: list[list] = []
        self.held: dict[str, Route] = {}
        self.releasing = False
        self.sending = asyncio.Lock()
        self.alarms: list[dict] = []
        self.timeline: list[dict] = []
        self.review: dict | None = None
        self.clip_saved = asyncio.Event()
        self.listeners: dict = {}
        self.watcher: asyncio.Task | None = None
        self.late: asyncio.Task | None = None
        self.raw = {"kind": plan.kind, **asdict(plan), "checkout": self.checkout}

    def ms(self) -> float:
        return round((time.monotonic() - self.zero) * 1000, 1)

    async def until(self, ms: float) -> None:
        await asyncio.sleep(max(0, ms - self.ms()) / 1000)

    # What the network does

    async def on_create(self, route: Route) -> None:
        quote = str(uuid.uuid4())
        await self.stack.db.execute(
            """WITH made AS (
                 INSERT INTO checkouts (id, session_id, quote_id, quoted_paise, release)
                 VALUES (%s, %s, %s, %s, 'r-seed') RETURNING id)
               INSERT INTO reviews (checkout_id) SELECT id FROM made ON CONFLICT DO NOTHING""",
            (self.checkout, uuid.uuid4(), quote, self.plan.price),
        )
        await route.fulfill(
            status=201, json={"id": self.checkout, "quote_id": quote, "quoted_paise": self.plan.price}
        )

    async def forward(self, route: Route):
        # The harness sits on several networks, so it needs the full container name.
        return await route.fetch(url=route.request.url.replace(SHOP, self.stack.url))

    async def on_order(self, route: Route) -> None:
        attempt = self.tries[-1]
        fault = self.plan.order if len(self.tries) == 1 else "pass"
        if fault == "pass":
            await route.continue_()
        elif fault == "lose_request":
            await route.abort("connectionreset")
        elif fault == "commit_late":
            body = route.request.post_data_json
            await route.abort("connectionreset")
            self.late = asyncio.create_task(self.commit_late(body, attempt))
        else:
            reply = await self.forward(route)
            attempt[0] = reply.status
            if fault == "lose_reply":
                await route.abort("connectionreset")
            else:
                await route.fulfill(status=201, json={})

    async def commit_late(self, body: dict, attempt: list[int | None]) -> None:
        await asyncio.sleep(LATE_COMMIT_MS / 1000)
        reply = await self.stack.api.post(f"/api/checkouts/{self.checkout}/orders", data=body)
        attempt[0] = reply.status

    async def on_record(self, route: Route) -> None:
        body = route.request.post_data_json
        if body["kind"] == self.plan.drop:
            self.records.append([body["kind"], None])
            await route.abort("connectionreset")
        elif self.plan.delivery == "reversed" and not self.releasing:
            self.held[body["event_id"]] = route
        else:
            await self.deliver(route)

    async def deliver(self, route: Route) -> None:
        body = route.request.post_data_json
        async with self.sending:
            reply = await self.forward(route)
            self.records.append([body["kind"], reply.status])
            if self.plan.delivery == "duplicate":
                again = await self.forward(route)
                self.records.append([body["kind"], again.status])
            elif self.plan.delivery == "conflict" and body["kind"] == "submit":
                changed = body | {"amount_paise": body["amount_paise"] + 1}
                again = await route.fetch(url=route.request.url.replace(SHOP, self.stack.url), post_data=changed)
                self.records.append([body["kind"], again.status])
        await route.fulfill(response=reply)

    async def release_backwards(self) -> None:
        expected = 2 * self.plan.tries - (self.plan.drop is not None)
        for _ in range(100):
            if len(self.held) == expected:
                break
            await asyncio.sleep(0.02)
        self.releasing = True
        for route in reversed(self.held.values()):
            await self.deliver(route)

    # What the page and the database say

    def listen(self) -> None:
        def alarm(kind: str, url: str = "") -> None:
            self.alarms.append({"t": self.ms(), "kind": kind, "at": url.rpartition("/")[2]})

        def on_response(response) -> None:
            path = response.url.removeprefix(SHOP)
            if response.status >= 500:
                alarm("server_error", response.url)
            if path.endswith("/orders") and self.tries:
                attempt = self.tries[-1]
                attempt[1] = response.status
                if attempt[0] is None:
                    attempt[0] = response.status
            if path.endswith("/capture") and response.status == 201:
                self.clip_saved.set()

        def on_failed(request) -> None:
            if "/api/" in request.url:
                alarm("request_failed", request.url)

        self.listeners = {
            "response": on_response, "requestfailed": on_failed, "pageerror": lambda _error: alarm("exception")}
        for event, listener in self.listeners.items():
            self.page.on(event, listener)

    async def look(self) -> dict:
        async def text(selector: str) -> str | None:
            found = self.page.locator(selector)
            if await found.count() != 1 or not await found.is_visible():
                return None
            return (await found.inner_text()).strip()

        return {"t": self.ms(), "result": await text("[data-result]"), "total": await text("[data-total]")}

    async def read_order(self) -> dict:
        cursor = await self.stack.db.execute(
            """SELECT phase, quoted_paise,
                      ARRAY(SELECT total_paise FROM orders WHERE checkout_id = c.id)
               FROM checkouts c WHERE id = %s""",
            (self.checkout,),
        )
        phase, quoted, orders = await cursor.fetchone()
        return {"t": self.ms(), "phase": phase, "quoted": quoted, "orders": orders}

    async def read_review(self) -> None:
        reply = await self.stack.api.get(f"/api/checkouts/{self.checkout}/review")
        body = await reply.json() if reply.status in (200, 202) else {}
        self.review = {
            "ready": reply.status == 200,
            "verdict": body.get("verdict"),
            "reasons": body.get("reasons"),
            "revision": body.get("revision"),
            "shown": body.get("shown_paise"),
            "saved": body.get("saved_paise"),
            "tries": [[a["http_status"], a["outcome"]] for a in body.get("attempts", [])],
        }
        entry = {key: self.review[key] for key in ("ready", "verdict", "revision")}
        if not self.timeline or entry.items() - self.timeline[-1].items():
            self.timeline.append({"t": self.ms(), **entry})

    async def watch_review(self, fast: bool) -> None:
        while True:
            try:
                await self.read_review()
            except Error:
                pass  # The next read, or the final one, still counts.
            await asyncio.sleep(0.05 if fast and self.ms() < 2000 else 0.25)

    async def read_clip(self) -> dict | None:
        cursor = await self.stack.db.execute(
            "SELECT body_gzip FROM captures WHERE checkout_id = %s", (self.checkout,)
        )
        row = await cursor.fetchone()
        if row is None:
            return None
        body = bytes(row[0])
        if self.files:
            (self.files / f"{self.plan.kind}-{self.plan.index}.json.gz").write_bytes(body)
        events = json.loads(gzip.decompress(body))["events"]
        marks = [event["data"].get("tag") for event in events if event["type"] == 5]
        return {
            "bytes": len(body),
            "sha256": hashlib.sha256(body).hexdigest(),
            "first_events": [event["type"] for event in events[:2]],
            "submits": marks.count("submit"),
            "results": marks.count("result"),
        }

    # The shopper

    async def open(self) -> None:
        self.zero = time.monotonic()
        self.listen()
        if self.plan.price:
            await self.page.route("**/api/checkouts", self.on_create)
        if self.plan.order != "pass":
            await self.page.route("**/api/checkouts/*/orders", self.on_order)
        if self.plan.delivery:
            await self.page.route("**/observations", self.on_record)
        async with self.page.expect_response(f"{SHOP}/api/checkouts") as created:
            await self.page.goto(f"{SHOP}/checkout")
        checkout = await (await created.value).json()
        self.checkout = self.raw["checkout"] = checkout["id"]
        self.raw["price"] = checkout["quoted_paise"]
        await self.page.locator("[data-total]").wait_for()

    async def click(self) -> None:
        total = (await self.look())["total"]
        self.tries.append([None, None])
        self.clicks.append({"t": self.ms(), "total": total})
        await self.page.get_by_role("button", name="Try again" if len(self.tries) > 1 else "Place order").click()
        await self.page.wait_for_function("n => __probe.results.length === n", arg=len(self.tries), timeout=15_000)
        self.screens.append(await self.look())

    async def shop(self, fast: bool) -> None:
        """Everything up to the last visible result."""
        await self.open()
        await asyncio.sleep(self.plan.think_ms / 1000)
        self.zero = time.monotonic()
        self.alarms.clear()
        self.watcher = asyncio.create_task(self.watch_review(fast))
        await self.click()
        for _ in range(1, self.plan.tries):
            await asyncio.sleep(self.plan.retry_ms / 1000)
            await self.click()
        self.raw["at_result"] = await self.read_order()
        if self.files:
            shot = f"{self.plan.kind}-{self.plan.index}.png"
            await self.page.screenshot(path=self.files / shot)
            self.raw["evidence"] = f"{self.files.name}/{shot}"
        if self.plan.delivery == "reversed":
            await self.release_backwards()

    async def settle(self) -> None:
        """Stop once the page has had time to finish and there is an answer, or at the deadline."""
        await self.until(self.screens[-1]["t"] + SETTLE_MS)
        while self.ms() < DEADLINE_MS:
            answered = self.review and self.review["ready"] and self.review["verdict"] != "unknown"
            if answered and self.clip_saved.is_set():
                break
            await asyncio.sleep(0.05)

    async def finish(self) -> None:
        """Read every source at the same moment."""
        if self.late:
            await self.late
        self.watcher.cancel()
        await self.read_review()
        self.raw["at_end"] = await self.read_order()
        self.raw["screen_at_end"] = await self.look()
        self.raw["review"] = self.review
        self.raw["clip"] = await self.read_clip()
        self.raw["probe"] = await self.page.evaluate("__probe")

    async def close(self) -> dict:
        if self.watcher:
            self.watcher.cancel()
        self.raw |= {
            "tries_seen": self.tries, "clicks": self.clicks, "screens": self.screens, "records": self.records,
            "alarms": list(self.alarms), "timeline": self.timeline, "done_at": round(time.time(), 2),
        }
        for event, listener in self.listeners.items():
            self.page.remove_listener(event, listener)
        await self.page.unroute_all(behavior="ignoreErrors")
        return self.raw

    async def guarded(self, step) -> bool:
        """A journey that breaks is written down, not thrown away."""
        try:
            await step
            return True
        except (Error, psycopg.Error, OSError, ValueError, LookupError) as problem:
            self.raw["error"] = f"{type(problem).__name__}: {str(problem).splitlines()[0][:200]}"
            return False


# Plans


def shares(total: int, weights: dict[str, int]) -> dict[str, int]:
    """Split a total by weight. Leftovers go to the largest remainders."""
    whole = sum(weights.values())
    counts = {name: total * weight // whole for name, weight in weights.items()}
    by_remainder = sorted(weights, key=lambda name: -(total * weights[name] % whole))
    for name in by_remainder[: total - sum(counts.values())]:
        counts[name] += 1
    return counts


def pauses(rng: random.Random) -> dict[str, int]:
    return {"think_ms": rng.randint(300, 900), "retry_ms": rng.randint(500, 2500)}


def as_plan(case: dict, **more) -> Plan:
    return Plan(case=case["id"], **{key: value for key, value in case.items() if key != "id"}, **more)


def frozen_plan(cases: dict, smoke: bool, rng: random.Random) -> Iterator[Plan]:
    index = 0
    for repetition, price in enumerate(cases["prices"][: 1 if smoke else None]):
        for delivery in cases["deliveries"][: 1 if smoke else None]:
            for case in cases["cases"]:
                yield as_plan(case, index=index, kind="journey", price=price, delivery=delivery,
                              repetition=repetition, **pauses(rng))
                index += 1


def control_plan(cases: dict) -> list[Plan]:
    return [
        as_plan({"delivery": "ordered", **case}, index=index, kind="control", think_ms=500, retry_ms=500)
        for index, case in enumerate(cases["controls"])
    ]


def soak_plan(cases: dict, count: int, rng: random.Random) -> list[Plan]:
    mix = cases["soak"]
    planted = round(count * mix["planted_percent"] / 100)
    counts = shares(planted, mix["planted"]) | shares(count - planted, mix["healthy"])
    by_id = {case["id"]: case for case in cases["cases"]}
    order = [name for name, times in counts.items() for _ in range(times)]
    rng.shuffle(order)
    return [
        as_plan(by_id[name], index=index, kind="journey", price=rng.choice(cases["prices"]), **pauses(rng))
        for index, name in enumerate(order)
    ]


# Running


class Log:
    def __init__(self, path: Path):
        self.file = path.open("a")

    def add(self, line: dict) -> None:
        self.file.write(json.dumps(line, separators=(",", ":"), ensure_ascii=False) + "\n")
        self.file.flush()


async def new_context(stack: Stack) -> BrowserContext:
    context = await stack.browser.new_context(viewport={"width": 1280, "height": 900}, locale="en-IN")
    await context.add_init_script(PROBE)
    return context


async def run_frozen(stacks: dict[str, Stack], cases: dict, plans: list[Plan], log: Log, files: Path) -> None:
    """One click at a time. The wait for the deadline runs in the background."""
    waiting: set[asyncio.Task] = set()

    async def end(journey: Journey, context: BrowserContext, shopped: bool) -> None:
        if shopped:
            await journey.until(DEADLINE_MS)
            await journey.guarded(journey.finish())
        log.add(await journey.close())
        await journey.page.close()
        if not context.pages:
            await context.close()

    async def start(plan: Plan, shared: BrowserContext | None = None) -> None:
        stack = stacks[plan.build]
        context = shared or await new_context(stack)
        journey = Journey(stack, plan, await context.new_page(), files)
        shopped = await journey.guarded(journey.shop(fast=True))
        waiting.add(asyncio.create_task(end(journey, context, shopped)))

    for done, plan in enumerate(plans, 1):
        await start(plan)
        if done % 50 == 0:
            print(f"{done}/{len(plans)} clicked", flush=True)
    tab_a, tab_b, copy = control_plan(cases)
    browser = await new_context(stacks["none"])
    await asyncio.gather(start(tab_a, browser), start(tab_b, browser))
    await start(copy)
    await asyncio.gather(*waiting)


async def run_overhead(recorded: Stack, plain: Stack, price: int, log: Log) -> None:
    """The same healthy order with the recorder on and off, in rotating order."""
    modes = [("selective", recorded), ("off", plain)]

    async def once(mode: str, stack: Stack, repeat: int, click: int) -> None:
        plan = Plan(click, "overhead", "clean", "none", "pass", 1, price, 500, 500, repetition=repeat)
        context = await new_context(stack)
        journey = Journey(stack, plan, await context.new_page())

        async def steps() -> None:
            await journey.open()
            await asyncio.sleep(plan.think_ms / 1000)
            await journey.click()
            journey.raw["probe"] = await journey.page.evaluate("__probe")

        await journey.guarded(steps())
        log.add(await journey.close() | {"mode": mode})
        await context.close()

    for mode, stack in modes:
        for click in range(WARMUP_CLICKS):
            await once(mode, stack, -1, click)  # Repeat -1 is warmup and is not scored.
    for repeat in range(OVERHEAD_REPEATS):
        for mode, stack in modes if repeat % 2 == 0 else reversed(modes):
            for click in range(OVERHEAD_CLICKS):
                await once(mode, stack, repeat, click)
        print(f"recorder cost, repeat {repeat + 1}/{OVERHEAD_REPEATS}", flush=True)


async def run_soak(stacks: dict[str, Stack], plans: list[Plan], log: Log, pages: int) -> None:
    todo = iter(plans)
    started, done = time.monotonic(), 0

    async def shopper() -> None:
        """One tab per build, used again for each new order."""
        nonlocal done
        tabs: dict[str, Page] = {}
        for plan in todo:
            stack = stacks[plan.build]
            if plan.build not in tabs:
                tabs[plan.build] = await (await new_context(stack)).new_page()
            journey = Journey(stack, plan, tabs[plan.build])
            for step in (journey.shop(fast=False), journey.settle(), journey.finish()):
                if "error" not in journey.raw:
                    await journey.guarded(step)
            log.add(await journey.close())
            if "error" in journey.raw:
                await tabs.pop(plan.build).context.close()
            done += 1
            if done % 250 == 0 or done == len(plans):
                rate = done / (time.monotonic() - started) * 60
                print(f"{done}/{len(plans)} journeys, {rate:.0f} per minute", flush=True)

    await asyncio.gather(*(shopper() for _ in range(pages)))


# The record of the run


def frozen_hashes() -> dict[str, str]:
    """Refuse to run if the cases, the truth or the scoring changed since they were frozen."""
    frozen = {}
    for line in (HERE / "manifest.sha256").read_text().splitlines():
        digest, name = line.split()
        if hashlib.sha256((HERE / name).read_bytes()).hexdigest() != digest:
            raise SystemExit(f"{name} changed after it was frozen")
        frozen[name] = digest
    if frozen.keys() != {"cases.json", "truth.json", "run.py", "grade.py"}:
        raise SystemExit("manifest.sha256 is incomplete")
    return frozen


def host() -> dict:
    cpu = next(line.split(":")[1].strip() for line in Path("/proc/cpuinfo").open() if "model name" in line)
    kb = int(Path("/proc/meminfo").read_text().split()[1])
    return {"cpu": cpu, "cores": os.cpu_count(), "memory_gb": round(kb / 1024**2, 1),
            "kernel": platform.release(), "docker_limits": "as in compose.yaml"}


def finished(path: Path) -> set[int]:
    """The journeys already on disk. A line cut short by an interruption is removed and run again."""
    if not path.exists():
        return set()
    text = path.read_text()
    whole = text[: text.rfind("\n") + 1]
    path.write_text(whole)
    return {json.loads(line)["index"] for line in whole.splitlines()}


async def main() -> None:
    ask = argparse.ArgumentParser()
    ask.add_argument("mode", choices=["smoke", "full", "soak"])
    ask.add_argument("out", type=Path)
    ask.add_argument("--seed", type=int, required=True)
    ask.add_argument("--count", type=int, default=0)
    ask.add_argument("--pages", type=int, default=16)
    ask.add_argument("--stack", action="append", required=True, metavar="NAME=PROJECT")
    args = ask.parse_args()

    frozen = frozen_hashes()
    cases = json.loads((HERE / "cases.json").read_text())
    rng = random.Random(args.seed)
    if args.mode == "soak":
        plans = soak_plan(cases, args.count, rng)
    else:
        plans = list(frozen_plan(cases, args.mode == "smoke", rng))

    lines, about = args.out / "journeys.jsonl", args.out / "manifest.json"
    done = finished(lines)
    if done and args.mode != "soak":
        raise SystemExit("only a soak can be resumed")
    manifest = json.loads(about.read_text()) if about.exists() else None
    planned = {case: sum(plan.case == case for plan in plans) for case in sorted({plan.case for plan in plans})}
    same = {"mode": args.mode, "seed": args.seed, "planned": planned, "frozen": frozen}
    if manifest and any(manifest[key] != value for key, value in same.items()):
        raise SystemExit("this folder belongs to a different run")

    projects = dict(pair.split("=") for pair in args.stack)
    async with async_playwright() as playwright:
        stacks = {}
        for name, project in projects.items():
            url = f"http://{project}-web-1:3000"
            stacks[name] = Stack(
                url=url,
                api=await playwright.request.new_context(base_url=url),
                db=await psycopg.AsyncConnection.connect(
                    f"postgresql://shop:local-only@{project}-db-1/shop", autocommit=True),
                browser=await playwright.chromium.launch(
                    args=[f"--host-resolver-rules=MAP shop.localhost {project}-web-1"]),
            )
        code = {"revision": os.environ.get("REVISION"), "dirty": os.environ.get("DIRTY") == "true"}
        first = stacks["none"]
        cursor = await first.db.execute("SHOW server_version")
        manifest = manifest or {
            "run": args.out.name, **same,
            **code,
            "host": host(), "sessions": [],
            "versions": {
                "browser": f"Chromium {first.browser.version}", "playwright": version("playwright"),
                "psycopg": version("psycopg"), "python": platform.python_version(),
                "postgres": (await cursor.fetchone())[0],
            },
        }
        session = {"started": datetime.now(UTC).isoformat(timespec="seconds"), **code,
                   "journeys_before": len(done), "seconds": None}
        manifest["sessions"].append(session)
        about.write_text(json.dumps(manifest, indent=2) + "\n")
        began, log = time.monotonic(), Log(lines)

        if args.mode == "soak":
            manifest["pages"] = args.pages
            await run_soak(stacks, [plan for plan in plans if plan.index not in done], log, args.pages)
        else:
            files = args.out / "evidence"
            files.mkdir(exist_ok=True)
            await run_frozen(stacks, cases, plans, log, files)
        if args.mode == "full":
            await run_overhead(stacks["recorder_on"], stacks["recorder_off"], cases["prices"][0], log)

        session["seconds"] = round(time.monotonic() - began, 1)
        about.write_text(json.dumps(manifest, indent=2) + "\n")
        for stack in stacks.values():
            await stack.browser.close()
            await stack.db.close()


if __name__ == "__main__":
    asyncio.run(main())
