# /// script
# requires-python = ">=3.11"
# dependencies = [
#   "langchain==1.7.1",
#   "openinference-instrumentation-langchain==0.1.94",
#   "opentelemetry-sdk==1.46.2",
# ]
# ///
"""Capture a real LangChain tool loop using a deterministic, offline chat model."""
import argparse
import http.client
import json
import os

# Do not send this synthetic workload to a configured LangSmith account.
os.environ["LANGCHAIN_TRACING_V2"] = "false"
os.environ["LANGCHAIN_TRACING"] = "false"
os.environ["LANGSMITH_TRACING"] = "false"

from langchain.agents import create_agent
from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import AIMessage, ToolMessage
from langchain_core.outputs import ChatGeneration, ChatResult
from langchain_core.tools import tool
from openinference.instrumentation.langchain import LangChainInstrumentor
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import SimpleSpanProcessor
from opentelemetry.sdk.trace.export.in_memory_span_exporter import InMemorySpanExporter
from opentelemetry.trace import format_span_id, format_trace_id


@tool
def lookup_policy(category: str) -> str:
    """Look up the synthetic return policy."""
    return "30 days" if category == "standard" else "14 days"


class LocalPolicyModel(BaseChatModel):
    @property
    def _llm_type(self):
        return "offline-policy"

    def bind_tools(self, tools, **kwargs):
        return self

    def _generate(self, messages, **kwargs):
        if isinstance(messages[-1], ToolMessage):
            answer = AIMessage(content=f"Return within {messages[-1].content}.")
        else:
            answer = AIMessage(content="", tool_calls=[{
                "name": "lookup_policy", "args": {"category": "standard"}, "id": "policy-1"
            }])
        return ChatResult(generations=[ChatGeneration(message=answer)])


def capture():
    provider = TracerProvider()
    exporter = InMemorySpanExporter()
    provider.add_span_processor(SimpleSpanProcessor(exporter))
    instrumentor = LangChainInstrumentor()
    instrumentor.instrument(tracer_provider=provider)
    try:
        agent = create_agent(model=LocalPolicyModel(), tools=[lookup_policy], name="returns_agent")
        result = agent.invoke({"messages": [{"role": "user", "content": "Standard return window?"}]})
        if result["messages"][-1].content != "Return within 30 days.":
            raise RuntimeError("Tool result did not reach the model")
        spans = exporter.get_finished_spans()
    finally:
        instrumentor.uninstrument()
        provider.shutdown()

    # OTLP/HTTP JSON uses hex IDs and decimal strings for nanoseconds.
    # Send no prompt, answer, tool arguments, events or status messages.
    records = []
    kind_key = "openinference.span.kind"
    for span in spans:
        record = {
            "traceId": format_trace_id(span.context.trace_id),
            "spanId": format_span_id(span.context.span_id),
            "name": span.name,
            "startTimeUnixNano": str(span.start_time),
            "endTimeUnixNano": str(span.end_time),
            "status": {"code": span.status.status_code.value},
            "attributes": [{"key": kind_key, "value": {"stringValue": span.attributes[kind_key]}}],
        }
        if span.parent:
            record["parentSpanId"] = format_span_id(span.parent.span_id)
        records.append(record)
    kinds = [s.attributes[kind_key] for s in spans]
    if kinds.count("LLM") != 2 or kinds.count("TOOL") != 1 or len({s["traceId"] for s in records}) != 1:
        raise RuntimeError(f"Unexpected agent topology: {kinds}")
    return {"resourceSpans": [{
        "resource": {"attributes": [{"key": "service.name", "value": {"stringValue": "langchain-local"}}]},
        "scopeSpans": [{"spans": records}],
    }]}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--json", action="store_true", help="Print the sanitized batch instead of sending")
    args = parser.parse_args()
    batch = capture()
    if args.json:
        print(json.dumps(batch, indent=2))
        return
    key = os.environ.get("TRACE_KEY")
    if not key:
        parser.error("Set TRACE_KEY to the local ingest key or use --json")
    connection = http.client.HTTPConnection("127.0.0.1", int(os.getenv("TRACE_API_PORT", "4000")), timeout=10)
    try:
        connection.request("POST", "/v1/traces", json.dumps(batch),
                           {"Authorization": "Bearer " + key, "Content-Type": "application/json"})
        response = connection.getresponse()
        if response.status != 200:
            raise RuntimeError(f"Local trace ingestion returned HTTP {response.status}")
        print(batch["resourceSpans"][0]["scopeSpans"][0]["spans"][0]["traceId"])
    finally:
        connection.close()


if __name__ == "__main__":
    main()
