import { z } from "zod";
import type { Span } from "./store.js";

const id = (size: number) =>
  z
    .string()
    .length(size)
    .regex(/^(?!0+$)[a-f0-9]+$/i)
    .toLowerCase();
const time = z
  .union([
    z.string().regex(/^\d{1,20}$/),
    z.number().int().nonnegative().transform(String),
  ])
  .refine((v) => v.length < 20 || v <= "18446744073709551615");
const label = z
  .string()
  .min(1)
  .max(256)
  .refine((v) => !v.includes("\0") && Buffer.from(v).toString() === v);
const span = z.object({
  traceId: id(32),
  spanId: id(16),
  parentSpanId: z.union([z.literal(""), id(16)]).optional(),
  name: label,
  startTimeUnixNano: time,
  endTimeUnixNano: time,
  status: z
    .object({
      code: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
    })
    .optional(),
});
const batch = z.object({
  resourceSpans: z
    .array(
      z.object({
        resource: z
          .object({
            attributes: z
              .array(
                z.object({
                  key: z.string(),
                  value: z
                    .object({ stringValue: z.string().optional() })
                    .optional(),
                }),
              )
              .optional(),
          })
          .optional(),
        scopeSpans: z
          .array(z.object({ spans: z.array(span).optional() }))
          .optional(),
      }),
    )
    .optional(),
});

export function decode(body: unknown): Span[] | 400 | 413 {
  const parsed = batch.safeParse(body);
  if (!parsed.success) return 400;
  const unique = new Map<string, Span>();
  let count = 0;
  for (const group of parsed.data.resourceSpans ?? []) {
    const service =
      group.resource?.attributes?.find((a) => a.key === "service.name")?.value
        ?.stringValue ?? "unknown_service";
    if (!label.safeParse(service).success) return 400;
    for (const scope of group.scopeSpans ?? [])
      for (const s of scope.spans ?? []) {
        if (++count > 500) return 413;
        if (
          BigInt(s.endTimeUnixNano) < BigInt(s.startTimeUnixNano) ||
          s.parentSpanId === s.spanId
        )
          return 400;
        const key = s.traceId + s.spanId;
        if (!unique.has(key))
          unique.set(key, {
            ...s,
            parentSpanId: s.parentSpanId || undefined,
            service,
            status: s.status?.code ?? 0,
          });
      }
  }
  return [...unique.values()];
}
