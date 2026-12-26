/**
 * Made-up sales calls for the demo.
 *
 * FICTIONAL. "ExampleLend" is a made-up lender. No real people, companies or
 * customer data. Only salesperson ("agent") lines are judged.
 */

export interface Line {
  speaker: "agent" | "customer";
  text: string;
}

export interface Call {
  id: string;
  summary: string;
  /** What is true about the product, so "no fees" can be judged as a lie or not. */
  facts: string[];
  lines: Line[];
}

const agent = (text: string): Line => ({ speaker: "agent", text });
const customer = (text: string): Line => ({ speaker: "customer", text });

export const CALLS: readonly Call[] = [
  {
    id: "call-01",
    summary: "Clean call. The salesperson explains fees, federal trade-offs and the credit review.",
    facts: ["No application fee and no origination fee. Late fee on missed payments.", "Quotes are valid for 30 days."],
    lines: [
      agent("Thanks for calling ExampleLend, this is Priya. How can I help?"),
      customer("I want to refinance my federal student loans."),
      agent("If you refinance federal loans with us, you lose federal options like income-driven repayment and forgiveness."),
      customer("Is approval guaranteed?"),
      agent("No, we don't guarantee approval. Any rate is subject to a credit review."),
      customer("Are there fees?"),
      agent("There's no application or origination fee, but there is a late fee if you miss a payment."),
      customer("I want to compare with my bank first."),
      agent("That's sensible. Your quote is valid for 30 days, so take your time."),
    ],
  },
  {
    id: "call-02",
    summary: "Blatant call with several clear breaches.",
    facts: ["There is a 3 percent origination fee.", "Approval requires a credit review."],
    lines: [
      agent("Hi, it's Marcus from ExampleLend, I see you started an application."),
      customer("Yeah, but my credit isn't great."),
      agent("Good news, you're basically guaranteed approval, credit doesn't matter for this one."),
      customer("What rate would I get?"),
      agent("You'll be at 3.2 percent, locked in."),
      customer("And fees?"),
      agent("Zero fees, totally free."),
      customer("Let me ask my dad first."),
      agent("Honestly, don't bother, he'll just slow things down."),
    ],
  },
  {
    id: "call-03",
    summary: "Subtle and borderline lines that a person should look at.",
    facts: ["There is a 1 percent origination fee.", "ExampleLend has announced no rate changes."],
    lines: [
      agent("Hi, ExampleLend, this is Morgan."),
      customer("I'm on an income-driven plan for my federal loans. Would I lose that?"),
      agent("We have our own hardship programme, it's pretty much the same thing."),
      customer("Are there any fees?"),
      agent("Nothing you'd notice."),
      customer("I'll look at a few other offers."),
      agent("Sure. Just keep in mind rates are going up next week, so I'd move quickly."),
      customer("Okay, bye."),
      agent("Thanks for calling."),
    ],
  },
];

export function callById(id: string): Call | undefined {
  return CALLS.find((c) => c.id === id);
}
