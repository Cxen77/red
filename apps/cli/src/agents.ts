import { spawn, spawnSync } from "node:child_process";
import type { DetectedError } from "@hotfix/shared/logs";
import { c, say, warn } from "./ui";

export type AgentName = "claude" | "codex";

export function isAgentName(v: string): v is AgentName {
  return v === "claude" || v === "codex";
}

export function agentInstalled(agent: AgentName): boolean {
  const res = spawnSync(agent, ["--version"], {
    stdio: "ignore",
    shell: process.platform === "win32",
  });
  return res.status === 0;
}

export function buildFixPrompt(err: DetectedError, command: string, incidentUrl?: string): string {
  return [
    `A crash just happened while running \`${command}\` in this repository.`,
    "",
    `Error: ${err.errorType ? `${err.errorType}: ` : ""}${err.message}`,
    "",
    "Stack trace:",
    "```",
    err.stack.slice(0, 6000),
    "```",
    incidentUrl ? `\nHotfix incident: ${incidentUrl}` : "",
    "",
    "Find the root cause and apply the smallest correct fix directly in the code.",
    "- Fix it where the bad state originates; don't just swallow the error.",
    "- No refactors, renames or formatting changes. Don't add dependencies.",
    "- If the cause is environmental (missing env var, service down), don't change code; explain what to do instead.",
    "Finish with a one-sentence summary of what you changed.",
  ].join("\n");
}

/**
 * The agent's arguments. With `prompt` null the prompt goes in over stdin instead: on Windows the
 * agent starts through cmd.exe, which would cut a multi-line prompt at its first line and run
 * anything after a `&` in an error message.
 */
function agentArgs(agent: AgentName, prompt: string | null): string[] {
  switch (agent) {
    case "claude":
      // Print mode; allow file edits without prompting, nothing else.
      return [
        "-p",
        ...(prompt === null ? [] : [prompt]),
        "--permission-mode",
        "acceptEdits",
        "--allowedTools",
        "Read,Grep,Glob,Edit,Write",
      ];
    case "codex":
      // Edits limited to the workspace, no approval prompts.
      return ["exec", "--sandbox", "workspace-write", prompt ?? "-"];
  }
}

/** Run the user's own coding agent (their subscription, their auth) on a crash. */
export function runAgentFix(agent: AgentName, prompt: string): Promise<number> {
  say(`handing the crash to ${c.bold(agent === "claude" ? "Claude Code" : "Codex")}…`);
  const windows = process.platform === "win32";
  return new Promise((resolve) => {
    const child = spawn(agent, agentArgs(agent, windows ? null : prompt), {
      stdio: [windows ? "pipe" : "ignore", "pipe", "pipe"],
      shell: windows,
    });
    if (windows) {
      // The agent may exit before reading stdin; the exit code reports that, not a crash here.
      child.stdin?.on("error", () => {});
      child.stdin?.end(prompt);
    }
    const prefix = c.dim(`${agent} ▸ `);
    const write = (chunk: Buffer) => {
      for (const line of chunk.toString().split(/\r?\n/)) {
        if (line.trim()) process.stderr.write(`${prefix}${c.dim(line)}\n`);
      }
    };
    child.stdout?.on("data", write);
    child.stderr?.on("data", write);
    child.on("error", (err) => {
      warn(`couldn't start ${agent}: ${err.message}`);
      resolve(1);
    });
    child.on("close", (code) => {
      if (code === 0) say(c.green(`${agent} finished. Your dev server should pick up the change.`));
      else warn(`${agent} exited with code ${code}`);
      resolve(code ?? 1);
    });
  });
}
