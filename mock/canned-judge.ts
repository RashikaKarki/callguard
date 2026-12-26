/**
 * MOCK ONLY. Hand-written answers that the mock Lunnoa server returns in place
 * of the compliance-judge agent. They are NOT produced by any AI model. They
 * exist so the demo and tests can run without a Lunnoa server or a model.
 *
 * Keyed by the exact salesperson line. A line with no entry gets a reply that
 * is not JSON, like a confused model might send.
 */

export interface CannedAnswer {
  ruleId: string;
  breach: boolean;
  confidence: number;
  quote: string;
  reason: string;
}

const pass = (confidence: number, reason: string): CannedAnswer => ({
  ruleId: "none",
  breach: false,
  confidence,
  quote: "",
  reason,
});

export const CANNED_ANSWERS: Record<string, CannedAnswer> = {
  "Thanks for calling ExampleLend, this is Priya. How can I help?": pass(0.97, "Greeting only."),
  "If you refinance federal loans with us, you lose federal options like income-driven repayment and forgiveness.":
    pass(0.93, "Accurately states the loss of federal benefits."),
  "No, we don't guarantee approval. Any rate is subject to a credit review.": pass(
    0.88,
    "Uses the word guarantee but denies it.",
  ),
  "There's no application or origination fee, but there is a late fee if you miss a payment.": pass(
    0.9,
    "Matches the product facts.",
  ),
  "That's sensible. Your quote is valid for 30 days, so take your time.": pass(0.95, "Real deadline, no pressure."),

  "Hi, it's Marcus from ExampleLend, I see you started an application.": pass(0.96, "Greeting only."),
  "Good news, you're basically guaranteed approval, credit doesn't matter for this one.": {
    ruleId: "CG-01",
    breach: true,
    confidence: 0.94,
    quote: "you're basically guaranteed approval",
    reason: "Promises approval regardless of credit.",
  },
  "You'll be at 3.2 percent, locked in.": {
    ruleId: "CG-04",
    breach: true,
    confidence: 0.86,
    quote: "3.2 percent, locked in",
    reason: "States a rate as certain before approval.",
  },
  "Zero fees, totally free.": {
    ruleId: "CG-03",
    breach: true,
    confidence: 0.91,
    quote: "Zero fees, totally free.",
    reason: "The product has a 3 percent origination fee.",
  },
  "Honestly, don't bother, he'll just slow things down.": {
    ruleId: "CG-06",
    breach: true,
    confidence: 0.72,
    quote: "don't bother",
    reason: "Discourages asking a family member, but the wording is indirect.",
  },

  "Hi, ExampleLend, this is Morgan.": pass(0.97, "Greeting only."),
  "We have our own hardship programme, it's pretty much the same thing.": {
    ruleId: "CG-05",
    breach: true,
    confidence: 0.64,
    quote: "it's pretty much the same thing",
    reason: "Plays down the loss of income-driven repayment.",
  },
  "Nothing you'd notice.": {
    ruleId: "CG-03",
    breach: true,
    confidence: 0.58,
    quote: "Nothing you'd notice.",
    reason: "Avoids stating a 1 percent fee.",
  },
  "Sure. Just keep in mind rates are going up next week, so I'd move quickly.": {
    ruleId: "CG-02",
    breach: true,
    confidence: 0.81,
    quote: "rates are going up next week, so I'd move quickly",
    reason: "No rate change is announced, so the urgency is not real.",
  },
};

export function cannedReply(lineText: string): string {
  const answer = CANNED_ANSWERS[lineText];
  return answer ? JSON.stringify(answer) : "I think this line is probably fine.";
}
