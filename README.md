# asc718-ifrs2-black-scholes-sbc-cli

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js >= 18](https://img.shields.io/badge/Node.js-%3E%3D18-339933.svg)](https://nodejs.org/)
[![Zero Dependencies](https://img.shields.io/badge/Dependencies-0-brightgreen.svg)](package.json)
[![Tests: 41 Passing](https://img.shields.io/badge/Tests-41%20passing-brightgreen.svg)](test/engine.test.mjs)

A zero-dependency, 100% offline Node.js CLI & ESM library (`asc718`) for startup CFOs, controllers, technical accountants, and equity administrators modeling **ASC 718 & IFRS 2 Stock-Based Compensation**, **Black-Scholes-Merton (BSM) Fair Value & Option Greeks**, **SEC SAB 107/110 Simplified Expected Term**, **Straight-Line vs. IFRS 2 / FIN 28 Graded Amortization Waterfalls**, **ASC 718-10-50-2 Audit Footnote Rollforwards**, and **Balanced `$0.00` Department SBC & ASC 718-740 DTA / Tax Windfall Journal Entries** — with **zero cap tables, 409A valuations, or executive option grants ever leaving your machine**:

1. **Black-Scholes-Merton (BSM) Fair Value, Greeks & SEC SAB 107/110 Expected Term:** Abramowitz & Stegun `erf(x)` / standard normal CDF `N(d1)`, `N(d2)` accurate to `< 1e-7`, `Delta`, `Vega` (per `+1%` vol), `Theta` (daily/annual), continuous dividend yield `q`, automatic **SEC SAB 107/110 Simplified Expected Term** (`6.0781` yrs for 4yr/1yr cliff, `6.25` yrs for 4yr annual), RSU Grant-Date Fair Value, and 5×5 Volatility × Term **Sensitivity Matrix**.
2. **ASC 718 Straight-Line vs. IFRS 2 / FIN 28 Graded Integer-Cent Waterfall (`$0.00` Tie-Out):** Deterministic integer-cent monthly/annual attribution across `R&D`, `S&M`, `G&A`, and `COGS` with the ASC 718-10-35-8 vested floor, exact **`$0.00` tie-out** (`Net GDFV === Cumulative Expense + Unrecognized SBC`), **ASU 2016-09** Actual-as-Occurred vs. Estimated Forfeiture Rate true-up reversals, and double-trigger RSU liquidity-event deferral.
3. **ASC 718-10-50-2 Audit Footnote Rollforward:** Automated Beginning + Granted − Exercised/Released − Forfeited === Ending tables for both **Stock Options (ISO & NSO)** and **RSUs**, including `WAEP`, `WAGDFV`, `WARCL`, Aggregate Intrinsic Value, and ASC 718-10-50-2(i) Unrecognized SBC & Weighted-Average Remaining Recognition Period (`WARRP`).
4. **Balanced `$0.00` Department SBC & ASC 718-740 / ASU 2016-09 Tax Journal Entries:** Generates strictly balanced (`DR === CR`, `$0.00` drift) Annual & Monthly Department SBC entries (`DR 6150 R&D / 6250 S&M / 6350 G&A / 5150 COGS / CR 3200 APIC`) plus NSO/RSU **Deferred Tax Asset (DTA)** and **P&L Excess Tax Windfall / (Shortfall)** entries (excluding ISOs as permanent differences) across **QuickBooks Online (`qbo`)**, **NetSuite (`netsuite`)**, and **Xero (`xero`)** account maps.
5. **Audit & CI Guardrails:** Built-in `--fail-on-unbalanced-je` and `--fail-on-tax-shortfall` flags exit with code `2` on ledger drift or P&L tax shortfall, plus JSON, Markdown, and ERP-importable CSV outputs.

> **Prefer an interactive browser-local ASC 718 & IFRS 2 Stock Compensation Workbench with live BSM modeling, 5×5 sensitivity heatmaps, Straight-Line vs. IFRS 2 Graded waterfalls, audit footnote tables, and Excel (`.xlsx`) / PDF audit workpapers (zero cap table or 409A data uploaded to any server)?**
> Use **[StockCompASC718 (`https://asc718.hanzilla.co`)](https://asc718.hanzilla.co)** · Explore the full offline finance toolkit at **[tools.hanzilla.co (`https://tools.hanzilla.co`)](https://tools.hanzilla.co)**.

## Quickstart

Requires Node.js `>= 18.0.0` (zero runtime dependencies — no `npm install` needed).

```bash
# 1. Run built-in Series B SaaS 10-grant (~$2.37M gross FV) demo (full report)
node bin/cli.mjs --demo

# 2. Switch between ASC 718 Straight-Line and IFRS 2 / FIN 28 Graded amortization
node bin/cli.mjs --demo --method straight-line
node bin/cli.mjs --demo --method graded --json

# 3. Standalone Black-Scholes-Merton (BSM) & SEC SAB 107 Expected Term + 5x5 Sensitivity Matrix
node bin/cli.mjs bsm --spot 12 --strike 12 --schedule 4yr_annual --vol 65% --rf 4.25%

# 4. Run focused audit modules (Markdown, JSON, or CSV)
node bin/cli.mjs waterfall --demo --method graded --csv -o out/waterfall.csv
node bin/cli.mjs footnote --demo
node bin/cli.mjs je --demo --erp netsuite --monthly --csv -o out/sbc-je.csv

# 5. Load your own JSON workspace or import grants from CSV + run CI guardrails
node bin/cli.mjs --input samples/series-b-saas-audit-pack.json --fail-on-unbalanced-je
node bin/cli.mjs --demo --grants-csv samples/grants-import.csv --fail-on-unbalanced-je

# 6. Export starter JSON or CSV templates from any built-in preset
node bin/cli.mjs sample --preset ifrs2_graded_eu > my-grants.json
node bin/cli.mjs sample --preset series_b_saas --csv > my-grants.csv

# 7. Show all commands, options, and guardrails
node bin/cli.mjs --help
```

## Verified Example Output

### 1. Standalone BSM + SEC SAB 107/110 Expected Term (`asc718 bsm --spot 12 --strike 12 --schedule 4yr_annual --vol 65% --rf 4.25%`)

```markdown
# Black-Scholes-Merton (BSM) Option Valuation & Sensitivity Matrix

- **Inputs:** 409A FMV (`S`) **$12.0000** | Strike (`K`) **$12.0000** | Expected Term (`T`) **6.2500 yrs** | Volatility (`sigma`) **65.00%** | Risk-Free (`r`) **4.25%** | Dividend Yield (`q`) **0.00%**
- **SEC SAB 107 / 110 Simplified Expected Term:** **6.2500 yrs** (Schedule `4yr_annual`, 10-yr contractual life)

| Metric | Value | Notes |
| --- | ---: | --- |
| **Grant-Date Fair Value (Call)** | **$7.650272** | Rounded: **$7.65/sh** |
| Intrinsic Value (`max(0, S - K)`) | $0.0000 | Time Value: $7.6503 |
| `d1` / `N(d1)` | 0.975962 | `N(d1)` = **0.835458** |
| `d2` / `N(d2)` | -0.649038 | `N(d2)` = **0.258157** |
| **Delta** | 0.8355 | Change per +$1.00 FMV move |
| **Vega (per +1% vol)** | $0.0743 | Change per +100 bps volatility |
| **Theta (per day)** | -$0.0013 | Annual: -$0.4875/yr |
```

### 2. Integer-Cent Waterfall & Straight-Line vs. IFRS 2 Graded Comparison (`asc718 waterfall --demo`)

```markdown
# ASC 718 / IFRS 2 SBC Amortization Waterfall — CloudScale Analytics, Inc. (Series B)

- **Active Method:** **ASC 718 Straight-Line** | **Reporting Year:** FY 2026 (As of `2026-12-31`)
- **Exact `$0.00` Tie-Out Verification:** Net GDFV **$2,203,620.21** === Cumulative Expense **$889,729.31** + Unrecognized SBC **$1,313,890.90** | Drift: **$0.00** (VERIFIED)
- **FY 2026 YTD Expense:** **$506,493.68** (Prior Periods: $383,235.63 | Forfeiture True-Up Reversals: ($27,009.10))
- **Straight-Line vs. IFRS 2 Graded (FY 2026):** Straight-Line **$506,493.68** vs. Graded **$751,601.93** | Front-Load Delta: **+$245,108.25** (+48.4%)
```

### 3. ASC 718-10-50-2 Audit Footnote Rollforward (`asc718 footnote --demo`)

```markdown
- **ASC 718-10-50-2(i) Unrecognized Compensation Cost:** **$1,313,890.90**, expected to be recognized over a Weighted-Average Remaining Recognition Period (**WARRP**) of **2.67 years**.

| Option Activity | Shares | WAEP | WAGDFV | WARCL (yrs) | Aggregate Intrinsic Value |
| --- | ---: | ---: | ---: | ---: | ---: |
| Beginning Outstanding (Jan 1, 2026) | 590,000 | $3.34 | $2.07 | 8.67 | $2,393,500.00 |
| Granted in FY 2026 | 172,000 | $6.24 | $3.72 | 9.27 | $199,200.00 |
| Exercised | 67,000 | $2.78 | $1.73 | 0.00 | $291,800.00 |
| Forfeited / Cancelled | 45,000 | $6.00 | $3.60 | 0.00 | $0.00 |
| Ending Outstanding (2026-12-31) | 650,000 | $3.98 | $2.43 | 8.02 | $2,219,900.00 |
| Exercisable (2026-12-31) | 288,938 | $3.19 | $1.98 | 7.58 | $1,215,265.00 |
```

### 4. Balanced `$0.00` Department SBC & ASC 718-740 DTA / Tax Windfall JEs (`asc718 je --demo`)

```markdown
## FY 2026 — FY 2026 Stock-Based Compensation Expense & APIC Summary JE

| Account | Account Name | Dept / Group | Debit (DR) | Credit (CR) | Memo |
| --- | --- | :---: | ---: | ---: | --- |
| `6150` | R&D — Stock-Based Compensation | RD | $284,016.64 |  | FY 2026 ASC 718 / IFRS 2 SBC expense (RD) |
| `6250` | S&M — Stock-Based Compensation | SM | $54,802.75 |  | FY 2026 ASC 718 / IFRS 2 SBC expense (SM) |
| `6350` | G&A — Stock-Based Compensation | GA | $100,400.10 |  | FY 2026 ASC 718 / IFRS 2 SBC expense (GA) |
| `5150` | COGS — Stock-Based Compensation | COGS | $67,274.19 |  | FY 2026 ASC 718 / IFRS 2 SBC expense (COGS) |
| `3200` | Additional Paid-In Capital — Stock-Based Comp | APIC |  | $506,493.68 | FY 2026 APIC credit for stock-based compensation |
| **TOTAL** | **Balanced: YES** | — | **$506,493.68** | **$506,493.68** | — |

## FY 2026 Tax / DTA — FY 2026 ASC 718-740 DTA & ASU 2016-09 Excess Tax Windfall/Shortfall JE

| Account | Account Name | Dept / Group | Debit (DR) | Credit (CR) | Memo |
| --- | --- | :---: | ---: | ---: | --- |
| `1850` | Deferred Tax Asset — SBC (NSO/RSU) | TAX | $64,046.84 |  | FY 2026 NSO/RSU Deferred Tax Asset accrual (25.0%) |
| `8100` | Deferred Income Tax Benefit | TAX |  | $64,046.84 | FY 2026 Deferred Income Tax Benefit (ASC 718-740) |
| `1850` | Income Tax Payable / Cash Tax Reduction | TAX | $26,609.57 |  | ASU 2016-09 Excess Tax Benefit (Windfall) on NSO/RSU exercises |
| `8150` | Income Tax Provision — ASU 2016-09 Windfall | TAX |  | $26,609.57 | ASU 2016-09 Windfall recognized directly in Income Tax Provision |
| **TOTAL** | **Balanced: YES** | — | **$90,656.41** | **$90,656.41** | — |
```

## Programmatic ESM Library API

```js
import fs from "node:fs";
import {
  checkJournalEntriesBalanced,
  computeAsc718Portfolio,
  computeBlackScholesMerton,
  computeSab107SimplifiedTerm,
  computeSensitivityMatrix,
  normalizeAsc718Input,
} from "./src/engine.mjs";

// 1. Standalone BSM + SAB 107 Simplified Expected Term
const T = computeSab107SimplifiedTerm("4yr_annual", 48, 12, 10); // 6.25
const bsm = computeBlackScholesMerton({
  spotPrice: 12,
  strikePrice: 12,
  expectedTermYears: T,
  volatility: 0.65,
  riskFreeRate: 0.0425,
  dividendYield: 0,
});
const matrix = computeSensitivityMatrix({
  spotPrice: 12,
  strikePrice: 12,
  expectedTermYears: T,
  volatility: 0.65,
  riskFreeRate: 0.0425,
  dividendYield: 0,
});

// 2. Full Portfolio Valuation, Waterfall, Audit Rollforward & Balanced JEs
const raw = JSON.parse(
  fs.readFileSync("samples/series-b-saas-audit-pack.json", "utf8")
);
const { assumptions, grants } = normalizeAsc718Input(raw);
const result = computeAsc718Portfolio(grants, assumptions);

console.log({
  bsmFairValue: bsm.fairValuePerShare.toFixed(6), // "7.650272"
  matrixRows: matrix.rows.length,                 // 5
  ytdExpenseDollars: result.totals.ytdExpenseCents / 100, // 506493.68
  tieOutDiffCents: result.totals.tieOutDiffCents,         // 0
  allBalanced: checkJournalEntriesBalanced(result).allBalanced, // true
});
```

## Important Non-CPA, Non-Audit & Non-409A Valuation Disclaimer

`asc718-ifrs2-black-scholes-sbc-cli` is an **offline mathematical preparation and audit-readiness utility** — it is **not** a Certified Public Accountant (CPA), external audit firm, IRC §409A valuation provider, tax advisor, or legal counsel.

- Accounting for share-based payments under **FASB ASC 718**, **IFRS 2**, **ASC 718-740**, and **ASU 2016-09** requires professional judgment for award modifications, repricings, market-condition awards (Monte Carlo simulation), performance conditions, non-employee grants, early exercises with 83(b) elections, disqualifying ISO dispositions, IRC §162(m) limitations, and multi-jurisdiction payroll/tax withholding.
- Independent **IRC §409A** fair market valuations, peer-group volatility studies, and risk-free Treasury yield curve interpolations must be substantiated by qualified valuation specialists and reviewed by your external auditor before finalizing GAAP or IFRS financial statements.
- All records in `samples/` and built-in presets are 100% synthetic fictional test data.

## Running Tests

```bash
npm test
# or
node --test
```

## Related Tools

- **[StockCompASC718 Web Workbench (`https://asc718.hanzilla.co`)](https://asc718.hanzilla.co)** — Interactive 100% browser-local ASC 718 & IFRS 2 Black-Scholes-Merton calculator, Straight-Line vs. Graded waterfall, audit footnote rollforward, and Excel/PDF workpaper workbench.
- **[Hanzilla Offline Finance & Dev Tools (`https://tools.hanzilla.co`)](https://tools.hanzilla.co)** — Full directory of zero-upload local financial & engineering utilities.

## License

MIT — see [LICENSE](LICENSE).
