import {
  ERP_LABELS,
  computeSensitivityMatrix,
  formatCents,
  formatDollars,
  formatInt,
  formatPct,
  formatSignedCents,
} from "./engine.mjs";

function csvEscape(val) {
  const s = String(val ?? "");
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function formatStandaloneBsmMarkdown(input, bsm, matrix, sab107Meta = null) {
  const lines = [];
  lines.push("# Black-Scholes-Merton (BSM) Option Valuation & Sensitivity Matrix");
  lines.push("");
  lines.push(
    `- **Inputs:** 409A FMV (\`S\`) **${formatDollars(input.spotPrice, 4)}** | Strike (\`K\`) **${formatDollars(input.strikePrice, 4)}** | Expected Term (\`T\`) **${input.expectedTermYears.toFixed(4)} yrs** | Volatility (\`sigma\`) **${formatPct(input.volatility, 2)}** | Risk-Free (\`r\`) **${formatPct(input.riskFreeRate, 2)}** | Dividend Yield (\`q\`) **${formatPct(input.dividendYield, 2)}**`
  );
  if (sab107Meta) {
    lines.push(
      `- **SEC SAB 107 / 110 Simplified Expected Term:** **${sab107Meta.expectedTerm.toFixed(4)} yrs** (Schedule \`${sab107Meta.schedule}\`, ${sab107Meta.contractualTermYears}-yr contractual life)`
    );
  }
  lines.push("");
  lines.push("| Metric | Value | Notes |");
  lines.push("| --- | ---: | --- |");
  lines.push(
    `| **Grant-Date Fair Value (Call)** | **${formatDollars(bsm.fairValuePerShare, 6)}** | Rounded: **${formatDollars(bsm.fairValuePerShare, 2)}/sh** |`
  );
  lines.push(
    `| Intrinsic Value (\`max(0, S - K)\`) | ${formatDollars(bsm.intrinsicValuePerShare, 4)} | Time Value: ${formatDollars(bsm.timeValuePerShare, 4)} |`
  );
  lines.push(`| \`d1\` / \`N(d1)\` | ${bsm.d1.toFixed(6)} | \`N(d1)\` = **${bsm.nd1.toFixed(6)}** |`);
  lines.push(`| \`d2\` / \`N(d2)\` | ${bsm.d2.toFixed(6)} | \`N(d2)\` = **${bsm.nd2.toFixed(6)}** |`);
  lines.push(`| **Delta** | ${bsm.delta.toFixed(4)} | Change per +$1.00 FMV move |`);
  lines.push(`| **Vega (per +1% vol)** | ${formatDollars(bsm.vega, 4)} | Change per +100 bps volatility |`);
  lines.push(
    `| **Theta (per day)** | ${formatDollars(bsm.theta, 4)} | Annual: ${formatDollars(bsm.theta * 365, 4)}/yr |`
  );

  if (matrix) {
    lines.push("");
    lines.push("## 5x5 BSM Sensitivity Matrix (Volatility vs. Expected Term)");
    lines.push("");
    const header = [
      "Vol \\\\ Term",
      ...matrix.terms.map((t) => `${t.toFixed(2)} yrs`),
    ];
    lines.push(`| ${header.join(" | ")} |`);
    lines.push(`| --- | ${matrix.terms.map(() => "---:").join(" | ")} |`);
    for (let r = 0; r < matrix.volatilities.length; r++) {
      const volLabel = formatPct(matrix.volatilities[r], 1);
      const cells = matrix.rows[r].map((c) => formatDollars(c.fairValue, 4));
      lines.push(`| **${volLabel}** | ${cells.join(" | ")} |`);
    }
  }

  return lines.join("\n");
}

export function formatStandaloneBsmCsv(matrix) {
  const header = [
    "Volatility",
    ...matrix.terms.map((t) => `Term_${t.toFixed(2)}y`),
  ];
  const rows = [header.join(",")];
  for (let r = 0; r < matrix.volatilities.length; r++) {
    rows.push(
      [
        formatPct(matrix.volatilities[r], 2),
        ...matrix.rows[r].map((c) => c.fairValue.toFixed(6)),
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  return rows.join("\n");
}

export function formatBsmGrantsMarkdown(result) {
  const { assumptions, grants, totals } = result;
  const methodLabel =
    assumptions.amortizationMethod === "graded_ifrs2"
      ? "IFRS 2 / FIN 28 Graded (Accelerated)"
      : "ASC 718 Straight-Line";
  const forfLabel =
    assumptions.forfeiturePolicy === "estimated_rate"
      ? `Estimated Rate (${formatPct(assumptions.estimatedForfeitureRate, 1)})`
      : "Actual-as-Occurred (ASU 2016-09)";

  const lines = [];
  lines.push(
    `# ASC 718 / IFRS 2 Grant Valuation & BSM Summary — ${assumptions.companyName}`
  );
  lines.push("");
  lines.push(
    `- **Reporting Period:** FY ${assumptions.reportingYear} (As of \`${assumptions.asOfDate}\`) | **Current 409A FMV:** **${formatDollars(assumptions.currentFmv, 2)}** | **Grants:** ${grants.length}`
  );
  lines.push(
    `- **Policy Elections:** Amortization **${methodLabel}** | Forfeitures **${forfLabel}** | Statutory Tax **${formatPct(assumptions.statutoryTaxRate, 1)}** | Double-Trigger RSU Probable: **${assumptions.rsuLiquidityProbable ? "YES" : "NO (Deferred)"}**`
  );
  lines.push(
    `- **Portfolio Totals:** Gross GDFV **${formatCents(totals.grossGrantFairValueCents)}** | Net GDFV **${formatCents(totals.netGrantFairValueCents)}** | WAGDFV **${formatDollars(totals.weightedAvgGrantFairValue, 4)}** | Options WAEP **${formatDollars(totals.weightedAvgExercisePriceOptions, 2)}**`
  );
  lines.push("");
  lines.push(
    "| Grant # | Grantee | Type | Dept | Shares | Strike | 409A FMV | Term (SAB107) | Vol | Unit FV | Delta | Vega/+1% | Gross FV | Net FV | Status |"
  );
  lines.push(
    "| --- | --- | :---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |"
  );

  for (const g of grants) {
    const inp = g.input;
    const status = inp.terminationDate
      ? `Term ${inp.terminationDate}`
      : g.exercisedSharesAsOf > 0
      ? `Ex ${formatInt(g.exercisedSharesAsOf)}`
      : "Active";
    lines.push(
      `| ${inp.grantNumber} | ${inp.granteeName} | ${inp.awardType} | ${inp.department} | ${formatInt(inp.sharesGranted)} | ${formatDollars(inp.strikePrice, 2)} | ${formatDollars(inp.grantDateFmv, 2)} | ${inp.expectedTermYears.toFixed(2)}y (${g.sab107ExpectedTerm.toFixed(2)}y) | ${formatPct(inp.volatility, 0)} | ${formatDollars(g.unitFairValue, 4)} | ${g.bsm.delta.toFixed(3)} | ${formatDollars(g.bsm.vega, 4)} | ${formatCents(g.grossGrantFairValueCents)} | ${formatCents(g.netGrantFairValueCents)} | ${status} |`
    );
  }

  lines.push(
    `| **TOTAL** | **${grants.length} Grants** | — | — | **${formatInt(totals.totalSharesGranted)}** | **${formatDollars(totals.weightedAvgExercisePriceOptions, 2)}** | — | — | — | **${formatDollars(totals.weightedAvgGrantFairValue, 4)}** | — | — | **${formatCents(totals.grossGrantFairValueCents)}** | **${formatCents(totals.netGrantFairValueCents)}** | **${formatInt(totals.totalSharesForfeited)} Forf.** |`
  );

  // Add 5x5 Sensitivity Matrix for first option grant if present
  const firstOpt = grants.find((g) => g.input.awardType !== "RSU");
  if (firstOpt) {
    const mat = computeSensitivityMatrix({
      spotPrice: firstOpt.input.grantDateFmv,
      strikePrice: firstOpt.input.strikePrice,
      expectedTermYears: firstOpt.input.expectedTermYears,
      volatility: firstOpt.input.volatility,
      riskFreeRate: firstOpt.input.riskFreeRate,
      dividendYield: firstOpt.input.dividendYield,
    });
    lines.push("");
    lines.push(
      `## BSM Sensitivity Matrix — ${firstOpt.input.grantNumber} (${firstOpt.input.granteeName}, S=${formatDollars(firstOpt.input.grantDateFmv, 2)}, K=${formatDollars(firstOpt.input.strikePrice, 2)}, r=${formatPct(firstOpt.input.riskFreeRate, 2)})`
    );
    lines.push("");
    const header = ["Vol \\\\ Term", ...mat.terms.map((t) => `${t.toFixed(2)}y`)];
    lines.push(`| ${header.join(" | ")} |`);
    lines.push(`| --- | ${mat.terms.map(() => "---:").join(" | ")} |`);
    for (let r = 0; r < mat.volatilities.length; r++) {
      lines.push(
        `| **${formatPct(mat.volatilities[r], 1)}** | ${mat.rows[r].map((c) => formatDollars(c.fairValue, 4)).join(" | ")} |`
      );
    }
  }

  return lines.join("\n");
}

export function formatBsmGrantsCsv(result) {
  const header = [
    "Grant Number",
    "Grantee",
    "Award Type",
    "Department",
    "Grant Date",
    "Vesting Start",
    "Schedule",
    "Shares Granted",
    "Strike Price",
    "Grant Date FMV",
    "Expected Term",
    "SAB 107 Term",
    "Volatility",
    "Risk Free Rate",
    "Dividend Yield",
    "Unit Fair Value",
    "d1",
    "d2",
    "N(d1)",
    "N(d2)",
    "Delta",
    "Vega (+1%)",
    "Theta (Daily)",
    "Gross FV",
    "Net FV",
    "Forfeited Shares",
    "Vested Shares",
    "Exercised Shares",
    "Outstanding Shares",
    "YTD Expense",
    "Cumulative Expense",
    "Unrecognized SBC",
    "Tie-Out Drift",
  ];
  const rows = [header.join(",")];
  for (const g of result.grants) {
    const inp = g.input;
    rows.push(
      [
        inp.grantNumber,
        inp.granteeName,
        inp.awardType,
        inp.department,
        inp.grantDate,
        inp.vestingStartDate,
        inp.vestingSchedule,
        inp.sharesGranted,
        inp.strikePrice.toFixed(4),
        inp.grantDateFmv.toFixed(4),
        inp.expectedTermYears.toFixed(4),
        g.sab107ExpectedTerm.toFixed(4),
        inp.volatility.toFixed(4),
        inp.riskFreeRate.toFixed(4),
        inp.dividendYield.toFixed(4),
        g.unitFairValue.toFixed(6),
        g.bsm.d1.toFixed(6),
        g.bsm.d2.toFixed(6),
        g.bsm.nd1.toFixed(6),
        g.bsm.nd2.toFixed(6),
        g.bsm.delta.toFixed(6),
        g.bsm.vega.toFixed(6),
        g.bsm.theta.toFixed(6),
        (g.grossGrantFairValueCents / 100).toFixed(2),
        (g.netGrantFairValueCents / 100).toFixed(2),
        g.forfeitedShares,
        g.vestedSharesAsOf,
        g.exercisedSharesAsOf,
        g.outstandingSharesAsOf,
        (g.ytdExpenseCents / 100).toFixed(2),
        (g.cumulativeExpenseAsOfCents / 100).toFixed(2),
        (g.remainingUnrecognizedCents / 100).toFixed(2),
        (g.tieOutDiffCents / 100).toFixed(2),
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  return rows.join("\n");
}

export function formatWaterfallMarkdown(result) {
  const { assumptions, totals, waterfallMonths, straightLineVsGradedComparison } =
    result;
  const methodLabel =
    assumptions.amortizationMethod === "graded_ifrs2"
      ? "IFRS 2 / FIN 28 Graded (Accelerated)"
      : "ASC 718 Straight-Line";

  const lines = [];
  lines.push(
    `# ASC 718 / IFRS 2 SBC Amortization Waterfall — ${assumptions.companyName}`
  );
  lines.push("");
  lines.push(
    `- **Active Method:** **${methodLabel}** | **Reporting Year:** FY ${assumptions.reportingYear} (As of \`${assumptions.asOfDate}\`)`
  );
  lines.push(
    `- **Exact \`$0.00\` Tie-Out Verification:** Net GDFV **${formatCents(totals.netGrantFairValueCents)}** === Cumulative Expense **${formatCents(totals.cumulativeExpenseAsOfCents)}** + Unrecognized SBC **${formatCents(totals.remainingUnrecognizedCents)}** | Drift: **${formatCents(totals.tieOutDiffCents)}** (${totals.tieOutDiffCents === 0 ? "VERIFIED" : "DRIFT"})`
  );
  lines.push(
    `- **FY ${assumptions.reportingYear} YTD Expense:** **${formatCents(totals.ytdExpenseCents)}** (Prior Periods: ${formatCents(totals.priorPeriodsExpenseCents)} | Forfeiture True-Up Reversals: ${formatCents(totals.forfeitureTrueUpCents)})`
  );
  lines.push(
    `- **Straight-Line vs. IFRS 2 Graded (FY ${assumptions.reportingYear}):** Straight-Line **${formatCents(straightLineVsGradedComparison.straightLineYtdCents)}** vs. Graded **${formatCents(straightLineVsGradedComparison.gradedYtdCents)}** | Front-Load Delta: **${formatSignedCents(straightLineVsGradedComparison.frontLoadDeltaCents)}** (${straightLineVsGradedComparison.frontLoadPct >= 0 ? "+" : ""}${straightLineVsGradedComparison.frontLoadPct.toFixed(1)}%)`
  );
  lines.push("");

  const fyPrefix = `${assumptions.reportingYear}-`;
  const fyMonths = waterfallMonths.filter((m) => m.monthKey.startsWith(fyPrefix));

  lines.push(`## FY ${assumptions.reportingYear} Monthly Department Expense Waterfall`);
  lines.push("");
  lines.push(
    "| Month | R&D (`6150`) | S&M (`6250`) | G&A (`6350`) | COGS (`5150`) | Forf. True-Up | Total Monthly SBC | Cumulative SBC | Remaining Unrec. |"
  );
  lines.push("| :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");

  for (const m of fyMonths) {
    lines.push(
      `| ${m.monthKey} | ${formatCents(m.rdCents)} | ${formatCents(m.smCents)} | ${formatCents(m.gaCents)} | ${formatCents(m.cogsCents)} | ${formatCents(m.forfeitureTrueUpCents, true)} | **${formatCents(m.totalExpenseCents)}** | ${formatCents(m.cumulativeExpenseCents)} | ${formatCents(m.remainingUnrecognizedCents)} |`
    );
  }

  lines.push(
    `| **FY ${assumptions.reportingYear} YTD** | **${formatCents(totals.ytdRdCents)}** | **${formatCents(totals.ytdSmCents)}** | **${formatCents(totals.ytdGaCents)}** | **${formatCents(totals.ytdCogsCents)}** | **${formatCents(totals.forfeitureTrueUpCents, true)}** | **${formatCents(totals.ytdExpenseCents)}** | **${formatCents(totals.cumulativeExpenseAsOfCents)}** | **${formatCents(totals.remainingUnrecognizedCents)}** |`
  );

  // Annual Rollup across all years in the schedule
  const yearBuckets = new Map();
  for (const m of waterfallMonths) {
    const yr = m.monthKey.slice(0, 4);
    if (!yearBuckets.has(yr)) {
      yearBuckets.set(yr, { rd: 0, sm: 0, ga: 0, cogs: 0, forf: 0, total: 0 });
    }
    const b = yearBuckets.get(yr);
    b.rd += m.rdCents;
    b.sm += m.smCents;
    b.ga += m.gaCents;
    b.cogs += m.cogsCents;
    b.forf += m.forfeitureTrueUpCents;
    b.total += m.totalExpenseCents;
  }

  lines.push("");
  lines.push("## Multi-Year Annual Amortization Schedule");
  lines.push("");
  lines.push(
    "| Fiscal Year | R&D | S&M | G&A | COGS | Forfeiture Reversals | Total Annual SBC |"
  );
  lines.push("| :---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  let grandTotal = 0;
  for (const [yr, b] of Array.from(yearBuckets.entries()).sort()) {
    grandTotal += b.total;
    lines.push(
      `| FY ${yr} | ${formatCents(b.rd)} | ${formatCents(b.sm)} | ${formatCents(b.ga)} | ${formatCents(b.cogs)} | ${formatCents(b.forf, true)} | **${formatCents(b.total)}** |`
    );
  }
  lines.push(
    `| **LIFETIME** | — | — | — | — | — | **${formatCents(grandTotal)}** |`
  );

  return lines.join("\n");
}

export function formatWaterfallCsv(result) {
  const header = [
    "Month",
    "RD",
    "SM",
    "GA",
    "COGS",
    "Forfeiture True-Up",
    "Total Monthly SBC",
    "Cumulative SBC",
    "Remaining Unrecognized SBC",
  ];
  const rows = [header.join(",")];
  for (const m of result.waterfallMonths) {
    rows.push(
      [
        m.monthKey,
        (m.rdCents / 100).toFixed(2),
        (m.smCents / 100).toFixed(2),
        (m.gaCents / 100).toFixed(2),
        (m.cogsCents / 100).toFixed(2),
        (m.forfeitureTrueUpCents / 100).toFixed(2),
        (m.totalExpenseCents / 100).toFixed(2),
        (m.cumulativeExpenseCents / 100).toFixed(2),
        (m.remainingUnrecognizedCents / 100).toFixed(2),
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  return rows.join("\n");
}

export function formatFootnoteMarkdown(result) {
  const { assumptions, totals, optionsRollforward, rsuRollforward } = result;
  const lines = [];
  lines.push(
    `# ASC 718-10-50-2 Audit Footnote Rollforward — ${assumptions.companyName}`
  );
  lines.push("");
  lines.push(
    `- **Reporting Date:** \`${assumptions.asOfDate}\` (FY ${assumptions.reportingYear}) | **Period-End 409A FMV:** **${formatDollars(assumptions.currentFmv, 2)}**`
  );
  lines.push(
    `- **ASC 718-10-50-2(i) Unrecognized Compensation Cost:** **${formatCents(totals.remainingUnrecognizedCents)}**, expected to be recognized over a Weighted-Average Remaining Recognition Period (**WARRP**) of **${totals.weightedAvgRemainingRecognitionYears.toFixed(2)} years**.`
  );
  lines.push(
    `- **FY ${assumptions.reportingYear} Supplemental Disclosures:** Total Fair Value of Shares Vested **${formatCents(totals.ytdVestedFairValueCents)}** | Aggregate Intrinsic Value of Options/RSUs Exercised/Released **${formatCents(totals.ytdExercisedIntrinsicValueCents)}** | Period-End Aggregate Intrinsic Value **${formatCents(totals.aggregateIntrinsicValueCents)}**`
  );

  lines.push("");
  lines.push("## Stock Option Activity Rollforward (ISO & NSO)");
  lines.push("");
  lines.push(
    "| Option Activity | Shares | WAEP | WAGDFV | WARCL (yrs) | Aggregate Intrinsic Value |"
  );
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: |");
  for (const r of optionsRollforward) {
    lines.push(
      `| ${r.label} | ${formatInt(r.shares)} | ${formatDollars(r.weightedAvgExercisePrice, 2)} | ${formatDollars(r.weightedAvgGrantFairValue, 2)} | ${r.weightedAvgRemainingTermYears.toFixed(2)} | ${formatCents(r.aggregateIntrinsicValueCents)} |`
    );
  }

  lines.push("");
  lines.push("## Restricted Stock Unit (RSU) Activity Rollforward");
  lines.push("");
  lines.push(
    "| RSU Activity | Shares | WAGDFV | Remaining Term (yrs) | Aggregate Fair Value |"
  );
  lines.push("| --- | ---: | ---: | ---: | ---: |");
  for (const r of rsuRollforward) {
    lines.push(
      `| ${r.label} | ${formatInt(r.shares)} | ${formatDollars(r.weightedAvgGrantFairValue, 2)} | ${r.weightedAvgRemainingTermYears.toFixed(2)} | ${formatCents(r.aggregateIntrinsicValueCents)} |`
    );
  }

  return lines.join("\n");
}

export function formatFootnoteCsv(result) {
  const header = [
    "Award Group",
    "Activity Row",
    "Shares",
    "WAEP",
    "WAGDFV",
    "WARCL_Years",
    "Aggregate Intrinsic Value",
  ];
  const rows = [header.join(",")];
  for (const r of result.optionsRollforward) {
    rows.push(
      [
        "Options",
        r.label,
        r.shares,
        r.weightedAvgExercisePrice.toFixed(2),
        r.weightedAvgGrantFairValue.toFixed(2),
        r.weightedAvgRemainingTermYears.toFixed(2),
        (r.aggregateIntrinsicValueCents / 100).toFixed(2),
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  for (const r of result.rsuRollforward) {
    rows.push(
      [
        "RSU",
        r.label,
        r.shares,
        r.weightedAvgExercisePrice.toFixed(2),
        r.weightedAvgGrantFairValue.toFixed(2),
        r.weightedAvgRemainingTermYears.toFixed(2),
        (r.aggregateIntrinsicValueCents / 100).toFixed(2),
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  return rows.join("\n");
}

function renderJeBlockMarkdown(je) {
  const lines = [];
  lines.push(`## ${je.periodLabel} — ${je.description}`);
  lines.push("");
  lines.push(
    `- **Entry Date:** \`${je.entryDate}\` | **Balanced:** **${je.isBalanced ? "YES" : "NO"}** (Drift **${formatCents(je.totalDebitCents - je.totalCreditCents)}**)`
  );
  lines.push("");
  if (je.lines.length === 0) {
    lines.push("_No non-zero journal entry lines required for this period._");
    return lines.join("\n");
  }
  lines.push("| Account | Account Name | Dept / Group | Debit (DR) | Credit (CR) | Memo |");
  lines.push("| --- | --- | :---: | ---: | ---: | --- |");
  for (const l of je.lines) {
    lines.push(
      `| \`${l.accountCode}\` | ${l.accountName} | ${l.department} | ${l.debitCents > 0 ? formatCents(l.debitCents) : ""} | ${l.creditCents > 0 ? formatCents(l.creditCents) : ""} | ${l.memo} |`
    );
  }
  lines.push(
    `| **TOTAL** | **Balanced: ${je.isBalanced ? "YES" : "NO"}** | — | **${formatCents(je.totalDebitCents)}** | **${formatCents(je.totalCreditCents)}** | — |`
  );
  return lines.join("\n");
}

export function formatJournalsMarkdown(result, includeMonthly = false) {
  const {
    assumptions,
    totals,
    annualJournalEntry,
    monthlyJournalEntries,
    taxJournalEntry,
  } = result;
  const erpLabel = ERP_LABELS[assumptions.erpSystem] || assumptions.erpSystem;
  const allMonthlyBalanced = monthlyJournalEntries.every((m) => m.isBalanced);

  const lines = [];
  lines.push(
    `# Balanced Stock-Based Compensation & Tax/DTA Journal Entries — ${assumptions.companyName}`
  );
  lines.push("");
  lines.push(
    `- **ERP Account Mapping:** ${erpLabel} (\`${assumptions.erpSystem}\`) | **Reporting Year:** FY ${assumptions.reportingYear} | **Statutory Tax Rate:** ${formatPct(assumptions.statutoryTaxRate, 1)}`
  );
  lines.push(
    `- **Balance Verification:** Annual SBC JE **${annualJournalEntry.isBalanced ? "BALANCED ($0.00)" : "UNBALANCED"}** | Tax/DTA JE **${taxJournalEntry.isBalanced ? "BALANCED ($0.00)" : "UNBALANCED"}** | Monthly JEs (${monthlyJournalEntries.length}): **${allMonthlyBalanced ? "ALL BALANCED ($0.00)" : "UNBALANCED"}**`
  );
  lines.push(
    `- **ASC 718-740 & ASU 2016-09 Tax Summary:** Cumulative NSO/RSU DTA **${formatCents(totals.totalCumulativeDtaCents)}** | FY ${assumptions.reportingYear} DTA Benefit **${formatCents(totals.totalYtdDtaBenefitCents)}** | Excess Tax Windfall/(Shortfall) to P&L **${formatSignedCents(totals.totalExcessTaxWindfallCents)}** | ISO Permanent Diff. (No DTA) **${formatCents(totals.isoPermanentDiffCents)}**`
  );
  lines.push("");
  lines.push(renderJeBlockMarkdown(annualJournalEntry));
  lines.push("");
  lines.push(renderJeBlockMarkdown(taxJournalEntry));

  if (includeMonthly && monthlyJournalEntries.length > 0) {
    lines.push("");
    lines.push(`# Monthly SBC Journal Entries (FY ${assumptions.reportingYear})`);
    for (const mje of monthlyJournalEntries) {
      lines.push("");
      lines.push(renderJeBlockMarkdown(mje));
    }
  }

  return lines.join("\n");
}

export function formatJournalsCsv(result, includeMonthly = false) {
  const header = [
    "Period",
    "Entry Date",
    "Description",
    "Account Code",
    "Account Name",
    "Department",
    "Debit",
    "Credit",
    "Memo",
  ];
  const rows = [header.join(",")];
  const blocks = [result.annualJournalEntry, result.taxJournalEntry];
  if (includeMonthly) {
    blocks.push(...result.monthlyJournalEntries);
  }
  for (const je of blocks) {
    for (const l of je.lines) {
      rows.push(
        [
          je.periodLabel,
          je.entryDate,
          je.description,
          l.accountCode,
          l.accountName,
          l.department,
          (l.debitCents / 100).toFixed(2),
          (l.creditCents / 100).toFixed(2),
          l.memo,
        ]
          .map(csvEscape)
          .join(",")
      );
    }
  }
  return rows.join("\n");
}

export function formatFullReportMarkdown(result, includeMonthly = false) {
  return [
    formatBsmGrantsMarkdown(result),
    "",
    "---",
    "",
    formatWaterfallMarkdown(result),
    "",
    "---",
    "",
    formatFootnoteMarkdown(result),
    "",
    "---",
    "",
    formatJournalsMarkdown(result, includeMonthly),
  ].join("\n");
}
