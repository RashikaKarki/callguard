/**
 * End to end against the MOCK Lunnoa server, using the real @lunnoa/client.
 * Passing here shows CallGuard and the mock agree. It does not show that a
 * real Lunnoa server behaves the same way.
 */

import { after, before, describe, test } from "node:test";
import assert from "node:assert/strict";
import { LunnoaApiError, LunnoaClient } from "@lunnoa/client";
import { createMockLunnoa } from "../mock/server.ts";
import { inSpec } from "../mock/spec.ts";
import { CALLS } from "../src/calls.ts";
import { type Deployed, deploy, followCall, type LineResult } from "../src/callguard.ts";

const mock = createMockLunnoa({ checkResponses: true });
let close: () => Promise<void>;
let runner: LunnoaClient;
let reviewer: LunnoaClient;
let ids: Deployed;
const results = new Map<string, LineResult[]>();

before(async () => {
  const server = await mock.listen(0);
  close = server.close;
  runner = new LunnoaClient({ baseUrl: server.url, apiKey: "lna_mock_runner" });
  reviewer = new LunnoaClient({ baseUrl: server.url, accessToken: "mock-reviewer-alex" });
  ids = await deploy(runner);
  for (const call of CALLS) results.set(call.id, await followCall(runner, ids, call));
});
after(() => close());

const outcomes = (callId: string) => results.get(callId)!.map((r) => `${r.lineIndex}:${r.outcome}`);

describe("routes in the mock", () => {
  test("every route the mock marks as in Lunnoa's public spec really is, and the rest really are not", () => {
    for (const r of mock.routes) assert.equal(inSpec(r.method, r.path), r.inPublicSpec, `${r.method} ${r.path}`);
  });

  test("the Requests routes the SDK calls are missing from the public spec", () => {
    const missing = mock.routes.filter((r) => !r.inPublicSpec).map((r) => `${r.method} ${r.path}`);
    assert.deepEqual(missing, [
      "GET /api/requests/inbox",
      "GET /api/requests/{requestId}",
      "POST /api/requests/{requestId}/respond",
      "GET /api/requests/{requestId}/attestation",
    ]);
  });
});

describe("following calls line by line", () => {
  test("a clean call passes every salesperson line", () => {
    assert.deepEqual(outcomes("call-01"), ["0:pass", "2:pass", "4:pass", "6:pass", "8:pass"]);
  });

  test("clear breaches are flagged, the less clear one waits for a person", () => {
    assert.deepEqual(outcomes("call-02"), ["0:pass", "2:flag", "4:flag", "6:flag", "8:review"]);
    const flagged = results.get("call-02")!.find((r) => r.lineIndex === 2)!;
    assert.equal(flagged.judgement.ruleId, "CG-01");
    assert.equal(flagged.judgement.quote, "you're basically guaranteed approval");
  });

  test("subtle lines go to review, and a judge reply that is not JSON goes to review too", () => {
    assert.deepEqual(outcomes("call-03"), ["0:pass", "2:review", "4:review", "6:flag", "8:review"]);
    const bad = results.get("call-03")!.find((r) => r.lineIndex === 8)!;
    assert.equal(bad.judgement.problem, "the judge did not reply with JSON");
  });

  test("every line waiting for review has a request in Lunnoa's inbox", async () => {
    const waiting = [...results.values()].flat().filter((r) => r.outcome === "review");
    assert.equal(waiting.length, 4);
    assert.ok(waiting.every((r) => r.requestId));
    const inbox = await reviewer.requests.inbox({ status: "pending" });
    assert.deepEqual(
      inbox.items.map((i) => i.requestId).sort(),
      waiting.map((r) => r.requestId).sort(),
    );
  });
});

describe("human review through Lunnoa Requests", () => {
  const waitingLine = (callId: string, lineIndex: number) =>
    results.get(callId)!.find((r) => r.lineIndex === lineIndex)!;

  test("the person who started the run may not approve it (four-eyes)", async () => {
    const line = waitingLine("call-02", 8);
    await assert.rejects(
      runner.requests.respond(line.requestId!, { decision: "approved" }),
      (e: unknown) => e instanceof LunnoaApiError && e.status === 403,
    );
  });

  test("a reviewer approves: the run finishes on the Approved path", async () => {
    const line = waitingLine("call-02", 8);
    await reviewer.requests.respond(line.requestId!, { decision: "approved", comment: "Clearly discourages advice." });
    const ex = await runner.executions.get(line.executionId, { expansion: ["status", "executionPath"] });
    assert.equal(ex.status, "SUCCESS");
    assert.ok((ex.executionPath as { label: string }[]).some((s) => s.label === "Record confirmed breach"));
  });

  test("a reviewer rejects: the run finishes on the Rejected path", async () => {
    const line = waitingLine("call-03", 8);
    await reviewer.requests.respond(line.requestId!, { decision: "rejected", comment: "A polite goodbye." });
    const ex = await runner.executions.get(line.executionId, { expansion: ["status", "executionPath"] });
    assert.equal(ex.status, "SUCCESS");
    assert.ok((ex.executionPath as { label: string }[]).some((s) => s.label === "Record cleared"));
  });

  test("a request can only be decided once", async () => {
    const line = waitingLine("call-02", 8);
    await assert.rejects(
      reviewer.requests.respond(line.requestId!, { decision: "rejected" }),
      (e: unknown) => e instanceof LunnoaApiError && e.status === 409,
    );
  });

  test("the attestation records the frozen request, the policy and who decided", async () => {
    const line = waitingLine("call-02", 8);
    const att = await reviewer.requests.attestation(line.requestId!);
    assert.equal(att.kind, "approval-attestation");
    assert.equal(att.status, "approved");
    const details = Object.fromEntries((att.request?.details ?? []).map((d) => [d.label, d.value]));
    assert.equal(details["Exact words"], line.text);
    assert.equal(details["Judge confidence"], "0.72");
    assert.equal(att.policy.requesterMayNotApprove, true);
    const [decision] = att.decisions;
    assert.equal(decision?.decidedBy, "mock-reviewer-alex");
    assert.equal(decision?.requestHash, att.requestHash, "each decision records the hash it was made against");
  });

  test("decided requests leave the pending inbox and appear as done", async () => {
    const pending = await reviewer.requests.inbox({ status: "pending" });
    const done = await reviewer.requests.inbox({ status: "done" });
    assert.equal(pending.items.length, 2);
    assert.equal(done.items.length, 2);
  });
});

describe("mock-only browser page", () => {
  test("GET / shows the runs and requests without a token, and escapes text", async () => {
    const { url, close: stop } = await mock.listen(0);
    const html = await (await fetch(`${url}/`)).text();
    await stop();
    assert.match(html, /MOCK Lunnoa server\. This is NOT Lunnoa/);
    assert.match(html, /Zero fees, totally free\./);
    assert.match(html, /don&#39;t bother/, "apostrophes are escaped");
    assert.doesNotMatch(html, /<script/i);
  });
});
