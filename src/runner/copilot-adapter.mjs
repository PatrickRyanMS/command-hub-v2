import { spawn } from "node:child_process";
import { stopProcessTree } from "./process-tree.mjs";

/**
 * Creates a native Copilot CLI runtime adapter (or a deterministic simulated adapter for tests).
 * Keeps the runtime thin: no JSON-envelope conversation protocol or 4-bucket footprint ceremony.
 */
export function createCopilotAdapter({ mode = "auto", command = "copilot" } = {}) {
  const activeProcesses = new Map();

  async function runTurn({
    laneId,
    worktreePath,
    model,
    role,
    prompt,
    systemGuidance = "",
    onEvent = () => {},
    requestApproval = null,
    contextState = { currentTokens: 0, tokenLimit: 256000 },
  }) {
    if (mode === "simulated") {
      return runSimulatedTurn({ laneId, model, role, prompt, onEvent, requestApproval, contextState });
    }

    return new Promise((resolveTurn, rejectTurn) => {
      const fullPrompt = systemGuidance ? `${systemGuidance}\n\n${prompt}` : prompt;
      const args = ["-p", fullPrompt, "--model", model, "--allow-all-paths"];
      let child;
      try {
        child = spawn(command, args, {
          cwd: worktreePath || process.cwd(),
          windowsHide: true,
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch (err) {
        rejectTurn(err);
        return;
      }

      if (laneId && child.pid) {
        activeProcesses.set(laneId, child.pid);
      }

      let stdout = "";
      let stderr = "";
      child.stdout.on("data", (chunk) => {
        const text = chunk.toString("utf8");
        stdout += text;
        onEvent({ type: "output", text });
      });
      child.stderr.on("data", (chunk) => {
        stderr += chunk.toString("utf8");
      });

      child.on("error", (err) => {
        if (laneId) activeProcesses.delete(laneId);
        rejectTurn(err);
      });

      child.on("close", (code) => {
        if (laneId) activeProcesses.delete(laneId);
        const approxInput = Math.ceil(fullPrompt.length / 4);
        const approxOutput = Math.ceil(stdout.length / 4);
        if (code !== 0 && !stdout.trim()) {
          rejectTurn(new Error(stderr.trim() || `Copilot CLI exited with code ${code}`));
          return;
        }
        resolveTurn({
          text: stdout.trim() || `(completed with exit code ${code})`,
          exitCode: code,
          usage: {
            inputTokens: approxInput,
            outputTokens: approxOutput,
            cacheReadTokens: 0,
            cacheWriteTokens: 0,
          },
          // Host-reported occupancy is null unless reported by the CLI/SDK; never fabricate from billing.
          hostContext: null,
        });
      });
    });
  }

  async function stopLaneProcess(laneId) {
    const pid = activeProcesses.get(laneId);
    activeProcesses.delete(laneId);
    if (!pid) return { confirmed: true, pid: null, alreadyExited: true, attempts: 0 };
    return stopProcessTree(pid);
  }

  function getActivePid(laneId) {
    return activeProcesses.get(laneId) ?? null;
  }

  return {
    name: mode === "simulated" ? "copilot-simulated" : "copilot-cli",
    runTurn,
    stopLaneProcess,
    getActivePid,
  };
}

async function runSimulatedTurn({ laneId, model, role, prompt, onEvent, requestApproval, contextState }) {
  onEvent({ type: "output", text: `[${model} / ${role}] Starting turn in isolated worktree...` });

  // Allow deterministic testing of the central Needs-you permission inbox.
  if (/\b(permission|approve|run tests|install)\b/i.test(prompt) && typeof requestApproval === "function") {
    const decision = await requestApproval({
      kind: "permission",
      title: `Approve worker command on ${laneId || "lane"}`,
      prompt: `Worker (${model}) requests permission to run validation for: "${prompt.slice(0, 120)}"`,
      commandPreview: "node --test tests/*.test.mjs",
    });
    if (decision.status !== "approved") {
      return {
        text: `Action paused: human ${decision.status} the permission request.${decision.decisionNote ? ` Note: ${decision.decisionNote}` : ""}`,
        exitCode: 0,
        usage: { inputTokens: 800, outputTokens: 200, cacheReadTokens: 0, cacheWriteTokens: 0 },
        hostContext: {
          currentTokens: (contextState.currentTokens || 0) + 1000,
          tokenLimit: contextState.tokenLimit || 256000,
        },
      };
    }
  }

  // Deterministic host-reported context occupancy progression for testing 60%/70% thresholds.
  const limit = contextState.tokenLimit || 256000;
  let nextTokens = (contextState.currentTokens || 0) + 12000;
  const pctMatch = prompt.match(/context:(\d{1,3})%/i);
  if (pctMatch) {
    const pct = Math.min(100, Math.max(0, Number(pctMatch[1])));
    nextTokens = Math.round((limit * pct) / 100);
  }

  return {
    text: `[${model}] Completed ${role} turn for: ${prompt.slice(0, 160)}`,
    exitCode: 0,
    usage: {
      inputTokens: 2400,
      outputTokens: 650,
      cacheReadTokens: 1200,
      cacheWriteTokens: 300,
    },
    hostContext: {
      currentTokens: nextTokens,
      tokenLimit: limit,
    },
  };
}
