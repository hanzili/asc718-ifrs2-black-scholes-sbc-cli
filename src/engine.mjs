/**
 * asc718-ifrs2-black-scholes-sbc-cli — Zero-Dependency ASC 718 & IFRS 2
 * Stock-Based Compensation, Black-Scholes-Merton, SAB 107/110 Expected Term,
 * Graded/Straight-Line Waterfall, Audit Footnote Rollforward & Balanced JE Engine.
 *
 * 100% deterministic pure Node.js ESM with exact integer-cent tie-out ($0.00 drift).
 */

const SQRT_2 = Math.SQRT2;
const SQRT_2PI = Math.sqrt(2 * Math.PI);

/**
 * High-precision Abramowitz & Stegun (7.1.26) erf(x) approximation.
 * Maximum absolute error < 1.5e-7 across all real x.
 */
export function erfApprox(x) {
  if (x === 0) return 0;
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const p = 0.3275911;
  const a1 = 0.254829592;
  const a2 = -0.284496736;
  const a3 = 1.421413741;
  const a4 = -1.453152027;
  const a5 = 1.061405429;
  const t = 1 / (1 + p * ax);
  const poly = ((((a5 * t + a4) * t + a3) * t + a2) * t + a1) * t;
  const y = 1 - poly * Math.exp(-ax * ax);
  return sign * y;
}

/** Standard Normal Cumulative Distribution Function N(x), accurate to < 1e-7 */
export function normalCdf(x) {
  if (!Number.isFinite(x)) return x > 0 ? 1 : 0;
  return 0.5 * (1 + erfApprox(x / SQRT_2));
}

/** Standard Normal Probability Density Function n(x) */
export function normalPdf(x) {
  if (!Number.isFinite(x)) return 0;
  return Math.exp(-0.5 * x * x) / SQRT_2PI;
}

/**
 * Black-Scholes-Merton (BSM) European Call Option Fair Value & Greeks.
 * Supports continuous dividend yield (q), 409A FMV (S), Strike (K),
 * Expected Term (T), Peer Volatility (sigma), and Risk-Free Treasury Yield (r).
 */
export function computeBlackScholesMerton(input) {
  const S = Math.max(0, Number(input.spotPrice) || 0);
  const K = Math.max(0, Number(input.strikePrice) || 0);
  const T = Math.max(0, Number(input.expectedTermYears) || 0);
  const sigma = Math.max(0, Number(input.volatility) || 0);
  const r = Number.isFinite(Number(input.riskFreeRate))
    ? Number(input.riskFreeRate)
    : 0;
  const q = Math.max(0, Number(input.dividendYield) || 0);

  const intrinsic = Math.max(0, S - K);

  if (S === 0) {
    return {
      fairValuePerShare: 0,
      intrinsicValuePerShare: 0,
      timeValuePerShare: 0,
      d1: 0,
      d2: 0,
      nd1: 0,
      nd2: 0,
      delta: 0,
      vega: 0,
      theta: 0,
    };
  }

  if (K === 0) {
    const discS = S * Math.exp(-q * T);
    return {
      fairValuePerShare: discS,
      intrinsicValuePerShare: S,
      timeValuePerShare: Math.max(0, discS - S),
      d1: 10,
      d2: 10,
      nd1: 1,
      nd2: 1,
      delta: Math.exp(-q * T),
      vega: 0,
      theta: 0,
    };
  }

  if (T <= 1e-8 || sigma <= 1e-8) {
    const pvK = K * Math.exp(-r * T);
    const pvS = S * Math.exp(-q * T);
    const fv = Math.max(0, pvS - pvK);
    const itm = pvS > pvK ? 1 : 0;
    return {
      fairValuePerShare: fv,
      intrinsicValuePerShare: intrinsic,
      timeValuePerShare: Math.max(0, fv - intrinsic),
      d1: itm ? 10 : -10,
      d2: itm ? 10 : -10,
      nd1: itm,
      nd2: itm,
      delta: itm ? Math.exp(-q * T) : 0,
      vega: 0,
      theta: 0,
    };
  }

  const sqrtT = Math.sqrt(T);
  const d1 =
    (Math.log(S / K) + (r - q + 0.5 * sigma * sigma) * T) / (sigma * sqrtT);
  const d2 = d1 - sigma * sqrtT;

  const nd1 = normalCdf(d1);
  const nd2 = normalCdf(d2);
  const pdfD1 = normalPdf(d1);

  const discQ = Math.exp(-q * T);
  const discR = Math.exp(-r * T);

  const fairValue = Math.max(0, S * discQ * nd1 - K * discR * nd2);
  const delta = discQ * nd1;
  // Vega per +1% (0.01) volatility change
  const vega = (S * discQ * pdfD1 * sqrtT) / 100;
  // Theta per calendar day (annual theta / 365)
  const annualTheta =
    -(S * discQ * pdfD1 * sigma) / (2 * sqrtT) -
    r * K * discR * nd2 +
    q * S * discQ * nd1;
  const theta = annualTheta / 365;

  return {
    fairValuePerShare: fairValue,
    intrinsicValuePerShare: intrinsic,
    timeValuePerShare: Math.max(0, fairValue - intrinsic),
    d1,
    d2,
    nd1,
    nd2,
    delta,
    vega,
    theta,
  };
}

/**
 * Generates a 5x5 BSM sensitivity matrix across Volatility (sigma +/- 10%)
 * and Expected Term (T +/- 1.0 yr).
 */
export function computeSensitivityMatrix(input) {
  const volOffsets = [-0.1, -0.05, 0, 0.05, 0.1];
  const termOffsets = [-1.0, -0.5, 0, 0.5, 1.0];

  const volatilities = volOffsets.map((d) =>
    Math.max(0.05, Number((input.volatility + d).toFixed(4)))
  );
  const terms = termOffsets.map((d) =>
    Math.max(0.5, Number((input.expectedTermYears + d).toFixed(2)))
  );

  const rows = volatilities.map((vol) =>
    terms.map((term) => {
      const res = computeBlackScholesMerton({
        ...input,
        volatility: vol,
        expectedTermYears: term,
      });
      return {
        volatility: vol,
        expectedTerm: term,
        fairValue: res.fairValuePerShare,
      };
    })
  );

  return { volatilities, terms, rows };
}

/**
 * Builds normalized vesting tranches (sum of weights === 1.0).
 */
export function buildVestingTranches(schedule, vestingMonths, cliffMonths) {
  const M = Math.max(1, Math.round(vestingMonths));
  const C = Math.max(0, Math.min(M, Math.round(cliffMonths)));

  if (schedule === "4yr_1yr_cliff") {
    const tranches = [{ monthIndex: 12, weight: 12 / 48 }];
    for (let m = 13; m <= 48; m++) {
      tranches.push({ monthIndex: m, weight: 1 / 48 });
    }
    return tranches;
  }

  if (schedule === "4yr_annual") {
    return [
      { monthIndex: 12, weight: 0.25 },
      { monthIndex: 24, weight: 0.25 },
      { monthIndex: 36, weight: 0.25 },
      { monthIndex: 48, weight: 0.25 },
    ];
  }

  if (schedule === "4yr_monthly") {
    const tranches = [];
    for (let m = 1; m <= 48; m++) {
      tranches.push({ monthIndex: m, weight: 1 / 48 });
    }
    return tranches;
  }

  if (schedule === "3yr_annual") {
    return [
      { monthIndex: 12, weight: 1 / 3 },
      { monthIndex: 24, weight: 1 / 3 },
      { monthIndex: 36, weight: 1 / 3 },
    ];
  }

  // Custom schedule
  if (C === 0) {
    const tranches = [];
    for (let m = 1; m <= M; m++) {
      tranches.push({ monthIndex: m, weight: 1 / M });
    }
    return tranches;
  }

  if (C >= M) {
    return [{ monthIndex: M, weight: 1.0 }];
  }

  const tranches = [{ monthIndex: C, weight: C / M }];
  for (let m = C + 1; m <= M; m++) {
    tranches.push({ monthIndex: m, weight: 1 / M });
  }
  return tranches;
}

/**
 * SEC SAB 107 / SAB 110 Simplified Method for "Plain Vanilla" Options:
 * Expected Term = (Weighted-Average Vesting Term + Contractual Term) / 2.
 * Standard 4yr / 1yr cliff with 10yr contractual term => 6.0781 years (~6.08).
 * Standard 4yr annual with 10yr contractual term => 6.25 years.
 */
export function computeSab107SimplifiedTerm(
  schedule,
  vestingMonths = 48,
  cliffMonths = 12,
  contractualTermYears = 10
) {
  const tranches = buildVestingTranches(schedule, vestingMonths, cliffMonths);
  const weightedVestingYears = tranches.reduce(
    (acc, tr) => acc + tr.weight * (tr.monthIndex / 12),
    0
  );
  const expectedTerm =
    (weightedVestingYears + Math.max(1, contractualTermYears)) / 2;
  return Number(expectedTerm.toFixed(4));
}

// Date & Month Helpers (YYYY-MM-DD / YYYY-MM)
export function toYearMonth(isoDate) {
  const clean = String(isoDate || "").trim();
  if (/^\d{4}-\d{2}/.test(clean)) return clean.slice(0, 7);
  return "2026-01";
}

export function parseYearMonth(ym) {
  const parts = String(ym).split("-");
  const year = Number(parts[0]) || 2026;
  const month = Number(parts[1]) || 1;
  return { year, month };
}

export function addMonthsYm(ym, delta) {
  const { year, month } = parseYearMonth(ym);
  const total = year * 12 + (month - 1) + delta;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return `${ny}-${String(nm).padStart(2, "0")}`;
}

export function diffMonthsYm(startYm, endYm) {
  const a = parseYearMonth(startYm);
  const b = parseYearMonth(endYm);
  return (b.year - a.year) * 12 + (b.month - a.month);
}

function getEffectiveTotalMonths(grant) {
  if (
    grant.vestingSchedule === "4yr_1yr_cliff" ||
    grant.vestingSchedule === "4yr_annual" ||
    grant.vestingSchedule === "4yr_monthly"
  ) {
    return 48;
  }
  if (grant.vestingSchedule === "3yr_annual") return 36;
  return Math.max(1, Math.round(grant.vestingMonths || 48));
}

function getEffectiveCliffMonths(grant) {
  if (grant.vestingSchedule === "4yr_1yr_cliff") return 12;
  if (grant.vestingSchedule === "4yr_annual") return 12;
  if (grant.vestingSchedule === "4yr_monthly") return 0;
  if (grant.vestingSchedule === "3yr_annual") return 12;
  return Math.max(0, Math.round(grant.cliffMonths || 0));
}

