import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import Documentation from "../apps/web/src/app/docs/page";
it("renders the checked-in guide without fetching data and rewrites repository links", () => {
  const root = process.cwd();
  const cwd = vi
    .spyOn(process, "cwd")
    .mockReturnValue(resolve(root, "apps/web"));
  try {
    const html = renderToStaticMarkup(<Documentation />);
    for (const file of [
      "README",
      "app",
      "annotation",
      "review",
      "sdk",
      "operations",
      "security",
      "hosting",
    ]) {
      const md = readFileSync(
        resolve(root, "docs/guide", file + ".md"),
        "utf8",
      );
      expect(html).toContain(md.split("\n")[0].replace(/^#+ /, ""));
    }
    expect(html).toContain('href="#sdk"');
    expect(html).toContain('href="/inbox"');
    expect(html).not.toMatch(/href="[^"]*(127\.0\.0\.1|\.md)/);
  } finally {
    cwd.mockRestore();
  }
});
