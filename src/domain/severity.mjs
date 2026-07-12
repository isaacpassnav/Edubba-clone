export const SEVERITY_ORDER = {
  contraindicated: 1,
  severe: 2,
  moderate: 3,
  mild: 4,
};

export function summarizeSeverity(rows) {
  const summary = {};
  for (const row of rows) {
    summary[row.severity] = (summary[row.severity] ?? 0) + 1;
  }

  return Object.fromEntries(
    Object.keys(SEVERITY_ORDER)
      .filter((severity) => summary[severity] > 0)
      .map((severity) => [severity, summary[severity]]),
  );
}