/**
 * Evaluates a single grant (Option or RSU) under ASC 718 Straight-Line
 * or IFRS 2 / FIN 28 Graded Amortization with ASU 2016-09 Forfeiture handling.
 */
export function evaluateSingleGrant(grant, assumptions) {
  const totalMonths = getEffectiveTotalMonths(grant);
  const cliffMonths = getEffectiveCliffMonths(grant);
  const tranches = buildVestingTranches(
    grant.vestingSchedule,
    totalMonths,
    cliffMonths
  );
  const sab107ExpectedTerm = computeSab107SimplifiedTerm(
    grant.vestingSchedule,
    totalMonths,
    cliffMonths,
    grant.contractualTermYears
  );

  // Valuation: RSU uses Grant-Date FMV (S); ISO/NSO uses BSM Call Option FV
  const bsm =
    grant.awardType === "RSU"
      ? {
          fairValuePerShare: Math.max(0, grant.grantDateFmv),
          intrinsicValuePerShare: Math.max(0, grant.grantDateFmv),
          timeValuePerShare: 0,
          d1: 0,
          d2: 0,
          nd1: 1,
          nd2: 1,
          delta: 1,
          vega: 0,
          theta: 0,
        }
      : computeBlackScholesMerton({
          spotPrice: grant.grantDateFmv,
          strikePrice: grant.strikePrice,
          expectedTermYears: grant.expectedTermYears,
          volatility: grant.volatility,
          riskFreeRate: grant.riskFreeRate,
          dividendYield: grant.dividendYield,
        });

  const unitFairValue = bsm.fairValuePerShare;
  const shares = Math.max(0, Math.round(grant.sharesGranted));
  const grossGrantFairValueCents = Math.round(shares * unitFairValue * 100);

  // Compute cumulative base weights for months 1..totalMonths
  const monthlyBaseWeights = new Array(totalMonths + 1).fill(0);
  if (assumptions.amortizationMethod === "graded_ifrs2") {
    for (const tr of tranches) {
      const slice = tr.weight / tr.monthIndex;
      for (let m = 1; m <= tr.monthIndex; m++) {
        monthlyBaseWeights[m] += slice;
      }
    }
  } else {
    // ASC 718 Straight-Line
    for (let m = 1; m <= totalMonths; m++) {
      monthlyBaseWeights[m] = 1 / totalMonths;
    }
  }

  // Cumulative vested weight and cumulative base amortization weight at each month
  const cumVestedWeight = new Array(totalMonths + 1).fill(0);
  const cumBaseWeight = new Array(totalMonths + 1).fill(0);
  const trancheMap = new Map();
  for (const tr of tranches) {
    trancheMap.set(
      tr.monthIndex,
      (trancheMap.get(tr.monthIndex) || 0) + tr.weight
    );
  }
  for (let m = 1; m <= totalMonths; m++) {
    cumVestedWeight[m] = Math.min(
      1,
      cumVestedWeight[m - 1] + (trancheMap.get(m) || 0)
    );
    const rawCumBase = Math.min(1, cumBaseWeight[m - 1] + monthlyBaseWeights[m]);
    // ASC 718-10-35-8 floor: cumulative recognized cannot be less than vested portion
    cumBaseWeight[m] = Math.max(rawCumBase, cumVestedWeight[m]);
  }
  cumBaseWeight[totalMonths] = 1.0;
  cumVestedWeight[totalMonths] = 1.0;

  const startYm = toYearMonth(grant.vestingStartDate || grant.grantDate);
  const asOfYm = toYearMonth(assumptions.asOfDate);
  const fyStartYm = `${assumptions.reportingYear}-01`;
  const fyEndYm = `${assumptions.reportingYear}-12`;

  // Elapsed service month index at asOfDate (1-based; 0 if vesting hasn't started)
  const rawAsOfIdx = diffMonthsYm(startYm, asOfYm) + 1;
  const asOfMonthIdx = Math.max(0, Math.min(totalMonths, rawAsOfIdx));

  // Termination handling
  const hasTerm = Boolean(grant.terminationDate && grant.terminationDate.trim());
  const termYm = hasTerm ? toYearMonth(grant.terminationDate) : null;
  const rawTermIdx = termYm ? diffMonthsYm(startYm, termYm) + 1 : null;
  const isTerminatedAsOf = hasTerm && termYm !== null && termYm <= asOfYm;
  const effectiveTermIdx =
    rawTermIdx !== null ? Math.max(0, Math.min(totalMonths, rawTermIdx)) : null;

  // Vested & forfeited shares as of reporting date
  const serviceIdxForVesting =
    isTerminatedAsOf && effectiveTermIdx !== null
      ? Math.min(asOfMonthIdx, effectiveTermIdx)
      : asOfMonthIdx;

  // For termination before month 1, 0 vested; otherwise vested weight at termination month
  const vestedFracAsOf =
    serviceIdxForVesting <= 0
      ? 0
      : cumVestedWeight[Math.min(totalMonths, serviceIdxForVesting)];
  const vestedSharesAsOf = Math.round(shares * vestedFracAsOf);

  const forfeitedShares = isTerminatedAsOf
    ? Math.max(0, shares - vestedSharesAsOf)
    : 0;
  const unvestedSharesAsOf = isTerminatedAsOf
    ? 0
    : Math.max(0, shares - vestedSharesAsOf);

  const exercisedSharesAsOf = Math.min(
    vestedSharesAsOf,
    Math.max(0, Math.round(grant.sharesExercised || 0))
  );
  const exercisableSharesAsOf = Math.max(
    0,
    vestedSharesAsOf - exercisedSharesAsOf
  );
  const outstandingSharesAsOf = Math.max(
    0,
    shares - forfeitedShares - exercisedSharesAsOf
  );

  // Double-trigger RSU deferral check
  const isRsuDeferred =
    grant.awardType === "RSU" && !assumptions.rsuLiquidityProbable;

  // Estimated forfeiture rate (applied only when forfeiturePolicy === "estimated_rate")
  const estForfRate =
    assumptions.forfeiturePolicy === "estimated_rate"
      ? Math.max(0, Math.min(0.95, assumptions.estimatedForfeitureRate))
      : 0;

  // Compute exact integer-cent monthly schedule
  const monthlyPoints = [];
  let runningCumCents = 0;
  let runningForfeitureTrueUpCents = 0;
  let prevVestedShares = 0;

  // Net Grant-Date Fair Value (exact tie-out anchor as of asOfDate)
  let netGrantFairValueCents;
  if (isTerminatedAsOf) {
    netGrantFairValueCents = Math.round(vestedSharesAsOf * unitFairValue * 100);
  } else if (estForfRate > 0) {
    // Vested shares have 0% forfeiture risk; unvested shares discounted by (1 - estForfRate)
    const expectedNetWeight =
      vestedFracAsOf + (1 - vestedFracAsOf) * (1 - estForfRate);
    netGrantFairValueCents = Math.round(
      expectedNetWeight * grossGrantFairValueCents
    );
  } else {
    netGrantFairValueCents = grossGrantFairValueCents;
  }

  for (let m = 1; m <= totalMonths; m++) {
    const monthKey = addMonthsYm(startYm, m - 1);

    // If terminated before this month
    if (effectiveTermIdx !== null && m > effectiveTermIdx) {
      monthlyPoints.push({
        monthKey,
        expenseCents: 0,
        forfeitureTrueUpCents: 0,
        vestedSharesInMonth: 0,
      });
      continue;
    }

    const curVestedShares = Math.round(shares * cumVestedWeight[m]);
    const vestedInMonth = Math.max(0, curVestedShares - prevVestedShares);
    prevVestedShares = curVestedShares;

    if (isRsuDeferred) {
      monthlyPoints.push({
        monthKey,
        expenseCents: 0,
        forfeitureTrueUpCents: 0,
        vestedSharesInMonth: vestedInMonth,
      });
      continue;
    }

    // Termination month: true up cumulative expense to exact vested FV
    if (effectiveTermIdx !== null && m === effectiveTermIdx) {
      const targetVestedCents = Math.round(
        curVestedShares * unitFairValue * 100
      );
      const deltaCents = targetVestedCents - runningCumCents;
      const trueUp = deltaCents < 0 ? deltaCents : 0;
      runningCumCents = targetVestedCents;
      if (monthKey <= asOfYm) {
        runningForfeitureTrueUpCents += trueUp;
      }
      monthlyPoints.push({
        monthKey,
        expenseCents: deltaCents,
        forfeitureTrueUpCents: trueUp,
        vestedSharesInMonth: vestedInMonth,
      });
      continue;
    }

    // Active service month
    const targetWeight =
      estForfRate > 0
        ? cumVestedWeight[m] +
          Math.max(0, cumBaseWeight[m] - cumVestedWeight[m]) * (1 - estForfRate)
        : cumBaseWeight[m];

    const targetCumCents = Math.round(targetWeight * grossGrantFairValueCents);
    const expenseCents = targetCumCents - runningCumCents;
    runningCumCents = targetCumCents;

    monthlyPoints.push({
      monthKey,
      expenseCents,
      forfeitureTrueUpCents: 0,
      vestedSharesInMonth: vestedInMonth,
    });
  }

  let cumulativeExpenseAsOfCents = 0;
  let ytdExpenseCents = 0;
  let priorPeriodsExpenseCents = 0;

  for (const pt of monthlyPoints) {
    if (pt.monthKey <= asOfYm) {
      cumulativeExpenseAsOfCents += pt.expenseCents;
      if (pt.monthKey >= fyStartYm && pt.monthKey <= fyEndYm) {
        ytdExpenseCents += pt.expenseCents;
      } else if (pt.monthKey < fyStartYm) {
        priorPeriodsExpenseCents += pt.expenseCents;
      }
    }
  }

  // Remaining Unrecognized Compensation Cost
  const remainingUnrecognizedCents =
    netGrantFairValueCents - cumulativeExpenseAsOfCents;
  const tieOutDiffCents =
    netGrantFairValueCents -
    (cumulativeExpenseAsOfCents + remainingUnrecognizedCents);

  // Remaining Service Years
  const remainingMonths = isTerminatedAsOf
    ? 0
    : Math.max(0, totalMonths - asOfMonthIdx);
  const remainingServiceYears = Number((remainingMonths / 12).toFixed(4));

  // Remaining Contractual Term (for options)
  const grantYm = toYearMonth(grant.grantDate);
  const elapsedFromGrantYears = Math.max(0, diffMonthsYm(grantYm, asOfYm) / 12);
  const remainingContractualYears =
    grant.awardType === "RSU"
      ? remainingServiceYears
      : Math.max(
          0,
          Number(
            (
              Math.max(1, grant.contractualTermYears) - elapsedFromGrantYears
            ).toFixed(2)
          )
        );

  // Aggregate Intrinsic Value as of reporting date
  const perShareIntrinsicAsOf =
    grant.awardType === "RSU"
      ? Math.max(0, assumptions.currentFmv)
      : Math.max(0, assumptions.currentFmv - grant.strikePrice);
  const intrinsicValueAsOfCents = Math.round(
    outstandingSharesAsOf * perShareIntrinsicAsOf * 100
  );

  // Exercised Intrinsic Value
  const exFmv = grant.exerciseFmv ?? assumptions.currentFmv;
  const perShareExIntrinsic =
    grant.awardType === "RSU"
      ? Math.max(0, exFmv)
      : Math.max(0, exFmv - grant.strikePrice);
  const exercisedIntrinsicValueCents = Math.round(
    exercisedSharesAsOf * perShareExIntrinsic * 100
  );

  // ASU 2016-09 Deferred Tax Asset (DTA) & Excess Tax Windfall / Shortfall
  const isTaxDeductibleAward = grant.awardType !== "ISO";
  const taxRate = Math.max(0, Math.min(0.6, assumptions.statutoryTaxRate));
  const cumulativeDtaCents = isTaxDeductibleAward
    ? Math.round(cumulativeExpenseAsOfCents * taxRate)
    : 0;
  const ytdDtaBenefitCents = isTaxDeductibleAward
    ? Math.round(ytdExpenseCents * taxRate)
    : 0;

  const exerciseTaxDeductionCents = isTaxDeductibleAward
    ? exercisedIntrinsicValueCents
    : 0;
  const exerciseBookCostCents = isTaxDeductibleAward
    ? Math.round(exercisedSharesAsOf * unitFairValue * 100)
    : 0;
  const excessTaxWindfallShortfallCents =
    isTaxDeductibleAward && exercisedSharesAsOf > 0
      ? Math.round((exerciseTaxDeductionCents - exerciseBookCostCents) * taxRate)
      : 0;

  return {
    input: grant,
    bsm,
    unitFairValue,
    sab107ExpectedTerm,
    grossGrantFairValueCents,
    netGrantFairValueCents,
    forfeitedShares,
    vestedSharesAsOf,
    unvestedSharesAsOf,
    exercisedSharesAsOf,
    exercisableSharesAsOf,
    outstandingSharesAsOf,
    cumulativeExpenseAsOfCents,
    ytdExpenseCents,
    priorPeriodsExpenseCents,
    forfeitureTrueUpCents: runningForfeitureTrueUpCents,
    remainingUnrecognizedCents,
    remainingServiceYears,
    tieOutDiffCents,
    intrinsicValueAsOfCents,
    exercisedIntrinsicValueCents,
    remainingContractualYears,
    monthlyPoints,
    isTaxDeductibleAward,
    cumulativeDtaCents,
    ytdDtaBenefitCents,
    exerciseTaxDeductionCents,
    exerciseBookCostCents,
    excessTaxWindfallShortfallCents,
  };
}

