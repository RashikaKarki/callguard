/** CallGuard's web page against the MOCK, through its own HTTP API. */

import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createMockLunnoa } from "../mock/server.ts";
import { startWeb } from "../src/web/server.ts";

let base: string;
const stops: (() => Promise<void>)[] = [];

before(async () => {
  const mock = await createMockLunnoa().listen(0);
  const web = await startWeb(
    { lunnoaUrl: mock.url, apiKey: "lna_mock_runner", reviewerToken: "mock-reviewer-alex", isMock: true },
    0,
  );
  base = web.url;
  stops.push(web.close, mock.close);
});
after(() => Promise.all(stops.map((s) => s())));

const get = async (path: string) => (await fetch(base + path)).json();
const respond = (body: object) =>
  fetch(`${base}/api/respond`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

test("the page loads and says it is connected to a mock", async () => {
  const html = await (await fetch(base + "/")).text();
  assert.match(html, /MOCK Lunnoa server, not real Lunnoa/);
  assert.equal((await get("/api/setup")).isMock, true);
});

test("replay streams one line event per salesperson line, then done", async () => {
  const text = await (await fetch(`${base}/api/replay?call=call-02`)).text();
  const events = text.trim().split("\n\n").map((b) => b.split("\n")[0]!.replace("event: ", ""));
  assert.deepEqual(events, ["line", "line", "line", "line", "line", "done"]);
});

test("four-eyes from the page: the run starter is refused, the reviewer is not", async () => {
  const [item] = (await get("/api/inbox?status=pending")).items;
  const refused = await respond({ requestId: item.requestId, decision: "approved", as: "runner" });
  assert.equal(refused.status, 403);
  const ok = await respond({ requestId: item.requestId, decision: "approved", comment: "breach", as: "reviewer" });
  assert.equal(ok.status, 200);
  const att = await get(`/api/attestation?id=${item.requestId}`);
  assert.equal(att.status, "approved");
  assert.equal(att.decisions[0].decidedBy, "mock-reviewer-alex");
});

test("Lunnoa keys never reach the browser", async () => {
  const setup = JSON.stringify(await get("/api/setup"));
  assert.doesNotMatch(setup, /lna_mock_runner|mock-reviewer-alex/);
});
