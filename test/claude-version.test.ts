import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import "./env.js";
import {
  detectClaudeVersion,
  preSkillShellInstallNote,
  supportsPreSkillShellCommand,
} from "../src/claude-version.js";

test("PreSkillShellCommand support starts at Claude Code 2.1.332", () => {
  assert.equal(supportsPreSkillShellCommand("2.1.332"), true);
  assert.equal(supportsPreSkillShellCommand("2.1.332 (Claude Code)"), true);
  assert.equal(supportsPreSkillShellCommand("v2.1.400\n"), true);
  assert.equal(supportsPreSkillShellCommand("2.2.0"), true);
  assert.equal(supportsPreSkillShellCommand("3.0.0"), true);
  assert.equal(supportsPreSkillShellCommand("2.1.331"), false);
  assert.equal(supportsPreSkillShellCommand("2.1.331 (Claude Code)"), false);
  assert.equal(supportsPreSkillShellCommand("2.0.14"), false);
  assert.equal(supportsPreSkillShellCommand("2.1"), false);
  assert.equal(supportsPreSkillShellCommand(""), false);
  assert.equal(supportsPreSkillShellCommand(null), false);
  assert.match(preSkillShellInstallNote(null), /did not return a version/);
  assert.match(preSkillShellInstallNote("2.1.331"), /needs 2\.1\.332/);
  assert.match(preSkillShellInstallNote("2.1.332"), /on \(Claude Code 2\.1\.332\)/);
});

test("claude --version detection skips a missing, slow, or unversioned binary", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "spendguard-claude-bin-"));
  const bare = { ...process.env, PATH: "/usr/bin:/bin" };
  assert.equal(detectClaudeVersion({ env: bare, timeoutMs: 500 }), null);

  const env = { ...process.env, PATH: `${root}${path.delimiter}/usr/bin:/bin` };
  writeClaude(root, "#!/bin/sh\necho '2.1.332 (Claude Code)'\n");
  assert.equal(detectClaudeVersion({ env, timeoutMs: 500 }), "2.1.332");

  writeClaude(root, "#!/bin/sh\necho '2.1.340' >&2\nexit 1\n");
  assert.equal(detectClaudeVersion({ env, timeoutMs: 500 }), "2.1.340");

  writeClaude(root, "#!/bin/sh\necho 'Claude Code ready'\n");
  assert.equal(detectClaudeVersion({ env, timeoutMs: 500 }), null);

  writeClaude(root, "#!/bin/sh\nexec sleep 30\n");
  assert.equal(detectClaudeVersion({ env, timeoutMs: 300 }), null);
});

function writeClaude(dir: string, body: string): void {
  const file = path.join(dir, "claude");
  fs.writeFileSync(file, body, { mode: 0o755 });
}
