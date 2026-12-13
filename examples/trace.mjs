import { env } from "node:process";
import { TracerProvider, SimpleSpanProcessor } from "@opentelemetry/sdk-trace";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";

if (!env.TRACE_KEY) throw new Error("Set TRACE_KEY");
const exporter = new OTLPTraceExporter({
  url: `http://127.0.0.1:${Number(env.TRACE_API_PORT ?? 4000)}/v1/traces`,
  headers: { Authorization: "Bearer " + env.TRACE_KEY },
});
const provider = new TracerProvider({
  spanProcessors: [new SimpleSpanProcessor({ exporter })],
});
const span = provider.getTracer("pilot").startSpan("synthetic.lookup");
span.end();
try {
  await provider.forceFlush();
  globalThis.console.log(span.spanContext().traceId);
} finally {
  await provider.shutdown();
}
