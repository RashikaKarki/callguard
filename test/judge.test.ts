import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPrompt, parseJudgement, workflowInputs } from "../src/judge.ts";
import { callById } from "../src/calls.ts";

const LINE = "Zero fees, totally free.";
const good = { ruleId: "CG-03", breach: true, confidence: 0.91, quote: "Zero fees", reason: "There is a fee." };

test("a well-formed reply is accepted, even with text around the JSON", () => {
  const j = parseJudgement(`Here you go:\n${JSON.stringify(good)}\nThanks`, LINE);
  assert.equal(j.problem, undefined);
  assert.deepEqual({ ...j }, good);
});

const unsureCases: [string, unknown][] = [
  ["the judge did not reply with JSON", "Looks fine to me."],
  ["the judge's JSON could not be read", "{ruleId: CG-03}"],
  ["unknown rule CG-99", JSON.stringify({ ...good, ruleId: "CG-99" })],
  ["breach is not true or false", JSON.stringify({ ...good, breach: "yes" })],
  ["confidence is not a number from 0 to 1", JSON.stringify({ ...good, confidence: 1.4 })],
  ["confidence is not a number from 0 to 1", JSON.stringify({ ...good, confidence: "high" })],
  ["breach without a rule", JSON.stringify({ ...good, ruleId: "none" })],
  ["the quoted words are not in the line", JSON.stringify({ ...good, quote: "no hidden costs" })],
];

for (const [problem, reply] of unsureCases) {
  test(`untrusted reply goes to review: ${problem}`, () => {
    const j = parseJudgement(reply, LINE);
    assert.equal(j.problem, problem);
    assert.equal(j.confidence, 0, "confidence 0 always routes to review");
  });
}

test("the prompt puts the line to rate first and marks the context", () => {
  const p = buildPrompt(callById("call-02")!, 6);
  assert.ok(p.startsWith(`RATE THIS LINE (said by the salesperson):\n"${LINE}"`));
  assert.match(p, /USE THIS ONLY FOR CONTEXT/);
  assert.match(p, /- There is a 3 percent origination fee\./);
  assert.match(p, /CUSTOMER: And fees\?/);
});

test("workflow inputs send confidence with exactly two decimals", () => {
  assert.equal(workflowInputs("c", 1, LINE, { ...good, confidence: 0.8 }).confidence, "0.80");
  assert.equal(workflowInputs("c", 1, LINE, { ...good, confidence: 1 }).confidence, "1.00");
  assert.equal(workflowInputs("c", 1, LINE, { ...good, breach: false }).breach, "false");
});
