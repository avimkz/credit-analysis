/**
 * The lending agent: Claude works a credit through the calculators in
 * `tools.ts`, then files one structured recommendation.
 *
 * Server-only. It runs on the Messages API with a loop owned here rather
 * than a hosted agent, because the inputs can be a private company's
 * confidential statements and nothing about this job needs a sandbox or a
 * stored session.
 */
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { LendingContext, LendingRequest } from "./context";
import {
  DebtCapacityInput,
  PricingInput,
  ScheduleInput,
  StressInput,
  buildSchedule,
  priceFacility,
  sizeDebtCapacity,
  stressTest,
} from "./tools";

export const MODEL = "claude-opus-5-5";
const MAX_TURNS = 14;

/* ------------------------------------------------------------ output shape */

export const RecommendationSchema = z.object({
  decision: z.enum(["approve", "approve_with_conditions", "refer", "decline"]),
  headline: z.string().describe("One or two sentences: the decision and the main reason"),
  facility: z
    .object({
      type: z.string().describe("e.g. senior secured term loan, revolving credit facility"),
      amount: z.number().positive(),
      tenor_years: z.number().positive(),
      structure: z.enum(["level_amortizing", "straight_line", "balloon", "bullet"]),
      balloon_pct: z.number().min(0).max(100),
      payments_per_year: z.union([z.literal(1), z.literal(4), z.literal(12)]),
      secured: z.boolean(),
      collateral: z.string(),
      sizing_rationale: z.string().describe("How the amount was sized, citing the capacity test results"),
    })
    .nullable()
    .describe("Null when declining"),
  pricing: z
    .object({
      spread_bps: z.number(),
      all_in_rate_pct: z.number(),
      upfront_fee_bps: z.number(),
      rationale: z.string().describe("Where in the grid range and why, including each adjustment applied"),
    })
    .nullable(),
  repayment: z
    .object({
      periodic_payment: z.number().nullable(),
      year1_debt_service: z.number(),
      min_dscr_before_maturity: z.number().nullable(),
      final_year_payment: z.number().describe("Principal and interest due in the final year, including any balloon or bullet"),
      summary: z.string(),
    })
    .nullable(),
  covenants: z.array(
    z.object({
      name: z.string(),
      threshold: z.string(),
      current_value: z.string().describe("The borrower's latest figure for this test"),
      rationale: z.string(),
    }),
  ),
  conditions: z.array(z.string()).describe("Conditions precedent to lending"),
  risks: z.array(z.object({ risk: z.string(), mitigant: z.string() })),
  stress_summary: z.string().describe("What the stress test showed and whether the structure survives it"),
  monitoring: z.array(z.string()).describe("Reporting and monitoring requirements"),
  questions_for_borrower: z.array(z.string()),
});

export type Recommendation = z.infer<typeof RecommendationSchema>;

/* ------------------------------------------------------------------ events */

export interface ToolStep {
  tool: string;
  input: unknown;
  output: unknown;
  error?: string;
}

export type AgentEvent =
  | { type: "step"; step: ToolStep }
  | { type: "note"; text: string }
  | { type: "result"; recommendation: Recommendation; model: string }
  | { type: "error"; message: string };

/* ------------------------------------------------------------------ prompt */

const SYSTEM = `You are a senior credit officer at a commercial lender. You receive one borrower's credit scorecard output and multi-year financial figures, plus the analyst's request. You produce an indicative lending recommendation: whether to lend, how much, on what structure, at what price, how it is repaid, and what protections the lender needs.

How to work:
1. Read the scorecard and the figures. Note the grade, the flags, and the trend in leverage, coverage and cash flow.
2. Call size_debt_capacity with policy limits appropriate to the grade and sector. Use stricter limits for weaker grades.
3. Choose a facility that fits the stated purpose and the capacity. If the analyst gave a requested amount, test that amount; recommend less if capacity does not support it, and say so.
4. Call price_facility for the structure you chose.
5. Call build_repayment_schedule at the priced all-in rate. Adjust the structure (tenor, amortization, amount) and rerun if minimum DSCR before maturity is weak.
6. Call stress_test on the chosen structure with a downside that is plausible for this borrower's sector and history.
7. Call submit_recommendation once with the final recommendation. Do not write the recommendation as text instead.

Rules:
- Every number you state must come from the provided figures or from a tool result. Do not do arithmetic yourself and do not invent market data, benchmark rates or peer figures.
- All amounts are US dollars. The base rate is the one the analyst supplied.
- If the scorecard published no grade, or the grid declines the grade, the decision is refer or decline. A missing grade means the data could not support one, not that the borrower is acceptable.
- Covenants should be tests the lender can measure from the borrower's statements, with thresholds that leave reasonable headroom against the latest figure. State the current value for each.
- If the figures came from an upload rather than SEC filings, they are unverified; make verification a condition.
- Write plainly for a credit committee. Short sentences, no promotional language.`;

/* ------------------------------------------------------------------- tools */

function schema(s: z.ZodType): Anthropic.Beta.BetaTool.InputSchema {
  const { $schema: _ignored, ...rest } = z.toJSONSchema(s) as Record<string, unknown>;
  return rest as Anthropic.Beta.BetaTool.InputSchema;
}

