import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { ExperimentClient, importDataset } from "@eval/sdk";
import { buildApp } from "../apps/api/src/app.js";
import { openStore } from "../apps/api/src/store.js";

for (const width of [390, 1280]) {
  test(`ESCALATE-01 route uncertain SDK repetitions into blinded reviews and final alignment at ${width}px`, async ({
    page,
  }) => {
    test.setTimeout(90000);
    const project = "compare";
    const owner = { project, actor: "owner" };
    const reviewers: [string, string] = ["alice", "bob"];
    const adjudicator = "judge";
    const credentials = [...reviewers, adjudicator].map((actor) => ({
      project,
      actor,
      key: process.env[actor.toUpperCase() + "_REVIEW_KEY"]!,
    }));
    const store = await openStore("memory://");
    const app = buildApp({
      store,
      reviewerKeys: JSON.stringify(credentials),
      keys: new Map(),
    });
    try {
      const dataset = importDataset(
        "orders",
        [0, 1, 2]
          .map((i) =>
            JSON.stringify({
              id: "order" + i,
              input: "Question " + i,
              reference: "hidden reference",
            }),
          )
          .join("\n"),
      );
      const scores = [0.4, 0.5, 0.6, 0.1, 0.9, null];
      const result = await new ExperimentClient().runExperiment({
        dataset,
        name: "Escalation",
        taskVersion: "1",
        parameters: { secret: "hidden parameters" },
        task: ({ repetition }) => "Answer " + repetition,
        repetitions: 2,
        evaluators: [
          {
            id: "prob",
            version: "1",
            min: 0,
            max: 1,
            direction: "higher",
            evaluate: ({ exampleId, repetition }) => {
              const score =
                scores[Number(exampleId.slice(-1)) * 2 + repetition - 1];
              if (score === null) throw Error("hidden failure");
              return score;
            },
          },
        ],
      });
      await store.history.saveDataset(project, dataset);
      await store.experiments.save(project, result);
      const experimentId = result.manifest.id;
      const plan = {
        invocation: "run1",
        experimentId,
        datasetVersion: dataset.version,
        evaluatorId: "prob",
        evaluatorVersion: "1",
        mode: "probability" as const,
        policyVersion: "1",
        low: 0.4,
        high: 0.6,
        reviewers,
        adjudicator,
        disclosure: "input-output-v1" as const,
      };
      await expect(
        store.escalate({ ...owner, project: "foreign" }, plan),
      ).rejects.toThrow();
      await expect(
        store.escalate(owner, { ...plan, evaluatorVersion: "2" }),
      ).rejects.toThrow();
      await expect(
        store.escalate(owner, { ...plan, datasetVersion: "wrong" }),
      ).rejects.toThrow();
      // The second selected answer exceeds the renderer depth limit.
      // The first assignment must roll back with the malformed second one.
      const oversized = await store.experiments.save(project, {
        ...result,
        manifest: { ...result.manifest, id: randomUUID() },
        executions: result.executions.map((execution, index) =>
          index === 1
            ? {
                ...execution,
                output: JSON.parse("[".repeat(24) + "0" + "]".repeat(24)),
              }
            : execution,
        ),
      });
      await expect(
        store.escalate(owner, { ...plan, experimentId: oversized.manifest.id }),
      ).rejects.toThrow(/too large/);
      expect(await store.reviews.list({ project, actor: "alice" })).toEqual([]);
      const [report, replay] = await Promise.all([
        store.escalate(owner, plan),
        store.escalate(owner, plan),
      ]);
      expect(replay.taskIds).toEqual(report.taskIds);
      expect(report.plan).toEqual(plan);
      expect(report.owner).toEqual(owner);
      expect(report).toMatchObject({
        total: 6,
        selected: 3,
        outside: 2,
        missing: { task_failed: 0, invalid_score: 0, evaluator_failed: 1 },
      });
      await expect(
        store.escalate(owner, { ...plan, low: 0.45 }),
      ).rejects.toThrow();
      const { taskIds, versions } = report;
      expect(new Set(taskIds).size).toBe(3);
      const selected = result.executions.slice(0, 3);
      const target = (traceId: string) => "sdk/" + experimentId + "/" + traceId;
      const tasks = await Promise.all(
        taskIds.map((id) =>
          store.reviews.read({ project, actor: "alice" }, id),
        ),
      );
      for (const execution of selected) {
        const item = tasks.find((t) => t.target === target(execution.traceId));
        expect(item?.task).toEqual({
          exampleId: execution.exampleId,
          repetition: execution.repetition,
          input: "Question " + execution.exampleId.slice(-1),
          output: "Answer " + execution.repetition,
        });
      }
      const traceId = selected[0].traceId;
      const id = tasks.find((t) => t.target === target(traceId))!.id;
      const path = "/api/reviews/" + id;
      // Isolate the archive per viewport. The browser drives real Fastify auth and storage handlers.
      await page.route("**/api/reviews**", async (route) => {
        const req = route.request();
        const response = await app.inject({
          method: req.method() as "GET" | "POST",
          url: new URL(req.url()).pathname.replace("/api/", "/api/v1/"),
          headers: {
            authorization: req.headers().authorization,
            ...(req.method() === "POST" && {
              "content-type": "application/json",
            }),
          },
          payload: req.postData() ?? undefined,
        });
        await route.fulfill({
          status: response.statusCode,
          body: response.body,
          contentType: "application/json",
        });
      });
      await page.setViewportSize({ width, height: 850 });
      await page.goto("/inbox");
      const key = page.getByLabel("Reviewer key");
      const button = (name: string) => page.getByRole("button", { name });
      const article = page.locator("article");
      const open = async (index: number) => {
        await key.fill(credentials[index].key);
        await expect(article).toHaveCount(0);
        await expect(
          page.getByRole("navigation").getByRole("button"),
        ).toHaveCount(0);
        await key.press("Enter");
        await expect(
          page.getByRole("navigation").getByRole("button"),
        ).toHaveCount(3);
        const detail = page.waitForResponse(
          (r) => new URL(r.url()).pathname === path,
        );
        await button(id).press("Enter");
        const body = await (await detail).json();
        expect(JSON.stringify(body)).not.toMatch(
          /hidden reference|hidden parameters|"score"|"evaluatorId"|"policyVersion"|"low"|"high"/,
        );
        await expect(article).toContainText(traceId);
        await expect(article).toContainText("Answer 1");
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth),
        ).toBeLessThanOrEqual(width);
        return body;
      };
      const correct = page.locator('[name="field-correct"]');
      const correction = page.locator('[name="field-correction"]');
      const submit = button("Submit review");
      await open(0);
      await correct.press("n");
      await submit.press("Enter");
      await expect(correction).toBeFocused();
      await page.keyboard.type("Alice correction");
      await submit.press("Enter");
      await expect(page.getByText(/Review saved/)).toBeVisible();
      expect((await store.escalate(owner, plan)).taskIds).toEqual(taskIds);
      const bob = await open(1);
      expect(bob.events).toEqual([]);
      expect(bob).not.toHaveProperty("reviewers");
      await expect(article).not.toContainText("Alice correction");
      await correct.press("y");
      await expect(correction).toHaveCount(0);
      await submit.press("Enter");
      await expect(page.getByText(/Review saved/)).toBeVisible();
      const judge = await open(2);
      expect(
        judge.events.map((event: { actor: string }) => event.actor),
      ).toEqual(reviewers);
      await expect(page.getByTestId("history")).toContainText(
        "Alice correction",
      );
      await page.getByLabel("Rationale").fill("Verified policy");
      await correct.press("n");
      await page.keyboard.press("Tab");
      await expect(correction).toBeFocused();
      await page.keyboard.type("Final correction");
      await button("Finalize decision").press("Enter");
      await expect(page.getByText(/Decision final/).first()).toBeVisible();
      const closed = await open(0);
      expect(closed.closed).toBe(true);
      expect(closed.events).toHaveLength(1);
      await expect(article.locator('[name^="field-"]:enabled')).toHaveCount(0);
      const alignment = await store.alignment(
        { project, actor: adjudicator },
        {
          experimentId,
          evaluatorId: plan.evaluatorId,
          evaluatorVersion: plan.evaluatorVersion,
          mode: plan.mode,
          threshold: 0.5,
          field: "correct",
          annotationVersion: versions.annotation,
          reviewers,
          taskIds,
        },
      );
      expect(alignment.rows.find((r) => r.traceId === traceId)).toMatchObject({
        taskId: id,
        first: { value: false, revision: 1 },
        second: { value: true, revision: 1 },
        score: 0.4,
        resolution: false,
      });
      expect(alignment.judge).toMatchObject({ paired: 1, tn: 1 });
    } finally {
      await app.close();
    }
  });
}
