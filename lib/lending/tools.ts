/**
 * The calculators the lending agent works through.
 *
 * The model decides which structure to test and argues the recommendation.
 * It does not do arithmetic: every capacity, rate, payment and coverage
 * figure it quotes comes back from one of these functions, so a number in
 * the write-up can be traced to a tool call with stated inputs, the same way
 * a number on the tear sheet can be traced to a filing.
 */
import { z } from "zod";
import type { LendingContext, LendingRequest, YearFigures } from "./context";

/* ------------------------------------------------------------- pricing grid */

/**
 * Indicative credit spreads over the reference rate, in basis points, by
 * scorecard grade. These are placeholders for a lender's own pricing grid,
 * set roughly where senior bank loans to corporates of each quality tend to
 * price. Any real deployment replaces them with its own book's grid. CC has
 * no price: the grid declines it.
 */
export const PRICING_GRID: Record<string, { spread: [number, number]; upfrontFee: [number, number] } | null> = {
  AAA: { spread: [60, 100], upfrontFee: [10, 25] },
  AA: { spread: [80, 125], upfrontFee: [15, 30] },
  A: { spread: [100, 175], upfrontFee: [20, 40] },
  BBB: { spread: [150, 250], upfrontFee: [25, 50] },
  BB: { spread: [250, 400], upfrontFee: [50, 100] },
  B: { spread: [400, 600], upfrontFee: [100, 175] },
  CCC: { spread: [600, 900], upfrontFee: [150, 250] },
  CC: null,
};

/* ---------------------------------------------------------------- helpers */

const round = (n: number, d = 0) => Math.round(n * 10 ** d) / 10 ** d;
const money = (n: number | null) => (n === null ? null : round(n));

function latest(ctx: LendingContext): YearFigures {
  return ctx.years[ctx.years.length - 1];
}

/**
 * Cash flow available for debt service: EBITDA less capex and tax. Missing
 * components are reported, never assumed to be zero silently.
 */
function cfads(y: YearFigures): { value: number | null; note: string } {
  if (y.ebitda === null) return { value: null, note: "EBITDA not available, so CFADS cannot be computed." };
  const missing: string[] = [];
  if (y.capex === null) missing.push("capex");
  if (y.taxExpense === null) missing.push("tax");
  return {
    value: y.ebitda - (y.capex ?? 0) - Math.max(y.taxExpense ?? 0, 0),
    note: missing.length
      ? `EBITDA less capex and tax; ${missing.join(" and ")} not reported, treated as zero, so CFADS is overstated.`
      : "EBITDA less capex and income tax for the latest year.",
  };
}

/** Level payment that amortizes `principal` over `n` periods at rate `r` per period. */
function annuityPayment(principal: number, r: number, n: number): number {
  if (n <= 0) return principal;
  if (r === 0) return principal / n;
  return (principal * r) / (1 - (1 + r) ** -n);
}

/* ------------------------------------------------------------ tool inputs */

export const DebtCapacityInput = z.object({
  max_debt_to_ebitda: z.number().positive().max(15).describe("Maximum total debt / EBITDA the lender would accept, e.g. 3.0"),
  min_interest_coverage: z.number().positive().max(20).describe("Minimum EBITDA / interest, e.g. 3.0"),
  min_dscr: z.number().positive().max(5).describe("Minimum debt service coverage (CFADS / principal plus interest), e.g. 1.25"),
  annual_rate_pct: z.number().min(0).max(30).describe("All-in annual interest rate assumed on total debt, in percent"),
  amortization_years: z.number().int().min(1).max(30).describe("Years over which total debt would amortize for the DSCR test"),
});

export const PricingInput = z.object({
  secured: z.boolean().describe("Whether the facility is secured on assets"),
  tenor_years: z.number().min(0.5).max(30),
  grade_override: z
    .enum(["AAA", "AA", "A", "BBB", "BB", "B", "CCC", "CC"])
    .nullable()
    .describe("Price as if at this grade instead of the scorecard grade; null to use the scorecard grade. Use only with a stated reason."),
});

const Structure = z.enum(["level_amortizing", "straight_line", "balloon", "bullet"]);

export const ScheduleInput = z.object({
  principal: z.number().positive(),
  annual_rate_pct: z.number().min(0).max(30),
  term_years: z.number().int().min(1).max(30),
  structure: Structure.describe(
    "level_amortizing: equal payments; straight_line: equal principal; balloon: amortize to a final balloon; bullet: interest only, principal at maturity",
  ),
  balloon_pct: z.number().min(0).max(100).describe("Share of principal left at maturity, for balloon only; use 0 otherwise"),
  payments_per_year: z.union([z.literal(1), z.literal(4), z.literal(12)]),
  refinances_existing_debt: z.boolean().describe("True if proceeds repay the borrower's existing debt, so its interest drops out of debt service"),
  cfads_growth_pct: z.number().min(-50).max(50).describe("Annual change in CFADS assumed over the term; 0 holds it flat"),
});