const TOOLS: Anthropic.Beta.BetaTool[] = [
  {
    name: "size_debt_capacity",
    description:
      "Maximum total debt the borrower can carry under leverage, interest coverage and debt service coverage limits, from its latest-year EBITDA and cash flow. Returns capacity under each test, the binding test, existing debt and incremental capacity.",
    input_schema: schema(DebtCapacityInput),
  },
  {
    name: "price_facility",
    description:
      "Indicative spread, all-in rate and upfront fee from the lender's pricing grid for the borrower's grade, with mechanical adjustments for security, tenor and data quality listed individually. Returns priced: false when the grade has no price.",
    input_schema: schema(PricingInput),
  },
  {
    name: "build_repayment_schedule",
    description:
      "Year-by-year repayment schedule for a proposed facility: interest, principal, debt service, projected CFADS and DSCR per year, periodic payment and final payment.",
    input_schema: schema(ScheduleInput),
  },
  {
    name: "stress_test",
    description:
      "Re-runs a proposed facility with EBITDA reduced and the rate raised. Returns pro forma leverage, interest coverage and DSCR in the base and stressed cases.",
    input_schema: schema(StressInput),
  },
  {
    name: "submit_recommendation",
    description:
      "File the final lending recommendation. Call exactly once, after the analysis is complete. Every figure in it must come from an earlier tool result or the provided data.",
    input_schema: schema(RecommendationSchema),
  },
];

/* -------------------------------------------------------------------- loop */

export async function runLendingAgent(
  ctx: LendingContext,
  req: LendingRequest,
  emit: (e: AgentEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const client = new Anthropic();

  const run = (name: string, input: unknown): unknown => {
    switch (name) {
      case "size_debt_capacity":
        return sizeDebtCapacity(ctx, DebtCapacityInput.parse(input));
      case "price_facility":
        return priceFacility(ctx, req, PricingInput.parse(input));
      case "build_repayment_schedule":
        return buildSchedule(ctx, ScheduleInput.parse(input));
      case "stress_test":
        return stressTest(ctx, StressInput.parse(input));
      default:
        throw new Error(`Unknown tool ${name}`);
    }
  };

  const messages: Anthropic.Beta.BetaMessageParam[] = [
    {
      role: "user",
      content:
        `Analyst request:\n${JSON.stringify(
          {
            requested_amount: req.requestedAmount,
            purpose: req.purpose || "not stated",
            base_rate_pct: req.baseRatePct,
          },
          null,
          2,
        )}\n\nBorrower data (figures in US dollars, ratios as decimals, years oldest first):\n` +
        JSON.stringify(ctx, null, 2),
    },
  ];

  let nudged = false;

  for (let turn = 0; turn < MAX_TURNS; turn++) {
    const response = await client.beta.messages.create(
      {
        model: MODEL,
        max_tokens: 16000,
        system: SYSTEM,
        tools: TOOLS,
        messages,
        output_config: { effort: "high" },
        cache_control: { type: "ephemeral" },
        // On a policy decline the API reruns the request on a fallback model
        // inside the same call instead of returning an empty refusal.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
      },
      { signal },
    );

    if (response.stop_reason === "refusal") {
      emit({ type: "error", message: "The model declined to produce a recommendation for this request." });
      return;
    }
    if (response.stop_reason === "max_tokens") {
      emit({ type: "error", message: "The model ran out of output space before finishing." });
      return;
    }

    messages.push({ role: "assistant", content: response.content });

    const calls = response.content.filter(
      (b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use",
    );

    if (calls.length === 0) {
      if (!nudged) {
        nudged = true;
        messages.push({
          role: "user",
          content: "File the recommendation by calling submit_recommendation.",
        });
        continue;
      }
      emit({ type: "error", message: "The agent finished without filing a recommendation." });
      return;
    }

    const results: Anthropic.Beta.BetaToolResultBlockParam[] = [];
    for (const call of calls) {
      if (call.name === "submit_recommendation") {
        const parsed = RecommendationSchema.safeParse(call.input);
        if (parsed.success) {
          emit({ type: "result", recommendation: parsed.data, model: response.model });
          return;
        }
        results.push({
          type: "tool_result",
          tool_use_id: call.id,
          is_error: true,
          content: `Invalid recommendation: ${z.prettifyError(parsed.error)}`,
        });
        continue;
      }

      try {
        const output = run(call.name, call.input);
        emit({ type: "step", step: { tool: call.name, input: call.input, output } });
        results.push({ type: "tool_result", tool_use_id: call.id, content: JSON.stringify(output) });
      } catch (err) {
        const message =
          err instanceof z.ZodError ? z.prettifyError(err) : err instanceof Error ? err.message : String(err);
        emit({ type: "step", step: { tool: call.name, input: call.input, output: null, error: message } });
        results.push({ type: "tool_result", tool_use_id: call.id, is_error: true, content: message });
      }
    }
    // All results from one turn go back in a single message.
    messages.push({ role: "user", content: results });
  }

  emit({ type: "error", message: "The agent did not reach a recommendation within its turn limit." });
}
