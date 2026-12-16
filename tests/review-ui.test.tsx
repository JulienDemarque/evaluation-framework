// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { it, expect, afterEach } from "vitest";
import { definition, task } from "@eval/contracts/example";
import { compileDefinition } from "@eval/contracts/compile";
import Review from "../apps/web/src/app/review/Review";

afterEach(cleanup);
const compiled = compileDefinition(definition);
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const submit = () =>
  fireEvent.click(screen.getByRole("button", { name: "Validate preview" }));
const output = () =>
  JSON.parse(screen.getByTestId("preview-result").textContent!);
const supported = "Is the answer supported?";
it("RENDER-01 previews typed values, focuses invalid fields and discards hidden corrections", () => {
  const view = render(<Review task={task} definition={compiled} />);
  expect(screen.getByText("14 days").tagName).toBe("STRONG");
  expect(screen.getByText(/Return standard orders/).tagName).toBe("PRE");
  submit();
  expect(document.activeElement).toBe(screen.getByLabelText(supported));
  expect(screen.getByRole("alert")).toBeTruthy();
  change(supported, "false");
  change("Evidence match", "Contradiction");
  change("Answer quality", "2");
  submit();
  expect(document.activeElement).toBe(
    screen.getByLabelText("Corrected answer"),
  );
  change("Corrected answer", "30 days");
  submit();
  expect(output()).toEqual({
    versions: compiled.versions,
    annotation: {
      supported: false,
      quality: 2,
      reason: "Contradiction",
      correction: "30 days",
    },
  });
  change(supported, "true");
  expect(screen.queryByTestId("preview-result")).toBeNull();
  expect(screen.queryByLabelText("Corrected answer")).toBeNull();
  submit();
  expect(output().annotation).not.toHaveProperty("correction");
  change(supported, "false");
  expect(
    (screen.getByLabelText("Corrected answer") as HTMLTextAreaElement).value,
  ).toBe("");
  change("Answer quality", "");
  submit();
  expect(document.activeElement).toBe(screen.getByLabelText("Answer quality"));
  view.rerender(
    <Review
      definition={compiled}
      task={{ ...task, answer: "Another answer" }}
    />,
  );
  expect((screen.getByLabelText(supported) as HTMLSelectElement).value).toBe(
    "",
  );
});
it("keeps Markdown inert and allows omitted optional fields", () => {
  const optional = compileDefinition({
    ...definition,
    annotation: definition.annotation.map((f) =>
      f.name === "reason" ? { ...f, required: false } : f,
    ),
  });
  const { container } = render(
    <Review
      definition={optional}
      task={{
        ...task,
        answer: "*text*\n\n<img src='https://example.invalid'>",
      }}
    />,
  );
  expect(container.querySelector("img")).toBeNull();
  expect(screen.getByText("text").tagName).toBe("EM");
  expect(screen.getByText(/<img src/)).toBeTruthy();
  expect(screen.getByText("Optional")).toBeTruthy();
  change(supported, "true");
  change("Answer quality", "3");
  submit();
  expect(output().annotation).toEqual({ supported: true, quality: 3 });
});