/**
 * ERP Account Code Mapping for QuickBooks Online, NetSuite, and Xero
 */
export function getErpAccountMap(erp = "qbo") {
  if (erp === "netsuite") {
    return {
      RD: { code: "61500", name: "R&D — Stock-Based Compensation" },
      SM: { code: "62500", name: "Sales & Marketing — Stock-Based Compensation" },
      GA: { code: "63500", name: "G&A — Stock-Based Compensation" },
      COGS: { code: "51500", name: "Cost of Revenue — Stock-Based Compensation" },
      APIC: { code: "32000", name: "Additional Paid-In Capital — Stock-Based Comp" },
      DTA: { code: "18500", name: "Deferred Tax Asset — Stock-Based Compensation" },
      TAX_BENEFIT: { code: "81000", name: "Deferred Income Tax Benefit (ASC 718-740)" },
      WINDFALL: { code: "81050", name: "Excess Tax Benefit / (Shortfall) — ASU 2016-09" },
    };
  }
  if (erp === "xero") {
    return {
      RD: { code: "615", name: "R&D Stock-Based Compensation" },
      SM: { code: "625", name: "S&M Stock-Based Compensation" },
      GA: { code: "635", name: "G&A Stock-Based Compensation" },
      COGS: { code: "515", name: "COGS Stock-Based Compensation" },
      APIC: { code: "920", name: "APIC — Stock-Based Compensation" },
      DTA: { code: "785", name: "Deferred Tax Asset — SBC" },
      TAX_BENEFIT: { code: "820", name: "Deferred Income Tax Benefit" },
      WINDFALL: { code: "825", name: "Income Tax Provision — SBC Windfall/Shortfall" },
    };
  }
  // Default QBO standard SaaS chart of accounts
  return {
    RD: { code: "6150", name: "R&D — Stock-Based Compensation" },
    SM: { code: "6250", name: "S&M — Stock-Based Compensation" },
    GA: { code: "6350", name: "G&A — Stock-Based Compensation" },
    COGS: { code: "5150", name: "COGS — Stock-Based Compensation" },
    APIC: { code: "3200", name: "Additional Paid-In Capital — Stock-Based Comp" },
    DTA: { code: "1850", name: "Deferred Tax Asset — SBC (NSO/RSU)" },
    TAX_BENEFIT: { code: "8100", name: "Deferred Income Tax Benefit" },
    WINDFALL: { code: "8150", name: "Income Tax Provision — ASU 2016-09 Windfall" },
  };
}

export const ERP_LABELS = {
  qbo: "QuickBooks Online (QBO)",
  netsuite: "Oracle NetSuite",
  xero: "Xero",
};

function buildDepartmentJournalEntry(
  periodLabel,
  entryDate,
  description,
  deptAmounts,
  erp
) {
  const acct = getErpAccountMap(erp);
  const lines = [];
  const depts = ["RD", "SM", "GA", "COGS"];
  let netTotalCents = 0;

  for (const d of depts) {
    const amt = deptAmounts[d] || 0;
    if (amt === 0) continue;
    netTotalCents += amt;
    if (amt > 0) {
      lines.push({
        accountCode: acct[d].code,
        accountName: acct[d].name,
        department: d,
        debitCents: amt,
        creditCents: 0,
        memo: `${periodLabel} ASC 718 / IFRS 2 SBC expense (${d})`,
      });
    } else {
      lines.push({
        accountCode: acct[d].code,
        accountName: acct[d].name,
        department: d,
        debitCents: 0,
        creditCents: Math.abs(amt),
        memo: `${periodLabel} Forfeiture reversal credit (${d})`,
      });
    }
  }

  if (netTotalCents > 0) {
    lines.push({
      accountCode: acct.APIC.code,
      accountName: acct.APIC.name,
      department: "APIC",
      debitCents: 0,
      creditCents: netTotalCents,
      memo: `${periodLabel} APIC credit for stock-based compensation`,
    });
  } else if (netTotalCents < 0) {
    lines.push({
      accountCode: acct.APIC.code,
      accountName: acct.APIC.name,
      department: "APIC",
      debitCents: Math.abs(netTotalCents),
      creditCents: 0,
      memo: `${periodLabel} APIC reversal for net forfeiture true-up`,
    });
  }

  const totalDebitCents = lines.reduce((s, l) => s + l.debitCents, 0);
  const totalCreditCents = lines.reduce((s, l) => s + l.creditCents, 0);

  return {
    periodLabel,
    entryDate,
    description,
    lines,
    totalDebitCents,
    totalCreditCents,
    driftCents: totalDebitCents - totalCreditCents,
    isBalanced: totalDebitCents === totalCreditCents,
  };
}

function buildRollforward(grants, assumptions, isOptions) {
  const subset = grants.filter((g) =>
    isOptions ? g.input.awardType !== "RSU" : g.input.awardType === "RSU"
  );
  const fyStart = `${assumptions.reportingYear}-01-01`;
  const asOf = assumptions.asOfDate;

  const summarize = (label, items) => {
    const totalShares = items.reduce((s, x) => s + x.shares, 0);
    const waep =
      totalShares > 0
        ? items.reduce((s, x) => s + x.shares * x.strike, 0) / totalShares
        : 0;
    const wagdfv =
      totalShares > 0
        ? items.reduce((s, x) => s + x.shares * x.unitFv, 0) / totalShares
        : 0;
    const wart =
      totalShares > 0
        ? items.reduce((s, x) => s + x.shares * x.remTerm, 0) / totalShares
        : 0;
    const aggIntrinsic = items.reduce((s, x) => s + x.intrinsicCents, 0);
    return {
      label,
      shares: totalShares,
      weightedAvgExercisePrice: Number(waep.toFixed(2)),
      weightedAvgGrantFairValue: Number(wagdfv.toFixed(2)),
      weightedAvgRemainingTermYears: Number(wart.toFixed(2)),
      aggregateIntrinsicValueCents: aggIntrinsic,
    };
  };

  // Beginning Outstanding: granted before fyStart (exclude pre-FY forfeitures/exercises)
  const begItems = subset
    .filter((g) => g.input.grantDate < fyStart)
    .map((g) => {
      const termBeforeFy =
        g.input.terminationDate && g.input.terminationDate < fyStart;
      const exBeforeFy =
        g.input.exerciseDate && g.input.exerciseDate < fyStart;
      const begShares = Math.max(
        0,
        g.input.sharesGranted -
          (termBeforeFy ? g.forfeitedShares : 0) -
          (exBeforeFy ? g.exercisedSharesAsOf : 0)
      );
      const ivPerShare = isOptions
        ? Math.max(0, assumptions.currentFmv - g.input.strikePrice)
        : Math.max(0, assumptions.currentFmv);
      return {
        shares: begShares,
        strike: g.input.strikePrice,
        unitFv: g.unitFairValue,
        remTerm: g.remainingContractualYears + 1,
        intrinsicCents: Math.round(begShares * ivPerShare * 100),
      };
    });

  // Granted during FY
  const grantedItems = subset
    .filter((g) => g.input.grantDate >= fyStart && g.input.grantDate <= asOf)
    .map((g) => {
      const ivPerShare = isOptions
        ? Math.max(0, assumptions.currentFmv - g.input.strikePrice)
        : Math.max(0, assumptions.currentFmv);
      return {
        shares: g.input.sharesGranted,
        strike: g.input.strikePrice,
        unitFv: g.unitFairValue,
        remTerm: g.remainingContractualYears,
        intrinsicCents: Math.round(g.input.sharesGranted * ivPerShare * 100),
      };
    });

  // Exercised / Released during FY
  const exercisedItems = subset
    .filter((g) => {
      if (g.exercisedSharesAsOf <= 0) return false;
      const exDate = g.input.exerciseDate || asOf;
      return exDate >= fyStart && exDate <= asOf;
    })
    .map((g) => ({
      shares: g.exercisedSharesAsOf,
      strike: g.input.strikePrice,
      unitFv: g.unitFairValue,
      remTerm: 0,
      intrinsicCents: g.exercisedIntrinsicValueCents,
    }));

  // Forfeited during FY
  const forfeitedItems = subset
    .filter((g) => {
      if (g.forfeitedShares <= 0 || !g.input.terminationDate) return false;
      return (
        g.input.terminationDate >= fyStart && g.input.terminationDate <= asOf
      );
    })
    .map((g) => ({
      shares: g.forfeitedShares,
      strike: g.input.strikePrice,
      unitFv: g.unitFairValue,
      remTerm: 0,
      intrinsicCents: 0,
    }));

  // Ending Outstanding
  const endItems = subset
    .filter((g) => g.input.grantDate <= asOf && g.outstandingSharesAsOf > 0)
    .map((g) => ({
      shares: g.outstandingSharesAsOf,
      strike: g.input.strikePrice,
      unitFv: g.unitFairValue,
      remTerm: g.remainingContractualYears,
      intrinsicCents: g.intrinsicValueAsOfCents,
    }));

  // Ending Exercisable / Vested
  const execItems = subset
    .filter((g) => g.input.grantDate <= asOf && g.exercisableSharesAsOf > 0)
    .map((g) => {
      const ivPerShare = isOptions
        ? Math.max(0, assumptions.currentFmv - g.input.strikePrice)
        : Math.max(0, assumptions.currentFmv);
      return {
        shares: g.exercisableSharesAsOf,
        strike: g.input.strikePrice,
        unitFv: g.unitFairValue,
        remTerm: g.remainingContractualYears,
        intrinsicCents: Math.round(g.exercisableSharesAsOf * ivPerShare * 100),
      };
    });

  return [
    summarize(`Beginning Outstanding (Jan 1, ${assumptions.reportingYear})`, begItems),
    summarize(`Granted in FY ${assumptions.reportingYear}`, grantedItems),
    summarize(isOptions ? "Exercised" : "Vested & Released", exercisedItems),
    summarize("Forfeited / Cancelled", forfeitedItems),
    summarize(`Ending Outstanding (${asOf})`, endItems),
    summarize(
      isOptions ? `Exercisable (${asOf})` : `Vested & Unreleased (${asOf})`,
      execItems
    ),
  ];
}

