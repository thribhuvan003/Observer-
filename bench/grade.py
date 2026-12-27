"""Score a run from its raw lines. Shares no code with the app.

python grade.py results/<run>            writes summary.json and scores.jsonl
python grade.py results/<run> --verify   recomputes them and fails if anything differs
"""
import argparse
import hashlib
import json
import math
import statistics
from collections import Counter
from pathlib import Path

HERE = Path(__file__).parent
PROBLEMS = {"amount_mismatch", "saved_despite_failure", "success_without_order"}
CLIP_PAUSE_MS = 1000  # The page stops recording this long after a result.
STRATEGIES = {
    "A": "Error alerts",
    "B1": "Direct check, when the result appears",
    "B2": "Direct check, at the end",
    "C": "Observer",
}


def paise(text: str | None) -> int | None:
    """What a person reads: "₹799" is 79900."""
    digits = (text or "").removeprefix("₹").replace(",", "")
    return round(float(digits) * 100) if digits.replace(".", "", 1).isdigit() else None


# The three ways to look for a wrong order


def direct_check(line: dict, screen: dict | None, database: dict | None) -> str | None:
    """What one careful test would say from the screen and one database read."""
    if screen is None or database is None:
        return None
    shown = paise(line["clicks"][-1]["total"])
    result = screen["result"]
    if shown is None or result not in ("Order placed", "Order failed"):
        return "unknown"
    if database["orders"]:
        if any(saved != shown for saved in database["orders"]):
            return "amount_mismatch"
        return "match" if result == "Order placed" else "saved_despite_failure"
    if database["phase"] != "closed":
        return "unknown"
    return "match" if result == "Order failed" else "success_without_order"


def observer(line: dict) -> str | None:
    review = line.get("review")
    return review["verdict"] if review and review["ready"] else None


def answers(line: dict) -> dict[str, str | None]:
    last_screen = line["screens"][-1] if line["screens"] else None
    return {
        "A": "alarm" if line["alarms"] else "quiet",
        "B1": direct_check(line, last_screen, line.get("at_result")),
        "B2": direct_check(line, line.get("screen_at_end"), line.get("at_end")),
        "C": observer(line),
    }


# Did the planted fault really happen?


def expected_records(line: dict, truth: dict) -> list[list]:
    lost = truth.get("lost_record")
    kinds = [kind for _ in truth["tries"] for kind in ("submit", "result") if kind != lost]
    if line["delivery"] == "reversed":
        kinds.reverse()
    copies = {"duplicate": {"submit": [201, 200], "result": [201, 200]}, "conflict": {"submit": [201, 409]}}
    replies = copies.get(line["delivery"], {})
    return [[kind, status] for kind in kinds for status in replies.get(kind, [201])]


def setup_problem(line: dict, truth: dict) -> str | None:
    end = line.get("at_end")
    if line.get("error") or end is None:
        return line.get("error", "no final reading")
    if any(paise(click["total"]) != line["price"] for click in line["clicks"]):
        return "the page showed another price"
    if [screen["result"] for screen in line["screens"]] != truth["screens"]:
        return "the page showed another result"
    if line["tries_seen"] != truth["tries"]:
        return "the network did something else"
    saved = [] if truth["saved_extra"] is None else [line["price"] + truth["saved_extra"]]
    if end["orders"] != saved or end["phase"] != truth["phase"] or end["quoted"] != line["price"]:
        return "the database holds something else"
    if line["delivery"]:
        dropped = [record for record in line["records"] if record[1] is None]
        delivered = [record for record in line["records"] if record[1] is not None]
        if bool(dropped) != ("lost_record" in truth) or delivered != expected_records(line, truth):
            return "the browser records arrived another way"
    return None


# Scoring


def mark(strategy: str, answer: str | None, truth: dict) -> str:
    want = truth["verdict"]
    if strategy == "A":
        if want == "unknown":
            return "not_scored"  # An alarm cannot say "unknown".
        return "right" if (answer == "alarm") == (want in PROBLEMS) else "false_alarm" if answer == "alarm" else "missed"
    if answer is None:
        return "incomplete"
    if answer == want or (strategy.startswith("B") and answer == truth.get("direct_check_verdict")):
        return "right"
    if want in PROBLEMS:
        return "wrong_reason" if answer in PROBLEMS else "missed"
    if answer in PROBLEMS:
        return "false_alarm"
    return "unsure" if answer == "unknown" else "too_sure"


def first_right(line: dict, want: str) -> tuple[float | None, int]:
    """When Observer first had the right answer, and how often it changed its mind after that."""
    ready = [entry for entry in line["timeline"] if entry["ready"]]
    for position, entry in enumerate(ready):
        if entry["verdict"] == want:
            return entry["t"], sum(later["verdict"] != want for later in ready[position:])
    return None, 0


