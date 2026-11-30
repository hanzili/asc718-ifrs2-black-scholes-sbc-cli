#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import {
  ASC718_PRESETS,
  ERP_LABELS,
  checkJournalEntriesBalanced,
  computeAsc718Portfolio,
  computeBlackScholesMerton,
  computeSab107SimplifiedTerm,
  computeSensitivityMatrix,
  getPresetById,
  grantsToCsv,
  normalizeAsc718Input,
  parseGrantsCsv,
} from "../src/engine.mjs";
import {
  formatBsmGrantsCsv,
  formatBsmGrantsMarkdown,
  formatFootnoteCsv,
  formatFootnoteMarkdown,
  formatFullReportMarkdown,
  formatJournalsCsv,
  formatJournalsMarkdown,
  formatStandaloneBsmCsv,
  formatStandaloneBsmMarkdown,
  formatWaterfallCsv,
  formatWaterfallMarkdown,
} from "../src/formatters.mjs";

const VERSION = "1.0.0";

function printHelp() {
  console.log(`asc718 v${VERSION}
Zero-dependency, 100% offline Node.js CLI & ESM library for ASC 718 & IFRS 2
Stock-Based Compensation: Black-Scholes-Merton (BSM) Fair Value & Greeks
(Delta/Vega/Theta, dividend yield q), SEC SAB 107/110 Simplified Expected Term,
RSU Grant-Date FV, 5x5 Sensitivity Matrix, ASC 718 Straight-Line vs. IFRS 2 /
FIN 28 Graded integer-cent waterfall ($0.00 tie-out), ASU 2016-09 forfeiture
true-ups, ASC 718-10-50-2 Audit Footnote Rollforward, and balanced $0.00
Department SBC & ASC 718-740 DTA / Tax Windfall journal entries.

USAGE:
  asc718 --demo [options]
  asc718 --input <file.json> [options]
  asc718 [command] [file.json] [options]

COMMANDS (optional; defaults to full report):
  report [file.json]     Full report: BSM Grants + Waterfall + Footnote + JEs
  bsm [file.json]        Standalone BSM calculator & 5x5 Sensitivity Matrix
                         (with --spot/--strike/--vol) OR portfolio BSM table
  waterfall [file.json]  Integer-cent monthly/annual SBC amortization waterfall
                         & Straight-Line vs. IFRS 2 Graded front-load comparison
  footnote [file.json]   ASC 718-10-50-2 Options & RSU Audit Footnote Rollforward
                         (WAEP, WAGDFV, WARCL, Aggregate Intrinsic Value, WARRP)
  je [file.json]         Balanced $0.00 Department SBC (6150/6250/6350/5150/3200)
                         + ASC 718-740 DTA & ASU 2016-09 Tax Windfall/Shortfall JEs
                         (alias: journals)
  sample                 Export built-in synthetic preset JSON (or CSV with --csv)

INPUT & POLICY OPTIONS:
  --demo                       Run built-in Series B SaaS 10-grant (~$2.45M) demo
  -i, --input <file.json>      Load equity grants & company assumptions JSON file
  --preset <id>                Built-in synthetic preset:
                               series_b_saas (default), seed_409a_pool,
                               ifrs2_graded_eu, pre_ipo_rsu_double_trigger
  --grants-csv <file.csv>      Override grants roster from CSV file
  --method <mode>              Amortization method: straight-line (default) or graded
                               (aliases: straight_line, graded_ifrs2, ifrs2)
  --forfeiture <policy>        ASU 2016-09 policy: actual (default) or estimated
  --forfeiture-rate <rate>     Estimated forfeiture rate (e.g. 0.08 or 8%)
  --erp <system>               ERP CoA mapping: qbo (default), netsuite, xero
  --fmv <dollars>              Override reporting-date 409A FMV per share
  --tax-rate <rate>            Override statutory tax rate (e.g. 0.25 or 25%)
  --rsu-liquidity-probable <bool>  Toggle double-trigger RSU expense recognition
  --monthly                    Include all 12 monthly SBC JEs in je/report output

STANDALONE BSM OPTIONS (with "bsm" command):
  --spot <dollars>             409A FMV / spot price (S)
  --strike <dollars>           Option strike / exercise price (K)
  --term <years>               Expected term in years (T); auto-solved via SAB 107 if omitted
  --schedule <type>            Vesting schedule for SAB 107 term: 4yr_1yr_cliff (default),
                               4yr_annual, 4yr_monthly, 3yr_annual
  --contractual-term <years>   Contractual option life for SAB 107 (default: 10)
  --vol <rate>                 Annualized peer volatility (e.g. 0.65 or 65%)
  --rf <rate>                  Risk-free Treasury yield (e.g. 0.0425 or 4.25%)
  --div <rate>                 Continuous dividend yield q (default: 0)

OUTPUT OPTIONS:
  --json                       Output structured JSON (alias for --format json)
  --csv                        Output CSV table (alias for --format csv)
  --format <fmt>               Output format: markdown (default), json, csv
  -o, --output <path>          Write output to file instead of stdout

CI / AUDIT GUARDRAILS (exit code 2 on trigger):
  --fail-on-unbalanced-je      Exit 2 if any Annual/Monthly/Tax JE is unbalanced
                               or portfolio Net FV tie-out drift != $0.00
  --fail-on-tax-shortfall      Exit 2 if portfolio net ASU 2016-09 exercise tax
                               windfall/(shortfall) is negative (P&L shortfall)

GENERAL OPTIONS:
  -h, --help                   Show help
  -v, --version                Show version

EXAMPLES:
  asc718 --demo
  asc718 --demo --method graded --json
  asc718 --input samples/series-b-saas-audit-pack.json --fail-on-unbalanced-je
  asc718 bsm --spot 12 --strike 12 --schedule 4yr_annual --vol 65% --rf 4.25%
  asc718 waterfall --demo --method graded --csv -o out/waterfall.csv
  asc718 footnote --demo
  asc718 je --demo --erp netsuite --monthly --csv -o out/sbc-je.csv
  asc718 sample --preset ifrs2_graded_eu > my-grants.json

Web workbench (100% browser-local): https://asc718.hanzilla.co
Offline finance toolkit:            https://tools.hanzilla.co`);
}

