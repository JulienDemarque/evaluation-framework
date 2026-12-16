export type Json =
  | null
  | boolean
  | number
  | string
  | readonly Json[]
  | { readonly [key: string]: Json };

function invalid(): never {
  throw new TypeError("Expected lossless JSON");
}

// Serialize directly: JSON.stringify on a sorted object still reorders integer keys.
export function canonical(value: Json): string {
  const path = new Set<object>();
  function encode(v: Json): string {
    if (v === null || typeof v === "boolean" || typeof v === "string")
      return JSON.stringify(v);
    if (typeof v === "number") {
      if (
        !Number.isFinite(v) ||
        Object.is(v, -0) ||
        (Number.isInteger(v) && !Number.isSafeInteger(v))
      )
        invalid();
      return JSON.stringify(v);
    }
    if (typeof v !== "object" || path.has(v)) invalid();
    path.add(v);
    const array = Array.isArray(v);
    const prototype = Object.getPrototypeOf(v);
    if (
      array
        ? prototype !== Array.prototype
        : prototype !== Object.prototype && prototype !== null
    )
      invalid();
    const keys = Object.keys(v);
    if (Reflect.ownKeys(v).length !== keys.length + Number(array)) invalid();
    if (array && keys.length !== v.length) invalid();
    const entries = (array ? keys : keys.sort()).map((key, index) => {
      if (array && key !== String(index)) invalid();
      const descriptor = Object.getOwnPropertyDescriptor(v, key);
      if (!descriptor || !("value" in descriptor)) invalid();
      const text = encode(descriptor.value);
      return array ? text : JSON.stringify(key) + ":" + text;
    });
    path.delete(v);
    return array
      ? "[" + entries.join(",") + "]"
      : "{" + entries.join(",") + "}";
  }
  return encode(value);
}