def usable(clip: dict | None) -> bool:
    """It has the first full picture, the click and the result."""
    return bool(clip and clip["first_events"] == [4, 2] and clip["submits"] and clip["results"])


def selective_keeps(line: dict) -> bool:
    """The page's rule: drop the clip only when the first settled answer after the pause is a match."""
    attempt = min(max(line["clip"]["results"], 1), len(line["screens"]))
    pause = line["screens"][attempt - 1]["t"] + CLIP_PAUSE_MS
    later = line["clicks"][attempt]["t"] if attempt < len(line["clicks"]) else math.inf
    before = [entry for entry in line["timeline"] if entry["t"] <= pause][-1:]
    during = [entry for entry in line["timeline"] if pause < entry["t"] < later]
    known = [e["verdict"] for e in before + during if e["ready"] and e["verdict"] != "unknown"]
    return not known or known[0] != "match"


def nearest_rank(values: list[float], share: float) -> float | None:
    return sorted(values)[math.ceil(share * len(values)) - 1] if values else None


def spread(values: list[float]) -> dict:
    return {
        "samples": len(values),
        "median_ms": round(statistics.median(values), 1) if values else None,
        "p95_ms": round(nearest_rank(values, 0.95), 1) if values else None,
        "max_ms": round(max(values), 1) if values else None,
    }


def storage(lines: list[dict], incidents: set[int]) -> dict:
    clips = [line for line in lines if line.get("clip")]
    rules = {
        "all": lambda line: True,
        "errors": lambda line: any(screen["result"] == "Order failed" for screen in line["screens"]),
        "selective": selective_keeps,
        "off": lambda line: False,
    }
    table = {}
    for name, keeps in rules.items():
        kept = [line for line in clips if keeps(line)]
        table[name] = {
            "bytes": sum(line["clip"]["bytes"] for line in kept),
            "clips": len(kept),
            "incident_clips": sum(line["index"] in incidents and usable(line["clip"]) for line in kept),
        }
    return {
        "journeys": len(lines),
        "incidents": len(incidents),
        "clips_stored": len(clips),
        "clips_unusable": sum(not usable(line["clip"]) for line in clips),
        "clips_cut_before_last_try": sum(line["clip"]["results"] < len(line["screens"]) for line in clips),
        "rules": table,
    }


def overhead(lines: list[dict]) -> dict | None:
    scored = [line for line in lines if line["repetition"] >= 0]
    if not scored:
        return None

    def times(mode: str, repeat: int | None = None) -> list[float]:
        return [
            line["probe"]["results"][0] - line["probe"]["clicks"][0]
            for line in scored
            if line["mode"] == mode and "error" not in line and repeat in (None, line["repetition"])
        ]

    on, off = spread(times("selective")), spread(times("off"))
    repeats = sorted({line["repetition"] for line in scored})
    return {
        "recorder_on": on,
        "recorder_off": off,
        "added_median_ms": round(on["median_ms"] - off["median_ms"], 1),
        "added_p95_ms": round(on["p95_ms"] - off["p95_ms"], 1),
        "added_median_ms_by_repeat": [
            round(statistics.median(times("selective", r)) - statistics.median(times("off", r)), 1) for r in repeats
        ],
        "long_task_ms": {
            mode: round(sum(line["probe"]["long_ms"] for line in scored if line["mode"] == mode and "probe" in line), 1)
            for mode in ("selective", "off")
        },
        "failed": sum("error" in line for line in scored),
        "warmup_not_scored": len(lines) - len(scored),
    }


