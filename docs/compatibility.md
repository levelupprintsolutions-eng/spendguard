# Grok Build and Claude Code compatibility

Checked December 7, 2026 against the Grok Build hooks docs and the Claude Code changelog through 2.1.337. No Grok Build or Claude Code binary was available in this environment, so the notes below are from those docs, not from running either app.

## Grok Build (Cursor)

SpaceXSI renamed Cursor to Grok Build on November 30, 2026. The Agents Window hooks page still describes the same contract spendguard already installs:

| Piece | What the docs say now |
| --- | --- |
| Config file | `.cursor/hooks.json` in the project, or `~/.cursor/hooks.json` for the user. `"version": 1`. |
| Enterprise file | `/etc/cursor/hooks.json` on Linux, the same Cursor paths on macOS and Windows. |
| Event names | camelCase: `preToolUse`, `beforeShellExecution`, `stop`, and the rest. |
| Payload | `cursor_version`, `transcript_path`, `conversation_id`. The version field is documented as the Grok Build version and the example is still `"1.7.2"`. |
| Environment | `CURSOR_PROJECT_DIR`, `CURSOR_VERSION`, `CURSOR_TRANSCRIPT_PATH`, `CURSOR_PLUGIN_ROOT`. No replacement `GROK_*` names are listed for the Agents Window. |
| Terminal UI | Native hooks live in `~/.grok/hooks/*.json` and use PascalCase plus `hookEventName`. That UI also reads `.cursor/hooks.json`, including camelCase names. |

`spendguard init --adapter cursor` and `--adapter grok` write the one `.cursor/hooks.json`. A second file under `~/.grok/hooks/` is not written, because the Terminal UI would then run the same hook twice. The adapter accepts `hookEventName`, `sessionId`, `transcriptPath`, and `grok_version` in addition to the documented Cursor fields.

### What the dollar figure means

On The X Subscription (Plus, Premium, Super, Ultra, and the matching Teams seats):

- Included models are Grok 4.7, Grok 4.6, Grok 4.5, and Composer 2.5. They draw one weekly pool shared with Grok. That pool is not dollars. The rates on the pricing page apply only when you pay for usage beyond the pool.
- Claude, Gemini, and GPT are not in the pool. On Premium and above they are billed at API list price from prepaid credit, from the first request. spendguard's list-price estimate is that charge. Plus and Free cannot select those models.
- Teams and Enterprise add a Grok Build Token Rate of $0.25 per million tokens on eligible third-party requests, on top of list price. Individual plans do not. spendguard does not add that $0.25.

Legacy Hobby, Start, Pro, Pro+, Ultra, and Teams Standard or Premium seats keep two monthly pools and on-demand usage. List price is not the invoice for usage inside those pools.

Hook payloads still do not include token counts. A dollar cap applies only when `transcript_path` parses as Claude-style JSONL. Otherwise the kill switch is what actually stops the next tool call.

## Claude Code 2.1.333 through 2.1.337

The changelog does not rename hook events, the settings file, or the `message.usage` fields the transcript parser reads. 2.1.337 adds a `built_in` flag on MCP server details delivered to hooks. spendguard ignores unknown fields, so that addition does not change a decision. 2.1.335 notes that a `claude -p` process killed with SIGTERM can omit a running command's result from the transcript. Token usage that was already flushed is still read. Usage that was never written cannot be reconstructed.

### Interrupt (2.1.335)

`Interrupt` fires when a person, another session, or the system stops a turn. `Stop` does not fire for that turn, so without this hook the partial reply would sit in the transcript until the next tool or prompt. The hook re-reads `transcript_path` and records whatever assistant usage is already there. It does not send `decision: "block"` or `continue: false`. The interrupt has already happened, and those fields on `Stop` mean "keep working."

Claude Code 2.1.331 and older open a dialog at startup when settings name a hook they do not know (`PreSkillShellCommand` is the documented case). `spendguard init` runs `claude --version` and writes `Interrupt` only when the version is 2.1.335 or newer. If `claude` is not on `PATH`, or the version cannot be parsed, the hook is left out. Run `init` again after upgrading.

### Organization-wide hooks (2.1.336)

Claude Code 2.1.336 applies hooks and a status line from an organization managed in Anthropic's Enterprise Admin Console, including hooks already saved in the console. To deploy spendguard that way, paste the same `hooks` object `spendguard init` writes into the console's managed settings. Use the absolute path to the `spendguard` binary on the machines that will run it, or a path your image already provides. Managed hooks are the ones user and project `disableAllHooks` cannot turn off.

This repository does not ship a console export or a plugin. The local `init` command is unchanged for a developer machine. Cloud sessions still do not read a laptop's `~/.claude/settings.json`. A project `.claude/settings.json`, or the console-managed copy, is what those sessions can see.

## Claude Code 2.1.339 through 2.1.346

Checked December 14, 2026 against the changelog. No Claude Code binary was available here.