function parseFlags(argv) {
  const flags = {};
  const positionals = [];
  const booleanKeys = new Set([
    "help",
    "version",
    "demo",
    "json",
    "csv",
    "monthly",
    "fail-on-unbalanced-je",
    "fail-on-tax-shortfall",
  ]);

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === "-h" || token === "--help") {
      flags.help = true;
    } else if (token === "-v" || token === "--version") {
      flags.version = true;
    } else if (token === "-o" || token === "--output") {
      flags.output = argv[++i];
    } else if (token === "-i" || token === "--input") {
      flags.input = argv[++i];
    } else if (token.startsWith("--")) {
      const eqIdx = token.indexOf("=");
      if (eqIdx !== -1) {
        const key = token.slice(2, eqIdx);
        const rawVal = token.slice(eqIdx + 1);
        flags[key] = booleanKeys.has(key)
          ? ["true", "1", "yes"].includes(rawVal.toLowerCase())
          : rawVal;
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (booleanKeys.has(key)) {
          if (
            next !== undefined &&
            ["true", "false", "1", "0", "yes", "no"].includes(
              next.toLowerCase()
            )
          ) {
            flags[key] = ["true", "1", "yes"].includes(next.toLowerCase());
            i += 1;
          } else {
            flags[key] = true;
          }
        } else if (next === undefined || next.startsWith("-")) {
          flags[key] = true;
        } else {
          flags[key] = next;
          i += 1;
        }
      }
    } else {
      positionals.push(token);
    }
  }
  return { flags, positionals };
}

function resolveFormat(flags) {
  if (flags.json) return "json";
  if (flags.csv) return "csv";
  const fmt = String(flags.format || "markdown").toLowerCase();
  if (fmt === "md") return "markdown";
  if (!["markdown", "json", "csv"].includes(fmt)) {
    throw new Error(
      `Unsupported --format "${flags.format}". Expected markdown, json, or csv.`
    );
  }
  return fmt;
}

function parseFiniteFlag(flags, key) {
  if (flags[key] === undefined) return undefined;
  const cleaned = String(flags[key]).replace(/[$,\s]/g, "");
  const n = Number(cleaned);
  if (!Number.isFinite(n)) {
    throw new Error(`Invalid numeric value for --${key}: "${flags[key]}"`);
  }
  return n;
}

function parseRateFlag(flags, key) {
  if (flags[key] === undefined) return undefined;
  const rawStr = String(flags[key]).trim();
  const hasPct = rawStr.endsWith("%");
  const cleaned = rawStr.replace(/[%\s]/g, "");
  const n = Number(cleaned);
  if (!Number.isFinite(n)) {
    throw new Error(`Invalid rate value for --${key}: "${flags[key]}"`);
  }
  if (hasPct || n > 1) return n / 100;
  return n;
}