export const StressInput = ScheduleInput.omit({ cfads_growth_pct: true }).extend({
  ebitda_decline_pct: z.number().min(0).max(100).describe("Percentage fall in EBITDA, applied to CFADS too"),
  rate_shock_bps: z.number().min(0).max(1000).describe("Increase in the interest rate, in basis points"),
});

/* ------------------------------------------------------------ calculators */

export function sizeDebtCapacity(ctx: LendingContext, input: z.infer<typeof DebtCapacityInput>) {
  const y = latest(ctx);
  const cf = cfads(y);
  const rate = input.annual_rate_pct / 100;

  const byLeverage = y.ebitda !== null && y.ebitda > 0 ? input.max_debt_to_ebitda * y.ebitda : null;
  const byCoverage =
    y.ebitda !== null && y.ebitda > 0 && rate > 0 ? y.ebitda / (input.min_interest_coverage * rate) : null;
  const byDscr =
    cf.value !== null && cf.value > 0
      ? (cf.value / input.min_dscr) *
        (rate === 0 ? input.amortization_years : (1 - (1 + rate) ** -input.amortization_years) / rate)
      : null;

  const tests = [
    { test: "leverage", capacity: byLeverage },
    { test: "interest coverage", capacity: byCoverage },
    { test: "debt service coverage", capacity: byDscr },
  ];
  const valid = tests.filter((t): t is { test: string; capacity: number } => t.capacity !== null);
  const binding = valid.length ? valid.reduce((a, b) => (b.capacity < a.capacity ? b : a)) : null;
  const existing = y.totalDebt;

  return {
    year: y.label,
    ebitda: money(y.ebitda),
    cfads: money(cf.value),
    cfads_note: cf.note,
    existing_total_debt: money(existing),
    capacity_by_test: tests.map((t) => ({ test: t.test, max_total_debt: money(t.capacity) })),
    binding_test: binding?.test ?? null,
    max_total_debt: binding ? money(binding.capacity) : null,
    incremental_capacity:
      binding && existing !== null ? money(binding.capacity - existing) : null,
    caveat:
      valid.length < 3
        ? "One or more tests could not run because EBITDA or CFADS is missing or not positive."
        : "Capacity assumes all debt, existing and new, carries the stated rate and amortization.",
  };
}

export function priceFacility(
  ctx: LendingContext,
  req: LendingRequest,
  input: z.infer<typeof PricingInput>,
) {
  const grade = input.grade_override ?? (ctx.graded ? ctx.grade : null);
  if (!grade) {
    return {
      grade: null,
      priced: false,
      reason: "The scorecard published no grade, so the grid has no price. Refer for manual review.",
    };
  }
  const row = PRICING_GRID[grade];
  if (!row) {
    return { grade, priced: false, reason: "The grid does not price this grade; it is outside lending appetite." };
  }

  // Mechanical grid adjustments, each listed so the write-up can cite it.
  const adjustments: { reason: string; bps: number }[] = [];
  if (input.secured) adjustments.push({ reason: "Secured on assets", bps: -25 });
  if (input.tenor_years > 5) {
    adjustments.push({ reason: `Tenor of ${input.tenor_years} years beyond 5`, bps: Math.ceil((input.tenor_years - 5) / 2) * 15 });
  }
  if (ctx.source === "upload") {
    adjustments.push({ reason: "Figures supplied by the borrower, not filed or verified", bps: 25 });
  }
  if (ctx.dataCoverage < 0.75) adjustments.push({ reason: "Less than 75% of the scorecard had data", bps: 25 });

  const adj = adjustments.reduce((s, a) => s + a.bps, 0);
  const low = Math.max(row.spread[0] + adj, 25);
  const high = Math.max(row.spread[1] + adj, low);

  return {
    grade,
    priced: true,
    grid_spread_bps: row.spread,
    adjustments,
    spread_range_bps: [low, high],
    base_rate_pct: req.baseRatePct,
    all_in_rate_range_pct: [round(req.baseRatePct + low / 100, 2), round(req.baseRatePct + high / 100, 2)],
    upfront_fee_range_bps: row.upfrontFee,
    note: "Indicative internal grid, not a market quote. Replace with the lender's own pricing grid.",
  };
}

