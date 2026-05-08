import { promises as fs } from "node:fs";
import * as readline from "node:readline";
import * as path from "node:path";
import chalk from "chalk";
import { ConsoleFinding, RiskLevel } from "./types.js";
import { scan } from "./scanner.js";

interface PromptOptions {
  input: NodeJS.ReadableStream;
  output: NodeJS.WritableStream;
}

async function ask(rl: readline.Interface, question: string): Promise<string> {
  return new Promise((resolve) => rl.question(question, resolve));
}

function renderContext(
  lines: string[],
  startLine: number,
  endLine: number,
  rootDir: string,
  file: string,
): string {
  const ctxBefore = 2;
  const ctxAfter = 2;
  const from = Math.max(1, startLine - ctxBefore);
  const to = Math.min(lines.length, endLine + ctxAfter);
  const rel = path.relative(rootDir, file) || file;
  const header = chalk.cyan(`${rel}:${startLine}`);
  const out: string[] = [header];
  for (let ln = from; ln <= to; ln++) {
    const isTarget = ln >= startLine && ln <= endLine;
    const prefix = (isTarget ? chalk.red("›") : " ") + " " + String(ln).padStart(4) + " │ ";
    const content = lines[ln - 1] ?? "";
    out.push(prefix + (isTarget ? chalk.red(content) : chalk.gray(content)));
  }
  return out.join("\n");
}

export interface FixOptions {
  level: RiskLevel;
  cwd?: string;
  files?: string[];
  io?: PromptOptions;
  autoYes?: boolean;
}

export interface FixSummary {
  filesScanned: number;
  candidates: number;
  removed: number;
  skipped: number;
}

export async function runFix(options: FixOptions): Promise<FixSummary> {
  const cwd = options.cwd ?? process.cwd();
  const result = await scan({
    cwd,
    level: options.level,
    files: options.files,
  });

  const findings = result.findings.filter((f) => f.risk === options.level);

  if (findings.length === 0) {
    return {
      filesScanned: result.scannedFiles,
      candidates: 0,
      removed: 0,
      skipped: 0,
    };
  }

  const byFile = new Map<string, ConsoleFinding[]>();
  for (const f of findings) {
    const list = byFile.get(f.file) ?? [];
    list.push(f);
    byFile.set(f.file, list);
  }

  const io = options.io ?? { input: process.stdin, output: process.stdout };
  const rl = readline.createInterface({ input: io.input, output: io.output });

  let removed = 0;
  let skipped = 0;

  try {
    for (const [file, fileFindings] of byFile) {
      const source = await fs.readFile(file, "utf8");
      const eol = source.includes("\r\n") ? "\r\n" : "\n";
      let lines = source.split(/\r?\n/);

      const sorted = [...fileFindings].sort((a, b) => b.line - a.line);

      for (const finding of sorted) {
        const ctx = renderContext(lines, finding.line, finding.endLine, result.rootDir, file);
        io.output.write("\n" + ctx + "\n");
        io.output.write(
          chalk.yellow(`  reason: ${finding.reason}`) + "\n",
        );

        let answer = "n";
        if (options.autoYes) {
          answer = "y";
          io.output.write(chalk.gray("  auto-yes mode: removing\n"));
        } else {
          answer = (
            await ask(rl, chalk.bold("  remove this statement? [y/N/q] "))
          )
            .trim()
            .toLowerCase();
        }

        if (answer === "q") {
          io.output.write(chalk.gray("  quitting\n"));
          return {
            filesScanned: result.scannedFiles,
            candidates: findings.length,
            removed,
            skipped: skipped + (findings.length - removed - skipped),
          };
        }

        if (answer === "y" || answer === "yes") {
          const startIdx = finding.line - 1;
          const endIdx = finding.endLine - 1;
          if (startIdx === endIdx) {
            const original = lines[startIdx] ?? "";
            const replaced = removeCallOnLine(original, finding.column, finding.endColumn);
            if (replaced.trim().length === 0) {
              lines.splice(startIdx, 1);
            } else {
              lines[startIdx] = replaced;
            }
          } else {
            lines.splice(startIdx, endIdx - startIdx + 1);
          }
          removed++;
          io.output.write(chalk.green("  removed\n"));
        } else {
          skipped++;
          io.output.write(chalk.gray("  skipped\n"));
        }
      }

      await fs.writeFile(file, lines.join(eol), "utf8");
    }
  } finally {
    rl.close();
  }

  return {
    filesScanned: result.scannedFiles,
    candidates: findings.length,
    removed,
    skipped,
  };
}

function removeCallOnLine(line: string, startCol: number, endCol: number): string {
  const startIdx = Math.max(0, startCol - 1);
  const endIdx = Math.min(line.length, endCol - 1);
  let out = line.slice(0, startIdx) + line.slice(endIdx);
  out = out.replace(/;\s*$/, "");
  if (out.trim().length === 0) return "";
  return out.trimEnd();
}