function resolvePreset(presetId) {
  const validIds = ASC718_PRESETS.map((p) => p.id);
  if (presetId && !validIds.includes(presetId)) {
    throw new Error(
      `Unknown --preset "${presetId}". Valid presets: ${validIds.join(", ")}`
    );
  }
  return getPresetById(presetId || "series_b_saas");
}

function loadWorkspace(fileArg, flags) {
  const resolvedInput = fileArg || flags.input;
  let raw;

  if (resolvedInput) {
    const abs = path.resolve(process.cwd(), resolvedInput);
    if (!fs.existsSync(abs)) {
      throw new Error(`Input file not found: ${abs}`);
    }
    raw = JSON.parse(fs.readFileSync(abs, "utf8"));
  } else {
    const preset = resolvePreset(flags.preset);
    raw = { assumptions: preset.assumptions, grants: preset.grants };
  }

  const ws = normalizeAsc718Input(raw);

  if (flags["grants-csv"]) {
    const csvPath = path.resolve(process.cwd(), flags["grants-csv"]);
    if (!fs.existsSync(csvPath)) {
      throw new Error(`Grants CSV file not found: ${csvPath}`);
    }
    const parsed = parseGrantsCsv(fs.readFileSync(csvPath, "utf8"));
    if (parsed.grants.length === 0) {
      throw new Error(
        `No valid grants parsed from ${csvPath}: ${parsed.warnings.join("; ")}`
      );
    }
    ws.grants = parsed.grants;
  }

  if (flags.method) {
    const m = String(flags.method).toLowerCase();
    if (["straight-line", "straight_line", "sl"].includes(m)) {
      ws.assumptions.amortizationMethod = "straight_line";
    } else if (["graded", "graded_ifrs2", "ifrs2", "fin28"].includes(m)) {
      ws.assumptions.amortizationMethod = "graded_ifrs2";
    } else {
      throw new Error(
        `Unknown --method "${flags.method}". Expected straight-line or graded.`
      );
    }
  }

  if (flags.forfeiture) {
    const f = String(flags.forfeiture).toLowerCase();
    if (["actual", "actual_as_occurred"].includes(f)) {
      ws.assumptions.forfeiturePolicy = "actual_as_occurred";
    } else if (["estimated", "estimated_rate"].includes(f)) {
      ws.assumptions.forfeiturePolicy = "estimated_rate";
    } else {
      throw new Error(
        `Unknown --forfeiture "${flags.forfeiture}". Expected actual or estimated.`
      );
    }
  }

  const forfRate = parseRateFlag(flags, "forfeiture-rate");
  if (forfRate !== undefined) {
    ws.assumptions.estimatedForfeitureRate = Math.max(0, Math.min(0.95, forfRate));
    ws.assumptions.forfeiturePolicy = "estimated_rate";
  }

  if (flags.erp) {
    const erpKey = String(flags.erp).toLowerCase();
    if (!ERP_LABELS[erpKey]) {
      throw new Error(
        `Unknown --erp "${flags.erp}". Valid options: ${Object.keys(ERP_LABELS).join(", ")}`
      );
    }
    ws.assumptions.erpSystem = erpKey;
  }

  const fmvOverride = parseFiniteFlag(flags, "fmv");
  if (fmvOverride !== undefined) {
    ws.assumptions.currentFmv = Math.max(0, fmvOverride);
  }

  const taxRateOverride = parseRateFlag(flags, "tax-rate");
  if (taxRateOverride !== undefined) {
    ws.assumptions.statutoryTaxRate = Math.max(0, Math.min(0.6, taxRateOverride));
  }

  if (flags["rsu-liquidity-probable"] !== undefined) {
    const val = String(flags["rsu-liquidity-probable"]).toLowerCase();
    ws.assumptions.rsuLiquidityProbable = ["true", "1", "yes"].includes(val);
  }

  return ws;
}

function emitOutput(content, outputPath) {
  if (outputPath) {
    const abs = path.resolve(process.cwd(), outputPath);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(
      abs,
      content.endsWith("\n") ? content : `${content}\n`,
      "utf8"
    );
    console.error(`Wrote output to ${abs}`);
  } else {
    process.stdout.write(content.endsWith("\n") ? content : `${content}\n`);
  }
}

