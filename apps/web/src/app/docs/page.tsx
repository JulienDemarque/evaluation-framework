import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import Markdown from "react-markdown";
import "./guide.css";

export const metadata = { title: "App and SDK guide · Evaluation Framework" };
const chapters = [
  ["README.md", "start", "Get started"],
  ["app.md", "app", "Using the app"],
  ["sdk.md", "sdk", "TypeScript SDK"],
  ["annotation.md", "annotation", "Annotation UI"],
  ["review.md", "review", "Human review"],
  ["operations.md", "operations", "Recovery"],
  ["security.md", "security", "Security"],
  ["hosting.md", "hosting", "Self-hosting"],
];
const links = new Map(chapters.map(([file, id]) => [file, "#" + id]));
// Keep repository links useful on GitHub and within any self-hosted instance.
function localLink(href: string) {
  return links.get(href) ?? href.replace(/^http:\/\/127\.0\.0\.1:3000\//, "/");
}
export default function Documentation() {
  return (
    <div className="guide">
      <div className="guideTop">
        <a href="/">Evaluation Framework</a>
        <span>Documentation</span>
        <a href="/experiments">Open experiments →</a>
      </div>
      <div className="guideLayout">
        <nav aria-label="Guide chapters">
          {chapters.map(([, id, title], i) => (
            <a key={id} href={"#" + id}>
              <span aria-hidden="true">0{i + 1}</span>
              {title}
            </a>
          ))}
        </nav>
        <main>
          {chapters.map(([file, id]) => (
            <section id={id} key={id} tabIndex={-1}>
              <Markdown
                skipHtml
                components={{
                  a: ({ href, children }) => (
                    <a href={localLink(href!)}>{children}</a>
                  ),
                }}
              >
                {readFileSync(
                  resolve(process.cwd(), "../../docs/guide", file),
                  "utf8",
                )}
              </Markdown>
            </section>
          ))}
          <a href="#start">Back to the start ↑</a>
        </main>
      </div>
    </div>
  );
}
