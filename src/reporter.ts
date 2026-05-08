import { promises as fs } from "node:fs";
import * as path from "node:path";
import { ConsoleFinding, RiskSummary } from "./types.js";
import { summarize } from "./scanner.js";

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function riskBadge(risk: ConsoleFinding["risk"]): string {
  const label = risk.toUpperCase();
  return `<span class="badge badge-${risk}">${label}</span>`;
}

function renderRow(finding: ConsoleFinding, rootDir: string): string {
  const rel = path.relative(rootDir, finding.file) || finding.file;
  return `
    <tr class="row-${finding.risk}">
      <td class="risk-cell">${riskBadge(finding.risk)}</td>
      <td class="file-cell"><code>${escapeHtml(rel)}</code></td>
      <td class="line-cell">${finding.line}:${finding.column}</td>
      <td class="method-cell"><code>console.${finding.method}</code></td>
      <td class="snippet-cell"><pre><code>${escapeHtml(finding.snippet)}</code></pre></td>
      <td class="reason-cell">${escapeHtml(finding.reason)}</td>
    </tr>
  `;
}

export function renderHtmlReport(
  findings: ConsoleFinding[],
  rootDir: string,
  scannedFiles: number,
): string {
  const summary: RiskSummary = summarize(findings);
  const generatedAt = new Date().toISOString();

  const sorted = [...findings].sort((a, b) => {
    const order = { high: 0, medium: 1, low: 2 };
    if (order[a.risk] !== order[b.risk]) return order[a.risk] - order[b.risk];
    if (a.file !== b.file) return a.file.localeCompare(b.file);
    return a.line - b.line;
  });

  const rows = sorted.map((f) => renderRow(f, rootDir)).join("\n");

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>console-guard report</title>
<style>
  * { box-sizing: border-box; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    margin: 0;
    padding: 0;
    background: #0f1115;
    color: #e6e6e6;
  }
  header {
    padding: 32px 40px;
    background: linear-gradient(135deg, #1a1d24 0%, #0f1115 100%);
    border-bottom: 1px solid #2a2d35;
  }
  header h1 { margin: 0 0 8px 0; font-size: 28px; }
  header .meta { color: #9ca3af; font-size: 14px; }
  main { padding: 32px 40px; }
  .summary {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 16px;
    margin-bottom: 32px;
  }
  .stat {
    background: #1a1d24;
    border: 1px solid #2a2d35;
    border-radius: 8px;
    padding: 20px;
  }
  .stat .label {
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: #9ca3af;
    margin-bottom: 8px;
  }
  .stat .value { font-size: 32px; font-weight: 700; }
  .stat-high .value { color: #ef4444; }
  .stat-medium .value { color: #f59e0b; }
  .stat-low .value { color: #10b981; }
  .stat-total .value { color: #e6e6e6; }
  table {
    width: 100%;
    border-collapse: collapse;
    background: #1a1d24;
    border: 1px solid #2a2d35;
    border-radius: 8px;
    overflow: hidden;
  }
  thead { background: #22252e; }
  th {
    text-align: left;
    padding: 12px 16px;
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.5px;
    color: #9ca3af;
    border-bottom: 1px solid #2a2d35;
  }
  td {
    padding: 12px 16px;
    border-bottom: 1px solid #2a2d35;
    vertical-align: top;
    font-size: 14px;
  }
  tr:last-child td { border-bottom: none; }
  .row-high { background: rgba(239, 68, 68, 0.05); }
  .row-medium { background: rgba(245, 158, 11, 0.04); }
  .row-low { background: transparent; }
  .badge {
    display: inline-block;
    padding: 4px 10px;
    border-radius: 4px;
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.5px;
  }
  .badge-high { background: #ef4444; color: #fff; }
  .badge-medium { background: #f59e0b; color: #1a1d24; }
  .badge-low { background: #10b981; color: #fff; }
  code {
    font-family: "SF Mono", Menlo, Consolas, monospace;
    font-size: 13px;
    background: #0f1115;
    padding: 2px 6px;
    border-radius: 4px;
  }
  pre {
    margin: 0;
    background: #0f1115;
    padding: 8px 10px;
    border-radius: 4px;
    overflow-x: auto;
    max-width: 600px;
  }
  pre code {
    background: transparent;
    padding: 0;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .empty {
    text-align: center;
    padding: 48px;
    color: #9ca3af;
    background: #1a1d24;
    border: 1px solid #2a2d35;
    border-radius: 8px;
  }
  footer {
    padding: 24px 40px;
    text-align: center;
    color: #6b7280;
    font-size: 12px;
    border-top: 1px solid #2a2d35;
  }
</style>
</head>
<body>
<header>
  <h1>console-guard report</h1>
  <div class="meta">
    Scanned ${scannedFiles} file${scannedFiles === 1 ? "" : "s"} in
    <code>${escapeHtml(rootDir)}</code> &middot; generated ${generatedAt}
  </div>
</header>
<main>
  <section class="summary">
    <div class="stat stat-high"><div class="label">High risk</div><div class="value">${summary.high}</div></div>
    <div class="stat stat-medium"><div class="label">Medium risk</div><div class="value">${summary.medium}</div></div>
    <div class="stat stat-low"><div class="label">Low risk</div><div class="value">${summary.low}</div></div>
    <div class="stat stat-total"><div class="label">Total</div><div class="value">${summary.total}</div></div>
  </section>
  ${
    summary.total === 0
      ? `<div class="empty">No console statements detected. You're clean.</div>`
      : `<table>
    <thead>
      <tr>
        <th>Risk</th>
        <th>File</th>
        <th>Line</th>
        <th>Method</th>
        <th>Snippet</th>
        <th>Reason</th>
      </tr>
    </thead>
    <tbody>
      ${rows}
    </tbody>
  </table>`
  }
</main>
<footer>Generated by console-guard</footer>
</body>
</html>
`;
}

export async function writeHtmlReport(
  findings: ConsoleFinding[],
  rootDir: string,
  scannedFiles: number,
  outPath: string,
): Promise<string> {
  const html = renderHtmlReport(findings, rootDir, scannedFiles);
  await fs.writeFile(outPath, html, "utf8");
  return outPath;
}
