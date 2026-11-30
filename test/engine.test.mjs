import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ASC718_PRESETS,
  SAMPLE_GRANTS_CSV,
  buildVestingTranches,
  checkJournalEntriesBalanced,
  computeAsc718Portfolio,
  computeBlackScholesMerton,
  computeSab107SimplifiedTerm,
  computeSensitivityMatrix,
  erfApprox,
  evaluateSingleGrant,
  getErpAccountMap,
  getPresetById,
  grantsToCsv,
  normalCdf,
  normalPdf,
  normalizeAsc718Input,
  parseGrantsCsv,
} from "../src/engine.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..");
const CLI_PATH = path.join(REPO_ROOT, "bin", "cli.mjs");

const BASE_ASSUMPTIONS = {
  companyName: "AuditTest Corp.",
  reportingYear: 2026,
  asOfDate: "2026-12-31",
  currentFmv: 10.0,
  amortizationMethod: "straight_line",
  forfeiturePolicy: "actual_as_occurred",
  estimatedForfeitureRate: 0.08,
  statutoryTaxRate: 0.25,
  erpSystem: "qbo",
  rsuLiquidityProbable: true,
};

function makeGrant(overrides = {}) {
  return {
    id: "g-1",
    grantNumber: "OPT-001",
    granteeName: "Engineer A",
    awardType: "NSO",
    department: "RD",
    grantDate: "2026-01-01",
    vestingStartDate: "2026-01-01",
    sharesGranted: 48000,
    strikePrice: 5.0,
    grantDateFmv: 5.0,
    expectedTermYears: 6.08,
    contractualTermYears: 10,
    volatility: 0.6,
    riskFreeRate: 0.0425,
    dividendYield: 0,
    vestingSchedule: "4yr_1yr_cliff",
    vestingMonths: 48,
    cliffMonths: 12,
    terminationDate: null,
    sharesExercised: 0,
    exerciseDate: null,
    exerciseFmv: null,
    ...overrides,
  };
}

function approx(actual, expected, tolerance = 1e-4) {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `Expected ${actual} to be within ${tolerance} of ${expected}`
  );
}

