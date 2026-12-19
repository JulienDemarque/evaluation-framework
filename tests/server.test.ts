import { afterEach, beforeEach, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({
  listen: vi.fn(),
  close: vi.fn(),
  log: { error: vi.fn() },
  embedded: vi.fn(),
  external: vi.fn(),
  build: vi.fn(),
}));
vi.mock("../apps/api/src/app.js", () => ({ buildApp: api.build }));
vi.mock("../apps/api/src/store.js", () => ({ openStore: api.embedded }));
vi.mock("../apps/api/src/postgres.js", () => ({
  openPostgresStore: api.external,
}));
const start = () => import("../apps/api/src/server.js");
const exit = process.exitCode;
const signals = ["SIGINT", "SIGTERM"] as const;
const existing = signals.map((s) => process.listeners(s));
beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv("EXPERIMENT_DASHBOARD", undefined);
  api.build.mockReturnValue(api);
  for (const name of ["TRACE_DATABASE_URL", "TRACE_DIR", "PORT", "REVIEW_KEYS"])
    vi.stubEnv(name, undefined);
  vi.stubEnv("TRACE_KEYS", JSON.stringify({ demo: "a".repeat(32) }));
});
afterEach(() => {
  signals.forEach((s, i) => {
    for (const fn of process.listeners(s))
      if (!existing[i].includes(fn)) process.removeListener(s, fn);
  });
  process.exitCode = exit;
  vi.unstubAllEnvs();
});
it("starts on loopback with embedded storage and closes on termination", async () => {
  await start();
  expect(api.embedded).toHaveBeenCalledWith(".trace-data");
  expect(api.listen).toHaveBeenCalledWith({ host: "127.0.0.1", port: 4000 });
  const stop = process
    .listeners("SIGTERM")
    .find((fn) => !existing[1].includes(fn))!;
  stop("SIGTERM");
  expect(api.close).toHaveBeenCalledOnce();
});
it("supports health-only mode and cleans up a failed listen", async () => {
  vi.stubEnv("TRACE_KEYS", undefined);
  vi.stubEnv("PORT", "4200");
  api.listen.mockRejectedValueOnce(Error("occupied"));
  await start();
  expect(api.build).toHaveBeenCalledWith();
  expect(api.listen).toHaveBeenCalledWith({ host: "127.0.0.1", port: 4200 });
  expect(api.close).toHaveBeenCalledOnce();
  expect(process.exitCode).toBe(1);
});
it("uses memory when isolated by the test harness", async () => {
  vi.stubEnv("TRACE_DATABASE_URL", "");
  vi.stubEnv("TRACE_DIR", "memory://");
  await start();
  expect(api.embedded).toHaveBeenCalledWith("memory://");
});
it("refuses ambiguous backend settings", async () => {
  vi.stubEnv("TRACE_DATABASE_URL", "postgres://localhost/test");
  vi.stubEnv("TRACE_DIR", "data");
  await expect(start()).rejects.toThrow("Choose either");
  expect(api.external).not.toHaveBeenCalled();
});
it("opens the selected database and sanitizes failures without fallback", async () => {
  vi.stubEnv("TRACE_DATABASE_URL", "postgres://localhost/test");
  api.external.mockRejectedValueOnce(Error("private"));
  await expect(start()).rejects.toThrow(/^Trace database startup failed$/);
  expect(api.embedded).not.toHaveBeenCalled();
  vi.resetModules();
  await start();
  expect(api.external).toHaveBeenCalledTimes(2);
  expect(api.listen).toHaveBeenCalledOnce();
});
it("rejects reviewer credentials without project configuration", async () => {
  vi.stubEnv("TRACE_KEYS", undefined);
  vi.stubEnv("REVIEW_KEYS", "[]");
  await expect(start()).rejects.toThrow("requires TRACE_KEYS");
  expect(api.embedded).not.toHaveBeenCalled();
});
it("closes the store if app configuration fails", async () => {
  vi.stubEnv("REVIEW_KEYS", "[]");
  api.embedded.mockResolvedValueOnce(api);
  api.build.mockImplementationOnce(() => {
    throw Error("Invalid REVIEW_KEYS");
  });
  await expect(start()).rejects.toThrow("Invalid REVIEW_KEYS");
  expect(api.build).toHaveBeenCalledWith(
    expect.objectContaining({ reviewerKeys: "[]" }),
  );
  expect(api.close).toHaveBeenCalledOnce();
});
it("only enables experiment reads when explicitly configured", async () => {
  const dashboard = vi.fn();
  api.embedded.mockResolvedValueOnce({ dashboard });
  await start();
  expect(api.build.mock.calls[0][0].dashboard).toBeUndefined();
  vi.resetModules();
  vi.stubEnv("EXPERIMENT_DASHBOARD", "1");
  api.embedded.mockResolvedValueOnce({ dashboard });
  await start();
  expect(api.build.mock.calls[1][0].dashboard).toBe(dashboard);
});
