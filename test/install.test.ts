import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import "./env.js";
import { parseClaudeVersion, supportsClaudeInterrupt } from "../src/claude-version.js";
import { parseAdapterId } from "../src/adapters/index.js";
import { claudeProjectHooksWarning, codexHookWarning, installHooks, invocation, uninstallHooks } from "../src/install.js";
import { isRecord } from "../src/jsonutil.js";

test("Claude install is idempotent and leaves existing hooks in place", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spendguard-install-"));
  const settings = path.join(dir, "settings.json");
  fs.writeFileSync(
    settings,
    JSON.stringify({
      hooks: {
        PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo keep" }] }],
      },
    }),
  );
  const invoke = invocation("claude-code", "/usr/bin/node", "/opt/spendguard/dist/src/cli.js");
  installHooks({ adapter: "claude-code", settingsPath: settings, invocation: invoke });
  installHooks({ adapter: "claude-code", settingsPath: settings, invocation: invoke });
  const parsed = JSON.parse(fs.readFileSync(settings, "utf8")) as unknown;
  assert.ok(isRecord(parsed) && isRecord(parsed.hooks));
  const groups = parsed.hooks.PreToolUse;
  assert.ok(Array.isArray(groups));
  const commands: unknown[] = [];
  for (const group of groups) {
    assert.ok(isRecord(group) && Array.isArray(group.hooks));
    commands.push(...group.hooks);
  }
  const ours = commands.filter((hook) => isRecord(hook) && Array.isArray(hook.args) && hook.args.includes("--spendguard"));
  const kept = commands.filter((hook) => isRecord(hook) && hook.command === "echo keep");
  assert.equal(ours.length, 1);
  assert.equal(kept.length, 1);
  const pre = ours[0];
  assert.ok(isRecord(pre));
  assert.equal(pre.onFailure, "block");
  uninstallHooks(settings);
  const after = JSON.parse(fs.readFileSync(settings, "utf8")) as { hooks: { PreToolUse: Array<{ hooks: unknown[] }> } };
  const remaining = after.hooks.PreToolUse.flatMap((group) => group.hooks);
  assert.equal(remaining.length, 1);
});

test("Cursor install writes a fail-closed permission hook", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spendguard-cursor-"));
  const settings = path.join(dir, "hooks.json");
  const invoke = invocation("cursor", "/usr/bin/node", "/tmp/my dir/cli.js");
  installHooks({ adapter: "cursor", settingsPath: settings, invocation: invoke });
  const parsed = JSON.parse(fs.readFileSync(settings, "utf8")) as {
    version: number;
    hooks: { preToolUse: Array<{ command: string; failClosed: boolean }> };
  };
  assert.equal(parsed.version, 1);
  assert.equal(parsed.hooks.preToolUse.length, 1);
  assert.equal(parsed.hooks.preToolUse[0]?.failClosed, true);
  assert.match(parsed.hooks.preToolUse[0]?.command ?? "", /--adapter' 'cursor'/);
  assert.match(parsed.hooks.preToolUse[0]?.command ?? "", /my dir/);
});

test("Claude Interrupt is installed only on 2.1.335 and newer", () => {
  assert.deepEqual(parseClaudeVersion("2.1.337 (Claude Code)"), { major: 2, minor: 1, patch: 337 });
  assert.equal(supportsClaudeInterrupt("2.1.334"), false);
  assert.equal(supportsClaudeInterrupt("2.1.335"), true);
  assert.equal(supportsClaudeInterrupt(null), false);
  assert.equal(supportsClaudeInterrupt(undefined), false);

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spendguard-interrupt-"));
  const settings = path.join(dir, "settings.json");
  const invoke = invocation("claude-code", "/usr/bin/node", "/opt/spendguard/dist/src/cli.js");
  installHooks({
    adapter: "claude-code",
    settingsPath: settings,
    invocation: invoke,
    claudeVersion: "2.1.337",
  });
  const parsed = JSON.parse(fs.readFileSync(settings, "utf8")) as { hooks: Record<string, unknown> };
  assert.ok(Array.isArray(parsed.hooks.Interrupt));
  installHooks({
    adapter: "claude-code",
    settingsPath: settings,
    invocation: invoke,
    claudeVersion: "2.1.332",
  });
  const older = JSON.parse(fs.readFileSync(settings, "utf8")) as { hooks: Record<string, unknown> };
  assert.equal(older.hooks.Interrupt, undefined);
  installHooks({
    adapter: "claude-code",
    settingsPath: path.join(dir, "missing.json"),
    invocation: invoke,
    claudeVersion: null,
  });
  const missing = JSON.parse(fs.readFileSync(path.join(dir, "missing.json"), "utf8")) as { hooks: Record<string, unknown> };
  assert.equal(missing.hooks.Interrupt, undefined);
  assert.equal(parseAdapterId("grok"), "cursor");
  assert.equal(parseAdapterId("grok-build"), "cursor");
});

test("doctor warns until the Codex hook is in hooks.json", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spendguard-codex-"));
  const previous = process.env.CODEX_HOME;
  process.env.CODEX_HOME = dir;
  try {
    const missing = codexHookWarning(dir);
    assert.match(String(missing), /not registered/);
    assert.match(String(missing), /plugin\.json/);
    fs.mkdirSync(path.join(dir, ".codex"), { recursive: true });
    const project = path.join(dir, ".codex", "hooks.json");
    fs.writeFileSync(project, JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ command: "node spendguard.js hook --spendguard --adapter codex" }] }] } }));
    assert.equal(codexHookWarning(dir), null);
  } finally {
    if (previous === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = previous;
  }
});

test("doctor warns when project Claude hooks are disabled by user settings", () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "spendguard-claude-home-"));
  const project = fs.mkdtempSync(path.join(os.tmpdir(), "spendguard-claude-project-"));
  fs.mkdirSync(path.join(home, ".claude"), { recursive: true });
  fs.mkdirSync(path.join(project, ".claude"), { recursive: true });
  const userSettings = path.join(home, ".claude", "settings.json");
  const projectSettings = path.join(project, ".claude", "settings.json");
  const hook = { hooks: { PreToolUse: [{ hooks: [{ type: "command", command: "node spendguard.js hook --spendguard" }] }] } };
  fs.writeFileSync(projectSettings, JSON.stringify(hook));
  fs.writeFileSync(userSettings, JSON.stringify({ disableAllHooks: true }));
  const warning = claudeProjectHooksWarning(project, home);
  assert.match(String(warning), /disableAllHooks/);
  assert.match(String(warning), /settings\.local\.json/);
  assert.match(String(warning), /organization-managed/);

  fs.writeFileSync(path.join(project, ".claude", "settings.local.json"), JSON.stringify(hook));
  assert.equal(claudeProjectHooksWarning(project, home), null);

  fs.unlinkSync(path.join(project, ".claude", "settings.local.json"));
  fs.writeFileSync(userSettings, JSON.stringify({ disableAllHooks: true, ...hook }));
  assert.equal(claudeProjectHooksWarning(project, home), null);

  fs.writeFileSync(userSettings, JSON.stringify({ disableAllHooks: false }));
  assert.equal(claudeProjectHooksWarning(project, home), null);
});
