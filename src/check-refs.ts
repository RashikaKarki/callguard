/**
 * Check `={{step:...}}` references in a Lunnoa workflow JSON file.
 *
 * Lunnoa's docs (Define locally) say defineWorkflow throws when a reference
 * names an unknown key, points at its own or a later step, or uses a Manually
 * Run field missing from `inputs`. In @lunnoa/client 4.0.0 that check only runs
 * for workflows written in TypeScript; JSON files only get key checks.
 * This function runs the same three checks on JSON files.
 */

const REF = /=\{\{step:([^,}]+)((?:,[^,}]+)*)\}\}/g;

interface StepFile {
  key: string;
  input?: unknown;
  paths?: { label: string; when?: { field: string }[][]; steps: StepFile[] }[];
}

interface WorkflowFile {
  trigger?: { id: string; inputs?: { id: string }[] };
  steps: StepFile[];
}

function refsIn(value: unknown): { key: string; field: string | undefined }[] {
  const text = JSON.stringify(value ?? null);
  return [...text.matchAll(REF)].map((m) => ({ key: m[1]!, field: m[2]?.split(",")[1] }));
}

export function checkRefs(workflow: WorkflowFile): string[] {
  const problems: string[] = [];
  const manual = workflow.trigger?.id === "flow-control_trigger_manual";
  const triggerFields = new Set((workflow.trigger?.inputs ?? []).map((i) => i.id));

  const check = (where: string, value: unknown, earlier: Set<string>) => {
    for (const { key, field } of refsIn(value)) {
      if (key === "trigger") {
        if (manual && field && !triggerFields.has(field)) {
          problems.push(`${where}: trigger field "${field}" is not in trigger.inputs`);
        }
      } else if (!earlier.has(key)) {
        problems.push(`${where}: "${key}" is not an earlier step on the same path`);
      }
    }
  };

  const walk = (steps: StepFile[], before: Set<string>) => {
    const earlier = new Set(before);
    for (const step of steps) {
      check(`step "${step.key}" input`, step.input, earlier);
      earlier.add(step.key);
      for (const path of step.paths ?? []) {
        check(`step "${step.key}" path "${path.label}" when`, path.when, earlier);
        walk(path.steps, earlier);
      }
    }
  };

  walk(workflow.steps, new Set());
  return problems;
}