function runStandaloneBsm(flags, format) {
  const spotPrice = parseFiniteFlag(flags, "spot") ?? 12.0;
  const strikePrice = parseFiniteFlag(flags, "strike") ?? spotPrice;
  const volatility = parseRateFlag(flags, "vol") ?? 0.65;
  const riskFreeRate = parseRateFlag(flags, "rf") ?? 0.0425;
  const dividendYield = parseRateFlag(flags, "div") ?? 0;
  const schedule = String(flags.schedule || "4yr_1yr_cliff");
  const contractualTermYears = parseFiniteFlag(flags, "contractual-term") ?? 10;

  let expectedTermYears = parseFiniteFlag(flags, "term");
  let sab107Meta = null;
  if (expectedTermYears === undefined) {
    const vestingMonths = schedule === "3yr_annual" ? 36 : 48;
    const cliffMonths = schedule === "4yr_monthly" ? 0 : 12;
    expectedTermYears = computeSab107SimplifiedTerm(
      schedule,
      vestingMonths,
      cliffMonths,
      contractualTermYears
    );
    sab107Meta = {
      schedule,
      contractualTermYears,
      expectedTerm: expectedTermYears,
    };
  }

  const input = {
    spotPrice,
    strikePrice,
    expectedTermYears,
    volatility,
    riskFreeRate,
    dividendYield,
  };
  const bsm = computeBlackScholesMerton(input);
  const sensitivityMatrix = computeSensitivityMatrix(input);

  let output = "";
  if (format === "json") {
    output = JSON.stringify(
      { input, sab107: sab107Meta, bsm, sensitivityMatrix },
      null,
      2
    );
  } else if (format === "csv") {
    output = formatStandaloneBsmCsv(sensitivityMatrix);
  } else {
    output = formatStandaloneBsmMarkdown(input, bsm, sensitivityMatrix, sab107Meta);
  }
  emitOutput(output, flags.output);
}

