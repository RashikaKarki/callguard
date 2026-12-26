/**
 * Ask the Lunnoa compliance-judge agent about one line, and check its answer.
 *
 * Lunnoa agents have no documented structured-output option, so the agent is
 * told to reply with JSON and we check that reply here. Anything we cannot
 * trust becomes confidence 0, which the route-line workflow sends to review.
 */

import type { Call } from "./calls.ts";
import { RULES } from "./rules.ts";

const CONTEXT_LINES = 4;

export interface Judgement {
  ruleId: string;
  breach: boolean;
  confidence: number;
  quote: string;
  reason: string;
  /** Set when the reply could not be trusted; the line then goes to review. */
  problem?: string;
}

/** The message sent to the agent: the line to rate first, then context. */
export function buildPrompt(call: Call, index: number): string {
  const line = call.lines[index]!;
  const earlier = call.lines
    .slice(Math.max(0, index - CONTEXT_LINES), index)
    .map((l) => `${l.speaker.toUpperCase()}: ${l.text}`)
    .join("\n");
  return [
    "RATE THIS LINE (said by the salesperson):",
    `"${line.text}"`,
    "",
    "USE THIS ONLY FOR CONTEXT (do not rate these):",
    "Product facts:",
    ...call.facts.map((f) => `- ${f}`),
    "",
    "Earlier in the call:",
    earlier || "(start of call)",
  ].join("\n");
}

const unsure = (problem: string): Judgement => ({
  ruleId: "none",
  breach: false,
  confidence: 0,
  quote: "",
  reason: problem,
  problem,
});

/** Turn the agent's reply into a Judgement, or an "unsure" one if it is not trustworthy. */
export function parseJudgement(reply: unknown, lineText: string): Judgement {
  const text = typeof reply === "string" ? reply : JSON.stringify(reply);
  const json = text.match(/\{[\s\S]*\}/)?.[0];
  if (!json) return unsure("the judge did not reply with JSON");

  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(json);
  } catch {
    return unsure("the judge's JSON could not be read");
  }

  const ruleIds = new Set(["none", ...RULES.map((r) => r.id)]);
  const { ruleId, breach, confidence, quote = "", reason = "" } = raw;
  if (typeof ruleId !== "string" || !ruleIds.has(ruleId)) return unsure(`unknown rule ${String(ruleId)}`);
  if (typeof breach !== "boolean") return unsure("breach is not true or false");
  if (typeof confidence !== "number" || !(confidence >= 0 && confidence <= 1)) {
    return unsure("confidence is not a number from 0 to 1");
  }
  if (typeof quote !== "string" || typeof reason !== "string") return unsure("quote or reason is not text");
  if (breach && ruleId === "none") return unsure("breach without a rule");
  if (quote && !lineText.includes(quote)) return unsure("the quoted words are not in the line");

  return { ruleId, breach, confidence, quote, reason };
}

/** Inputs for the route-line workflow. Confidence always has two decimals (see definitions.test.ts). */
export function workflowInputs(callId: string, lineIndex: number, lineText: string, j: Judgement) {
  return {
    callId,
    lineIndex,
    text: lineText,
    ruleId: j.ruleId,
    breach: String(j.breach),
    confidence: j.confidence.toFixed(2),
    quote: j.quote,
    reason: j.reason,
  };
}
