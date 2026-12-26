import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { defineWorkflow, PATH_CONDITIONS, type WorkflowStepsFileDefinition } from "@lunnoa/client";
import { checkRefs } from "../src/check-refs.ts";
import { RULES } from "../src/rules.ts";

const require = createRequire(import.meta.url);
const Ajv2020 = require("ajv/dist/2020.js").default;

const readJson = (path: string) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), "utf8"));
const SCHEMAS = "node_modules/@lunnoa/client/schemas";
const workflow = readJson("lunnoa/workflows/route-line.json");
const agent = readJson("lunnoa/agents/compliance-judge.json");
const instructions = readFileSync(
  new URL("../lunnoa/agents/compliance-judge.instructions.md", import.meta.url),
  "utf8",
);

function validator(schemaFile: string) {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  return ajv.compile(readJson(`${SCHEMAS}/${schemaFile}`));
}

test("the workflow file matches Lunnoa's workflow schema", () => {
  const validate = validator("workflow.schema.json");
  assert.ok(validate(workflow), JSON.stringify(validate.errors, null, 2));
});

test("the agent file matches Lunnoa's agent schema", () => {
  const validate = validator("agent.schema.json");
  assert.ok(validate(agent), JSON.stringify(validate.errors, null, 2));
});

test("the SDK's defineWorkflow accepts the workflow file (it checks slug, steps and keys)", () => {
  assert.doesNotThrow(() => defineWorkflow(workflow as WorkflowStepsFileDefinition));
});

test("every step reference points at the trigger's inputs or an earlier step", () => {
  assert.deepEqual(checkRefs(workflow), []);
});

test("every condition used is one Lunnoa supports", () => {
  const used = workflow.steps[0].paths.flatMap((p: any) => p.when.flat().map((c: any) => c.condition));
  for (const c of used) assert.ok((PATH_CONDITIONS as readonly string[]).includes(c), c);
});


type Condition = { field: string; condition: string; value?: string };
const triggerField = (ref: string) => ref.match(/^=\{\{step:trigger,(\w+)\}\}$/)?.[1];

/** Evaluate a `when` the way Conditional Paths describes it: groups OR-ed, conditions AND-ed. */
function matches(when: Condition[][], inputs: Record<string, string>, compare: "number" | "text"): boolean {
  const cmp = (a: string, b: string) =>
    compare === "number" ? Number(a) - Number(b) : a < b ? -1 : a > b ? 1 : 0;
  return when.some((group) =>
    group.every(({ field, condition, value = "" }) => {
      const actual = inputs[triggerField(field)!]!;
      switch (condition) {
        case "equals":
          return actual === value;
        case "is_greater_than_or_equal_to":
          return cmp(actual, value) >= 0;
        case "is_less_than":
          return cmp(actual, value) < 0;
        default:
          throw new Error(`test evaluator does not handle ${condition}`);
      }
    }),
  );
}

test("exactly one route matches for every judge answer, compared as numbers or as text", () => {
  const paths = workflow.steps[0].paths as { label: string; when: Condition[][] }[];
  for (const breach of ["true", "false"]) {
    for (let i = 0; i <= 100; i++) {
      const confidence = (i / 100).toFixed(2);
      for (const compare of ["number", "text"] as const) {
        const hits = paths.filter((p) => matches(p.when, { breach, confidence }, compare)).map((p) => p.label);
        const expected = Number(confidence) < 0.8 ? "Review" : breach === "true" ? "Flag" : "Pass";
        assert.deepEqual(hits, [expected], `breach=${breach} confidence=${confidence} (${compare})`);
      }
    }
  }
});

test("unsure lines go to an approval Request with Approved and Rejected paths", () => {
  const review = workflow.steps[0].paths.find((p: any) => p.label === "Review").steps[0];
  assert.equal(review.use.id, "flow-control_action_request");
  assert.equal(review.input.type, "approval");
  assert.deepEqual(review.paths.map((p: any) => p.label), ["Approved", "Rejected"]);
  assert.ok(review.input.roleIds.length > 0, "a Request with no users or roles is in nobody's inbox");
});


test("the agent's instructions list exactly the rules in src/rules.ts", () => {
  for (const r of RULES) assert.ok(instructions.includes(`${r.id} ${r.name}:`), `${r.id} missing`);
  const idsInText = new Set(instructions.match(/CG-\d{2}/g));
  assert.deepEqual([...idsInText].sort(), RULES.map((r) => r.id).sort());
  assert.match(instructions, /not legal advice/i);
});

test("the reference check catches broken references", () => {
  const broken = structuredClone(workflow);
  broken.steps[0].paths[0].steps[0].input.texts = ["={{step:nope,value}}", "={{step:trigger,missing}}"];
  assert.deepEqual(checkRefs(broken), [
    'step "flagged" input: "nope" is not an earlier step on the same path',
    'step "flagged" input: trigger field "missing" is not in trigger.inputs',
  ]);
});

test("known SDK gap: defineWorkflow does NOT check references in JSON files", () => {
  const broken = structuredClone(workflow);
  broken.steps[0].paths[0].steps[0].input.texts = ["={{step:nope,value}}"];
  assert.doesNotThrow(() => defineWorkflow(broken as WorkflowStepsFileDefinition));
});
