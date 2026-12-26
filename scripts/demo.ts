/**
 * The whole demo in one command, against the MOCK Lunnoa server: npm run demo
 *
 * Deploys the agent and workflow, follows every call line by line, then plays
 * the compliance reviewer: the four-eyes rule, one approval, one rejection, and
 * the attestation Lunnoa keeps for audit.
 */

import { LunnoaApiError, LunnoaClient } from "@lunnoa/client";
import { createMockLunnoa } from "../mock/server.ts";
import { CALLS } from "../src/calls.ts";
import { deploy, followCall, type LineResult } from "../src/callguard.ts";
import { printLine, printRequest } from "../src/cli.ts";

const heading = (text: string) => console.log(`\n=== ${text} ===`);

const mock = createMockLunnoa();
const { url, close } = await mock.listen(0);
console.log(`MOCK Lunnoa server at ${url}. This is NOT Lunnoa, and the judge's answers are hand-written, not AI.`);

const runner = new LunnoaClient({ baseUrl: url, apiKey: "lna_mock_runner" });
const reviewer = new LunnoaClient({ baseUrl: url, accessToken: "mock-reviewer-alex" });

heading("Deploy");
const ids = await deploy(runner);
console.log(`agent compliance-judge ${ids.agentId}\nworkflow route-line   ${ids.workflowId}`);

const all: LineResult[] = [];
for (const call of CALLS) {
  heading(`${call.id}: ${call.summary}`);
  all.push(...(await followCall(runner, ids, call, printLine)));
}

heading("Summary");
const count = (o: LineResult["outcome"]) => all.filter((r) => r.outcome === o).length;
console.log(`${all.length} salesperson lines: ${count("flag")} flagged, ${count("pass")} passed, ${count("review")} sent to review, ${count("error")} errors`);

heading("Reviewer's inbox (Lunnoa Requests)");
const inbox = await reviewer.requests.inbox({ status: "pending" });
inbox.items.forEach(printRequest);

const words = (i: (typeof inbox.items)[number]) => i.request?.details?.find((d) => d.label === "Exact words")?.value;
const first = inbox.items.find((i) => words(i)?.startsWith("Honestly, don't bother"));
const second = inbox.items.find((i) => words(i) === "Thanks for calling.");
if (first && second) {
  heading("Four-eyes: the account that started the run tries to approve it");
  try {
    await runner.requests.respond(first.requestId, { decision: "approved" });
    console.log("UNEXPECTED: it was allowed");
  } catch (e) {
    console.log(`refused: ${e instanceof LunnoaApiError ? `${e.status} ${JSON.stringify(e.body)}` : e}`);
  }

  heading("A compliance reviewer decides");
  await reviewer.requests.respond(first.requestId, { decision: "approved", comment: "Tells the customer not to ask their dad." });
  console.log(`approved (breach):     ${first.requestId}`);
  await reviewer.requests.respond(second.requestId, { decision: "rejected", comment: "A polite goodbye. The judge's reply was unreadable." });
  console.log(`rejected (no breach):  ${second.requestId}`);

  heading("Attestation Lunnoa keeps for the approved request");
  const att = await reviewer.requests.attestation(first.requestId);
  console.log(JSON.stringify(att, null, 2));
}

heading("Still waiting for review");
(await reviewer.requests.inbox({ status: "pending" })).items.forEach(printRequest);

await close();
