/**
 * The slice of a credit report the lending agent sees.
 *
 * Built in the browser or on the server from either report kind, and sent to
 * the agent route as plain JSON. It carries figures and scorecard output
 * only: no filings list, no uploaded file, nothing the agent does not use.
 */
import { z } from "zod";
import type { ScoredReport } from "../analysis";

const num = z.number().finite().nullable();

export const YearSchema = z.object({
  label: z.string().max(12),
  revenue: num,
  ebitda: num,
  ebit: num,
  netIncome: num,
  interestExpense: num,
  taxExpense: num,
  depreciation: num,
  cfo: num,
  capex: num,
  freeCashFlow: num,
  dividends: num,
  cash: num,
  shortTermDebt: num,
  longTermDebt: num,
  totalDebt: num,
  netDebt: num,
  equity: num,
  totalAssets: num,
  currentAssets: num,
  currentLiabilities: num,
  operatingLeaseLiability: num,
  debtToEbitda: num,
  netDebtToEbitda: num,
  ebitdaToInterest: num,
  currentRatio: num,
  ebitdaMargin: num,
  fcfToDebt: num,
});

export const LendingContextSchema = z.object({
  companyName: z.string().min(1).max(200),
  source: z.enum(["sec", "upload"]),
  sector: z.string().max(200),
  graded: z.boolean(),
  grade: z.string().max(8),
  score: z.number().finite(),
  probabilityOfDefault: z.number().finite(),
  investmentGrade: z.boolean(),
  noGradeReason: z.string().max(1000).nullable(),
  dataCoverage: z.number().finite(),
  pillars: z.array(z.object({ label: z.string().max(80), score: num, weight: z.number() })).max(12),
  flags: z
    .array(z.object({ title: z.string().max(200), detail: z.string().max(1000), notch: z.number() }))
    .max(30),
  strengths: z.array(z.string().max(600)).max(20),
  concerns: z.array(z.string().max(600)).max(20),
  years: z.array(YearSchema).min(1).max(12),
});

export type LendingContext = z.infer<typeof LendingContextSchema>;
export type YearFigures = z.infer<typeof YearSchema>;

export function lendingContextFrom(report: ScoredReport, companyName: string): LendingContext {
  const { assessment, commentary } = report;
  return {
    companyName,
    source: report.source,
    sector: assessment.sector.label,
    graded: assessment.graded,
    grade: assessment.graded ? assessment.grade.grade : "n/g",
    score: Math.round(assessment.adjustedScore * 10) / 10,
    probabilityOfDefault: assessment.grade.pd,
    investmentGrade: assessment.grade.investmentGrade,
    noGradeReason: assessment.noGradeReason,
    dataCoverage: assessment.dataCoverage,
    pillars: assessment.pillars.map((p) => ({ label: p.label, score: p.score, weight: p.weight })),
    flags: assessment.flags.map((f) => ({ title: f.title, detail: f.detail, notch: f.notch })),
    strengths: commentary.strengths,
    concerns: commentary.concerns,
    years: report.periods.map((p, i) => {
      const r = report.ratios[i];
      return {
        label: p.label,
        revenue: p.revenue,
        ebitda: p.ebitda,
        ebit: p.ebit,
        netIncome: p.netIncome,
        interestExpense: p.interestExpense,
        taxExpense: p.taxExpense,
        depreciation: p.depreciation,
        cfo: p.cfo,
        capex: p.capex,
        freeCashFlow: p.freeCashFlow,
        dividends: p.dividends,
        cash: p.cash,
        shortTermDebt: p.shortTermDebt,
        longTermDebt: p.longTermDebt,
        totalDebt: p.totalDebt,
        netDebt: p.netDebt,
        equity: p.equity,
        totalAssets: p.totalAssets,
        currentAssets: p.currentAssets,
        currentLiabilities: p.currentLiabilities,
        operatingLeaseLiability: p.operatingLeaseLiability,
        debtToEbitda: r.debtToEbitda,
        netDebtToEbitda: r.netDebtToEbitda,
        ebitdaToInterest: r.ebitdaToInterest,
        currentRatio: r.currentRatio,
        ebitdaMargin: r.ebitdaMargin,
        fcfToDebt: r.fcfToDebt,
      };
    }),
  };
}

/** What the analyst tells the agent about the request itself. */
export const LendingRequestSchema = z.object({
  /** Requested facility size in dollars; null asks the agent to size it. */
  requestedAmount: z.number().finite().positive().max(1e13).nullable(),
  purpose: z.string().max(500),
  /** Reference rate (SOFR or the lender's own), in percent. */
  baseRatePct: z.number().finite().min(0).max(25),
});

export type LendingRequest = z.infer<typeof LendingRequestSchema>;
