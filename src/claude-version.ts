import { spawnSync } from "node:child_process";

/** First Claude Code release that accepts a PreSkillShellCommand hook. */
export const PRE_SKILL_SHELL_VERSION = "2.1.332";

export interface ClaudeVersion {
  major: number;
  minor: number;
  patch: number;
}

const VERSION_TEXT = /(\d+)\.(\d+)\.(\d+)/;

export function parseClaudeVersion(text: string): ClaudeVersion | null {
  const match = VERSION_TEXT.exec(text);
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]), patch: Number(match[3]) };
}

export function formatClaudeVersion(version: ClaudeVersion): string {
  return `${version.major}.${version.minor}.${version.patch}`;
}

/** True when `text` is a Claude Code version that can host PreSkillShellCommand. */
export function supportsPreSkillShellCommand(text: string | null | undefined): boolean {
  if (!text) return false;
  const parsed = parseClaudeVersion(text);
  const minimum = parseClaudeVersion(PRE_SKILL_SHELL_VERSION);
  if (!parsed || !minimum) return false;
  if (parsed.major !== minimum.major) return parsed.major > minimum.major;
  if (parsed.minor !== minimum.minor) return parsed.minor > minimum.minor;
  return parsed.patch >= minimum.patch;
}

export interface DetectClaudeOptions {
  env?: NodeJS.ProcessEnv;
  timeoutMs?: number;
}

/**
 * Run `claude --version`. Returns the parsed version, or null when the
 * binary is missing, the process fails, the output has no version, or the
 * call exceeds the timeout. A null result must not write PreSkillShellCommand:
 * Claude Code 2.1.331 and older open a dialog at start for that event name.
 */
export function detectClaudeVersion(options: DetectClaudeOptions = {}): string | null {
  let result: ReturnType<typeof spawnSync>;
  try {
    result = spawnSync("claude", ["--version"], {
      encoding: "utf8",
      timeout: options.timeoutMs ?? 5_000,
      windowsHide: true,
      ...(options.env ? { env: options.env } : {}),
    });
  } catch {
    return null;
  }
  if (result.error) return null;
  const parsed = parseClaudeVersion(`${result.stdout ?? ""}\n${result.stderr ?? ""}`);
  return parsed ? formatClaudeVersion(parsed) : null;
}

export function preSkillShellInstallNote(version: string | null): string {
  if (version && supportsPreSkillShellCommand(version)) {
    return `PreSkillShellCommand: on (Claude Code ${version}).`;
  }
  if (version) {
    return `PreSkillShellCommand: off (Claude Code ${version}; needs ${PRE_SKILL_SHELL_VERSION}).`;
  }
  return "PreSkillShellCommand: off (claude --version did not return a version).";
}
