import { promises as fs } from "node:fs";
import { execSync } from "node:child_process";
import * as path from "node:path";

const HOOK_MARKER = "# console-guard pre-commit hook";

const HOOK_SCRIPT = `#!/bin/sh
${HOOK_MARKER}
# This hook scans staged files for risky console statements before allowing
# the commit. Re-run \`npx console-guard install-hook\` to refresh it.

STAGED=$(git diff --cached --name-only --diff-filter=ACM | grep -E '\\.(js|jsx|ts|tsx|mjs|cjs)$' || true)

if [ -z "$STAGED" ]; then
  exit 0
fi

# Run console-guard against staged files. The CLI exits with:
#   0 — clean or only low/medium risk
#   1 — high-risk findings detected
npx --no-install console-guard scan --hook-mode $STAGED
STATUS=$?

if [ $STATUS -ne 0 ]; then
  echo ""
  echo "console-guard: HIGH risk console statements found in staged files."
  echo "Review the output above, remove or sanitize the offending statements,"
  echo "then re-stage and commit. Use --no-verify only if you understand the risk."
  exit 1
fi

exit 0
`;

function getGitHooksDir(cwd: string): string {
  try {
    const out = execSync("git rev-parse --git-path hooks", {
      cwd,
      stdio: ["ignore", "pipe", "ignore"],
    })
      .toString()
      .trim();
    return path.isAbsolute(out) ? out : path.resolve(cwd, out);
  } catch {
    throw new Error(
      "Not a git repository. Run `git init` first or run this command from inside a git repo.",
    );
  }
}

export interface InstallHookResult {
  hookPath: string;
  action: "created" | "replaced" | "appended";
  backupPath?: string;
}

export async function installHook(cwd: string = process.cwd()): Promise<InstallHookResult> {
  const hooksDir = getGitHooksDir(cwd);
  await fs.mkdir(hooksDir, { recursive: true });
  const hookPath = path.join(hooksDir, "pre-commit");

  let action: InstallHookResult["action"] = "created";
  let backupPath: string | undefined;

  let existing = "";
  try {
    existing = await fs.readFile(hookPath, "utf8");
  } catch {
    existing = "";
  }

  if (existing.includes(HOOK_MARKER)) {
    action = "replaced";
    await fs.writeFile(hookPath, HOOK_SCRIPT, { mode: 0o755 });
  } else if (existing.trim().length > 0) {
    backupPath = `${hookPath}.backup-${Date.now()}`;
    await fs.writeFile(backupPath, existing, "utf8");
    action = "appended";
    await fs.writeFile(hookPath, HOOK_SCRIPT, { mode: 0o755 });
  } else {
    await fs.writeFile(hookPath, HOOK_SCRIPT, { mode: 0o755 });
  }

  await fs.chmod(hookPath, 0o755);

  return { hookPath, action, backupPath };
}

export async function uninstallHook(
  cwd: string = process.cwd(),
): Promise<{ removed: boolean; hookPath: string }> {
  const hooksDir = getGitHooksDir(cwd);
  const hookPath = path.join(hooksDir, "pre-commit");
  try {
    const existing = await fs.readFile(hookPath, "utf8");
    if (existing.includes(HOOK_MARKER)) {
      await fs.unlink(hookPath);
      return { removed: true, hookPath };
    }
  } catch {
    // hook does not exist
  }
  return { removed: false, hookPath };
}

export function getStagedFiles(cwd: string = process.cwd()): string[] {
  try {
    const out = execSync(
      "git diff --cached --name-only --diff-filter=ACM",
      { cwd, stdio: ["ignore", "pipe", "ignore"] },
    )
      .toString()
      .trim();
    if (!out) return [];
    return out
      .split(/\r?\n/)
      .filter((f) => /\.(js|jsx|ts|tsx|mjs|cjs)$/.test(f))
      .map((f) => path.resolve(cwd, f));
  } catch {
    return [];
  }
}
