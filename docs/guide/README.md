# Evaluation Framework guide

Run a task on a dataset, inspect individual predictions and decide whether a change helped. Use synthetic data only. This pilot runs locally with no paid services or model provider.

## Get started

Use Node.js 22 and npm. Download or clone the revision of the repository containing this guide. In a terminal at the repository root, install the locked dependencies.

```sh
npm ci
```

Choose a starting point.

- [Try the app](app.md) to investigate a wrong answer, follow a trace and compare two experiments.
- [Run the TypeScript SDK](sdk.md) to define your own task, repetitions and evaluators. You can skip the demo server.
- [Design an annotation UI](annotation.md) to customize the evidence and controls in a paired review.
- [Review an answer](review.md) to collect independent judgments and resolve a disagreement.
- [Practice recovery](operations.md) to check a PostgreSQL backup in an isolated local cluster.
- [Check security](security.md) before distributing keys or deciding what data to use.
- [Self-host a candidate](hosting.md) to verify the release package and monitor a local instance.

### Start the app demo

In a private terminal, stop other servers on ports 3000 and 4000 and run this command from the repository root.

```sh
npm run demo:guide
```

Keep the terminal open. It displays five disposable keys, including a read-only project key and a separate dispatch key for sending output pairs to reviewers. Use the project key in [Experiments](http://127.0.0.1:3000/experiments) or [Trace explorer](http://127.0.0.1:3000/). Use the individual keys for alice, bob and judge in [Review queue](http://127.0.0.1:3000/inbox). Never paste keys into issues, screenshots or shared logs.

The demo seeds its own SDK experiments and review tasks. A separate SDK script runs in your process and does not upload its results here. Press **Ctrl+C** to stop the demo. Restarting creates fresh keys and discards previous demo decisions.

### If setup fails

- **Missing script or package** — check that your checkout includes this guide and run `npm ci` from the directory containing the root `package-lock.json`.
- **Address already in use** — stop the other app or API instance before starting the demo.
- **Access denied** — check the key type and use the keys from the current terminal session. The plain `npm run dev` command does not seed this demo.
