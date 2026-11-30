import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import "./env.js";
import { claudeHookSpecs } from "../src/adapters/claude.js";
import { installHooks, invocation, uninstallHooks } from "../src/install.js";
import { isRecord } from "../src/jsonutil.js";

/** Hooks that refuse an action. Stop is not in this list: blocking a Stop keeps the model working. */
const ENFORCING = ["PreToolUse", "PermissionRequest", "PostToolBatch", "UserPromptSubmit", "PreSkillShellCommand"];

function ourHooksByEvent(settingsPath: string): Map<string, Record<string, unknown>[]> {
  const parsed = JSON.parse(fs.readFileSync(settingsPath, "utf8")) as unknown;
  assert.ok(isRecord(parsed) && isRecord(parsed.hooks));
  const found = new Map<string, Record<string, unknown>[]>();
  for (const [event, groups] of Object.entries(parsed.hooks)) {
    if (!Array.isArray(groups)) continue;
    const ours: Record<string, unknown>[] = [];
    for (const group of groups) {
      if (!isRecord(group) || !Array.isArray(group.hooks)) continue;
      for (const hook of group.hooks) {
        if (isRecord(hook) && Array.isArray(hook.args) && hook.args.includes("--spendguard")) ours.push(hook);
      }
    }
    if (ours.length) found.set(event, ours);
  }
  return found;
}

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

test("installed Claude settings set onFailure block on every enforcing hook", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spendguard-fail-closed-"));
  const settings = path.join(dir, "settings.json");
  const invoke = invocation("claude-code", "/usr/bin/node", "/opt/spendguard/dist/src/cli.js");
  installHooks({ adapter: "claude-code", settingsPath: settings, invocation: invoke, claudeVersion: "2.1.332" });
  const installed = ourHooksByEvent(settings);
  assert.deepEqual(
    claudeHookSpecs.filter((spec) => spec.onFailure === "block").map((spec) => spec.event),
    ENFORCING,
  );
  for (const event of ENFORCING) {
    const hooks = installed.get(event);
    assert.equal(hooks?.length, 1, event);
    assert.equal(hooks?.[0]?.onFailure, "block", event);
  }
  for (const [event, hooks] of installed) {
    if (ENFORCING.includes(event)) continue;
    for (const hook of hooks) assert.equal(hook.onFailure, undefined, event);
  }
  assert.ok(installed.has("Stop"));
  assert.equal(installed.get("Stop")?.[0]?.onFailure, undefined);
});

test("PreSkillShellCommand is installed only on Claude Code 2.1.332 or newer", () => {
  const invoke = invocation("claude-code", "/usr/bin/node", "/opt/spendguard/dist/src/cli.js");
  const present = ["2.1.332", "2.1.332 (Claude Code)", "2.1.333", "2.2.0", "3.0.0"];
  const absent = ["2.1.331", "2.1.331 (Claude Code)", "2.1.295", "2.0.0", "2.1", "not a version", null];
  for (const version of present) {
    const settings = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "spendguard-skill-on-")), "settings.json");
    installHooks({ adapter: "claude-code", settingsPath: settings, invocation: invoke, claudeVersion: version });
    assert.equal(ourHooksByEvent(settings).get("PreSkillShellCommand")?.[0]?.onFailure, "block", version);
  }
  for (const version of absent) {
    const settings = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "spendguard-skill-off-")), "settings.json");
    installHooks({ adapter: "claude-code", settingsPath: settings, invocation: invoke, claudeVersion: version });
    assert.equal(ourHooksByEvent(settings).has("PreSkillShellCommand"), false, String(version));
    assert.equal(ourHooksByEvent(settings).get("PreToolUse")?.[0]?.onFailure, "block");
  }
});

test("re-init on an older Claude Code removes PreSkillShellCommand and keeps other hooks", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "spendguard-skill-drop-"));
  const settings = path.join(dir, "settings.json");
  const invoke = invocation("claude-code", "/usr/bin/node", "/opt/spendguard/dist/src/cli.js");
  installHooks({ adapter: "claude-code", settingsPath: settings, invocation: invoke, claudeVersion: "2.1.332" });
  const parsed = JSON.parse(fs.readFileSync(settings, "utf8")) as {
    hooks: { PreSkillShellCommand: Array<{ hooks: unknown[] }> };
  };
  parsed.hooks.PreSkillShellCommand[0]?.hooks.push({ type: "command", command: "echo keep-skill" });
  fs.writeFileSync(settings, JSON.stringify(parsed));
  const again = installHooks({ adapter: "claude-code", settingsPath: settings, invocation: invoke, claudeVersion: "2.1.331" });
  assert.equal(again.changed, true);
  const after = JSON.parse(fs.readFileSync(settings, "utf8")) as {
    hooks: { PreSkillShellCommand: Array<{ hooks: Array<{ command?: string }> }>; PreToolUse: unknown };
  };
  const remaining = after.hooks.PreSkillShellCommand.flatMap((group) => group.hooks);
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0]?.command, "echo keep-skill");
  assert.equal(ourHooksByEvent(settings).has("PreSkillShellCommand"), false);
  assert.equal(ourHooksByEvent(settings).get("PreToolUse")?.[0]?.onFailure, "block");
  const steady = installHooks({ adapter: "claude-code", settingsPath: settings, invocation: invoke, claudeVersion: "2.1.331" });
  assert.equal(steady.changed, false);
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