def grade(folder: Path) -> tuple[dict, str]:
    truth = json.loads((HERE / "truth.json").read_text())
    manifest = json.loads((folder / "manifest.json").read_text())
    raw = (folder / "journeys.jsonl").read_bytes()
    lines = [json.loads(line) for line in raw.decode().splitlines()]
    journeys = [line for line in lines if line["kind"] == "journey"]
    controls = [line for line in lines if line["kind"] == "control"]

    # Planned journeys that left no line still count in every denominator below.
    planned = manifest["planned"]
    seen = Counter(line["case"] for line in journeys)
    if len({line["index"] for line in journeys}) != len(journeys) or seen - Counter(planned):
        raise SystemExit("journeys.jsonl does not match the plan")

    groups = {"wrong": PROBLEMS, "healthy": {"match"}, "unknown": {"unknown"}}
    planned_in = {
        name: sum(count for case, count in planned.items() if truth["cases"][case]["verdict"] in verdicts)
        for name, verdicts in groups.items()
    }
    marks = {strategy: {name: Counter() for name in groups} for strategy in STRATEGIES}
    by_case = {strategy: {case: 0 for case in planned} for strategy in STRATEGIES}
    problems, scores, times, reversals = [], [], {"wrong": [], "healthy": []}, 0
    amounts_wrong = history_kept = 0

    for line in journeys:
        case = truth["cases"][line["case"]]
        group = next(name for name, verdicts in groups.items() if case["verdict"] in verdicts)
        problem = setup_problem(line, case)
        if problem:
            problems.append({"index": line["index"], "case": line["case"], "problem": problem})
        right_at, changed = first_right(line, case["verdict"])
        if group != "unknown" and not problem:
            reversals += changed
            if right_at is not None:
                times[group].append(right_at)
        review = line.get("review") or {}
        if observer(line) not in (None, "unknown"):
            saved = (line["at_end"]["orders"] or [None])[0]
            amounts_wrong += [review["shown"], review["saved"]] != [paise(line["clicks"][-1]["total"]), saved]
        if len(case["tries"]) == 2:
            history_kept += [outcome for _, outcome in review.get("tries", [])] == ["failure", "success"]

        end = line.get("at_end") or {}
        moments = {
            "A": line["alarms"][0]["t"] if line["alarms"] else None,
            "B1": (line.get("at_result") or {}).get("t"), "B2": end.get("t"), "C": right_at,
        }
        for strategy, answer in answers(line).items():
            result = "setup_failure" if problem else mark(strategy, answer, case)
            marks[strategy][group][result] += 1
            by_case[strategy][line["case"]] += result == "right"
            scores.append({
                "index": line["index"], "case": line["case"], "repetition": line["repetition"],
                "delivery": line["delivery"], "strategy": strategy, "expected": case["verdict"],
                "observed": answer, "score": result, "reason": review.get("reasons") if strategy == "C" else None,
                "complete": answer is not None and not problem,
                "revision": review.get("revision") if strategy == "C" else None,
                "time_ms": moments[strategy], "bytes": (line.get("clip") or {}).get("bytes", 0),
                "order_count": len(end.get("orders", [])), "evidence": line.get("evidence"),
            })

    for strategy in marks:
        for name, counts in marks[strategy].items():
            missing = planned_in[name] - counts.total()
            if missing:
                counts["incomplete"] += missing

    control_scores = {}
    for line in controls:
        case = truth["controls"][line["case"]]
        problem = setup_problem(line, case)
        control_scores[line["case"]] = problem or mark("C", observer(line), case)

    incidents = {line["index"] for line in journeys if truth["cases"][line["case"]]["verdict"] in PROBLEMS}
    scores_text = "".join(json.dumps(score, separators=(",", ":")) + "\n" for score in scores)
    summary = {
        "run": manifest["run"], "mode": manifest["mode"], "seed": manifest["seed"],
        "journeys_sha256": hashlib.sha256(raw).hexdigest(),
        "manifest_sha256": hashlib.sha256((folder / "manifest.json").read_bytes()).hexdigest(),
        "scores_sha256": hashlib.sha256(scores_text.encode()).hexdigest(),
        "planned": planned_in | {"total": sum(planned.values())},
        "recorded": len(journeys),
        "setup_failures": problems,
        "most_orders_per_checkout": max((len((line.get("at_end") or {}).get("orders", [])) for line in journeys), default=0),
        "strategies": {
            strategy: {name: dict(sorted(counts.items())) for name, counts in marks[strategy].items()}
            for strategy in STRATEGIES
        },
        "right_by_case": by_case,
        "observer": {
            "time_to_right_answer": {name: spread(values) | {"never_right": planned_in[name] - len(values)}
                                     for name, values in times.items()},
            "changed_its_mind": reversals,
            "amounts_wrong": amounts_wrong,
            "first_failure_kept_after_retry": {
                "kept": history_kept,
                "of": sum(count for case, count in planned.items() if len(truth["cases"][case]["tries"]) == 2),
            },
        },
        "storage": storage(journeys, incidents),
        "overhead": overhead([line for line in lines if line["kind"] == "overhead"]),
        "controls": control_scores,
    }
    return summary, scores_text


def check_frozen(folder: Path) -> None:
    frozen = json.loads((folder / "manifest.json").read_text())["frozen"]
    for name, digest in frozen.items():
        if hashlib.sha256((HERE / name).read_bytes()).hexdigest() != digest:
            raise SystemExit(f"{name} is not the version this run was frozen with")


def main() -> None:
    ask = argparse.ArgumentParser()
    ask.add_argument("folder", type=Path)
    ask.add_argument("--verify", action="store_true")
    args = ask.parse_args()
    check_frozen(args.folder)
    summary, scores = grade(args.folder)
    published, table = args.folder / "summary.json", args.folder / "scores.jsonl"
    if not args.verify:
        table.write_text(scores)
        published.write_text(json.dumps(summary, indent=2) + "\n")
        return
    if json.loads(published.read_text()) != summary or table.read_text() != scores:
        raise SystemExit("FAIL: the published numbers do not follow from the raw lines")
    print("The published numbers follow from the raw lines.")


if __name__ == "__main__":
    main()
