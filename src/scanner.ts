import { promises as fs } from "node:fs";
import * as path from "node:path";
import {
  ConsoleFinding,
  ConsoleMethod,
  DEFAULT_IGNORED_DIRS,
  ScanOptions,
  ScanResult,
  SUPPORTED_EXTENSIONS,
} from "./types.js";
import { classifyArgs } from "./classifier.js";

const CONSOLE_METHODS: readonly ConsoleMethod[] = [
  "log",
  "warn",
  "error",
  "info",
  "debug",
] as const;

interface GitignoreMatcher {
  (relPath: string, isDir: boolean): boolean;
}

interface IgnoreRule {
  negated: boolean;
  dirOnly: boolean;
  rooted: boolean;
  regex: RegExp;
}

function patternToRegex(pattern: string): RegExp {
  let p = pattern;
  let src = "";
  for (let i = 0; i < p.length; i++) {
    const c = p[i];
    if (c === "*") {
      if (p[i + 1] === "*") {
        src += ".*";
        i++;
        if (p[i + 1] === "/") i++;
      } else {
        src += "[^/]*";
      }
    } else if (c === "?") {
      src += "[^/]";
    } else if ("\\^$+.()|{}[]".includes(c)) {
      src += "\\" + c;
    } else {
      src += c;
    }
  }
  return new RegExp("^" + src + "$");
}

function parseIgnoreRule(raw: string): IgnoreRule | null {
  let line = raw.trim();
  if (!line || line.startsWith("#")) return null;

  let negated = false;
  if (line.startsWith("!")) {
    negated = true;
    line = line.slice(1);
  }

  let dirOnly = false;
  if (line.endsWith("/")) {
    dirOnly = true;
    line = line.slice(0, -1);
  }

  let rooted = false;
  if (line.startsWith("/")) {
    rooted = true;
    line = line.slice(1);
  } else if (!line.includes("/")) {
    rooted = false;
  } else {
    rooted = true;
  }

  const regex = patternToRegex(line);
  return { negated, dirOnly, rooted, regex };
}

function buildGitignoreMatcher(rules: IgnoreRule[]): GitignoreMatcher {
  return (relPath: string, isDir: boolean): boolean => {
    const norm = relPath.replace(/\\/g, "/");
    let ignored = false;
    for (const rule of rules) {
      if (rule.dirOnly && !isDir) continue;
      const candidates: string[] = [];
      if (rule.rooted) {
        candidates.push(norm);
      } else {
        candidates.push(norm);
        const parts = norm.split("/");
        for (let i = 1; i < parts.length; i++) {
          candidates.push(parts.slice(i).join("/"));
        }
      }
      let matched = false;
      for (const cand of candidates) {
        if (rule.regex.test(cand)) {
          matched = true;
          break;
        }
      }
      if (matched) {
        ignored = !rule.negated;
      }
    }
    return ignored;
  };
}

async function loadGitignore(rootDir: string): Promise<GitignoreMatcher> {
  const giPath = path.join(rootDir, ".gitignore");
  let rules: IgnoreRule[] = [];
  try {
    const text = await fs.readFile(giPath, "utf8");
    for (const line of text.split(/\r?\n/)) {
      const rule = parseIgnoreRule(line);
      if (rule) rules.push(rule);
    }
  } catch {
    // no .gitignore — fall through to defaults only
  }
  const matcher = buildGitignoreMatcher(rules);
  return (relPath, isDir) => {
    const segments = relPath.split(path.sep);
    for (const seg of segments) {
      if (DEFAULT_IGNORED_DIRS.includes(seg)) return true;
    }
    return matcher(relPath, isDir);
  };
}