function main() {
  const { flags, positionals } = parseFlags(process.argv.slice(2));

  if (flags.version) {
    console.log(VERSION);
    return;
  }

  const knownCommands = new Set([
    "report",
    "bsm",
    "waterfall",
    "footnote",
    "je",
    "journals",
    "sample",
  ]);

  const hasStandaloneBsmFlags = Boolean(
    flags.spot !== undefined ||
      flags.strike !== undefined ||
      flags.vol !== undefined ||
      flags.term !== undefined ||
      flags.rf !== undefined ||
      flags.div !== undefined
  );

  const hasExplicitInput = Boolean(
    flags.demo ||
      flags.input ||
      flags.preset ||
      flags["grants-csv"] ||
      hasStandaloneBsmFlags
  );

  if (flags.help || (positionals.length === 0 && !hasExplicitInput)) {
    printHelp();
    return;
  }

  let command = "report";
  let fileArg = undefined;

  if (positionals.length > 0) {
    const firstLower = positionals[0].toLowerCase();
    if (knownCommands.has(firstLower)) {
      command = firstLower === "journals" ? "je" : firstLower;
      fileArg = positionals[1];
    } else if (
      positionals[0].endsWith(".json") ||
      fs.existsSync(path.resolve(process.cwd(), positionals[0]))
    ) {
      command = "report";
      fileArg = positionals[0];
    } else {
      throw new Error(
        `Unknown command or file "${positionals[0]}". Run "asc718 --help" for usage.`
      );
    }
  }

  if (command === "sample") {
    const preset = resolvePreset(flags.preset);
    const fmt = flags.csv
      ? "csv"
      : flags.json
      ? "json"
      : String(flags.format || "json").toLowerCase();
    if (fmt === "csv") {
      emitOutput(grantsToCsv(preset.grants), flags.output);
    } else {
      emitOutput(
        JSON.stringify(
          { assumptions: preset.assumptions, grants: preset.grants },
          null,
          2
        ),
        flags.output
      );
    }
    return;
  }

  const format = resolveFormat(flags);

  if (command === "bsm" && hasStandaloneBsmFlags && !fileArg && !flags.input && !flags.demo && !flags.preset) {
    runStandaloneBsm(flags, format);
    return;
  }

  const { assumptions, grants } = loadWorkspace(fileArg, flags);
  const result = computeAsc718Portfolio(grants, assumptions);
  const includeMonthly = Boolean(flags.monthly);

  let output = "";
  if (format === "json") {
    if (command === "bsm") {
      const firstOpt = result.grants.find((g) => g.input.awardType !== "RSU");
      const sensitivityMatrix = firstOpt
        ? computeSensitivityMatrix({
            spotPrice: firstOpt.input.grantDateFmv,
            strikePrice: firstOpt.input.strikePrice,
            expectedTermYears: firstOpt.input.expectedTermYears,
            volatility: firstOpt.input.volatility,
            riskFreeRate: firstOpt.input.riskFreeRate,
            dividendYield: firstOpt.input.dividendYield,
          })
        : null;
      output = JSON.stringify(
        {
          assumptions: result.assumptions,
          totals: result.totals,
          grants: result.grants.map((g) => ({
            grantNumber: g.input.grantNumber,
            granteeName: g.input.granteeName,
            awardType: g.input.awardType,
            department: g.input.department,
            sharesGranted: g.input.sharesGranted,
            strikePrice: g.input.strikePrice,
            grantDateFmv: g.input.grantDateFmv,
            expectedTermYears: g.input.expectedTermYears,
            sab107ExpectedTerm: g.sab107ExpectedTerm,
            unitFairValue: g.unitFairValue,
            grossGrantFairValueCents: g.grossGrantFairValueCents,
            netGrantFairValueCents: g.netGrantFairValueCents,
            bsm: g.bsm,
          })),
          sensitivityMatrix,
        },
        null,
        2
      );
    } else if (command === "waterfall") {
      output = JSON.stringify(
        {
          assumptions: result.assumptions,
          totals: result.totals,
          straightLineVsGradedComparison: result.straightLineVsGradedComparison,
          waterfallMonths: result.waterfallMonths,
        },
        null,
        2
      );
    } else if (command === "footnote") {
      output = JSON.stringify(
        {
          assumptions: result.assumptions,
          totals: {
            remainingUnrecognizedCents: result.totals.remainingUnrecognizedCents,
            weightedAvgRemainingRecognitionYears:
              result.totals.weightedAvgRemainingRecognitionYears,
            weightedAvgGrantFairValue: result.totals.weightedAvgGrantFairValue,
            weightedAvgExercisePriceOptions:
              result.totals.weightedAvgExercisePriceOptions,
            aggregateIntrinsicValueCents:
              result.totals.aggregateIntrinsicValueCents,
            ytdVestedFairValueCents: result.totals.ytdVestedFairValueCents,
            ytdExercisedIntrinsicValueCents:
              result.totals.ytdExercisedIntrinsicValueCents,
          },
          optionsRollforward: result.optionsRollforward,
          rsuRollforward: result.rsuRollforward,
        },
        null,
        2
      );
    } else if (command === "je") {
      output = JSON.stringify(
        {
          assumptions: result.assumptions,
          annualJournalEntry: result.annualJournalEntry,
          taxJournalEntry: result.taxJournalEntry,
          monthlyJournalEntries: result.monthlyJournalEntries,
          balanceCheck: checkJournalEntriesBalanced(result),
        },
        null,
        2
      );
    } else {
      output = JSON.stringify(
        {
          ...result,
          balanceCheck: checkJournalEntriesBalanced(result),
        },
        null,
        2
      );
    }
  } else if (format === "csv") {
    if (command === "bsm") {
      output = formatBsmGrantsCsv(result);
    } else if (command === "waterfall") {
      output = formatWaterfallCsv(result);
    } else if (command === "footnote") {
      output = formatFootnoteCsv(result);
    } else if (command === "je") {
      output = formatJournalsCsv(result, includeMonthly);
    } else {
      output = formatBsmGrantsCsv(result);
    }
  } else {
    if (command === "bsm") {
      output = formatBsmGrantsMarkdown(result);
    } else if (command === "waterfall") {
      output = formatWaterfallMarkdown(result);
    } else if (command === "footnote") {
      output = formatFootnoteMarkdown(result);
    } else if (command === "je") {
      output = formatJournalsMarkdown(result, includeMonthly);
    } else {
      output = formatFullReportMarkdown(result, includeMonthly);
    }
  }

  emitOutput(output, flags.output);

  // CI / Audit Guardrails (exit code 2 on trigger)
  if (flags["fail-on-unbalanced-je"]) {
    const check = checkJournalEntriesBalanced(result);
    if (!check.allBalanced) {
      console.error(`Audit guardrail failed: ${check.failures.join("; ")}`);
      process.exitCode = 2;
      return;
    }
  }

  if (
    flags["fail-on-tax-shortfall"] &&
    result.totals.totalExcessTaxWindfallCents < 0
  ) {
    console.error(
      `Audit guardrail failed: Net ASU 2016-09 exercise tax shortfall detected (${result.totals.totalExcessTaxWindfallCents} cents).`
    );
    process.exitCode = 2;
  }
}

try {
  main();
} catch (err) {
  console.error(`Error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
}