/**
 * Master ASC 718 / IFRS 2 Computation Engine.
 */
export function computeAsc718Portfolio(grants, assumptions) {
  const evaluated = grants.map((g) => evaluateSingleGrant(g, assumptions));

  const asOfYm = toYearMonth(assumptions.asOfDate);
  const fyStartYm = `${assumptions.reportingYear}-01`;
  const fyEndYm = `${assumptions.reportingYear}-12`;

  // Aggregate monthly waterfall across all unique months present in grants
  const monthMap = new Map();
  let ytdVestedFairValueCents = 0;

  for (const g of evaluated) {
    const dept = g.input.department;
    for (const pt of g.monthlyPoints) {
      if (!monthMap.has(pt.monthKey)) {
        monthMap.set(pt.monthKey, {
          rd: 0,
          sm: 0,
          ga: 0,
          cogs: 0,
          forfTrueUp: 0,
          total: 0,
        });
      }
      const bucket = monthMap.get(pt.monthKey);
      if (dept === "RD") bucket.rd += pt.expenseCents;
      else if (dept === "SM") bucket.sm += pt.expenseCents;
      else if (dept === "GA") bucket.ga += pt.expenseCents;
      else bucket.cogs += pt.expenseCents;
      bucket.forfTrueUp += pt.forfeitureTrueUpCents;
      bucket.total += pt.expenseCents;

      if (
        pt.monthKey >= fyStartYm &&
        pt.monthKey <= fyEndYm &&
        pt.monthKey <= asOfYm &&
        pt.vestedSharesInMonth > 0
      ) {
        ytdVestedFairValueCents += Math.round(
          pt.vestedSharesInMonth * g.unitFairValue * 100
        );
      }
    }
  }

  const netGrantFairValueCents = evaluated.reduce(
    (s, g) => s + g.netGrantFairValueCents,
    0
  );

  const sortedMonthKeys = Array.from(monthMap.keys()).sort();
  let runningCum = 0;
  const waterfallMonths = sortedMonthKeys.map((mk) => {
    const b = monthMap.get(mk);
    runningCum += b.total;
    return {
      monthKey: mk,
      rdCents: b.rd,
      smCents: b.sm,
      gaCents: b.ga,
      cogsCents: b.cogs,
      forfeitureTrueUpCents: b.forfTrueUp,
      totalExpenseCents: b.total,
      cumulativeExpenseCents: runningCum,
      remainingUnrecognizedCents: Math.max(0, netGrantFairValueCents - runningCum),
    };
  });

  // Totals
  const totalSharesGranted = evaluated.reduce(
    (s, g) => s + g.input.sharesGranted,
    0
  );
  const totalSharesForfeited = evaluated.reduce(
    (s, g) => s + g.forfeitedShares,
    0
  );
  const totalSharesExercised = evaluated.reduce(
    (s, g) => s + g.exercisedSharesAsOf,
    0
  );
  const totalSharesOutstanding = evaluated.reduce(
    (s, g) => s + g.outstandingSharesAsOf,
    0
  );
  const totalSharesExercisable = evaluated.reduce(
    (s, g) => s + g.exercisableSharesAsOf,
    0
  );
  const grossGrantFairValueCents = evaluated.reduce(
    (s, g) => s + g.grossGrantFairValueCents,
    0
  );
  const cumulativeExpenseAsOfCents = evaluated.reduce(
    (s, g) => s + g.cumulativeExpenseAsOfCents,
    0
  );
  const ytdExpenseCents = evaluated.reduce((s, g) => s + g.ytdExpenseCents, 0);
  const priorPeriodsExpenseCents = evaluated.reduce(
    (s, g) => s + g.priorPeriodsExpenseCents,
    0
  );
  const forfeitureTrueUpCents = evaluated.reduce(
    (s, g) => s + g.forfeitureTrueUpCents,
    0
  );
  const remainingUnrecognizedCents = evaluated.reduce(
    (s, g) => s + g.remainingUnrecognizedCents,
    0
  );
  const tieOutDiffCents =
    netGrantFairValueCents -
    (cumulativeExpenseAsOfCents + remainingUnrecognizedCents);

  const weightedAvgGrantFairValue =
    totalSharesGranted > 0
      ? evaluated.reduce(
          (s, g) => s + g.input.sharesGranted * g.unitFairValue,
          0
        ) / totalSharesGranted
      : 0;

  const optionGrants = evaluated.filter((g) => g.input.awardType !== "RSU");
  const totalOptOut = optionGrants.reduce(
    (s, g) => s + g.outstandingSharesAsOf,
    0
  );
  const weightedAvgExercisePriceOptions =
    totalOptOut > 0
      ? optionGrants.reduce(
          (s, g) => s + g.outstandingSharesAsOf * g.input.strikePrice,
          0
        ) / totalOptOut
      : 0;

  const weightedAvgRemainingRecognitionYears =
    remainingUnrecognizedCents > 0
      ? evaluated.reduce(
          (s, g) => s + g.remainingUnrecognizedCents * g.remainingServiceYears,
          0
        ) / remainingUnrecognizedCents
      : 0;

  const aggregateIntrinsicValueCents = evaluated.reduce(
    (s, g) => s + g.intrinsicValueAsOfCents,
    0
  );
  const ytdExercisedIntrinsicValueCents = evaluated
    .filter((g) => {
      if (g.exercisedSharesAsOf <= 0) return false;
      const exDate = g.input.exerciseDate || assumptions.asOfDate;
      return (
        exDate >= `${assumptions.reportingYear}-01-01` &&
        exDate <= assumptions.asOfDate
      );
    })
    .reduce((s, g) => s + g.exercisedIntrinsicValueCents, 0);

  // Department YTD Breakdown
  const ytdDept = { RD: 0, SM: 0, GA: 0, COGS: 0 };
  for (const g of evaluated) {
    ytdDept[g.input.department] += g.ytdExpenseCents;
  }

  // Monthly Journal Entries for the reporting year
  const reportingYearMonths = waterfallMonths.filter(
    (w) =>
      w.monthKey >= fyStartYm &&
      w.monthKey <= fyEndYm &&
      w.monthKey <= asOfYm
  );
  const monthlyJournalEntries = reportingYearMonths.map((w) => {
    const { year, month } = parseYearMonth(w.monthKey);
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const entryDate = `${w.monthKey}-${String(lastDay).padStart(2, "0")}`;
    return buildDepartmentJournalEntry(
      w.monthKey,
      entryDate,
      `Monthly ASC 718 / IFRS 2 Stock-Based Compensation Accrual (${w.monthKey})`,
      {
        RD: w.rdCents,
        SM: w.smCents,
        GA: w.gaCents,
        COGS: w.cogsCents,
      },
      assumptions.erpSystem
    );
  });

  // Annual Summary Journal Entry
  const annualJournalEntry = buildDepartmentJournalEntry(
    `FY ${assumptions.reportingYear}`,
    assumptions.asOfDate,
    `FY ${assumptions.reportingYear} Stock-Based Compensation Expense & APIC Summary JE`,
    ytdDept,
    assumptions.erpSystem
  );

  // Deferred Tax Asset (DTA) & ASU 2016-09 Windfall/Shortfall JE
  const totalCumulativeDtaCents = evaluated.reduce(
    (s, g) => s + g.cumulativeDtaCents,
    0
  );
  const totalYtdDtaBenefitCents = evaluated.reduce(
    (s, g) => s + g.ytdDtaBenefitCents,
    0
  );
  const totalExcessTaxWindfallCents = evaluated.reduce(
    (s, g) => s + g.excessTaxWindfallShortfallCents,
    0
  );
  const isoPermanentDiffCents = evaluated
    .filter((g) => g.input.awardType === "ISO")
    .reduce((s, g) => s + g.ytdExpenseCents, 0);

  const acct = getErpAccountMap(assumptions.erpSystem);
  const taxLines = [];
  if (totalYtdDtaBenefitCents > 0) {
    taxLines.push({
      accountCode: acct.DTA.code,
      accountName: acct.DTA.name,
      department: "TAX",
      debitCents: totalYtdDtaBenefitCents,
      creditCents: 0,
      memo: `FY ${assumptions.reportingYear} NSO/RSU Deferred Tax Asset accrual (${(
        assumptions.statutoryTaxRate * 100
      ).toFixed(1)}%)`,
    });
    taxLines.push({
      accountCode: acct.TAX_BENEFIT.code,
      accountName: acct.TAX_BENEFIT.name,
      department: "TAX",
      debitCents: 0,
      creditCents: totalYtdDtaBenefitCents,
      memo: `FY ${assumptions.reportingYear} Deferred Income Tax Benefit (ASC 718-740)`,
    });
  }
  if (totalExcessTaxWindfallCents > 0) {
    taxLines.push({
      accountCode: acct.DTA.code,
      accountName: "Income Tax Payable / Cash Tax Reduction",
      department: "TAX",
      debitCents: totalExcessTaxWindfallCents,
      creditCents: 0,
      memo: "ASU 2016-09 Excess Tax Benefit (Windfall) on NSO/RSU exercises",
    });
    taxLines.push({
      accountCode: acct.WINDFALL.code,
      accountName: acct.WINDFALL.name,
      department: "TAX",
      debitCents: 0,
      creditCents: totalExcessTaxWindfallCents,
      memo: "ASU 2016-09 Windfall recognized directly in Income Tax Provision",
    });
  } else if (totalExcessTaxWindfallCents < 0) {
    const absShortfall = Math.abs(totalExcessTaxWindfallCents);
    taxLines.push({
      accountCode: acct.WINDFALL.code,
      accountName: acct.WINDFALL.name,
      department: "TAX",
      debitCents: absShortfall,
      creditCents: 0,
      memo: "ASU 2016-09 Tax Deficiency (Shortfall) recognized in Income Tax Provision",
    });
    taxLines.push({
      accountCode: acct.DTA.code,
      accountName: acct.DTA.name,
      department: "TAX",
      debitCents: 0,
      creditCents: absShortfall,
      memo: "Write-off of excess DTA on tax deficiency (Shortfall)",
    });
  }
  const taxDr = taxLines.reduce((s, l) => s + l.debitCents, 0);
  const taxCr = taxLines.reduce((s, l) => s + l.creditCents, 0);
  const taxJournalEntry = {
    periodLabel: `FY ${assumptions.reportingYear} Tax / DTA`,
    entryDate: assumptions.asOfDate,
    description: `FY ${assumptions.reportingYear} ASC 718-740 DTA & ASU 2016-09 Excess Tax Windfall/Shortfall JE`,
    lines: taxLines,
    totalDebitCents: taxDr,
    totalCreditCents: taxCr,
    driftCents: taxDr - taxCr,
    isBalanced: taxDr === taxCr,
  };

  // Straight-Line vs. IFRS 2 Graded side-by-side comparison for the reporting year
  const altMethod =
    assumptions.amortizationMethod === "straight_line"
      ? "graded_ifrs2"
      : "straight_line";
  const altEvaluated = grants.map((g) =>
    evaluateSingleGrant(g, { ...assumptions, amortizationMethod: altMethod })
  );
  const altYtd = altEvaluated.reduce((s, g) => s + g.ytdExpenseCents, 0);
  const straightLineYtdCents =
    assumptions.amortizationMethod === "straight_line" ? ytdExpenseCents : altYtd;
  const gradedYtdCents =
    assumptions.amortizationMethod === "graded_ifrs2" ? ytdExpenseCents : altYtd;
  const frontLoadDeltaCents = gradedYtdCents - straightLineYtdCents;
  const frontLoadPct =
    straightLineYtdCents > 0
      ? (frontLoadDeltaCents / straightLineYtdCents) * 100
      : 0;

  return {
    assumptions,
    grants: evaluated,
    totals: {
      totalSharesGranted,
      totalSharesForfeited,
      totalSharesExercised,
      totalSharesOutstanding,
      totalSharesExercisable,
      grossGrantFairValueCents,
      netGrantFairValueCents,
      cumulativeExpenseAsOfCents,
      ytdExpenseCents,
      priorPeriodsExpenseCents,
      forfeitureTrueUpCents,
      remainingUnrecognizedCents,
      tieOutDiffCents,
      weightedAvgGrantFairValue: Number(weightedAvgGrantFairValue.toFixed(4)),
      weightedAvgExercisePriceOptions: Number(
        weightedAvgExercisePriceOptions.toFixed(2)
      ),
      weightedAvgRemainingRecognitionYears: Number(
        weightedAvgRemainingRecognitionYears.toFixed(2)
      ),
      aggregateIntrinsicValueCents,
      ytdVestedFairValueCents,
      ytdExercisedIntrinsicValueCents,
      ytdRdCents: ytdDept.RD,
      ytdSmCents: ytdDept.SM,
      ytdGaCents: ytdDept.GA,
      ytdCogsCents: ytdDept.COGS,
      totalCumulativeDtaCents,
      totalYtdDtaBenefitCents,
      totalExcessTaxWindfallCents,
      isoPermanentDiffCents,
    },
    waterfallMonths,
    optionsRollforward: buildRollforward(evaluated, assumptions, true),
    rsuRollforward: buildRollforward(evaluated, assumptions, false),
    annualJournalEntry,
    monthlyJournalEntries,
    taxJournalEntry,
    straightLineVsGradedComparison: {
      straightLineYtdCents,
      gradedYtdCents,
      frontLoadDeltaCents,
      frontLoadPct: Number(frontLoadPct.toFixed(1)),
    },
  };
}

