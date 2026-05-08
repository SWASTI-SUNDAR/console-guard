#!/usr/bin/env node
import { Command } from "commander";
import chalk from "chalk";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { scan, summarize } from "./scanner.js";
import { writeHtmlReport } from "./reporter.js";
import { installHook, uninstallHook } from "./hook-installer.js";
import { runFix } from "./fixer.js";
import { ConsoleFinding, RiskLevel, RiskSummary } from "./types.js";

const VERSION = "1.0.0";

function parseLevel(value: string): RiskLevel {
  const v = value.toLowerCase();
  if (v === "high" || v === "medium" || v === "low") return v;
  throw new Error(`Invalid level: ${value}. Expected one of: high, medium, low`);
}

function colorRisk(risk: RiskLevel): string {
  const label = risk.toUpperCase().padEnd(6);
  if (risk === "high") return chalk.bgRed.white.bold(` ${label} `);
  if (risk === "medium") return chalk.bgYellow.black.bold(` ${label} `);
  return chalk.bgGreen.black.bold(` ${label} `);
}

function truncate(s: string, max: number): string {
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

function printFindingsTable(findings: ConsoleFinding[], rootDir: string): void {
  if (findings.length === 0) {
    console.log(chalk.green("\nNo console statements found at the requested level.\n"));
    return;
  }

  const sorted = [...findings].sort((a, b) => {
    const order: Record<RiskLevel, number> = { high: 0, medium: 1, low: 2 };
    if (order[a.risk] !== order[b.risk]) return order[a.risk] - order[b.risk];
    if (a.file !== b.file) return a.file.localeCompare(b.file);
    return a.line - b.line;
  });

  console.log("");
  console.log(
    chalk.bold(
      "  RISK     FILE".padEnd(56) + "LINE   SNIPPET",
    ),
  );
  console.log(chalk.gray("  " + "─".repeat(110)));

  for (const f of sorted) {
    const rel = path.relative(rootDir, f.file) || f.file;
    const fileCol = truncate(rel, 40).padEnd(40);
    const lineCol = `${f.line}:${f.column}`.padEnd(7);
    const snippet = truncate(f.snippet, 60);
    console.log(
      "  " +
        colorRisk(f.risk) +
        "  " +
        chalk.cyan(fileCol) +
        " " +
        chalk.gray(lineCol) +
        " " +
        chalk.white(snippet),
    );
    if (f.matchedKeywords.length > 0) {
      console.log(
        "  " +
          " ".repeat(10) +
          chalk.dim(`  → keywords: ${f.matchedKeywords.join(", ")}`),
      );
    }
  }
  console.log("");
}

function printSummary(summary: RiskSummary, scannedFiles: number): void {
  console.log(
    chalk.bold("Scanned ") +
      chalk.cyan(`${scannedFiles}`) +
      chalk.bold(" file" + (scannedFiles === 1 ? "" : "s")),
  );
  console.log(
    "Found " +
      chalk.red.bold(`${summary.high} HIGH`) +
      ", " +
      chalk.yellow.bold(`${summary.medium} MEDIUM`) +
      ", " +
      chalk.green.bold(`${summary.low} LOW`) +
      " risk console statements " +
      chalk.gray(`(${summary.total} total)`),
  );
}

const program = new Command();

program
  .name("console-guard")
  .description(
    "Scan JS/TS codebases for console statements that may leak sensitive data.",
  )
  .version(VERSION);

program
  .command("scan", { isDefault: true })
  .description("Scan a directory or files for console statements")
  .argument("[paths...]", "Files or directories to scan (default: cwd)")
  .option("-l, --level <level>", "Filter to a single risk level: high|medium|low")
  .option("--json", "Output findings as JSON")
  .option("--hook-mode", "Pre-commit hook mode: exit 1 only on HIGH risk findings")
  .option("--cwd <dir>", "Working directory to use as scan root")
  .action(async (paths: string[], opts) => {
    try {
      const cwd = opts.cwd ? path.resolve(opts.cwd) : process.cwd();
      const level = opts.level ? parseLevel(opts.level) : undefined;
      const result = await scan({
        cwd,
        level,
        files: paths && paths.length > 0 ? paths : undefined,
      });
      const summary = summarize(result.findings);

      if (opts.json) {
        console.log(JSON.stringify({ summary, ...result }, null, 2));
      } else if (opts.hookMode) {
        if (summary.high > 0) {
          console.log("");
          console.log(
            chalk.red.bold("✗ console-guard blocked your commit"),
          );
          console.log(
            chalk.red(
              `  ${summary.high} HIGH risk console statement(s) detected in staged files.`,
            ),
          );
          const high = result.findings.filter((f) => f.risk === "high");
          printFindingsTable(high, result.rootDir);
          process.exit(1);
        }
        if (summary.medium > 0 || summary.low > 0) {
          console.log(
            chalk.yellow(
              `console-guard: ${summary.medium} MEDIUM and ${summary.low} LOW risk console statements found in staged files. Allowing commit.`,
            ),
          );
        }
        process.exit(0);
      } else {
        printFindingsTable(result.findings, result.rootDir);
        printSummary(summary, result.scannedFiles);
        if (summary.high > 0) {
          process.exitCode = 1;
        }
      }
    } catch (err) {
      console.error(chalk.red("Error: " + (err as Error).message));
      process.exit(2);
    }
  });

program
  .command("report")
  .description("Generate an HTML report (console-guard-report.html)")
  .argument("[paths...]", "Files or directories to scan (default: cwd)")
  .option("-l, --level <level>", "Filter to a single risk level: high|medium|low")
  .option("-o, --output <path>", "Output file path", "console-guard-report.html")
  .option("--cwd <dir>", "Working directory to use as scan root")
  .action(async (paths: string[], opts) => {
    try {
      const cwd = opts.cwd ? path.resolve(opts.cwd) : process.cwd();
      const level = opts.level ? parseLevel(opts.level) : undefined;
      const result = await scan({
        cwd,
        level,
        files: paths && paths.length > 0 ? paths : undefined,
      });
      const outPath = path.isAbsolute(opts.output)
        ? opts.output
        : path.resolve(cwd, opts.output);
      await writeHtmlReport(
        result.findings,
        result.rootDir,
        result.scannedFiles,
        outPath,
      );
      const summary = summarize(result.findings);
      console.log(
        chalk.green("✓ Report written to ") + chalk.cyan(outPath),
      );
      printSummary(summary, result.scannedFiles);
    } catch (err) {
      console.error(chalk.red("Error: " + (err as Error).message));
      process.exit(2);
    }
  });

program
  .command("install-hook")
  .description("Install a git pre-commit hook that runs console-guard on staged files")
  .option("--cwd <dir>", "Repository root (default: cwd)")
  .action(async (opts) => {
    try {
      const cwd = opts.cwd ? path.resolve(opts.cwd) : process.cwd();
      const result = await installHook(cwd);
      const action = {
        created: "Installed",
        replaced: "Refreshed existing console-guard",
        appended: "Replaced existing pre-commit (backup saved)",
      }[result.action];
      console.log(
        chalk.green("✓ ") +
          action +
          chalk.gray(" pre-commit hook at ") +
          chalk.cyan(result.hookPath),
      );
      if (result.backupPath) {
        console.log(
          chalk.yellow("  Previous hook backed up to ") +
            chalk.cyan(result.backupPath),
        );
      }
    } catch (err) {
      console.error(chalk.red("Error: " + (err as Error).message));
      process.exit(2);
    }
  });

program
  .command("uninstall-hook")
  .description("Remove the console-guard pre-commit hook")
  .option("--cwd <dir>", "Repository root (default: cwd)")
  .action(async (opts) => {
    try {
      const cwd = opts.cwd ? path.resolve(opts.cwd) : process.cwd();
      const result = await uninstallHook(cwd);
      if (result.removed) {
        console.log(
          chalk.green("✓ Removed console-guard pre-commit hook from ") +
            chalk.cyan(result.hookPath),
        );
      } else {
        console.log(
          chalk.gray(
            "No console-guard hook found at " + result.hookPath,
          ),
        );
      }
    } catch (err) {
      console.error(chalk.red("Error: " + (err as Error).message));
      process.exit(2);
    }
  });

program
  .command("fix")
  .description("Interactively remove console statements")
  .argument("[paths...]", "Files or directories to fix (default: cwd)")
  .option("-l, --level <level>", "Risk level to target", "high")
  .option("-y, --yes", "Auto-accept all (non-interactive — destructive!)")
  .option("--cwd <dir>", "Working directory")
  .action(async (paths: string[], opts) => {
    try {
      const cwd = opts.cwd ? path.resolve(opts.cwd) : process.cwd();
      const level = parseLevel(opts.level);
      const summary = await runFix({
        cwd,
        level,
        files: paths && paths.length > 0 ? paths : undefined,
        autoYes: Boolean(opts.yes),
      });
      console.log("");
      console.log(
        chalk.bold("Fix summary: ") +
          chalk.green(`${summary.removed} removed`) +
          chalk.gray(", ") +
          chalk.yellow(`${summary.skipped} skipped`) +
          chalk.gray(` of ${summary.candidates} candidate(s)`),
      );
    } catch (err) {
      console.error(chalk.red("Error: " + (err as Error).message));
      process.exit(2);
    }
  });

(async () => {
  // Best-effort version sync from package.json next to dist/
  try {
    const pkgPath = path.resolve(
      path.dirname(new URL(import.meta.url).pathname),
      "..",
      "package.json",
    );
    const pkg = JSON.parse(await fs.readFile(pkgPath, "utf8"));
    if (pkg.version) program.version(pkg.version);
  } catch {
    // ignore — fall back to constant
  }
  await program.parseAsync(process.argv);
})();