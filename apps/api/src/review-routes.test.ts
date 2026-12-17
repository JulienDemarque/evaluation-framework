import { it, expect, vi } from "vitest";
import { buildApp } from "./app.js";
import { projectKeys } from "./routes.js";
import { parseReviewKeys } from "./review-routes.js";
import { ReviewError } from "./review-types.js";

const key = "r".repeat(32);
const projectKey = "p".repeat(32);
const keys = projectKeys(JSON.stringify({ demo: projectKey }));
const identity = { project: "demo", actor: "alex" };
const row = { ...identity, key };
const reviewerKeys = JSON.stringify([row]);
const headers = {
  authorization: "Bearer " + key,
  "content-type": "application/json",
};
const version = "f".repeat(64);
const versions = { task: version, layout: version, annotation: version };
const review = {
  versions,
  kind: "review",
  expectedRevision: 0,
  annotation: { supported: false },
};
const resolution = {
  versions,
  kind: "resolution",
  expectedRevisions: { bob: 1 },
  annotation: { supported: true },
  rationale: "verified",
};

it("rejects collisions and malformed credentials without disclosing them", () => {
  for (const raw of [
    "{",
    "[]",
    JSON.stringify([row, row]),
    JSON.stringify([{ ...row, key: projectKey }]),
    JSON.stringify([{ ...row, actor: "constructor" }]),
    JSON.stringify([{ ...row, actor: "prototype" }]),
  ]) {
    expect(() => parseReviewKeys(raw, keys)).toThrow(/^Invalid REVIEW_KEYS$/);
  }
  expect([...parseReviewKeys(reviewerKeys, keys).values()]).toEqual([identity]);
});

it("isolates reviewer and project routes and binds decisions to the authenticated actor", async () => {
  const list = vi.fn().mockResolvedValue([{ id: "a" }]);
  const read = vi.fn().mockResolvedValue({ id: "a" });
  const submit = vi.fn().mockResolvedValue({ revision: 1 });
  const fail = async () => {
    throw Error("sensitive");
  };
  const app = buildApp({
    keys,
    reviewerKeys,
    store: {
      list: fail,
      read: fail,
      save: fail,
      close: async () => {},
      history: { loadRun: fail, listRuns: fail },
      reviews: { list, read, submit },
    },
  });
  const url = "/api/v1/reviews";
  const path = url + "/a";
  try {
    for (const token of [projectKey, "u".repeat(32), ""]) {
      const auth = token ? { authorization: "Bearer " + token } : {};
      expect((await app.inject({ url, headers: auth })).statusCode).toBe(401);
      expect(
        (
          await app.inject({
            url: path,
            method: "POST",
            headers: auth,
            payload: review,
          })
        ).statusCode,
      ).toBe(401);
    }
    expect(list).not.toHaveBeenCalled();
    expect(
      (await app.inject({ url: "/api/v1/runs", headers })).statusCode,
    ).toBe(401);
    const response = await app.inject({ url, headers });
    expect(response.json()).toEqual({ tasks: [{ id: "a" }] });
    expect(response.headers["cache-control"]).toBe("no-store");
    expect(list).toHaveBeenCalledWith(identity);
    expect((await app.inject({ url: path, headers })).json()).toEqual({
      id: "a",
    });
    expect(read).toHaveBeenCalledWith(identity, "a");
    expect((await app.inject({ url: url + "/!", headers })).statusCode).toBe(
      400,
    );
    for (const payload of [
      "{",
      { ...review, actor: "bob" },
      { ...review, project: "q" },
      { ...review, expectedRevision: -1 },
      { ...resolution, expectedRevisions: { prototype: 1 } },
      { ...resolution, rationale: "  " },
    ]) {
      expect(
        (await app.inject({ url: path, headers, method: "POST", payload }))
          .statusCode,
      ).toBe(400);
    }
    expect(
      (
        await app.inject({
          url: url + "/!",
          method: "POST",
          headers,
          payload: review,
        })
      ).statusCode,
    ).toBe(400);
    expect(submit).not.toHaveBeenCalled();
    for (const payload of [review, resolution]) {
      expect(
        (
          await app.inject({ url: path, headers, method: "POST", payload })
        ).json(),
      ).toEqual({ revision: 1 });
      expect(submit).toHaveBeenCalledWith(identity, "a", payload);
    }
    for (const status of [404, 409, 422, 500] as const) {
      submit.mockRejectedValueOnce(
        status === 500 ? Error("private") : new ReviewError(status),
      );
      const denied = await app.inject({
        url: path,
        headers,
        method: "POST",
        payload: review,
      });
      expect(denied.statusCode).toBe(status);
      expect(denied.json()).toEqual({ error: { code: "review_unavailable" } });
    }
    expect(
      (
        await app.inject({
          url: path,
          headers,
          method: "POST",
          payload: "x".repeat(1048577),
        })
      ).statusCode,
    ).toBe(413);
  } finally {
    await app.close();
  }
});