/**
 * Audit / CI Guardrail: verifies that Annual JE, Tax/DTA JE, every Monthly JE,
 * and Portfolio integer-cent tie-out all balance to exact $0.00.
 */
export function checkJournalEntriesBalanced(result) {
  const failures = [];
  const checkJe = (je, label) => {
    if (!je || !je.isBalanced || je.totalDebitCents !== je.totalCreditCents) {
      const drift = je ? je.totalDebitCents - je.totalCreditCents : NaN;
      failures.push(`${label} unbalanced (drift=${drift} cents)`);
    }
  };
  checkJe(result.annualJournalEntry, "Annual SBC JE");
  checkJe(result.taxJournalEntry, "Tax/DTA JE");
  for (const mje of result.monthlyJournalEntries || []) {
    checkJe(mje, `Monthly SBC JE (${mje.periodLabel})`);
  }
  if (result.totals.tieOutDiffCents !== 0) {
    failures.push(
      `Portfolio tie-out drift non-zero (${result.totals.tieOutDiffCents} cents)`
    );
  }
  return {
    allBalanced: failures.length === 0,
    failures,
  };
}

/**
 * Local CSV Grant Roster Parser
 */
export function parseGrantsCsv(csvText) {
  const lines = String(csvText || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) {
    return {
      grants: [],
      warnings: ["CSV must contain a header row and at least one grant row."],
    };
  }

  const parseLine = (line) => {
    const out = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === "," && !inQuotes) {
        out.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = parseLine(lines[0]).map((h) =>
    h.toLowerCase().replace(/[^a-z0-9]/g, "")
  );
  const idx = (keys) =>
    headers.findIndex((h) => keys.some((k) => h.includes(k)));

  const colGrant = idx(["grantnumber", "grantid", "id"]);
  const colName = idx(["grantee", "employee", "holder", "name"]);
  const colType = idx(["awardtype", "type", "security"]);
  const colDept = idx(["department", "dept", "costcenter"]);
  const colGrantDate = idx(["grantdate", "issuedate"]);
  const colVestStart = idx(["vestingstart", "veststart"]);
  const colShares = idx(["sharesgranted", "shares", "quantity"]);
  const colStrike = idx(["strike", "exerciseprice"]);
  const colFmv = idx(["fmv", "409a", "spot", "shareprice"]);
  const colTerm = idx(["expectedterm", "term"]);
  const colVol = idx(["volatility", "vol", "sigma"]);
  const colRf = idx(["riskfree", "treasury", "rf"]);
  const colDiv = idx(["dividend", "divyield", "yield"]);
  const colSched = idx(["vestingschedule", "schedule"]);
  const colTermDate = idx(["terminationdate", "termdate", "forfeituredate"]);
  const colExercised = idx(["exercised", "released"]);

  const num = (val, fallback) => {
    if (!val) return fallback;
    const cleaned = String(val).replace(/[$,%\s]/g, "");
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : fallback;
  };

  const pct = (val, fallback) => {
    if (!val) return fallback;
    const raw = num(val, fallback);
    return raw > 1 ? raw / 100 : raw;
  };

  const grants = [];
  const warnings = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = parseLine(lines[i]);
    if (cols.length < 3) continue;

    const rawType = (colType >= 0 ? cols[colType] : "ISO").toUpperCase();
    const awardType = rawType.includes("RSU")
      ? "RSU"
      : rawType.includes("NSO") || rawType.includes("NQ")
      ? "NSO"
      : "ISO";

    const rawDept = (colDept >= 0 ? cols[colDept] : "RD").toUpperCase();
    const department =
      rawDept.includes("SM") ||
      rawDept.includes("SALE") ||
      rawDept.includes("MKT")
        ? "SM"
        : rawDept.includes("GA") ||
          rawDept.includes("G&A") ||
          rawDept.includes("ADMIN")
        ? "GA"
        : rawDept.includes("COG") ||
          rawDept.includes("COR") ||
          rawDept.includes("SUP")
        ? "COGS"
        : "RD";

    const rawSched = (
      colSched >= 0 ? cols[colSched] : "4yr_1yr_cliff"
    ).toLowerCase();
    const vestingSchedule = rawSched.includes("annual")
      ? rawSched.includes("3")
        ? "3yr_annual"
        : "4yr_annual"
      : rawSched.includes("month") && !rawSched.includes("cliff")
      ? "4yr_monthly"
      : "4yr_1yr_cliff";

    const grantDateRaw = colGrantDate >= 0 ? cols[colGrantDate] : "";
    const grantDate = /^\d{4}-\d{2}-\d{2}$/.test(grantDateRaw)
      ? grantDateRaw
      : "2026-01-01";
    const vestStartRaw = colVestStart >= 0 ? cols[colVestStart] : "";
    const vestingStartDate = /^\d{4}-\d{2}-\d{2}$/.test(vestStartRaw)
      ? vestStartRaw
      : grantDate;

    const sharesGranted = Math.max(
      1,
      Math.round(num(colShares >= 0 ? cols[colShares] : "", 10000))
    );
    const grantDateFmv = Math.max(
      0.01,
      num(colFmv >= 0 ? cols[colFmv] : "", 4.5)
    );
    const strikePrice =
      awardType === "RSU"
        ? 0
        : Math.max(
            0.01,
            num(colStrike >= 0 ? cols[colStrike] : "", grantDateFmv)
          );
    const expectedTermYears = Math.max(
      0.5,
      num(
        colTerm >= 0 ? cols[colTerm] : "",
        computeSab107SimplifiedTerm(vestingSchedule, 48, 12, 10)
      )
    );
    const volatility = Math.max(
      0.05,
      pct(colVol >= 0 ? cols[colVol] : "", 0.62)
    );
    const riskFreeRate = Math.max(
      0,
      pct(colRf >= 0 ? cols[colRf] : "", 0.0425)
    );
    const dividendYield = Math.max(
      0,
      pct(colDiv >= 0 ? cols[colDiv] : "", 0)
    );
    const termDateRaw = colTermDate >= 0 ? cols[colTermDate] : "";
    const terminationDate = /^\d{4}-\d{2}-\d{2}$/.test(termDateRaw)
      ? termDateRaw
      : null;
    const sharesExercised = Math.max(
      0,
      Math.round(num(colExercised >= 0 ? cols[colExercised] : "", 0))
    );

    grants.push({
      id: `csv-${i}`,
      grantNumber: (colGrant >= 0 && cols[colGrant]) || `GRT-${100 + i}`,
      granteeName: (colName >= 0 && cols[colName]) || `Employee #${i}`,
      awardType,
      department,
      grantDate,
      vestingStartDate,
      sharesGranted,
      strikePrice,
      grantDateFmv,
      expectedTermYears,
      contractualTermYears: 10,
      volatility,
      riskFreeRate,
      dividendYield,
      vestingSchedule,
      vestingMonths: vestingSchedule === "3yr_annual" ? 36 : 48,
      cliffMonths: vestingSchedule === "4yr_monthly" ? 0 : 12,
      terminationDate,
      sharesExercised,
      exerciseDate: sharesExercised > 0 ? "2026-11-15" : null,
      exerciseFmv: null,
    });
  }

  if (grants.length === 0) {
    warnings.push("No valid grant rows could be parsed from the CSV.");
  }

  return { grants, warnings };
}

