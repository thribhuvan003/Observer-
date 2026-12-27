"""Real OpenTelemetry spans, printed locally. Nothing leaves the machine."""
from collections.abc import Iterator
from contextlib import contextmanager
from uuid import UUID

from opentelemetry import trace
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor, ConsoleSpanExporter

_provider = TracerProvider()
_provider.add_span_processor(
    BatchSpanProcessor(ConsoleSpanExporter(formatter=lambda span: span.to_json(indent=None) + "\n"))
)
_tracer = trace.get_tracer("observer", tracer_provider=_provider)


@contextmanager
def span(name: str, **ids: UUID) -> Iterator[str]:
    """Open a span that carries only synthetic IDs, and give back its trace ID."""
    with _tracer.start_as_current_span(name) as current:
        for key, value in ids.items():
            current.set_attribute(key, str(value))
        yield format(current.get_span_context().trace_id, "032x")


def flush() -> None:
    _provider.shutdown()
