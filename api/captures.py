"""Check a replay before it is stored. A bad one is refused, never cut short."""
import json
import zlib

MAX_GZIP = 1024 * 1024
MAX_JSON = 2 * 1024 * 1024
MAX_NODES = 100_000
FULL_SNAPSHOT, META = 2, 4


class BadCapture(Exception):
    pass


class TooLarge(Exception):
    pass


def _unzip(body: bytes) -> bytes:
    if len(body) > MAX_GZIP:
        raise TooLarge
    gzip = zlib.decompressobj(wbits=31)
    try:
        text = gzip.decompress(body, MAX_JSON + 1)
    except zlib.error:
        raise BadCapture from None
    if len(text) > MAX_JSON:
        raise TooLarge
    if not gzip.eof or gzip.unused_data:
        raise BadCapture
    # Two megabytes of "{}" would need hundreds of megabytes once parsed.
    if text.count(b"{") + text.count(b"[") > MAX_NODES:
        raise TooLarge
    return text


def _is_event(event: object) -> bool:
    return (
        isinstance(event, dict)
        and event.keys() <= {"type", "data", "timestamp"}
        and type(event.get("type")) is int
        and 0 <= event["type"] <= 6
        and type(event.get("timestamp")) in (int, float)
        and isinstance(event.get("data"), dict)
    )


def check(body: bytes) -> None:
    try:
        envelope = json.loads(_unzip(body))
    except (ValueError, RecursionError):
        raise BadCapture from None
    if not isinstance(envelope, dict) or envelope.keys() != {"version", "events"}:
        raise BadCapture
    events = envelope["events"]
    if envelope["version"] != 1 or not isinstance(events, list) or len(events) < 2:
        raise BadCapture
    if not all(map(_is_event, events)):
        raise BadCapture
    # Without the first full picture of the page there is nothing to replay.
    if [events[0]["type"], events[1]["type"]] != [META, FULL_SNAPSHOT]:
        raise BadCapture