function csvEscape(val) {
  const s = String(val ?? "");
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * Exports a grant list to standard importable CSV format.
 */
export function grantsToCsv(grants) {
  const header = [
    "grant_number",
    "grantee_name",
    "award_type",
    "department",
    "grant_date",
    "vesting_start",
    "shares_granted",
    "strike_price",
    "grant_date_fmv",
    "expected_term",
    "volatility",
    "risk_free_rate",
    "dividend_yield",
    "vesting_schedule",
    "termination_date",
    "shares_exercised",
  ];
  const rows = [header.join(",")];
  for (const g of grants) {
    rows.push(
      [
        g.grantNumber,
        g.granteeName,
        g.awardType,
        g.department,
        g.grantDate,
        g.vestingStartDate,
        g.sharesGranted,
        g.strikePrice.toFixed(2),
        g.grantDateFmv.toFixed(2),
        g.expectedTermYears.toFixed(2),
        `${(g.volatility * 100).toFixed(2)}%`,
        `${(g.riskFreeRate * 100).toFixed(2)}%`,
        `${((g.dividendYield || 0) * 100).toFixed(2)}%`,
        g.vestingSchedule,
        g.terminationDate || "",
        g.sharesExercised || 0,
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  return rows.join("\n");
}

export const DEFAULT_ASSUMPTIONS = {
  companyName: "CloudScale Analytics, Inc. (Series B)",
  reportingYear: 2026,
  asOfDate: "2026-12-31",
  currentFmv: 7.4,
  amortizationMethod: "straight_line",
  forfeiturePolicy: "actual_as_occurred",
  estimatedForfeitureRate: 0.08,
  statutoryTaxRate: 0.25,
  erpSystem: "qbo",
  rsuLiquidityProbable: true,
};

/**
 * Normalizes a JSON workspace payload ({ assumptions, grants }) with safe defaults.
 */
export function normalizeAsc718Input(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const rawAssump = src.assumptions || src.company || {};
  const rawMethod = String(
    rawAssump.amortizationMethod || DEFAULT_ASSUMPTIONS.amortizationMethod
  ).toLowerCase();
  const amortizationMethod =
    rawMethod === "graded" ||
    rawMethod === "graded_ifrs2" ||
    rawMethod === "ifrs2"
      ? "graded_ifrs2"
      : "straight_line";

  const rawForf = String(
    rawAssump.forfeiturePolicy || DEFAULT_ASSUMPTIONS.forfeiturePolicy
  ).toLowerCase();
  const forfeiturePolicy =
    rawForf === "estimated" || rawForf === "estimated_rate"
      ? "estimated_rate"
      : "actual_as_occurred";

  const rawErp = String(
    rawAssump.erpSystem || DEFAULT_ASSUMPTIONS.erpSystem
  ).toLowerCase();
  const erpSystem = ["qbo", "netsuite", "xero"].includes(rawErp)
    ? rawErp
    : "qbo";

  const assumptions = {
    companyName: String(
      rawAssump.companyName || DEFAULT_ASSUMPTIONS.companyName
    ),
    reportingYear: Number.isFinite(Number(rawAssump.reportingYear))
      ? Math.round(Number(rawAssump.reportingYear))
      : DEFAULT_ASSUMPTIONS.reportingYear,
    asOfDate: String(rawAssump.asOfDate || DEFAULT_ASSUMPTIONS.asOfDate),
    currentFmv: Number.isFinite(Number(rawAssump.currentFmv))
      ? Math.max(0, Number(rawAssump.currentFmv))
      : DEFAULT_ASSUMPTIONS.currentFmv,
    amortizationMethod,
    forfeiturePolicy,
    estimatedForfeitureRate: Number.isFinite(
      Number(rawAssump.estimatedForfeitureRate)
    )
      ? Math.max(0, Math.min(0.95, Number(rawAssump.estimatedForfeitureRate)))
      : DEFAULT_ASSUMPTIONS.estimatedForfeitureRate,
    statutoryTaxRate: Number.isFinite(Number(rawAssump.statutoryTaxRate))
      ? Math.max(0, Math.min(0.6, Number(rawAssump.statutoryTaxRate)))
      : DEFAULT_ASSUMPTIONS.statutoryTaxRate,
    erpSystem,
    rsuLiquidityProbable:
      rawAssump.rsuLiquidityProbable !== undefined
        ? Boolean(rawAssump.rsuLiquidityProbable)
        : DEFAULT_ASSUMPTIONS.rsuLiquidityProbable,
  };

  const rawGrants = Array.isArray(src.grants) ? src.grants : [];
  const grants = rawGrants.map((g, idx) => {
    const awardType = ["ISO", "NSO", "RSU"].includes(
      String(g.awardType || "ISO").toUpperCase()
    )
      ? String(g.awardType).toUpperCase()
      : "ISO";
    const department = ["RD", "SM", "GA", "COGS"].includes(
      String(g.department || "RD").toUpperCase()
    )
      ? String(g.department).toUpperCase()
      : "RD";
    const vestingSchedule = [
      "4yr_1yr_cliff",
      "4yr_annual",
      "4yr_monthly",
      "3yr_annual",
      "custom",
    ].includes(g.vestingSchedule)
      ? g.vestingSchedule
      : "4yr_1yr_cliff";
    const vestingMonths = Number.isFinite(Number(g.vestingMonths))
      ? Math.max(1, Math.round(Number(g.vestingMonths)))
      : vestingSchedule === "3yr_annual"
      ? 36
      : 48;
    const cliffMonths = Number.isFinite(Number(g.cliffMonths))
      ? Math.max(0, Math.round(Number(g.cliffMonths)))
      : vestingSchedule === "4yr_monthly"
      ? 0
      : 12;
    const contractualTermYears = Number.isFinite(Number(g.contractualTermYears))
      ? Math.max(1, Number(g.contractualTermYears))
      : 10;
    const grantDate = String(g.grantDate || "2026-01-01");
    const vestingStartDate = String(g.vestingStartDate || grantDate);
    const grantDateFmv = Math.max(0, Number(g.grantDateFmv) || 0);
    const strikePrice =
      awardType === "RSU" ? 0 : Math.max(0, Number(g.strikePrice) || 0);
    const expectedTermYears = Number.isFinite(Number(g.expectedTermYears))
      ? Math.max(0, Number(g.expectedTermYears))
      : computeSab107SimplifiedTerm(
          vestingSchedule,
          vestingMonths,
          cliffMonths,
          contractualTermYears
        );

    return {
      id: String(g.id || `grant-${idx + 1}`),
      grantNumber: String(g.grantNumber || `GRT-${101 + idx}`),
      granteeName: String(g.granteeName || `Employee #${idx + 1}`),
      awardType,
      department,
      grantDate,
      vestingStartDate,
      sharesGranted: Math.max(0, Math.round(Number(g.sharesGranted) || 0)),
      strikePrice,
      grantDateFmv,
      expectedTermYears,
      contractualTermYears,
      volatility: Math.max(0, Number(g.volatility ?? 0.6)),
      riskFreeRate: Number.isFinite(Number(g.riskFreeRate))
        ? Number(g.riskFreeRate)
        : 0.0425,
      dividendYield: Math.max(0, Number(g.dividendYield ?? 0)),
      vestingSchedule,
      vestingMonths,
      cliffMonths,
      terminationDate: g.terminationDate ? String(g.terminationDate) : null,
      sharesExercised: Math.max(0, Math.round(Number(g.sharesExercised) || 0)),
      exerciseDate: g.exerciseDate ? String(g.exerciseDate) : null,
      exerciseFmv:
        g.exerciseFmv !== null &&
        g.exerciseFmv !== undefined &&
        Number.isFinite(Number(g.exerciseFmv))
          ? Number(g.exerciseFmv)
          : null,
    };
  });

  return { assumptions, grants };
}

// Formatting Helpers
export function formatCents(cents, showZeroDash = false) {
  if (showZeroDash && cents === 0) return "—";
  const neg = cents < 0;
  const absDollars = Math.abs(cents) / 100;
  const formatted = absDollars.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return neg ? `($${formatted})` : `$${formatted}`;
}

export function formatSignedCents(cents) {
  const absDollars = Math.abs(cents) / 100;
  const formatted = absDollars.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (cents > 0) return `+$${formatted}`;
  if (cents < 0) return `-$${formatted}`;
  return "$0.00";
}

export function formatDollars(value, decimals = 2) {
  const neg = value < 0;
  const formatted = Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return neg ? `-$${formatted}` : `$${formatted}`;
}

export function formatPct(decimalVal, decimals = 2) {
  return `${(decimalVal * 100).toFixed(decimals)}%`;
}

export function formatInt(n) {
  return Math.round(n).toLocaleString("en-US");
}

// Built-in Synthetic Presets (mirroring StockCompASC718 web workbench)
export const ASC718_PRESETS = [
  {
    id: "series_b_saas",
    name: "Series B SaaS Audit Pack (10 Grants · ~$2.45M FV)",
    shortLabel: "Series B SaaS ($2.45M)",
    tagline:
      "10 Option & RSU grants across R&D, S&M, G&A & COGS with pre-cliff forfeiture true-up, 1-year cliff vesting, NSO/ISO mix & ASU 2016-09 windfall.",
    assumptions: {
      companyName: "CloudScale Analytics, Inc. (Series B)",
      reportingYear: 2026,
      asOfDate: "2026-12-31",
      currentFmv: 7.4,
      amortizationMethod: "straight_line",
      forfeiturePolicy: "actual_as_occurred",
      estimatedForfeitureRate: 0.08,
      statutoryTaxRate: 0.25,
      erpSystem: "qbo",
      rsuLiquidityProbable: true,
    },
    grants: [
      {
        id: "sb-01",
        grantNumber: "OPT-2024-001",
        granteeName: "VP Engineering (ISO)",
        awardType: "ISO",
        department: "RD",
        grantDate: "2024-01-15",
        vestingStartDate: "2024-01-01",
        sharesGranted: 180000,
        strikePrice: 2.4,
        grantDateFmv: 2.4,
        expectedTermYears: 6.08,
        contractualTermYears: 10,
        volatility: 0.65,
        riskFreeRate: 0.041,
        dividendYield: 0,
        vestingSchedule: "4yr_1yr_cliff",
        vestingMonths: 48,
        cliffMonths: 12,
        terminationDate: null,
        sharesExercised: 30000,
        exerciseDate: "2026-06-15",
        exerciseFmv: 6.8,
      },
      {
        id: "sb-02",
        grantNumber: "OPT-2024-002",
        granteeName: "Chief Revenue Officer (NSO)",
        awardType: "NSO",
        department: "SM",
        grantDate: "2024-04-01",
        vestingStartDate: "2024-04-01",
        sharesGranted: 145000,
        strikePrice: 2.4,
        grantDateFmv: 2.4,
        expectedTermYears: 6.08,
        contractualTermYears: 10,
        volatility: 0.65,
        riskFreeRate: 0.042,
        dividendYield: 0,
        vestingSchedule: "4yr_1yr_cliff",
        vestingMonths: 48,
        cliffMonths: 12,
        terminationDate: null,
        sharesExercised: 25000,
        exerciseDate: "2026-09-20",
        exerciseFmv: 7.4,
      },
      {
        id: "sb-03",
        grantNumber: "OPT-2025-003",
        granteeName: "Principal ML Architect (ISO)",
        awardType: "ISO",
        department: "RD",
        grantDate: "2025-01-10",
        vestingStartDate: "2025-01-01",
        sharesGranted: 115000,
        strikePrice: 4.5,
        grantDateFmv: 4.5,
        expectedTermYears: 6.08,
        contractualTermYears: 10,
        volatility: 0.62,
        riskFreeRate: 0.043,
        dividendYield: 0,
        vestingSchedule: "4yr_1yr_cliff",
        vestingMonths: 48,
        cliffMonths: 12,
        terminationDate: null,
        sharesExercised: 0,
        exerciseDate: null,
        exerciseFmv: null,
      },
      {
        id: "sb-04",
        grantNumber: "OPT-2025-004",
        granteeName: "VP Finance & Controller (NSO)",
        awardType: "NSO",
        department: "GA",
        grantDate: "2025-03-01",
        vestingStartDate: "2025-03-01",
        sharesGranted: 90000,
        strikePrice: 4.5,
        grantDateFmv: 4.5,
        expectedTermYears: 6.08,
        contractualTermYears: 10,
        volatility: 0.62,
        riskFreeRate: 0.043,
        dividendYield: 0,
        vestingSchedule: "4yr_1yr_cliff",
        vestingMonths: 48,
        cliffMonths: 12,
        terminationDate: null,
        sharesExercised: 12000,
        exerciseDate: "2026-11-10",
        exerciseFmv: 7.4,
      },
      {
        id: "sb-05",
        grantNumber: "OPT-2025-005",
        granteeName: "Director Cloud Ops (ISO)",
        awardType: "ISO",
        department: "COGS",
        grantDate: "2025-07-01",
        vestingStartDate: "2025-07-01",
        sharesGranted: 60000,
        strikePrice: 4.5,
        grantDateFmv: 4.5,
        expectedTermYears: 6.08,
        contractualTermYears: 10,
        volatility: 0.62,
        riskFreeRate: 0.0425,
        dividendYield: 0,
        vestingSchedule: "4yr_1yr_cliff",
        vestingMonths: 48,
        cliffMonths: 12,
        terminationDate: null,
        sharesExercised: 0,
        exerciseDate: null,
        exerciseFmv: null,
      },
      {
        id: "sb-06",
        grantNumber: "OPT-2026-006",
        granteeName: "Enterprise AE — Terminated Pre-Cliff (NSO)",
        awardType: "NSO",
        department: "SM",
        grantDate: "2026-01-15",
        vestingStartDate: "2026-01-01",
        sharesGranted: 45000,
        strikePrice: 6.0,
        grantDateFmv: 6.0,
        expectedTermYears: 6.08,
        contractualTermYears: 10,
        volatility: 0.6,
        riskFreeRate: 0.0435,
        dividendYield: 0,
        vestingSchedule: "4yr_1yr_cliff",
        vestingMonths: 48,
        cliffMonths: 12,
        terminationDate: "2026-09-30",
        sharesExercised: 0,
        exerciseDate: null,
        exerciseFmv: null,
      },
      {
        id: "sb-07",
        grantNumber: "OPT-2026-007",
        granteeName: "Staff Backend Eng — 1-Yr Cliff Grant (ISO)",
        awardType: "ISO",
        department: "RD",
        grantDate: "2026-02-01",
        vestingStartDate: "2026-02-01",
        sharesGranted: 75000,
        strikePrice: 6.0,
        grantDateFmv: 6.0,
        expectedTermYears: 6.08,
        contractualTermYears: 10,
        volatility: 0.6,
        riskFreeRate: 0.0435,
        dividendYield: 0,
        vestingSchedule: "4yr_1yr_cliff",
        vestingMonths: 48,
        cliffMonths: 12,
        terminationDate: null,
        sharesExercised: 0,
        exerciseDate: null,
        exerciseFmv: null,
      },
      {
        id: "sb-08",
        grantNumber: "RSU-2026-008",
        granteeName: "Chief Product Officer (RSU)",
        awardType: "RSU",
        department: "RD",
        grantDate: "2026-01-05",
        vestingStartDate: "2026-01-01",
        sharesGranted: 50000,
        strikePrice: 0,
        grantDateFmv: 6.0,
        expectedTermYears: 4.0,
        contractualTermYears: 10,
        volatility: 0.6,
        riskFreeRate: 0.0435,
        dividendYield: 0,
        vestingSchedule: "4yr_annual",
        vestingMonths: 48,
        cliffMonths: 12,
        terminationDate: null,
        sharesExercised: 12500,
        exerciseDate: "2026-12-31",
        exerciseFmv: 7.4,
      },
      {
        id: "sb-09",
        grantNumber: "RSU-2026-009",
        granteeName: "General Counsel (RSU)",
        awardType: "RSU",
        department: "GA",
        grantDate: "2026-04-01",
        vestingStartDate: "2026-04-01",
        sharesGranted: 32000,
        strikePrice: 0,
        grantDateFmv: 6.4,
        expectedTermYears: 4.0,
        contractualTermYears: 10,
        volatility: 0.6,
        riskFreeRate: 0.0435,
        dividendYield: 0,
        vestingSchedule: "4yr_1yr_cliff",
        vestingMonths: 48,
        cliffMonths: 12,
        terminationDate: null,
        sharesExercised: 0,
        exerciseDate: null,
        exerciseFmv: null,
      },
      {
        id: "sb-10",
        grantNumber: "OPT-2026-010",
        granteeName: "Head of Customer Success (NSO)",
        awardType: "NSO",
        department: "COGS",
        grantDate: "2026-07-01",
        vestingStartDate: "2026-07-01",
        sharesGranted: 52000,
        strikePrice: 6.8,
        grantDateFmv: 6.8,
        expectedTermYears: 6.08,
        contractualTermYears: 10,
        volatility: 0.58,
        riskFreeRate: 0.044,
        dividendYield: 0,
        vestingSchedule: "4yr_1yr_cliff",
        vestingMonths: 48,
        cliffMonths: 12,
        terminationDate: null,
        sharesExercised: 0,
        exerciseDate: null,
        exerciseFmv: null,
      },
    ],
  },
  {
    id: "seed_409a_pool",
    name: "Seed-Stage 409A Initial Option Pool",
    shortLabel: "Seed 409A Pool",
    tagline:
      "Early-stage $0.45 409A strike price, 65% peer volatility, SEC SAB 107 6.08-year expected term across founding engineers and advisor NSOs.",
    assumptions: {
      companyName: "NovaMesh Robotics, Inc. (Seed)",
      reportingYear: 2026,
      asOfDate: "2026-12-31",
      currentFmv: 1.15,
      amortizationMethod: "straight_line",
      forfeiturePolicy: "actual_as_occurred",
      estimatedForfeitureRate: 0.1,
      statutoryTaxRate: 0.21,
      erpSystem: "qbo",
      rsuLiquidityProbable: true,
    },
    grants: [
      {
        id: "sd-01",
        grantNumber: "SEED-001",
        granteeName: "Founding Robotics Engineer #1 (ISO)",
        awardType: "ISO",
        department: "RD",
        grantDate: "2026-01-15",
        vestingStartDate: "2026-01-01",
        sharesGranted: 250000,
        strikePrice: 0.45,
        grantDateFmv: 0.45,
        expectedTermYears: 6.08,
        contractualTermYears: 10,
        volatility: 0.68,
        riskFreeRate: 0.0425,
        dividendYield: 0,
        vestingSchedule: "4yr_1yr_cliff",
        vestingMonths: 48,
        cliffMonths: 12,
        terminationDate: null,
        sharesExercised: 0,
        exerciseDate: null,
        exerciseFmv: null,
      },
      {
        id: "sd-02",
        grantNumber: "SEED-002",
        granteeName: "Founding Firmware Lead (ISO)",
        awardType: "ISO",
        department: "RD",
        grantDate: "2026-02-01",
        vestingStartDate: "2026-02-01",
        sharesGranted: 180000,
        strikePrice: 0.45,
        grantDateFmv: 0.45,
        expectedTermYears: 6.08,
        contractualTermYears: 10,
        volatility: 0.68,
        riskFreeRate: 0.0425,
        dividendYield: 0,
        vestingSchedule: "4yr_1yr_cliff",
        vestingMonths: 48,
        cliffMonths: 12,
        terminationDate: null,
        sharesExercised: 0,
        exerciseDate: null,
        exerciseFmv: null,
      },
      {
        id: "sd-03",
        grantNumber: "SEED-003",
        granteeName: "Technical Advisor (NSO — 24m Monthly)",
        awardType: "NSO",
        department: "GA",
        grantDate: "2026-03-01",
        vestingStartDate: "2026-03-01",
        sharesGranted: 75000,
        strikePrice: 0.45,
        grantDateFmv: 0.45,
        expectedTermYears: 5.52,
        contractualTermYears: 10,
        volatility: 0.68,
        riskFreeRate: 0.0425,
        dividendYield: 0,
        vestingSchedule: "custom",
        vestingMonths: 24,
        cliffMonths: 0,
        terminationDate: null,
        sharesExercised: 15000,
        exerciseDate: "2026-11-01",
        exerciseFmv: 1.15,
      },
      {
        id: "sd-04",
        grantNumber: "SEED-004",
        granteeName: "Growth Lead (ISO)",
        awardType: "ISO",
        department: "SM",
        grantDate: "2026-06-01",
        vestingStartDate: "2026-06-01",
        sharesGranted: 120000,
        strikePrice: 0.65,
        grantDateFmv: 0.65,
        expectedTermYears: 6.08,
        contractualTermYears: 10,
        volatility: 0.65,
        riskFreeRate: 0.043,
        dividendYield: 0,
        vestingSchedule: "4yr_1yr_cliff",
        vestingMonths: 48,
        cliffMonths: 12,
        terminationDate: null,
        sharesExercised: 0,
        exerciseDate: null,
        exerciseFmv: null,
      },
    ],
  },
  {
    id: "ifrs2_graded_eu",
    name: "IFRS 2 Graded Vesting (EU/UK Audit)",
    shortLabel: "IFRS 2 Graded (EU/UK)",
    tagline:
      "Mandatory IFRS 2 / FIN 28 tranche-by-tranche accelerated amortization front-loading ~52–54% of 4-year option expense into Year 1, with estimated 8% forfeiture rate.",
    assumptions: {
      companyName: "NordicFin Technologies Ltd. (IFRS 2)",
      reportingYear: 2026,
      asOfDate: "2026-12-31",
      currentFmv: 12.5,
      amortizationMethod: "graded_ifrs2",
      forfeiturePolicy: "estimated_rate",
      estimatedForfeitureRate: 0.08,
      statutoryTaxRate: 0.25,
      erpSystem: "xero",
      rsuLiquidityProbable: true,
    },
    grants: [
      {
        id: "if-01",
        grantNumber: "EMI-2026-101",
        granteeName: "Managing Director UK (NSO / EMI)",
        awardType: "NSO",
        department: "GA",
        grantDate: "2026-01-01",
        vestingStartDate: "2026-01-01",
        sharesGranted: 100000,
        strikePrice: 8.5,
        grantDateFmv: 8.5,
        expectedTermYears: 6.25,
        contractualTermYears: 10,
        volatility: 0.55,
        riskFreeRate: 0.042,
        dividendYield: 0.01,
        vestingSchedule: "4yr_annual",
        vestingMonths: 48,
        cliffMonths: 12,
        terminationDate: null,
        sharesExercised: 0,
        exerciseDate: null,
        exerciseFmv: null,
      },
      {
        id: "if-02",
        grantNumber: "EMI-2026-102",
        granteeName: "Head of Platform Engineering (NSO)",
        awardType: "NSO",
        department: "RD",
        grantDate: "2026-01-01",
        vestingStartDate: "2026-01-01",
        sharesGranted: 85000,
        strikePrice: 8.5,
        grantDateFmv: 8.5,
        expectedTermYears: 6.08,
        contractualTermYears: 10,
        volatility: 0.55,
        riskFreeRate: 0.042,
        dividendYield: 0.01,
        vestingSchedule: "4yr_1yr_cliff",
        vestingMonths: 48,
        cliffMonths: 12,
        terminationDate: null,
        sharesExercised: 0,
        exerciseDate: null,
        exerciseFmv: null,
      },
      {
        id: "if-03",
        grantNumber: "EMI-2026-103",
        granteeName: "EMEA Sales Director (NSO)",
        awardType: "NSO",
        department: "SM",
        grantDate: "2026-04-01",
        vestingStartDate: "2026-04-01",
        sharesGranted: 60000,
        strikePrice: 9.2,
        grantDateFmv: 9.2,
        expectedTermYears: 6.25,
        contractualTermYears: 10,
        volatility: 0.55,
        riskFreeRate: 0.042,
        dividendYield: 0.01,
        vestingSchedule: "4yr_annual",
        vestingMonths: 48,
        cliffMonths: 12,
        terminationDate: null,
        sharesExercised: 0,
        exerciseDate: null,
        exerciseFmv: null,
      },
      {
        id: "if-04",
        grantNumber: "RSU-2026-104",
        granteeName: "VP Payments Operations (RSU)",
        awardType: "RSU",
        department: "COGS",
        grantDate: "2026-01-01",
        vestingStartDate: "2026-01-01",
        sharesGranted: 40000,
        strikePrice: 0,
        grantDateFmv: 8.5,
        expectedTermYears: 3.0,
        contractualTermYears: 10,
        volatility: 0.55,
        riskFreeRate: 0.042,
        dividendYield: 0.01,
        vestingSchedule: "3yr_annual",
        vestingMonths: 36,
        cliffMonths: 12,
        terminationDate: null,
        sharesExercised: 13333,
        exerciseDate: "2026-12-31",
        exerciseFmv: 12.5,
      },
    ],
  },
  {
    id: "pre_ipo_rsu_double_trigger",
    name: "Pre-IPO RSU Double-Trigger Readiness",
    shortLabel: "Pre-IPO RSU Readiness",
    tagline:
      "Late-stage Series D pre-IPO mix of double-trigger RSUs ($18.50 FMV) and executive NSOs; toggle liquidity-event probability to model S-1 catch-up expense.",
    assumptions: {
      companyName: "Meridian BioCloud Corp. (Pre-IPO)",
      reportingYear: 2026,
      asOfDate: "2026-12-31",
      currentFmv: 22.0,
      amortizationMethod: "graded_ifrs2",
      forfeiturePolicy: "actual_as_occurred",
      estimatedForfeitureRate: 0.05,
      statutoryTaxRate: 0.26,
      erpSystem: "netsuite",
      rsuLiquidityProbable: false,
    },
    grants: [
      {
        id: "ipo-01",
        grantNumber: "RSU-2025-501",
        granteeName: "Chief Technology Officer (Double-Trigger RSU)",
        awardType: "RSU",
        department: "RD",
        grantDate: "2025-01-01",
        vestingStartDate: "2025-01-01",
        sharesGranted: 120000,
        strikePrice: 0,
        grantDateFmv: 16.5,
        expectedTermYears: 4.0,
        contractualTermYears: 10,
        volatility: 0.52,
        riskFreeRate: 0.043,
        dividendYield: 0,
        vestingSchedule: "4yr_1yr_cliff",
        vestingMonths: 48,
        cliffMonths: 12,
        terminationDate: null,
        sharesExercised: 0,
        exerciseDate: null,
        exerciseFmv: null,
      },
      {
        id: "ipo-02",
        grantNumber: "RSU-2026-502",
        granteeName: "SVP Global Sales (Double-Trigger RSU)",
        awardType: "RSU",
        department: "SM",
        grantDate: "2026-01-01",
        vestingStartDate: "2026-01-01",
        sharesGranted: 85000,
        strikePrice: 0,
        grantDateFmv: 18.5,
        expectedTermYears: 4.0,
        contractualTermYears: 10,
        volatility: 0.52,
        riskFreeRate: 0.043,
        dividendYield: 0,
        vestingSchedule: "4yr_1yr_cliff",
        vestingMonths: 48,
        cliffMonths: 12,
        terminationDate: null,
        sharesExercised: 0,
        exerciseDate: null,
        exerciseFmv: null,
      },
      {
        id: "ipo-03",
        grantNumber: "OPT-2024-503",
        granteeName: "Chief Financial Officer (NSO)",
        awardType: "NSO",
        department: "GA",
        grantDate: "2024-06-01",
        vestingStartDate: "2024-06-01",
        sharesGranted: 110000,
        strikePrice: 12.0,
        grantDateFmv: 12.0,
        expectedTermYears: 6.08,
        contractualTermYears: 10,
        volatility: 0.54,
        riskFreeRate: 0.043,
        dividendYield: 0,
        vestingSchedule: "4yr_1yr_cliff",
        vestingMonths: 48,
        cliffMonths: 12,
        terminationDate: null,
        sharesExercised: 20000,
        exerciseDate: "2026-10-15",
        exerciseFmv: 22.0,
      },
      {
        id: "ipo-04",
        grantNumber: "OPT-2025-504",
        granteeName: "VP Clinical Infrastructure (ISO)",
        awardType: "ISO",
        department: "COGS",
        grantDate: "2025-04-01",
        vestingStartDate: "2025-04-01",
        sharesGranted: 65000,
        strikePrice: 16.5,
        grantDateFmv: 16.5,
        expectedTermYears: 6.08,
        contractualTermYears: 10,
        volatility: 0.52,
        riskFreeRate: 0.043,
        dividendYield: 0,
        vestingSchedule: "4yr_1yr_cliff",
        vestingMonths: 48,
        cliffMonths: 12,
        terminationDate: null,
        sharesExercised: 0,
        exerciseDate: null,
        exerciseFmv: null,
      },
    ],
  },
];

export function getPresetById(id) {
  return ASC718_PRESETS.find((p) => p.id === id) || ASC718_PRESETS[0];
}

export const SAMPLE_GRANTS_CSV = `grant_number,grantee_name,award_type,department,grant_date,vesting_start,shares_granted,strike_price,grant_date_fmv,expected_term,volatility,risk_free_rate,vesting_schedule,termination_date,shares_exercised
OPT-2026-201,VP Engineering,ISO,RD,2026-01-15,2026-01-01,100000,4.50,4.50,6.08,62%,4.30%,4yr_1yr_cliff,,0
OPT-2026-202,Head of Sales,NSO,SM,2026-02-01,2026-02-01,75000,4.50,4.50,6.08,62%,4.30%,4yr_1yr_cliff,,0
RSU-2026-203,Chief Product Officer,RSU,RD,2026-01-01,2026-01-01,40000,0,4.50,4.00,62%,4.30%,4yr_annual,,10000
OPT-2026-204,Account Executive (Termed),NSO,SM,2026-01-01,2026-01-01,30000,4.50,4.50,6.08,62%,4.30%,4yr_1yr_cliff,2026-08-31,0`;