- Tool, permission, and Stop hooks now include `model` and `context_window.context_window_size` (2.1.345). spendguard uses `model` only to price a transcript message that has no model of its own. A message that already names a model keeps that id. `context_window_size` is ignored; the token counts in `message.usage` are what get priced.
- `last_assistant_message` on Stop could previously be an earlier turn's reply when the current turn ended with no text (fixed in 2.1.339). Metering never reads that field. It reads `message.usage` in the JSONL transcript.
- An async hook that exits 2 is now shown to Claude, and a background hook failure is no longer silent (2.1.345). spendguard's deny and kill path still exits 0 and prints a JSON reason (`continue: false`, or `permissionDecision: "deny"`). A crash on `PreToolUse`, `PermissionRequest`, or `UserPromptSubmit` still fails closed: exit 2 (exit 1 on `PermissionRequest`) and `spendguard hook failed: …` on stderr, which Claude can now surface. `Stop` still exits 0 on a crash. Exit 2 on Stop means keep working.
- Auto mode ignores approvals from hooks that live on a skill, command, or agent (2.1.345). Settings and plugin hooks still count. `spendguard init` writes `~/.claude/settings.json` or `.claude/settings.json` only. The bundled skill has no hook frontmatter.
- OpenTelemetry spans now carry each request's cost and `canonical_model` (2.1.345). That is a possible exact-cost source later. This change does not ingest those spans. Hooks remain the only way to refuse a tool.

## Codex CLI 0.177

Checked December 14, 2026 against the Codex changelog and the hooks docs. No Codex binary was available here.

- `-c` / `--config` is limited to legacy keys (0.175.0). `codex cloud` and `codex apply` were removed. The installer, docs, and tests do not use those commands or flags. Cloud runs, if you need them, are `codex exec --cloud`.
- Agent Plugins can declare hooks in `plugin.json`, trusted by the hook's content hash. A plugin update can leave the hook untrusted so it stops running while tool calls still proceed. spendguard stays in `hooks.json`. `spendguard doctor` (and a non-JSON `spendguard status`) warns when neither the user nor the project hooks file contains a `--spendguard` command.
- GPT-6.3 Astra is the default model (0.177.3). Its published rates are in `prices/openai.json`, sourced from the model page. A usage record that does not name the cache-write duration is not split between the 30-minute and 12-hour write prices.

## Claude Code 2.1.347 through 2.1.353

Checked December 21, 2026 against the changelog. No Claude Code binary was available here, so these notes are from that changelog, not from running the app.

- 2.1.353: `disableAllHooks` in user settings now wins over a project's `.claude/settings.json`, but not over `settings.local.json`. `spendguard init` writes user settings by default (`~/.claude/settings.json`) and project settings with `--project`. `spendguard doctor` warns when spendguard's Claude hooks are only in the project `.claude/settings.json` and the user settings have `disableAllHooks: true`, because those hooks would not run. User or project `disableAllHooks` does not turn off organization-managed hooks.
- 2.1.348: `claude -p` warns on stderr when it continues even though a managed hook could not run, timed out, or returned invalid JSON. A managed spendguard hook that fails to start, times out, or prints invalid JSON may not block the tool call in a headless run, so the cap is not enforced for that call. Look for that stderr warning. spendguard's own deny path prints one JSON object. A crash prints no stdout and `spendguard hook failed: …` on stderr. That crash path was not changed.
- 2.1.349 and 2.1.352: `PostToolUse` can see little or no output, or an empty success, for a command that moves to the background. spendguard does not price `PostToolUse` tool output. Claude usage comes from `message.usage` in the JSONL transcript at `transcript_path`. A `PostToolUse` hook still re-reads that transcript.

## Codex CLI 0.178 through 0.179

Checked December 21, 2026 against the Codex changelog. No Codex binary was available here, so these notes are from that changelog, not from running the app.

- 0.178.0: hook inputs can include opt-in workspace roots, and `codex exec --json` reports hook prompts and subagent activity. spendguard reads the hook fields it already knows and ignores the rest. A payload with extra fields still records `PostModelRequest.token_usage` and can still deny `PreToolUse`.
- 0.179.0: thread reattach hooks receive per-call host data. spendguard does not install a reattach hook, and unknown fields on the hooks it does install are ignored. No behavior change.

## Claude Code 2.1.354 through 2.1.358

Checked December 28, 2026 against the changelog and the Claude pricing page. No Claude Code binary was available here.

- 2.1.354 made Claude Opus 5.6 (`claude-opus-5-6`) and Claude Sonnet 5.6 (`claude-sonnet-5-6`) the default Opus and Sonnet on most plans. Their published rates are in `prices/anthropic.json`. Without those rows, `claude-opus-5-6` matched the shorter `claude-opus-5` prefix and `claude-sonnet-5-6` matched `claude-sonnet-5`, which over-billed cache reads.
- `mcp_tool` hooks can retry and run twice. spendguard installs command hooks, not `mcp_tool` hooks. A command hook that runs twice re-reads the transcript. Message ids are billed once, and a repeated Codex `token_usage` key replaces the earlier event.
- Managed `PostToolUse` hooks can no longer turn a failed tool call into a success. spendguard's `PostToolUse` hook does not rewrite tool output.
- The 2.1.353 change that let `SubagentStop` read structured output in `last_assistant_message` was reverted. spendguard never priced that field.
- `SessionStart` hooks that were skipped when the config folder was read-only run again. spendguard's `SessionStart` hook does not add spend of its own. The next hook still reads the transcript.
