export type RiskLevel = "high" | "medium" | "low";

export type ConsoleMethod =
  | "log"
  | "warn"
  | "error"
  | "info"
  | "debug";

export interface ConsoleFinding {
  file: string;
  line: number;
  column: number;
  endLine: number;
  endColumn: number;
  method: ConsoleMethod;
  snippet: string;
  args: string;
  risk: RiskLevel;
  reason: string;
  matchedKeywords: string[];
}

export interface ScanOptions {
  level?: RiskLevel;
  files?: string[];
  cwd?: string;
}

export interface ScanResult {
  findings: ConsoleFinding[];
  scannedFiles: number;
  rootDir: string;
}

export interface RiskSummary {
  high: number;
  medium: number;
  low: number;
  total: number;
}

export const SENSITIVE_KEYWORDS: readonly string[] = [
  "password",
  "passwd",
  "pwd",
  "token",
  "secret",
  "apikey",
  "api_key",
  "auth",
  "credentials",
  "credential",
  "jwt",
  "key",
  "private",
  "ssn",
  "cvv",
  "session",
  "bearer",
  "accesstoken",
  "access_token",
  "refreshtoken",
  "refresh_token",
] as const;

export const SUPPORTED_EXTENSIONS: readonly string[] = [
  ".js",
  ".jsx",
  ".ts",
  ".tsx",
  ".mjs",
  ".cjs",
] as const;

export const DEFAULT_IGNORED_DIRS: readonly string[] = [
  "node_modules",
  "dist",
  "build",
  "out",
  ".next",
  ".nuxt",
  ".git",
  "coverage",
  ".cache",
  ".turbo",
  ".parcel-cache",
  ".vercel",
] as const;
