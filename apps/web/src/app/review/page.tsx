import { compileDefinition } from "@eval/contracts/compile";
import { validateTask } from "@eval/contracts/review";
import { definition, task } from "@eval/contracts/example";
import Review from "./Review";
export default function Preview() {
  const compiled = compileDefinition(definition);
  return <Review definition={compiled} task={validateTask(compiled, task)} />;
}
