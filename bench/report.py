"""Write report.md for people. A soak also gets results.json for the home page.

python report.py results/<run>
"""
import json
import sys
from pathlib import Path

from grade import STRATEGIES

MARKS = {
    "wrong": ["right", "wrong_reason", "missed", "incomplete", "setup_failure"],
    "healthy": ["right", "false_alarm", "unsure", "incomplete", "setup_failure"],
    "unknown": ["right", "too_sure", "false_alarm", "incomplete", "setup_failure"],
}
TITLES = {
    "wrong": "Wrong orders",
    "healthy": "Healthy orders",
    "unknown": "Orders nobody can prove",
}
RULES = {
    "all": "Keep everything",
    "errors": "Keep only failures on screen",
    "selective": "Keep problems and unknowns",
    "off": "Keep nothing",
}


def table(head: list[str], rows: list[list]) -> list[str]:
    lines = [head, ["---"] * len(head), *rows]
    return ["| " + " | ".join("–" if cell is None else str(cell) for cell in line) + " |" for line in lines] + [""]


def megabytes(count: int) -> str:
    return f"{count / 1e6:.2f} MB"


def compared(summary: dict) -> list[str]:
    # In a soak the first look at the database is not reported: only settled readings are compared.
    shown = [name for name in STRATEGIES if summary["mode"] != "soak" or name != "B1"]
    lines = []
    for group, title in TITLES.items():
        total = summary["planned"][group]
        if not total:
            continue
        head = ["", *(name.replace("_", " ") for name in MARKS[group])]
        rows = []
        for name in shown:
            counts = summary["strategies"][name][group]
            if "not_scored" in counts:
                rows.append([STRATEGIES[name], "cannot answer", *[None] * (len(head) - 2)])
            else:
                rows.append([STRATEGIES[name], *(counts.get(key, 0) for key in MARKS[group])])
        lines += [f"## {title}, {total}", "", *table(head, rows)]
    return lines


def observer(summary: dict) -> list[str]:
    facts, rows = summary["observer"], []
    for group in ("wrong", "healthy"):
        time = facts["time_to_right_answer"][group]
        rows.append([TITLES[group], time["samples"], time["median_ms"], time["p95_ms"], time["max_ms"], time["never_right"]])
    kept = facts["first_failure_kept_after_retry"]
    step = "50 ms for the first 2 s, then every 250 ms" if summary["mode"] != "soak" else "250 ms"
    return [
        "## Time from the first click to the right answer", "",
        *table(["", "samples", "median ms", "p95 ms", "max ms", "never right"], rows),
        f"The harness asked every {step}, on one monotonic clock. "
        "In a retry the clock includes the shopper's pause.", "",
        f"- Right answers that later changed: {facts['changed_its_mind']}",
        f"- Answers with wrong amounts: {facts['amounts_wrong']}",
        f"- Retries that still show the first failure: {kept['kept']} of {kept['of']}",
        f"- Most orders saved for one checkout: {summary['most_orders_per_checkout']}", "",
    ]


def replay(summary: dict) -> list[str]:
    stored = summary["storage"]
    rows = [
        [title, stored["rules"][rule]["clips"], megabytes(stored["rules"][rule]["bytes"]),
         round(stored["rules"][rule]["bytes"] / max(stored["journeys"], 1)),
         f"{stored['rules'][rule]['incident_clips']} of {stored['incidents']}"]
        for rule, title in RULES.items()
    ]
    return [
        "## Replay storage", "",
        "Every clip was recorded and stored once. Each rule is then applied to the same bytes.", "",
        *table(["Rule", "clips", "stored", "bytes per order", "usable clips of wrong orders"], rows),
        f"- Clips without a first picture, a click or a result: {stored['clips_unusable']}",
        f"- Clips that end before the last try: {stored['clips_cut_before_last_try']}", "",
    ]


def cost(summary: dict) -> list[str]:
    found = summary["overhead"]
    if not found:
        return []
    rows = [[title, found[key]["samples"], found[key]["median_ms"], found[key]["p95_ms"], found["long_task_ms"][mode]]
            for key, mode, title in (("recorder_on", "selective", "Recorder on"), ("recorder_off", "off", "Recorder off"))]
    return [
        "## What recording costs the shopper", "",
        *table(["Click to visible result", "samples", "median ms", "p95 ms", "long tasks, total ms"], rows),
        f"Added: {found['added_median_ms']} ms at the median and {found['added_p95_ms']} ms at p95. "
        f"By repeat, at the median: {', '.join(map(str, found['added_median_ms_by_repeat']))} ms. "
        f"Failed: {found['failed']}. Warmup clicks not scored: {found['warmup_not_scored']}.", "",
    ]


