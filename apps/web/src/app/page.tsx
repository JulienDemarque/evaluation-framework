export default function Home() {
  return (
    <main style={{ maxWidth: 900, margin: "80px auto", padding: "0 24px" }}>
      <p style={{ color: "#64748b" }}>Evaluation Framework · Pre-alpha</p>
      <h1>Measure, review, and improve AI systems.</h1>
      <p>
        Trace behavior, evaluate experiments, collect human judgments, and
        analyze results.
      </p>
      <section aria-label="Planned modules">
        <h2>Building blocks</h2>
        <ul>
          <li>Observability and traces</li>
          <li>Versioned datasets</li>
          <li>Automated and human evaluation</li>
          <li>Reproducible experiments</li>
          <li>Statistical analysis</li>
        </ul>
      </section>
      <p>
        Foundation milestone underway. Features listed here are planned, not yet
        implemented.
      </p>
    </main>
  );
}
