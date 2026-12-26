/**
 * CallGuard on Lunnoa: deploy the definitions, then follow a call line by line.
 *
 * For each salesperson line:
 *   1. ask the compliance-judge agent (a Lunnoa agent task),
 *   2. check its JSON answer (src/judge.ts),
 *   3. run the route-line workflow, which decides flag / pass / review,
 *   4. read back from Lunnoa which path the run took.
 * Unsure lines stay waiting in Lunnoa's Requests inbox until a person decides.
 */

import { readFileSync } from "node:fs";
import { defineAgent, defineWorkflow, type LunnoaClient, type WorkflowStepsFileDefinition } from "@lunnoa/client";
import type { Call } from "./calls.ts";
import { buildPrompt, type Judgement, parseJudgement, workflowInputs } from "./judge.ts";

const file = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

export interface Deployed {
  agentId: string;
  workflowId: string;
}

/** Upsert the agent and workflow by slug (safe to repeat). */
export async function deploy(client: LunnoaClient): Promise<Deployed> {
  const agentFile = JSON.parse(file("lunnoa/agents/compliance-judge.json"));
  agentFile.instructions = file(`lunnoa/agents/${agentFile.instructions.file}`);
  const agent = await client.agents.upsertBySlug(defineAgent(agentFile));

  const workflowFile = JSON.parse(file("lunnoa/workflows/route-line.json")) as WorkflowStepsFileDefinition;
  const workflow = await client.workflows.upsertBySlug(defineWorkflow(workflowFile));
  return { agentId: agent.id, workflowId: workflow.id };
}

export type Outcome = "flag" | "pass" | "review" | "error";

export interface LineResult {
  callId: string;
  lineIndex: number;
  text: string;
  judgement: Judgement;
  executionId: string;
  outcome: Outcome;
  /** Set when the line is waiting in the Requests inbox. */
  requestId?: string;
  statusMessage?: string | null;
}

/** Step names in route-line.json that tell us which path ran. */
const OUTCOME_BY_STEP: Record<string, Outcome> = {
  "Record flag": "flag",
  "Record pass": "pass",
  "Compliance review": "review",
};

export async function checkLine(client: LunnoaClient, ids: Deployed, call: Call, index: number) {
  const line = call.lines[index]!;
  const task = await client.tasks.create(ids.agentId, { name: `CallGuard ${call.id} line ${index}` });
  const reply = await client.tasks.message(ids.agentId, task.id, buildPrompt(call, index));
  const judgement = parseJudgement(reply, line.text);

  const execution = await client.workflows.executeAndWait(
    ids.workflowId,
    workflowInputs(call.id, index, line.text, judgement),
    { expansion: ["status", "statusMessage", "executionPath"], initialDelayMs: 50, maxDelayMs: 500 },
  );

  const steps = (execution.executionPath ?? []) as { label: string }[];
  const outcome = steps.map((s) => OUTCOME_BY_STEP[s.label]).find(Boolean) ?? "error";
  const result: LineResult = {
    callId: call.id,
    lineIndex: index,
    text: line.text,
    judgement,
    executionId: execution.id,
    outcome: execution.status === "FAILED" ? "error" : outcome,
    statusMessage: execution.statusMessage,
  };

  if (execution.status === "NEEDS_INPUT") {
    const inbox = await client.requests.inbox({ status: "pending" });
    result.requestId = inbox.items?.find((r) => r.executionId === execution.id)?.requestId;
  }
  return result;
}

/** Follow a call line by line. `onLine` sees each result as soon as it is ready. */
export async function followCall(
  client: LunnoaClient,
  ids: Deployed,
  call: Call,
  onLine: (r: LineResult) => void = () => {},
): Promise<LineResult[]> {
  const results: LineResult[] = [];
  for (const [index, line] of call.lines.entries()) {
    if (line.speaker !== "agent") continue;
    const result = await checkLine(client, ids, call, index);
    results.push(result);
    onLine(result);
  }
  return results;
}
