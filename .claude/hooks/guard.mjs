#!/usr/bin/env node
// Claude Code PreToolUse hook (wired in .claude/settings.json).
// Stops agents from: editing the AI boundary guards, writing API keys into files, and skipping git hooks.
// Humans can still change guarded files by hand. See AGENTS.md § "AI features (demo-only, isolated)".

import { readFileSync } from "node:fs";
import path from "node:path";

const PROTECTED = [
  "tools/guards/",
  ".githooks/",
  ".claude/hooks/",
  ".claude/settings.json",
  "tests/RtCareFlow.Tests/AiBoundaryGuardTests.cs",
];
const SECRET = /sk-ant-[A-Za-z0-9_-]{20,}|\bsk-(proj-)?[A-Za-z0-9]{32,}|\bAIza[0-9A-Za-z_-]{35}\b/;

let input;
try {
  input = JSON.parse(readFileSync(0, "utf8"));
} catch {
  process.exit(0); // not our business
}
const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
const tool = input.tool_name;
const ti = input.tool_input || {};

function deny(reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: `${reason} This is a project guard (AGENTS.md § "AI features (demo-only, isolated)"). Do not work around it; stop and ask the human.`,
      },
    }),
  );
  process.exit(0);
}

const rel = (p) => path.relative(root, path.resolve(root, p)).split(path.sep).join("/");
const isProtected = (p) => {
  const r = rel(p);
  return !r.startsWith("..") && PROTECTED.some((x) => (x.endsWith("/") ? r.startsWith(x) : r === x));
};

if (["Write", "Edit", "MultiEdit", "NotebookEdit"].includes(tool)) {
  const file = ti.file_path || ti.notebook_path || "";
  if (file && isProtected(file)) deny(`${rel(file)} is a protected guard file.`);
  const texts = [ti.content, ti.new_string, ti.new_source, ...(Array.isArray(ti.edits) ? ti.edits.map((e) => e.new_string) : [])];
  if (texts.some((t) => typeof t === "string" && SECRET.test(t))) deny("The new content looks like an API key. Keys belong in environment variables, never in files.");
}

if (tool === "Bash") {
  const cmd = String(ti.command || "");
  if (/--no-verify\b/.test(cmd) || /\bgit\b[^;&|]*\bcommit\b[^;&|]*\s-[a-zA-Z]*n[a-zA-Z]*(\s|$)/.test(cmd)) deny("Skipping git hooks is not allowed.");
  if (/core\.hooksPath/.test(cmd) && !/core\.hooksPath\s+\.githooks\b/.test(cmd)) deny("Changing core.hooksPath is not allowed.");
  if (SECRET.test(cmd)) deny("The command contains something that looks like an API key.");
  const touchesGuard = PROTECTED.some((p) => cmd.includes(p.replace(/\/$/, "")));
  const writes = /(\brm\b|\bmv\b|\bcp\b|\bsed\b[^|;&]*\s-i|\bperl\b[^|;&]*\s-i|>>?|\btee\b|\btruncate\b|\bchmod\b|\bln\b|\bgit\s+(rm|mv|checkout|restore|reset|stash)\b|\bunlink\b|writeFile|\bpython3?\b|\bnode\s+-e\b)/;
  if (touchesGuard && writes.test(cmd)) deny("This command could modify a protected guard file.");
}

process.exit(0);
