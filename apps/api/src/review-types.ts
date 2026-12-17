import type {
  Answers,
  Compiled,
  Definition,
  Task,
} from "@eval/contracts/review";
export type Identity = { project: string; actor: string };
export type Assignment = {
  id: string;
  queue: string;
  target: string;
  definition: Definition;
  task: Task;
  reviewers: string[];
  adjudicator: string;
};
export type Decision = { versions: Compiled["versions"]; annotation: Answers };
export type Submission = Decision &
  (
    | { kind: "review"; expectedRevision: number }
    | {
        kind: "resolution";
        expectedRevisions: Record<string, number>;
        rationale: string;
      }
  );
export type Event = Submission & {
  actor: string;
  at: string;
  revision: number;
};
export class ReviewError extends Error {
  constructor(public status: 400 | 404 | 409 | 422) {
    super("Review unavailable");
  }
}