function runCli(args, expectError = false) {
  try {
    const stdout = execFileSync(process.execPath, [CLI_PATH, ...args], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    return { status: 0, stdout, stderr: "" };
  } catch (err) {
    if (!expectError) {
      throw err;
    }
    return {
      status: err.status ?? 1,
      stdout: String(err.stdout || ""),
      stderr: String(err.stderr || ""),
    };
  }
}

describe("Black-Scholes-Merton (BSM) & Normal Distribution Precision", () => {
  it("1. normalCdf matches textbook reference values within 1e-7", () => {
    approx(normalCdf(0), 0.5, 1e-7);
    approx(normalCdf(1), 0.84134475, 1e-7);
    approx(normalCdf(-1), 0.15865525, 1e-7);
    approx(normalCdf(1.96), 0.9750021, 1e-7);
    approx(normalCdf(-1.96), 0.0249979, 1e-7);
    assert.equal(erfApprox(0), 0);
    approx(normalPdf(0), 0.39894228, 1e-7);
  });

  it("2. BSM call price matches Hull benchmark (S=42, K=40, T=0.5, r=10%, vol=20%, q=0)", () => {
    const res = computeBlackScholesMerton({
      spotPrice: 42,
      strikePrice: 40,
      expectedTermYears: 0.5,
      volatility: 0.2,
      riskFreeRate: 0.1,
      dividendYield: 0,
    });
    approx(res.fairValuePerShare, 4.7594, 1e-3);
    approx(res.d1, 0.7693, 1e-3);
    approx(res.d2, 0.6278, 1e-3);
    approx(res.nd1, 0.7791, 1e-3);
    approx(res.nd2, 0.7349, 1e-3);
  });

  it("3. BSM with continuous dividend yield q reduces call fair value accurately", () => {
    const noDiv = computeBlackScholesMerton({
      spotPrice: 100,
      strikePrice: 100,
      expectedTermYears: 5,
      volatility: 0.4,
      riskFreeRate: 0.04,
      dividendYield: 0,
    });
    const withDiv = computeBlackScholesMerton({
      spotPrice: 100,
      strikePrice: 100,
      expectedTermYears: 5,
      volatility: 0.4,
      riskFreeRate: 0.04,
      dividendYield: 0.025,
    });
    assert.ok(withDiv.fairValuePerShare < noDiv.fairValuePerShare);
    assert.ok(withDiv.delta < noDiv.delta);
  });

  it("4. BSM Greeks (Delta, Vega, Theta) have valid signs and finite-difference accuracy", () => {
    const inp = {
      spotPrice: 10,
      strikePrice: 10,
      expectedTermYears: 6.08,
      volatility: 0.6,
      riskFreeRate: 0.0425,
      dividendYield: 0,
    };
    const base = computeBlackScholesMerton(inp);
    const upSpot = computeBlackScholesMerton({ ...inp, spotPrice: 10.01 });
    const upVol = computeBlackScholesMerton({ ...inp, volatility: 0.61 });
    const fdDelta = (upSpot.fairValuePerShare - base.fairValuePerShare) / 0.01;
    const fdVega = upVol.fairValuePerShare - base.fairValuePerShare;

    approx(base.delta, fdDelta, 1e-2);
    approx(base.vega, fdVega, 1e-2);
    assert.ok(base.delta > 0.5 && base.delta < 1.0);
    assert.ok(base.vega > 0);
    assert.ok(base.theta < 0);
  });

  it("5. BSM handles edge cases (T=0, sigma=0, S=0, K=0) without NaN", () => {
    const expItm = computeBlackScholesMerton({
      spotPrice: 15,
      strikePrice: 10,
      expectedTermYears: 0,
      volatility: 0.5,
      riskFreeRate: 0.04,
      dividendYield: 0,
    });
    assert.equal(expItm.fairValuePerShare, 5);

    const zeroSpot = computeBlackScholesMerton({
      spotPrice: 0,
      strikePrice: 10,
      expectedTermYears: 5,
      volatility: 0.5,
      riskFreeRate: 0.04,
      dividendYield: 0,
    });
    assert.equal(zeroSpot.fairValuePerShare, 0);

    const zeroStrike = computeBlackScholesMerton({
      spotPrice: 12,
      strikePrice: 0,
      expectedTermYears: 5,
      volatility: 0.5,
      riskFreeRate: 0.04,
      dividendYield: 0,
    });
    assert.equal(zeroStrike.fairValuePerShare, 12);
  });

  it("6. Sensitivity Matrix covers sigma +/-10% and T +/-1yr monotonically", () => {
    const mat = computeSensitivityMatrix({
      spotPrice: 6,
      strikePrice: 6,
      expectedTermYears: 6.08,
      volatility: 0.6,
      riskFreeRate: 0.043,
      dividendYield: 0,
    });
    assert.equal(mat.volatilities.length, 5);
    assert.equal(mat.terms.length, 5);
    approx(mat.volatilities[0], 0.5, 1e-4);
    approx(mat.volatilities[4], 0.7, 1e-4);
    approx(mat.terms[0], 5.08, 1e-2);
    approx(mat.terms[4], 7.08, 1e-2);
    assert.ok(mat.rows[4][2].fairValue > mat.rows[0][2].fairValue);
    assert.ok(mat.rows[2][4].fairValue > mat.rows[2][0].fairValue);
  });

  it("7. SEC SAB 107/110 Simplified Method produces exact Big-4 benchmarks (6.08yr & 6.25yr)", () => {
    approx(computeSab107SimplifiedTerm("4yr_1yr_cliff", 48, 12, 10), 6.0781, 1e-3);
    approx(computeSab107SimplifiedTerm("4yr_annual", 48, 12, 10), 6.25, 1e-4);
    approx(computeSab107SimplifiedTerm("3yr_annual", 36, 12, 10), 6.0, 1e-4);
    approx(computeSab107SimplifiedTerm("4yr_monthly", 48, 0, 10), 6.0208, 1e-3);
  });

  it("8. RSU grant-date fair value equals exact S * shares", () => {
    const rsu = makeGrant({
      awardType: "RSU",
      sharesGranted: 25000,
      strikePrice: 0,
      grantDateFmv: 6.4,
    });
    const ev = evaluateSingleGrant(rsu, BASE_ASSUMPTIONS);
    assert.equal(ev.unitFairValue, 6.4);
    assert.equal(ev.grossGrantFairValueCents, 25000 * 640);
  });
});

describe("ASC 718 Straight-Line vs. IFRS 2 / FIN 28 Graded Amortization", () => {
  it("9. Vesting tranche weights sum to exact 1.0 for every schedule type", () => {
    const schedules = [
      buildVestingTranches("4yr_1yr_cliff", 48, 12),
      buildVestingTranches("4yr_annual", 48, 12),
      buildVestingTranches("4yr_monthly", 48, 0),
      buildVestingTranches("3yr_annual", 36, 12),
      buildVestingTranches("custom", 36, 6),
    ];
    for (const tr of schedules) {
      const sum = tr.reduce((a, b) => a + b.weight, 0);
      approx(sum, 1.0, 1e-10);
    }
  });

  it("10. Straight-line recognizes exact 25% of a 4-year grant in Year 1", () => {
    const rsu = makeGrant({
      awardType: "RSU",
      sharesGranted: 40000,
      grantDateFmv: 10.0,
      vestingSchedule: "4yr_annual",
    });
    const ev = evaluateSingleGrant(rsu, {
      ...BASE_ASSUMPTIONS,
      amortizationMethod: "straight_line",
    });
    assert.equal(ev.grossGrantFairValueCents, 40_000_000);
    assert.equal(ev.ytdExpenseCents, 10_000_000);
    assert.equal(ev.remainingUnrecognizedCents, 30_000_000);
    assert.equal(ev.tieOutDiffCents, 0);
  });

  it("11. IFRS 2 / FIN 28 Graded recognizes exact 52.0833% in Year 1 for 4yr annual vesting", () => {
    const rsu = makeGrant({
      awardType: "RSU",
      sharesGranted: 48000,
      grantDateFmv: 10.0,
      vestingSchedule: "4yr_annual",
    });
    const ev = evaluateSingleGrant(rsu, {
      ...BASE_ASSUMPTIONS,
      amortizationMethod: "graded_ifrs2",
    });
    assert.equal(ev.ytdExpenseCents, 25_000_000);
    assert.equal(ev.remainingUnrecognizedCents, 23_000_000);
    assert.equal(ev.tieOutDiffCents, 0);
  });

  it("12. IFRS 2 Graded front-loads Year 1 expense vs Straight-Line across 4yr/1yr cliff", () => {
    const opt = makeGrant({
      grantDate: "2026-01-01",
      vestingStartDate: "2026-01-01",
    });
    const sl = evaluateSingleGrant(opt, {
      ...BASE_ASSUMPTIONS,
      amortizationMethod: "straight_line",
    });
    const gr = evaluateSingleGrant(opt, {
      ...BASE_ASSUMPTIONS,
      amortizationMethod: "graded_ifrs2",
    });
    assert.ok(gr.ytdExpenseCents > sl.ytdExpenseCents * 1.9);
    assert.equal(sl.tieOutDiffCents, 0);
    assert.equal(gr.tieOutDiffCents, 0);
  });

  it("13. Exact $0.00 tie-out holds at full 48-month completion for both SL and Graded", () => {
    const grant = makeGrant({
      grantDate: "2023-01-01",
      vestingStartDate: "2023-01-01",
    });
    for (const method of ["straight_line", "graded_ifrs2"]) {
      const ev = evaluateSingleGrant(grant, {
        ...BASE_ASSUMPTIONS,
        asOfDate: "2026-12-31",
        amortizationMethod: method,
      });
      assert.equal(ev.cumulativeExpenseAsOfCents, ev.grossGrantFairValueCents);
      assert.equal(ev.remainingUnrecognizedCents, 0);
      assert.equal(ev.tieOutDiffCents, 0);
    }
  });
});

describe("ASU 2016-09 Forfeiture Policies & Pre-Cliff True-Up Reversals", () => {
  it("14. Pre-cliff termination reverses 100% of prior recognized expense to $0.00 cumulative", () => {
    const termed = makeGrant({
      awardType: "RSU",
      sharesGranted: 48000,
      grantDateFmv: 10.0,
      grantDate: "2026-01-01",
      vestingStartDate: "2026-01-01",
      vestingSchedule: "4yr_1yr_cliff",
      terminationDate: "2026-09-30",
    });
    const ev = evaluateSingleGrant(termed, BASE_ASSUMPTIONS);
    assert.equal(ev.vestedSharesAsOf, 0);
    assert.equal(ev.forfeitedShares, 48000);
    assert.equal(ev.netGrantFairValueCents, 0);
    assert.equal(ev.cumulativeExpenseAsOfCents, 0);
    assert.equal(ev.ytdExpenseCents, 0);
    assert.ok(ev.forfeitureTrueUpCents < 0);
    assert.equal(ev.remainingUnrecognizedCents, 0);
    assert.equal(ev.tieOutDiffCents, 0);
  });

  it("15. Post-cliff termination under IFRS 2 Graded reverses unvested tranche over-accrual", () => {
    const termedPostCliff = makeGrant({
      awardType: "RSU",
      sharesGranted: 40000,
      grantDateFmv: 10.0,
      grantDate: "2025-01-01",
      vestingStartDate: "2025-01-01",
      vestingSchedule: "4yr_annual",
      terminationDate: "2026-06-30",
    });
    const ev = evaluateSingleGrant(termedPostCliff, {
      ...BASE_ASSUMPTIONS,
      amortizationMethod: "graded_ifrs2",
    });
    assert.equal(ev.vestedSharesAsOf, 10000);
    assert.equal(ev.forfeitedShares, 30000);
    assert.equal(ev.netGrantFairValueCents, 10_000_000);
    assert.equal(ev.cumulativeExpenseAsOfCents, 10_000_000);
    assert.ok(ev.forfeitureTrueUpCents < 0);
    assert.equal(ev.remainingUnrecognizedCents, 0);
    assert.equal(ev.tieOutDiffCents, 0);
  });

  it("16. Estimated Forfeiture Rate discounts unvested accrual and trues up vested tranches", () => {
    const rsu = makeGrant({
      awardType: "RSU",
      sharesGranted: 40000,
      grantDateFmv: 10.0,
      grantDate: "2026-06-01",
      vestingStartDate: "2026-06-01",
      vestingSchedule: "4yr_1yr_cliff",
    });
    const actualPolicy = evaluateSingleGrant(rsu, {
      ...BASE_ASSUMPTIONS,
      forfeiturePolicy: "actual_as_occurred",
    });
    const estPolicy = evaluateSingleGrant(rsu, {
      ...BASE_ASSUMPTIONS,
      forfeiturePolicy: "estimated_rate",
      estimatedForfeitureRate: 0.1,
    });
    approx(estPolicy.ytdExpenseCents, actualPolicy.ytdExpenseCents * 0.9, 5);
    assert.equal(estPolicy.tieOutDiffCents, 0);
  });

  it("17. Double-trigger RSU defers expense when liquidity event is not probable", () => {
    const rsu = makeGrant({
      awardType: "RSU",
      sharesGranted: 50000,
      grantDateFmv: 18.0,
    });
    const deferred = evaluateSingleGrant(rsu, {
      ...BASE_ASSUMPTIONS,
      rsuLiquidityProbable: false,
    });
    assert.equal(deferred.cumulativeExpenseAsOfCents, 0);
    assert.equal(deferred.remainingUnrecognizedCents, deferred.netGrantFairValueCents);
    assert.equal(deferred.tieOutDiffCents, 0);
  });
});

describe("ASC 718-10-50-2 Audit Footnote Rollforward, Balanced JEs & ASU 2016-09 Tax/DTA", () => {
  it("18. Options Rollforward ties Beginning + Granted - Exercised - Forfeited === Ending", () => {
    const preset = getPresetById("series_b_saas");
    const res = computeAsc718Portfolio(preset.grants, preset.assumptions);
    const rf = res.optionsRollforward;
    assert.equal(rf[0].shares + rf[1].shares - rf[2].shares - rf[3].shares, rf[4].shares);
    assert.ok(rf[5].shares <= rf[4].shares);
    assert.ok(rf[4].shares > 0);
  });

  it("19. RSU Rollforward ties Beginning + Granted - Released - Forfeited === Ending", () => {
    const preset = getPresetById("series_b_saas");
    const res = computeAsc718Portfolio(preset.grants, preset.assumptions);
    const rf = res.rsuRollforward;
    assert.equal(rf[0].shares + rf[1].shares - rf[2].shares - rf[3].shares, rf[4].shares);
  });

  it("20. Weighted-Average Remaining Recognition Period & WAGDFV compute cleanly", () => {
    const preset = getPresetById("series_b_saas");
    const res = computeAsc718Portfolio(preset.grants, preset.assumptions);
    assert.ok(res.totals.weightedAvgRemainingRecognitionYears > 1.0);
    assert.ok(res.totals.weightedAvgRemainingRecognitionYears < 4.0);
    assert.ok(res.totals.weightedAvgGrantFairValue > 1.5);
    assert.ok(res.totals.weightedAvgExercisePriceOptions > 2.0);
  });

  it("21. Annual & Every Monthly Journal Entry balances DR === CR to exact $0.00", () => {
    const preset = getPresetById("series_b_saas");
    const res = computeAsc718Portfolio(preset.grants, preset.assumptions);

    assert.equal(res.annualJournalEntry.isBalanced, true);
    assert.equal(
      res.annualJournalEntry.totalDebitCents,
      res.annualJournalEntry.totalCreditCents
    );
    assert.equal(res.monthlyJournalEntries.length, 12);
    for (const je of res.monthlyJournalEntries) {
      assert.equal(je.isBalanced, true);
      assert.equal(je.totalDebitCents, je.totalCreditCents);
    }
    const sumMonthly = res.waterfallMonths
      .filter((m) => m.monthKey.startsWith("2026-"))
      .reduce((s, m) => s + m.totalExpenseCents, 0);
    assert.equal(sumMonthly, res.totals.ytdExpenseCents);
  });

  it("22. NSO exercises generate positive ASU 2016-09 Excess Tax Windfall when Exercise FMV > Strike + Unit FV", () => {
    const nso = makeGrant({
      awardType: "NSO",
      sharesGranted: 40000,
      strikePrice: 2.0,
      grantDateFmv: 2.0,
      grantDate: "2024-01-01",
      vestingStartDate: "2024-01-01",
      sharesExercised: 10000,
      exerciseDate: "2026-09-01",
      exerciseFmv: 8.0,
    });
    const ev = evaluateSingleGrant(nso, BASE_ASSUMPTIONS);
    assert.equal(ev.isTaxDeductibleAward, true);
    assert.ok(ev.cumulativeDtaCents > 0);
    assert.ok(ev.excessTaxWindfallShortfallCents > 0);
  });

  it("23. NSO exercises generate negative ASU 2016-09 Tax Shortfall when Tax Deduction < Book FV", () => {
    const nso = makeGrant({
      awardType: "NSO",
      sharesGranted: 40000,
      strikePrice: 5.0,
      grantDateFmv: 5.0,
      grantDate: "2024-01-01",
      vestingStartDate: "2024-01-01",
      sharesExercised: 10000,
      exerciseDate: "2026-09-01",
      exerciseFmv: 5.5,
    });
    const ev = evaluateSingleGrant(nso, BASE_ASSUMPTIONS);
    assert.ok(ev.excessTaxWindfallShortfallCents < 0);
  });

  it("24. ISO awards create zero DTA (permanent difference unless disqualifying disposition)", () => {
    const iso = makeGrant({
      awardType: "ISO",
      sharesGranted: 40000,
      grantDate: "2024-01-01",
      vestingStartDate: "2024-01-01",
      sharesExercised: 5000,
      exerciseDate: "2026-09-01",
      exerciseFmv: 10.0,
    });
    const ev = evaluateSingleGrant(iso, BASE_ASSUMPTIONS);
    assert.equal(ev.isTaxDeductibleAward, false);
    assert.equal(ev.cumulativeDtaCents, 0);
    assert.equal(ev.excessTaxWindfallShortfallCents, 0);
  });

  it("25. Tax / DTA Journal Entry is strictly balanced DR === CR", () => {
    const preset = getPresetById("series_b_saas");
    const res = computeAsc718Portfolio(preset.grants, preset.assumptions);
    assert.equal(res.taxJournalEntry.isBalanced, true);
    assert.equal(
      res.taxJournalEntry.totalDebitCents,
      res.taxJournalEntry.totalCreditCents
    );
    assert.ok(res.totals.totalYtdDtaBenefitCents > 0);
    assert.ok(res.totals.isoPermanentDiffCents > 0);
  });

  it("26. ERP account mapping returns distinct QBO, NetSuite, and Xero department codes", () => {
    assert.equal(getErpAccountMap("qbo").RD.code, "6150");
    assert.equal(getErpAccountMap("qbo").APIC.code, "3200");
    assert.equal(getErpAccountMap("netsuite").RD.code, "61500");
    assert.equal(getErpAccountMap("netsuite").APIC.code, "32000");
    assert.equal(getErpAccountMap("xero").RD.code, "615");
    assert.equal(getErpAccountMap("xero").APIC.code, "920");
  });
});

describe("Presets, Normalization, CSV Round-Trip & Guardrail Helper", () => {
  it("27. Default Series B SaaS Audit Pack has 10 grants, ~$2.45M gross FV, 1 forfeiture & $0.00 tie-out", () => {
    const preset = getPresetById("series_b_saas");
    assert.equal(preset.grants.length, 10);
    const res = computeAsc718Portfolio(preset.grants, preset.assumptions);
    const grossDollars = res.totals.grossGrantFairValueCents / 100;
    assert.ok(grossDollars > 2_350_000 && grossDollars < 2_600_000);
    assert.equal(res.totals.totalSharesForfeited, 45000);
    assert.ok(res.totals.forfeitureTrueUpCents < 0);
    assert.equal(res.totals.tieOutDiffCents, 0);
  });

  it("28. All 4 presets compute cleanly with exact $0.00 tie-out and balanced JEs", () => {
    assert.equal(ASC718_PRESETS.length, 4);
    for (const p of ASC718_PRESETS) {
      const res = computeAsc718Portfolio(p.grants, p.assumptions);
      assert.equal(res.totals.tieOutDiffCents, 0);
      assert.equal(checkJournalEntriesBalanced(res).allBalanced, true);
    }
  });

  it("29. Local CSV importer & exporter round-trip options, RSUs, percentages, and termination dates", () => {
    const { grants, warnings } = parseGrantsCsv(SAMPLE_GRANTS_CSV);
    assert.equal(warnings.length, 0);
    assert.equal(grants.length, 4);
    assert.equal(grants[0].awardType, "ISO");
    approx(grants[0].volatility, 0.62, 1e-4);
    assert.equal(grants[2].awardType, "RSU");
    assert.equal(grants[2].strikePrice, 0);
    assert.equal(grants[3].terminationDate, "2026-08-31");

    const exported = grantsToCsv(grants);
    const reparsed = parseGrantsCsv(exported);
    assert.equal(reparsed.warnings.length, 0);
    assert.equal(reparsed.grants.length, 4);
    assert.equal(reparsed.grants[3].terminationDate, "2026-08-31");
  });

  it("30. checkJournalEntriesBalanced detects unbalanced JE or non-zero tie-out drift", () => {
    const preset = getPresetById("series_b_saas");
    const res = computeAsc718Portfolio(preset.grants, preset.assumptions);
    assert.equal(checkJournalEntriesBalanced(res).allBalanced, true);

    const tampered = structuredClone(res);
    tampered.annualJournalEntry.totalDebitCents += 100;
    tampered.annualJournalEntry.isBalanced = false;
    tampered.totals.tieOutDiffCents = 1;
    const check = checkJournalEntriesBalanced(tampered);
    assert.equal(check.allBalanced, false);
    assert.equal(check.failures.length, 2);
  });

  it("31. normalizeAsc718Input fills defaults and maps method/policy aliases cleanly", () => {
    const normalized = normalizeAsc718Input({
      assumptions: {
        companyName: "MiniCo",
        amortizationMethod: "graded",
        forfeiturePolicy: "estimated",
      },
      grants: [
        {
          grantNumber: "OPT-99",
          awardType: "nso",
          department: "sm",
          sharesGranted: 10000,
          strikePrice: 2.5,
          grantDateFmv: 2.5,
        },
      ],
    });
    assert.equal(normalized.assumptions.amortizationMethod, "graded_ifrs2");
    assert.equal(normalized.assumptions.forfeiturePolicy, "estimated_rate");
    assert.equal(normalized.grants[0].awardType, "NSO");
    assert.equal(normalized.grants[0].department, "SM");
    approx(normalized.grants[0].expectedTermYears, 6.0781, 1e-3);
  });
});

describe("Zero-Dependency CLI End-to-End Tests (bin/cli.mjs)", () => {
  it("32. --help and --version print usage and version 1.0.0", () => {
    const help = runCli(["--help"]);
    assert.match(help.stdout, /asc718 v1\.0\.0/);
    assert.match(help.stdout, /https:\/\/asc718\.hanzilla\.co/);
    assert.match(help.stdout, /--fail-on-unbalanced-je/);

    const ver = runCli(["--version"]);
    assert.equal(ver.stdout.trim(), "1.0.0");
  });

  it("33. --demo --json returns full portfolio with $0.00 tie-out and all JEs balanced", () => {
    const res = runCli(["--demo", "--json", "--fail-on-unbalanced-je"]);
    const data = JSON.parse(res.stdout);
    assert.equal(data.totals.tieOutDiffCents, 0);
    assert.equal(data.balanceCheck.allBalanced, true);
    assert.equal(data.grants.length, 10);
    assert.equal(data.monthlyJournalEntries.length, 12);
  });

  it("34. --demo --method graded produces higher FY 2026 front-loaded expense than straight-line", () => {
    const sl = JSON.parse(
      runCli(["--demo", "--method", "straight-line", "--json"]).stdout
    );
    const gr = JSON.parse(
      runCli(["--demo", "--method", "graded", "--json"]).stdout
    );
    assert.equal(sl.assumptions.amortizationMethod, "straight_line");
    assert.equal(gr.assumptions.amortizationMethod, "graded_ifrs2");
    assert.ok(gr.totals.ytdExpenseCents > sl.totals.ytdExpenseCents);
    assert.equal(gr.totals.tieOutDiffCents, 0);
  });

  it("35. standalone bsm command solves SAB 107 6.25yr term and exact $7.6503 BSM FV + 5x5 matrix", () => {
    const res = runCli([
      "bsm",
      "--spot",
      "12",
      "--strike",
      "12",
      "--schedule",
      "4yr_annual",
      "--vol",
      "65%",
      "--rf",
      "4.25%",
      "--json",
    ]);
    const data = JSON.parse(res.stdout);
    approx(data.input.expectedTermYears, 6.25, 1e-4);
    approx(data.bsm.fairValuePerShare, 7.650272, 1e-4);
    approx(data.bsm.nd1, 0.835458, 1e-4);
    approx(data.bsm.nd2, 0.258157, 1e-4);
    assert.equal(data.sensitivityMatrix.rows.length, 5);
  });

  it("36. waterfall command outputs Markdown and CSV with monthly rows", () => {
    const md = runCli(["waterfall", "--demo"]);
    assert.match(md.stdout, /FY 2026 Monthly Department Expense Waterfall/);
    assert.match(md.stdout, /VERIFIED/);

    const csv = runCli(["waterfall", "--demo", "--csv"]);
    const lines = csv.stdout.trim().split("\n");
    assert.match(lines[0], /^Month,RD,SM,GA,COGS/);
    assert.ok(lines.length > 24);
  });

  it("37. footnote command returns ASC 718-10-50-2 Options & RSU rollforward JSON and CSV", () => {
    const jsonOut = JSON.parse(runCli(["footnote", "--demo", "--json"]).stdout);
    assert.equal(jsonOut.optionsRollforward.length, 6);
    assert.equal(jsonOut.rsuRollforward.length, 6);
    assert.ok(jsonOut.totals.weightedAvgRemainingRecognitionYears > 1);

    const csvOut = runCli(["footnote", "--demo", "--csv"]);
    assert.match(csvOut.stdout, /Options,"Beginning Outstanding/);
    assert.match(csvOut.stdout, /RSU,Ending Outstanding/);
  });

  it("38. je command supports --erp netsuite, --monthly, and --fail-on-unbalanced-je", () => {
    const csvOut = runCli([
      "je",
      "--demo",
      "--erp",
      "netsuite",
      "--monthly",
      "--csv",
      "--fail-on-unbalanced-je",
    ]);
    assert.match(csvOut.stdout, /61500/);
    assert.match(csvOut.stdout, /32000/);
    assert.match(csvOut.stdout, /2026-09/);
  });

  it("39. --input samples/series-b-saas-audit-pack.json and --grants-csv samples/grants-import.csv work cleanly", () => {
    const fromJson = JSON.parse(
      runCli([
        "--input",
        "samples/series-b-saas-audit-pack.json",
        "--json",
        "--fail-on-unbalanced-je",
      ]).stdout
    );
    assert.equal(fromJson.grants.length, 10);
    assert.equal(fromJson.totals.tieOutDiffCents, 0);

    const fromCsv = JSON.parse(
      runCli([
        "--demo",
        "--grants-csv",
        "samples/grants-import.csv",
        "--json",
      ]).stdout
    );
    assert.equal(fromCsv.grants.length, 10);
    assert.equal(fromCsv.totals.tieOutDiffCents, 0);
  });

  it("40. --fail-on-tax-shortfall exits with code 2 on an NSO shortfall fixture and -o writes files", () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "asc718-cli-test-"));
    try {
      const shortfallFixture = path.join(tmpDir, "shortfall.json");
      const outPath = path.join(tmpDir, "report.md");
      fs.writeFileSync(
        shortfallFixture,
        JSON.stringify({
          assumptions: BASE_ASSUMPTIONS,
          grants: [
            makeGrant({
              awardType: "NSO",
              sharesGranted: 40000,
              strikePrice: 5.0,
              grantDateFmv: 5.0,
              grantDate: "2024-01-01",
              vestingStartDate: "2024-01-01",
              sharesExercised: 10000,
              exerciseDate: "2026-09-01",
              exerciseFmv: 5.5,
            }),
          ],
        }),
        "utf8"
      );

      const res = runCli(
        [
          "je",
          "--input",
          shortfallFixture,
          "--fail-on-tax-shortfall",
          "-o",
          outPath,
        ],
        true
      );
      assert.equal(res.status, 2);
      assert.ok(fs.existsSync(outPath));
      const written = fs.readFileSync(outPath, "utf8");
      assert.match(written, /Shortfall/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it("41. unknown command or invalid --method exits with code 1", () => {
    const badCmd = runCli(["nonexistent-cmd"], true);
    assert.equal(badCmd.status, 1);

    const badMethod = runCli(["--demo", "--method", "bogus"], true);
    assert.equal(badMethod.status, 1);
  });
});
