import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Badge } from "../apps/web/src/components/ui/badge";
import { Button } from "../apps/web/src/components/ui/button";
import { Input } from "../apps/web/src/components/ui/input";

it("preserves native control attributes and merges Tailwind overrides", () => {
  const html = renderToStaticMarkup(
    <form>
      <Input type="password" required aria-label="Key" className="h-10" />
      <Button type="submit" disabled>
        Load
      </Button>
      <Badge>Private</Badge>
    </form>,
  );
  expect(html).toContain('type="password"');
  expect(html).toMatch(/<input[^>]*h-10/);
  expect(html).not.toMatch(/<input[^>]*h-9/);
  expect(html).toContain('type="submit"');
  expect(html).toContain("disabled");
  expect(html).toContain('<span data-slot="badge"');
});
it("uses a single keyboard target when a control styles a link", () => {
  const html = renderToStaticMarkup(
    <>
      <Button asChild variant="outline" size="sm">
        <a href="/docs">Documentation</a>
      </Button>
      <Badge asChild variant="secondary">
        <a href="/">Traces</a>
      </Badge>
    </>,
  );
  expect(html.match(/<a /g)).toHaveLength(2);
  expect(html).not.toMatch(/<button|<span/);
  expect(html).toContain('href="/docs"');
  expect(html).toContain('data-variant="secondary"');
});
