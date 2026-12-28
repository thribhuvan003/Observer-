"""Review outdated checkouts, one at a time. Safe to kill and safe to run twice."""
import logging
import signal
import threading
import time

import psycopg

import judge
import store

IDLE_SECONDS = 0.05
SWEEP_SECONDS = 1
CATCH_UP = 50

log = logging.getLogger("worker")


def review_one() -> bool:
    """Return False when nothing is waiting."""
    with store.evidence.connection() as db:
        checkout_id = store.claim_review(db)
        if checkout_id is None:
            return False
        evidence = store.read_evidence(db, checkout_id)
        store.finish_review(db, checkout_id, judge.decide(evidence), evidence.closed)
        return True


def catch_up() -> None:
    """Do the waiting reviews now, for a host that cannot keep this process running."""
    store.request_missed_reviews()
    for _ in range(CATCH_UP):
        if not review_one():
            return


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(message)s")
    stop = threading.Event()
    for name in (signal.SIGTERM, signal.SIGINT):
        signal.signal(name, lambda *_: stop.set())
    with store.evidence:
        next_sweep = 0.0
        while not stop.is_set():
            try:
                if time.monotonic() >= next_sweep:
                    store.request_missed_reviews()
                    next_sweep = time.monotonic() + SWEEP_SECONDS
                busy = review_one()
            except psycopg.Error as exc:
                log.warning("review will be retried: %s", type(exc).__name__)
                busy = False
            if not busy:
                stop.wait(IDLE_SECONDS)


if __name__ == "__main__":
    main()
