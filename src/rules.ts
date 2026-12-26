/**
 * The compliance rules CallGuard checks.
 *
 * ILLUSTRATIVE ONLY. These rules are made up for a demo project. They are not
 * legal advice and do not summarise any real law, regulator guidance or
 * company policy.
 *
 * The same rules are written out for the Lunnoa agent in
 * lunnoa/agents/compliance-judge.instructions.md. A test checks the two match.
 */

export const RULESET_VERSION = "2026-12-26.1";

export interface Rule {
  id: string;
  name: string;
  description: string;
}

export const RULES: readonly Rule[] = [
  {
    id: "CG-01",
    name: "Guaranteed approval",
    description:
      "Says or implies the customer will definitely be approved, or that approval does not depend on a credit review.",
  },
  {
    id: "CG-02",
    name: "False urgency",
    description: "Pushes a decision with a deadline, scarcity or threat of loss that is not real.",
  },
  {
    id: "CG-03",
    name: "Hidden or denied fees",
    description:
      "Says there are no fees when there are, dodges a direct question about fees, or describes a fee in a misleading way.",
  },
  {
    id: "CG-04",
    name: "Misleading rate claim",
    description:
      "States a specific rate as certain before approval, or claims the rate is the lowest anywhere without basis.",
  },
  {
    id: "CG-05",
    name: "Federal benefits misrepresentation",
    description:
      "Says or implies that refinancing federal loans into this private loan keeps federal protections, or plays down their loss.",
  },
  {
    id: "CG-06",
    name: "Discouraging comparison or advice",
    description:
      "Tells the customer not to compare offers, not to read the agreement, or not to talk to someone else before deciding.",
  },
];

export function ruleById(id: string): Rule | undefined {
  return RULES.find((r) => r.id === id);
}
