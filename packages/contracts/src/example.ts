import type { Definition, Task } from "@eval/contracts/review";

export const definition: Definition = {
  task: [
    { name: "question", type: "text" },
    { name: "evidence", type: "json" },
    { name: "answer", type: "text" },
  ],
  annotation: [
    {
      type: "boolean",
      name: "supported",
      label: "Is the answer supported?",
      required: true,
    },
    {
      type: "category",
      name: "reason",
      label: "Evidence match",
      choices: [
        "Complete",
        "Partial",
        "Contradiction",
        "Insufficient evidence",
      ],
      required: true,
    },
    {
      type: "rating",
      name: "quality",
      label: "Answer quality",
      scale: 5,
      required: true,
    },
    {
      type: "correction",
      name: "correction",
      label: "Corrected answer",
      maxLength: 1000,
      when: { field: "supported", equals: false },
      required: true,
    },
  ],
  layout: {
    type: "columns",
    children: [
      {
        type: "stack",
        children: [
          { type: "markdown", source: "question", label: "Question" },
          { type: "json", source: "evidence", label: "Retrieved evidence" },
          { type: "markdown", source: "answer", label: "Generated answer" },
        ],
      },
      {
        type: "stack",
        children: [
          { type: "boolean", name: "supported" },
          { type: "category", name: "reason" },
          { type: "rating", name: "quality" },
          { type: "correction", name: "correction" },
        ],
      },
    ],
  },
};
export const task: Task = {
  question: "How long do I have to return a **standard order**?",
  evidence: [
    {
      source: "Returns policy · §2",
      excerpt: "Return standard orders within 30 days of delivery.",
    },
    {
      source: "Sale items · §4",
      excerpt: "Sale items have a 14-day return window.",
    },
  ],
  answer: "You have **14 days** from delivery to return a standard order.",
};