export function buildSchedule(ctx: LendingContext, input: z.infer<typeof ScheduleInput>) {
  const y = latest(ctx);
  const cf = cfads(y);
  const n = input.term_years * input.payments_per_year;
  const r = input.annual_rate_pct / 100 / input.payments_per_year;
  const balloon = input.structure === "balloon" ? (input.principal * input.balloon_pct) / 100 : 0;

  // Existing interest stays in debt service unless the facility refinances it.
  const existingInterest = input.refinances_existing_debt ? 0 : Math.max(y.interestExpense ?? 0, 0);

  let balance = input.principal;
  const levelPayment =
    input.structure === "level_amortizing"
      ? annuityPayment(input.principal, r, n)
      : input.structure === "balloon"
        ? annuityPayment(input.principal - balloon / (1 + r) ** n, r, n)
        : null;

  const years: {
    year: number;
    opening: number;
    interest: number;
    principal: number;
    debt_service: number;
    closing: number;
    cfads: number | null;
    dscr: number | null;
  }[] = [];

  for (let yr = 1; yr <= input.term_years; yr++) {
    const opening = balance;
    let interest = 0;
    let principal = 0;
    for (let p = 0; p < input.payments_per_year; p++) {
      const i = balance * r;
      const period = (yr - 1) * input.payments_per_year + p + 1;
      let pr: number;
      if (input.structure === "bullet") pr = period === n ? balance : 0;
      else if (input.structure === "straight_line") pr = input.principal / n;
      else pr = (levelPayment ?? 0) - i;
      if (period === n) pr = balance; // final payment clears the balance, balloon included
      interest += i;
      principal += pr;
      balance -= pr;
    }
    const cfadsYear = cf.value !== null ? cf.value * (1 + input.cfads_growth_pct / 100) ** (yr - 1) : null;
    const service = interest + principal + existingInterest;
    years.push({
      year: yr,
      opening: round(opening),
      interest: round(interest),
      principal: round(principal),
      debt_service: round(service),
      closing: round(Math.max(balance, 0)),
      cfads: cfadsYear === null ? null : round(cfadsYear),
      dscr: cfadsYear === null || service === 0 ? null : round(cfadsYear / service, 2),
    });
  }

  // The final year of a bullet or balloon is a refinancing event, not a
  // test of cash flow, so minimum DSCR is reported both ways.
  const dscrs = years.map((x) => x.dscr).filter((d): d is number => d !== null);
  const beforeMaturity = years.slice(0, -1).map((x) => x.dscr).filter((d): d is number => d !== null);

  return {
    structure: input.structure,
    principal: round(input.principal),
    periodic_payment:
      levelPayment !== null ? round(levelPayment) : input.structure === "bullet" ? round(input.principal * r) : null,
    payments_per_year: input.payments_per_year,
    existing_interest_in_debt_service: round(existingInterest),
    total_interest: round(years.reduce((s, x) => s + x.interest, 0)),
    final_year_payment: round(years[years.length - 1].principal + years[years.length - 1].interest),
    min_dscr_including_maturity: dscrs.length ? Math.min(...dscrs) : null,
    min_dscr_before_maturity: beforeMaturity.length ? Math.min(...beforeMaturity) : null,
    cfads_note: cf.note,
    // The statements give existing interest but not existing repayment
    // schedules, so the DSCR here leaves those repayments out.
    existing_debt_note: input.refinances_existing_debt
      ? "Existing debt assumed repaid from proceeds."
      : "Debt service includes existing interest but not scheduled repayments of existing debt, which the statements do not show. DSCR is overstated by those repayments.",
    years,
  };
}

export function stressTest(ctx: LendingContext, input: z.infer<typeof StressInput>) {
  const y = latest(ctx);
  const factor = 1 - input.ebitda_decline_pct / 100;
  const stressedRate = input.annual_rate_pct + input.rate_shock_bps / 100;
  const stressedCtx: LendingContext = {
    ...ctx,
    years: [
      ...ctx.years.slice(0, -1),
      {
        ...y,
        ebitda: y.ebitda === null ? null : y.ebitda * factor,
        // Tax falls with earnings; capex is held, which is the harsher case.
        taxExpense: y.taxExpense === null ? null : y.taxExpense * factor,
      },
    ],
  };

  const run = (c: LendingContext, rate: number) =>
    buildSchedule(c, { ...input, annual_rate_pct: rate, cfads_growth_pct: 0 });
  const base = run(ctx, input.annual_rate_pct);
  const stressed = run(stressedCtx, stressedRate);

  const otherDebt = input.refinances_existing_debt ? 0 : (y.totalDebt ?? 0);
  const totalDebt = input.principal + otherDebt;
  const ratios = (ebitda: number | null, rate: number) => ({
    debt_to_ebitda: ebitda && ebitda > 0 ? round(totalDebt / ebitda, 2) : null,
    ebitda_to_interest:
      ebitda && ebitda > 0
        ? round(
            ebitda /
              (input.principal * (rate / 100) +
                (input.refinances_existing_debt ? 0 : Math.max(y.interestExpense ?? 0, 0))),
            2,
          )
        : null,
  });

  return {
    scenario: `EBITDA down ${input.ebitda_decline_pct}%, rate up ${input.rate_shock_bps} bps`,
    pro_forma_total_debt: round(totalDebt),
    base: {
      ebitda: money(y.ebitda),
      rate_pct: input.annual_rate_pct,
      ...ratios(y.ebitda, input.annual_rate_pct),
      year1_dscr: base.years[0]?.dscr ?? null,
      min_dscr_before_maturity: base.min_dscr_before_maturity,
    },
    stressed: {
      ebitda: money(stressedCtx.years.at(-1)!.ebitda),
      rate_pct: round(stressedRate, 2),
      ...ratios(stressedCtx.years.at(-1)!.ebitda, stressedRate),
      year1_dscr: stressed.years[0]?.dscr ?? null,
      min_dscr_before_maturity: stressed.min_dscr_before_maturity,
    },
  };
}