async function* walk(
  rootDir: string,
  currentDir: string,
  ignore: GitignoreMatcher,
): AsyncGenerator<string> {
  let entries: import("node:fs").Dirent[];
  try {
    entries = await fs.readdir(currentDir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const abs = path.join(currentDir, entry.name);
    const rel = path.relative(rootDir, abs);
    if (ignore(rel, entry.isDirectory())) continue;
    if (entry.isDirectory()) {
      yield* walk(rootDir, abs, ignore);
    } else if (entry.isFile()) {
      const ext = path.extname(entry.name);
      if (SUPPORTED_EXTENSIONS.includes(ext)) {
        yield abs;
      }
    }
  }
}

interface CharCursor {
  src: string;
  i: number;
  line: number;
  col: number;
}

function advance(cur: CharCursor, n = 1): void {
  for (let k = 0; k < n; k++) {
    if (cur.i >= cur.src.length) return;
    const ch = cur.src[cur.i];
    if (ch === "\n") {
      cur.line++;
      cur.col = 1;
    } else {
      cur.col++;
    }
    cur.i++;
  }
}

function skipLineComment(cur: CharCursor): void {
  while (cur.i < cur.src.length && cur.src[cur.i] !== "\n") {
    advance(cur);
  }
}

function skipBlockComment(cur: CharCursor): void {
  advance(cur, 2);
  while (cur.i < cur.src.length) {
    if (cur.src[cur.i] === "*" && cur.src[cur.i + 1] === "/") {
      advance(cur, 2);
      return;
    }
    advance(cur);
  }
}

function skipString(cur: CharCursor, quote: string): void {
  advance(cur);
  while (cur.i < cur.src.length) {
    const ch = cur.src[cur.i];
    if (ch === "\\") {
      advance(cur, 2);
      continue;
    }
    if (ch === quote) {
      advance(cur);
      return;
    }
    advance(cur);
  }
}

function skipTemplate(cur: CharCursor): void {
  advance(cur);
  while (cur.i < cur.src.length) {
    const ch = cur.src[cur.i];
    if (ch === "\\") {
      advance(cur, 2);
      continue;
    }
    if (ch === "`") {
      advance(cur);
      return;
    }
    if (ch === "$" && cur.src[cur.i + 1] === "{") {
      advance(cur, 2);
      let depth = 1;
      while (cur.i < cur.src.length && depth > 0) {
        const c = cur.src[cur.i];
        if (c === "/" && cur.src[cur.i + 1] === "/") {
          skipLineComment(cur);
        } else if (c === "/" && cur.src[cur.i + 1] === "*") {
          skipBlockComment(cur);
        } else if (c === "'" || c === '"') {
          skipString(cur, c);
        } else if (c === "`") {
          skipTemplate(cur);
        } else if (c === "{") {
          depth++;
          advance(cur);
        } else if (c === "}") {
          depth--;
          advance(cur);
        } else {
          advance(cur);
        }
      }
      continue;
    }
    advance(cur);
  }
}

function readBalancedArgs(
  cur: CharCursor,
): { args: string; endLine: number; endCol: number } | null {
  if (cur.src[cur.i] !== "(") return null;
  advance(cur);
  let depth = 1;
  const start = cur.i;
  while (cur.i < cur.src.length && depth > 0) {
    const ch = cur.src[cur.i];
    if (ch === "/" && cur.src[cur.i + 1] === "/") {
      skipLineComment(cur);
    } else if (ch === "/" && cur.src[cur.i + 1] === "*") {
      skipBlockComment(cur);
    } else if (ch === "'" || ch === '"') {
      skipString(cur, ch);
    } else if (ch === "`") {
      skipTemplate(cur);
    } else if (ch === "(" || ch === "[" || ch === "{") {
      depth++;
      advance(cur);
    } else if (ch === ")" || ch === "]" || ch === "}") {
      depth--;
      if (depth === 0) {
        const args = cur.src.slice(start, cur.i);
        const endLine = cur.line;
        const endCol = cur.col;
        advance(cur);
        return { args, endLine, endCol };
      }
      advance(cur);
    } else {
      advance(cur);
    }
  }
  return null;
}

function isIdentChar(ch: string | undefined): boolean {
  if (!ch) return false;
  return /[A-Za-z0-9_$]/.test(ch);
}

export function findConsoleCalls(
  source: string,
  filePath: string,
): ConsoleFinding[] {
  const findings: ConsoleFinding[] = [];
  const cur: CharCursor = { src: source, i: 0, line: 1, col: 1 };

  while (cur.i < source.length) {
    const ch = source[cur.i];

    if (ch === "/" && source[cur.i + 1] === "/") {
      skipLineComment(cur);
      continue;
    }
    if (ch === "/" && source[cur.i + 1] === "*") {
      skipBlockComment(cur);
      continue;
    }
    if (ch === "'" || ch === '"') {
      skipString(cur, ch);
      continue;
    }
    if (ch === "`") {
      skipTemplate(cur);
      continue;
    }

    if (
      ch === "c" &&
      source.slice(cur.i, cur.i + 7) === "console" &&
      !isIdentChar(source[cur.i - 1]) &&
      source[cur.i + 7] === "."
    ) {
      const startLine = cur.line;
      const startCol = cur.col;
      const startIdx = cur.i;
      advance(cur, 8);

      let methodName = "";
      while (cur.i < source.length && isIdentChar(source[cur.i])) {
        methodName += source[cur.i];
        advance(cur);
      }

      while (cur.i < source.length && /\s/.test(source[cur.i])) advance(cur);

      if (
        CONSOLE_METHODS.includes(methodName as ConsoleMethod) &&
        source[cur.i] === "("
      ) {
        const result = readBalancedArgs(cur);
        if (result) {
          const endIdx = cur.i;
          const snippet = source.slice(startIdx, endIdx).replace(/\s+/g, " ").trim();
          const classification = classifyArgs(result.args);
          findings.push({
            file: filePath,
            line: startLine,
            column: startCol,
            endLine: result.endLine,
            endColumn: result.endCol,
            method: methodName as ConsoleMethod,
            snippet: snippet.length > 200 ? snippet.slice(0, 197) + "..." : snippet,
            args: result.args,
            risk: classification.risk,
            reason: classification.reason,
            matchedKeywords: classification.matchedKeywords,
          });
        }
      }
      continue;
    }

    advance(cur);
  }

  return findings;
}

export async function scanFile(filePath: string): Promise<ConsoleFinding[]> {
  const source = await fs.readFile(filePath, "utf8");
  return findConsoleCalls(source, filePath);
}

export async function scan(options: ScanOptions = {}): Promise<ScanResult> {
  const cwd = options.cwd ?? process.cwd();
  const rootDir = path.resolve(cwd);

  let targetFiles: string[] = [];

  if (options.files && options.files.length > 0) {
    for (const f of options.files) {
      const abs = path.isAbsolute(f) ? f : path.resolve(rootDir, f);
      try {
        const stat = await fs.stat(abs);
        if (stat.isDirectory()) {
          const ignore = await loadGitignore(rootDir);
          for await (const file of walk(rootDir, abs, ignore)) {
            targetFiles.push(file);
          }
        } else if (stat.isFile()) {
          if (SUPPORTED_EXTENSIONS.includes(path.extname(abs))) {
            targetFiles.push(abs);
          }
        }
      } catch {
        // skip missing path
      }
    }
  } else {
    const ignore = await loadGitignore(rootDir);
    for await (const file of walk(rootDir, rootDir, ignore)) {
      targetFiles.push(file);
    }
  }

  const findings: ConsoleFinding[] = [];
  for (const file of targetFiles) {
    try {
      const fileFindings = await scanFile(file);
      findings.push(...fileFindings);
    } catch {
      // ignore unreadable files
    }
  }

  const filtered = options.level
    ? findings.filter((f) => f.risk === options.level)
    : findings;

  return {
    findings: filtered,
    scannedFiles: targetFiles.length,
    rootDir,
  };
}

export function summarize(findings: ConsoleFinding[]): {
  high: number;
  medium: number;
  low: number;
  total: number;
} {
  const summary = { high: 0, medium: 0, low: 0, total: findings.length };
  for (const f of findings) {
    summary[f.risk]++;
  }
  return summary;
}
