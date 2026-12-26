/**
 * CallGuard command line.
 *
 *   npm run callguard -- replay <call-id>          follow a call line by line (LUNNOA_API_KEY)
 *   npm run callguard -- inbox [pending|done]      list review requests      (LUNNOA_REVIEWER_TOKEN)
 *   npm run callguard -- approve <request-id> [comment]
 *   npm run callguard -- reject  <request-id> [comment]
 *   npm run callguard -- attestation <request-id>  the audit export for one decision
 *
 * LUNNOA_URL picks the server. Against `npm run mock` that is http://127.0.0.1:4010.
 */

import { LunnoaClient, type RequestItem } from "@lunnoa/client";
import { CALLS, callById } from "./calls.ts";
import { deploy, followCall, type LineResult } from "./callguard.ts";
import { ruleById } from "./rules.ts";

const MARK: Record<LineResult["outcome"], string> = {
  flag: "FLAG  ",
  pass: "pass  ",
  review: "REVIEW",
  error: "ERROR ",
};

export function printLine(r: LineResult) {
  const j = r.judgement;
  const rule = j.ruleId === "none" ? "no rule" : `${j.ruleId} ${ruleById(j.ruleId)?.name ?? ""}`;
  console.log(`  [${String(r.lineIndex).padStart(2)}] ${MARK[r.outcome]} "${r.text}"`);
  if (r.outcome !== "pass") {
    console.log(`         ${rule} · confidence ${j.confidence.toFixed(2)}${j.quote ? ` · "${j.quote}"` : ""}`);
    console.log(`         ${j.problem ? `judge reply not trusted: ${j.problem}` : j.reason}`);
    if (r.requestId) console.log(`         waiting in Lunnoa Requests inbox: ${r.requestId}`);
    if (r.outcome === "error") console.log(`         run failed: ${r.statusMessage}`);
  }
}

export function printRequest(item: RequestItem) {
  const details = Object.fromEntries((item.request?.details ?? []).map((d) => [d.label, d.value]));
  console.log(`  ${item.requestId}  ${item.status}`);
  console.log(`    ${details.Call} line ${details.Line} · ${details.Rule} · confidence ${details["Judge confidence"]}`);
  console.log(`    "${details["Exact words"]}"`);
}

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. See README.md, "How to run it".`);
  return value;
}

const runnerClient = () => new LunnoaClient({ baseUrl: env("LUNNOA_URL"), apiKey: env("LUNNOA_API_KEY") });
const reviewerClient = () =>
  new LunnoaClient({ baseUrl: env("LUNNOA_URL"), accessToken: env("LUNNOA_REVIEWER_TOKEN") });

async function main([command, ...args]: string[]) {
  switch (command) {
    case "replay": {
      const call = callById(args[0] ?? "");
      if (!call) throw new Error(`choose a call: ${CALLS.map((c) => c.id).join(", ")}`);
      const client = runnerClient();
      const ids = await deploy(client);
      console.log(`${call.id}: ${call.summary}`);
      await followCall(client, ids, call, printLine);
      return;
    }
    case "inbox": {
      const status = args[0] === "done" ? "done" : "pending";
      const page = await reviewerClient().requests.inbox({ status });
      console.log(`${page.items.length} ${status} request(s)`);
      page.items.forEach(printRequest);
      return;
    }
    case "approve":
    case "reject": {
      const [requestId, ...comment] = args;
      if (!requestId) throw new Error(`usage: ${command} <request-id> [comment]`);
      await reviewerClient().requests.respond(requestId, {
        decision: command === "approve" ? "approved" : "rejected",
        comment: comment.join(" ") || undefined,
      });
      console.log(`${command === "approve" ? "Approved (it is a breach)" : "Rejected (not a breach)"}: ${requestId}`);
      return;
    }
    case "attestation": {
      if (!args[0]) throw new Error("usage: attestation <request-id>");
      console.log(JSON.stringify(await reviewerClient().requests.attestation(args[0]), null, 2));
      return;
    }
    default:
      throw new Error("commands: replay, inbox, approve, reject, attestation");
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main(process.argv.slice(2)).catch((e: Error) => {
    console.error(`error: ${e.message}`);
    process.exit(1);
  });
}