def about(summary: dict, manifest: dict) -> list[str]:
    host, versions = manifest["host"], manifest["versions"]
    seconds = sum(session["seconds"] or 0 for session in manifest["sessions"])
    failures = summary["setup_failures"]
    revisions = ", ".join(sorted({
        session["revision"] + (" with uncommitted changes" if session["dirty"] else "")
        for session in manifest["sessions"]}))
    lines = [
        "## About this run", "",
        f"- Revision {revisions}, seed {summary['seed']}",
        f"- {host['cpu']}, {host['cores']} cores, {host['memory_gb']} GB, Docker limits {host['docker_limits']}",
        f"- {versions['browser']}, Playwright {versions['playwright']}, PostgreSQL {versions['postgres']}",
        f"- {len(manifest['sessions'])} session(s), {seconds / 60:.1f} minutes not counting interrupted ones, {summary['recorded']} of {summary['planned']['total']} orders recorded",
        f"- Orders where the planned fault did not happen: {len(failures)}. They count as not right.",
        *(f"  - {item['case']} {item['index']}: {item['problem']}" for item in failures[:20]),
    ]
    if summary["controls"]:
        lines.append("- Extra controls, not in the counts: " + ", ".join(
            f"{name.replace('_', ' ')} {result}" for name, result in summary["controls"].items()))
    return [*lines, ""]


LIMITS = """## Read this with care

- All orders are synthetic and the faults are planted. This says nothing about how often real shops fail.
- The cases, prices and deliveries are variations of ten definitions, not separate bugs.
- "Error alerts" is a stand-in for any alarm on a failed request, a 5xx reply or a page exception. A refused order (409) is not an alarm. It is not a measurement of any product.
- When the click record is lost, "match" also counts as right for the direct check, because it watched the page itself.
- Exported tests are checked by `scripts/check.sh 5`, not here.
"""


def biggest_miss(summary: dict) -> str:
    planted = summary["planned"]["wrong"]
    ours = summary["strategies"]["C"]
    found, alarms = ours["wrong"].get("right", 0), ours["healthy"].get("false_alarm", 0)
    clips = summary["storage"]["rules"]["selective"]["incident_clips"]
    if found < planted:
        return f"Observer did not find {planted - found} of the {planted} wrong orders."
    if alarms:
        return f"Observer raised {alarms} false alarms on healthy orders."
    if clips < planted:
        return f"{planted - clips} of the {planted} wrong orders had no usable clip."
    direct = summary["strategies"]["B2"]["wrong"].get("right", 0)
    if direct >= found:
        return "Checking the database directly finds just as many. Observer adds the replay, not extra finds."
    return "The faults were planted by us, so this says nothing about how often real shops fail."


def results(summary: dict) -> dict:
    rules = summary["storage"]["rules"]
    names = {"A": "Error alerts", "B2": "Database check", "C": "Observer"}
    return {
        "checkouts": summary["planned"]["total"],
        "planted": summary["planned"]["wrong"],
        "found": [{"name": name, "count": summary["strategies"][key]["wrong"].get("right", 0)} for key, name in names.items()],
        "false_alarms": summary["strategies"]["C"]["healthy"].get("false_alarm", 0),
        "stored_all_bytes": rules["all"]["bytes"],
        "stored_kept_bytes": rules["selective"]["bytes"],
        "clips_kept": rules["selective"]["incident_clips"],
        "miss": biggest_miss(summary),
    }


def main() -> None:
    folder = Path(sys.argv[1])
    summary = json.loads((folder / "summary.json").read_text())
    manifest = json.loads((folder / "manifest.json").read_text())
    parts = [compared(summary), observer(summary), replay(summary), cost(summary), about(summary, manifest)]
    text = "\n".join([f"# Benchmark, {summary['mode']}", "", *(line for part in parts for line in part), LIMITS])
    (folder / "report.md").write_text(text)
    if summary["mode"] == "soak":
        (folder / "results.json").write_text(json.dumps(results(summary), indent=2) + "\n")


if __name__ == "__main__":
    main()
