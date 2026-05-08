import { RiskLevel, SENSITIVE_KEYWORDS } from "./types.js";

export interface ClassificationResult {
  risk: RiskLevel;
  reason: string;
  matchedKeywords: string[];
}

const KEYWORD_SET = new Set<string>(
  SENSITIVE_KEYWORDS.map((k) => k.toLowerCase()),
);

const IDENT_RE = /[A-Za-z_$][A-Za-z0-9_$]*/g;

function stripStringLiterals(args: string): string {
  let out = "";
  let i = 0;
  const n = args.length;
  while (i < n) {
    const ch = args[i];
    if (ch === "'" || ch === '"') {
      i++;
      while (i < n && args[i] !== ch) {
        if (args[i] === "\\") {
          i += 2;
          continue;
        }
        i++;
      }
      i++;
      out += " ";
      continue;
    }
    if (ch === "`") {
      i++;
      while (i < n && args[i] !== "`") {
        if (args[i] === "\\") {
          i += 2;
          continue;
        }
        if (args[i] === "$" && args[i + 1] === "{") {
          out += " ";
          i += 2;
          let depth = 1;
          while (i < n && depth > 0) {
            const c = args[i];
            if (c === "{") {
              depth++;
              out += c;
              i++;
            } else if (c === "}") {
              depth--;
              if (depth > 0) {
                out += c;
              }
              i++;
            } else {
              out += c;
              i++;
            }
          }
          out += " ";
          continue;
        }
        i++;
      }
      i++;
      out += " ";
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function splitIdentifier(ident: string): string[] {
  const pieces = ident.split(/[_\-$.]/);
  const segments: string[] = [];
  for (const p of pieces) {
    if (!p) continue;
    const spaced = p
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2");
    for (const seg of spaced.split(" ")) {
      if (seg) segments.push(seg.toLowerCase());
    }
  }
  return segments;
}

function findSensitiveMatches(cleaned: string): string[] {
  const matches = new Set<string>();
  const identifiers = cleaned.match(IDENT_RE) ?? [];
  for (const ident of identifiers) {
    const lowered = ident.toLowerCase();
    if (KEYWORD_SET.has(lowered)) {
      matches.add(lowered);
      continue;
    }
    for (const seg of splitIdentifier(ident)) {
      if (KEYWORD_SET.has(seg)) {
        matches.add(seg);
      }
    }
  }
  return Array.from(matches);
}

export function classifyArgs(args: string): ClassificationResult {
  const trimmed = args.trim();
  if (trimmed.length === 0) {
    return { risk: "low", reason: "Empty console call", matchedKeywords: [] };
  }

  const cleaned = stripStringLiterals(trimmed);
  const identifiers = cleaned.match(IDENT_RE) ?? [];
  const matched = findSensitiveMatches(cleaned);

  if (matched.length > 0) {
    return {
      risk: "high",
      reason: `References sensitive identifier(s): ${matched.join(", ")}`,
      matchedKeywords: matched,
    };
  }

  if (identifiers.length === 0) {
    return {
      risk: "low",
      reason: "Static literal(s) only — no variables logged",
      matchedKeywords: [],
    };
  }

  return {
    risk: "medium",
    reason: "Logs variable(s) or expression(s) — content unknown at scan time",
    matchedKeywords: [],
  };
}
