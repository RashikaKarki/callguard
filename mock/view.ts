/**
 * MOCK ONLY: a read-only browser page for the mock server, at GET /.
 * Real Lunnoa has its own Runs and Requests pages; this just lets you see what
 * the mock holds without sending a token. It changes nothing.
 */

import type { MockState } from "./server.ts";

const esc = (v: unknown) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const OUTCOME: Record<string, string> = {
  "Record flag": "flag",
  "Record pass": "pass",
  "Compliance review": "review",
  "Record confirmed breach": "confirmed breach",
  "Record cleared": "cleared",
};

export function renderView(state: MockState): string {
  const executions = [...state.executions.values()].reverse();
  const requests = [...state.requests.values()].reverse();

  const runRows = executions
    .map((ex) => {
      const i = ex.inputs as Record<string, string>;
      const outcomes = ex.executionPath.map((s) => OUTCOME[s.label]).filter(Boolean);
      const last = outcomes.at(-1) ?? ex.status.toLowerCase();
      const cls = last.includes("flag") || last.includes("confirmed") ? "flag" : last.includes("review") ? "review" : "pass";
      return `<tr class="${cls}"><td>#${ex.executionNumber}</td><td>${esc(i.callId)} line ${esc(i.lineIndex)}</td>
        <td>${esc(i.text)}</td><td>${esc(i.ruleId)}</td><td>${esc(i.confidence)}</td>
        <td><b>${esc(outcomes.join(" → "))}</b></td><td>${esc(ex.status)}</td></tr>`;
    })
    .join("");

  const requestRows = requests
    .map((r) => {
      const d = Object.fromEntries(r.snapshot.details.map((x) => [x.label, x.value]));
      const decisions = r.decisions
        .map((x) => `${esc(x.decision)} by ${esc(x.decidedBy)}${x.comment ? `: “${esc(x.comment)}”` : ""}`)
        .join("<br>");
      return `<tr class="${r.status === "pending" ? "review" : r.status === "approved" ? "flag" : "pass"}">
        <td><code>${esc(r.requestId)}</code></td><td>${esc(r.status)}</td><td>${esc(d.Call)} line ${esc(d.Line)}</td>
        <td>${esc(d["Exact words"])}</td><td>${esc(d.Rule)} · ${esc(d["Judge confidence"])}</td>
        <td>${decisions || "—"}</td><td><code>${esc(r.requestHash.slice(0, 12))}</code></td></tr>`;
    })
    .join("");

  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="3">
<title>MOCK Lunnoa · CallGuard</title>
<style>
  body{margin:0;font:14px/1.45 system-ui,-apple-system,sans-serif;background:#f6f7f9;color:#1d2330}
  .banner{background:#7a1f1f;color:#fff;padding:10px 20px;font-weight:600}
  main{padding:16px 20px} h2{font-size:16px;margin:22px 0 8px}
  table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e3e6eb}
  th,td{text-align:left;padding:6px 8px;border-bottom:1px solid #e3e6eb;vertical-align:top}
  th{background:#eef1f6;font-weight:600} tr.flag td:first-child{border-left:4px solid #c62828}
  tr.review td:first-child{border-left:4px solid #a15c00} tr.pass td:first-child{border-left:4px solid #2e7d32}
  .muted{color:#5d6677} code{font-size:12px}
</style></head><body>
<div class="banner">MOCK Lunnoa server. This is NOT Lunnoa. The judge's answers are hand-written, not AI. Read-only; refreshes every 3 s.</div>
<main>
<p class="muted">Made-up calls, illustrative rules, not legal advice. Run calls and decide requests from the terminal: see README.md, "How to run it".</p>
<h2>Review requests (${requests.filter((r) => r.status === "pending").length} pending)</h2>
<table><tr><th>Request</th><th>Status</th><th>Where</th><th>Exact words</th><th>Rule · confidence</th><th>Decisions</th><th>Request hash</th></tr>
${requestRows || `<tr><td colspan="7" class="muted">No requests yet.</td></tr>`}</table>
<h2>Workflow runs, one per salesperson line (${executions.length})</h2>
<table><tr><th>Run</th><th>Where</th><th>Exact words</th><th>Rule</th><th>Confidence</th><th>Path taken</th><th>Status</th></tr>
${runRows || `<tr><td colspan="7" class="muted">No runs yet. Try: npm run callguard -- replay call-02</td></tr>`}</table>
</main></body></html>`;
}
