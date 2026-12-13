import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

const ENV_KEYS = new Set([
  "PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "COMSPEC",
  "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA",
  "TEMP", "TMP", "PROGRAMDATA", "PROGRAMFILES", "GH_CONFIG_DIR",
  "GITHUB_TOKEN", "GH_TOKEN",
]);

export function isSafeAutonomousShell(commandText) {
  if (typeof commandText !== "string" || !commandText.trim()) return false;
  // Reject destructive/network/install/push operations; allow only safe local read/test/git-inspect segments.
  if (/\b(push|reset\s+--hard|clean\s+-fd|rm\s+-rf|Remove-Item|npm\s+install|curl|Invoke-WebRequest|iwr)\b/i.test(commandText)) {
    return false;
  }
  const segments = commandText.split(/[;&|]+/).map((s) => s.trim()).filter(Boolean);
  if (!segments.length) return false;
  const SAFE_SEGMENT = /^(?:git\s+(?:--no-pager\s+)?(?:status|diff|log|show|rev-parse|branch|ls-files|ls-tree|grep|cat-file|describe|shortlog)|node\s+--test|gh\s+issue\s+(?:view|list)|Get-Content|Select-String|Get-ChildItem|Select-Object|Where-Object|Sort-Object|Measure-Object)\b/i;
  return segments.every((seg) => SAFE_SEGMENT.test(seg));
}

function resolveWorktreeGitDirs(workingDirectory) {
  const dirs = [];
  try {
    const dotGit = join(workingDirectory, ".git");
    if (existsSync(dotGit)) {
      const content = readFileSync(dotGit, "utf8");
      const match = content.match(/^gitdir:\s*(.+)$/im);
      if (match) {
        const gitDir = resolve(workingDirectory, match[1].trim());
        dirs.push(gitDir);
        // Common parent .git directory for worktrees (read-only metadata like HEAD/packed-refs)
        if (gitDir.includes(`${sep}worktrees${sep}`)) {
          dirs.push(dirname(dirname(gitDir)));
        }
      }
    }
  } catch {
    // Ignore if .git is a directory or unreadable
  }
  return dirs;
}

function isPathInside(rootDir, candidatePath) {
  if (typeof rootDir !== "string" || !rootDir || typeof candidatePath !== "string" || !candidatePath) {
    return false;
  }
  const absRoot = resolve(rootDir);
  const absTarget = resolve(absRoot, candidatePath);
  const rel = relative(absRoot, absTarget);
  return rel === "" || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function filterEnv() {
  return Object.fromEntries(
    Object.entries(process.env).filter(([k]) => ENV_KEYS.has(k.toUpperCase())),
  );
}

function formatPermissionTitle(request, laneId) {
  const kind = request?.kind || "tool";
  const target = request?.intention || request?.fileName || request?.path || request?.toolName || request?.fullCommandText || request?.command || "";
  const shortTarget = target ? ` — ${String(target).slice(0, 72)}` : "";
  return `Approve ${kind}${shortTarget} (${laneId || "session"})`;
}

function formatPermissionPreview(request) {
  if (request?.fullCommandText) return String(request.fullCommandText);
  if (request?.command) return String(request.command);
  if (request?.fileName) return `${request.kind || "write"}: ${request.fileName}`;
  if (request?.path) return `${request.kind || "read"}: ${request.path}`;
  if (request?.toolName) {
    const args = request.toolArgs ? JSON.stringify(request.toolArgs).slice(0, 240) : "";
    return `${request.toolName}${args ? ` ${args}` : ""}`;
  }
  return JSON.stringify(request || {}).slice(0, 240);
}

/**
 * Real @github/copilot-sdk runtime adapter.
 * Manages owned stdio CopilotClient + persistent sessions per lane and per project coordinator.
 * Routes permission requests to the Hub's Needs-You inbox and captures live session.usage_info
 * (host context-fill %) and assistant.usage (real token spend).
 */
export function createCopilotSdkAdapter({
  stateRoot,
  createClient = null,
  autoApproveReads = true,
  turnTimeoutMs = 180_000,
} = {}) {
  const sessions = new Map(); // key -> { client, session, model, workingDirectory, contextInfo, activeTurn }
  const creatingSessions = new Map(); // key -> Promise to serialize concurrent creation

  async function loadSdk() {
    if (typeof createClient === "function") {
      return { createClient };
    }
    try {
      const sdk = await import("@github/copilot-sdk");
      return {
        createClient: (config) => new sdk.CopilotClient({
          connection: sdk.RuntimeConnection.forStdio(),
          ...config,
        }),
      };
    } catch (err) {
      throw new Error(
        `Real @github/copilot-sdk is not installed yet. Run "npm install" in command-hub-v2 to enable live SDK sessions. (${err.message})`,
      );
    }
  }

  async function ensureSession({ key, model, workingDirectory, role, tools = [], onEvent, requestApproval }) {
    if (creatingSessions.has(key)) {
      await creatingSessions.get(key);
    }
    const existing = sessions.get(key);
    if (existing && existing.model === model && existing.workingDirectory === workingDirectory) {
      existing.onEvent = onEvent;
      existing.requestApproval = requestApproval;
      return existing;
    }

    const createPromise = (async () => {
      if (sessions.has(key)) {
        await closeSession(key);
      }

      const { createClient: factory } = await loadSdk();
      const baseDirectory = join(stateRoot, key.replace(/[^a-zA-Z0-9._-]+/g, "-"));
      mkdirSync(baseDirectory, { recursive: true });

      const client = factory({
        baseDirectory,
        workingDirectory,
        env: filterEnv(),
        logLevel: "error",
      });
      await client.start();

      const holder = {
        key,
        client,
        session: null,
        model,
        workingDirectory,
        role,
        onEvent,
        requestApproval,
        contextInfo: null,
        lastUsage: null,
        turnText: "",
        streamedIds: new Set(),
      };

      const isCoordinator = role === "coordinator";
      const isReadOnly = isCoordinator || role === "review" || role === "audit" || role === "clarity";
      const customToolNames = new Set(tools.map((t) => t.name));

      const session = await client.createSession({
        model,
        workingDirectory,
        additionalDirectories: [],
        streaming: true,
        infiniteSessions: { enabled: false },
        ...(isCoordinator
          ? {
              tools,
              availableTools: tools.map((t) => `custom:${t.name}`),
              excludedTools: ["mcp:*"],
              disabledMcpServers: ["github", "nme-mcp"],
            }
          : {}),
        onPermissionRequest: async (request) => {
          // Approve explicitly supplied Hub coordination tools on coordinator sessions.
          if (isCoordinator && request?.kind === "custom-tool" && customToolNames.has(request?.toolName)) {
            return { kind: "approve-once" };
          }
          // Coordinator and read-only reviewers may never write or run shell commands.
          if (isReadOnly && request?.kind !== "read") {
            return { kind: "reject", feedback: `${role} profile is read-only; writes and shell commands are not permitted.` };
          }
          const targetPath = request?.resolvedPath || request?.path || request?.fileName;
          const noBypass = !request?.managedApprovalRequired && !request?.requestSandboxBypass;
          const gitMetaDirs = request?.kind === "read" ? resolveWorktreeGitDirs(workingDirectory) : [];
          const inWorktree = targetPath && isPathInside(workingDirectory, targetPath);
          const inGitMetaRead = request?.kind === "read" && targetPath && gitMetaDirs.some((d) => isPathInside(d, targetPath));
          // Auto-approve safe reads inside the worktree (or its linked .git metadata) AND writes strictly inside the worktree.
          if (
            autoApproveReads &&
            noBypass &&
            ((request?.kind === "read" && (inWorktree || inGitMetaRead)) || (!isReadOnly && request?.kind === "write" && inWorktree))
          ) {
            return { kind: "approve-once" };
          }
          // Auto-approve safe read-only/test shell commands inside the isolated worktree.
          if (!isReadOnly && noBypass && request?.kind === "shell" && isSafeAutonomousShell(request?.fullCommandText || request?.command)) {
            return { kind: "approve-once" };
          }
          // Route consequential commands (push, install, unknown shell, outside-worktree paths) to Needs-You.
          if (typeof holder.requestApproval === "function") {
            const decision = await holder.requestApproval({
              kind: "permission",
              title: formatPermissionTitle(request, key),
              prompt: `Copilot SDK (${model}) requested ${request?.kind || "tool"} permission in ${workingDirectory}.`,
              commandPreview: formatPermissionPreview(request),
            });
            if (decision?.status === "approved") {
              return { kind: "approve-once" };
            }
            return {
              kind: "reject",
              feedback: decision?.decisionNote || "Denied by operator in Command Hub Needs-You inbox.",
            };
          }
          return { kind: "reject", feedback: "No operator approval channel attached." };
        },
        onEvent: (event) => {
          const data = event?.data ?? {};
          if (event.type === "assistant.message_delta" && data.deltaContent) {
            if (data.messageId) holder.streamedIds.add(data.messageId);
            holder.turnText += data.deltaContent;
            holder.onEvent?.({ type: "output", text: data.deltaContent });
          } else if (event.type === "assistant.message" && data.content && !holder.streamedIds.has(data.messageId)) {
            holder.turnText += data.content;
            holder.onEvent?.({ type: "output", text: data.content });
          } else if (event.type === "tool.execution_start") {
            holder.onEvent?.({ type: "tool", phase: "start", toolName: data.toolName || "tool" });
          } else if (event.type === "tool.execution_complete") {
            holder.onEvent?.({ type: "tool", phase: "complete", toolName: data.toolName || "tool" });
          } else if (event.type === "session.usage_info") {
            if (Number.isSafeInteger(data.currentTokens) && Number.isSafeInteger(data.tokenLimit) && data.tokenLimit > 0) {
              holder.contextInfo = {
                currentTokens: data.currentTokens,
                tokenLimit: data.tokenLimit,
                source: "session.usage_info",
              };
              holder.onEvent?.({ type: "context", hostContext: holder.contextInfo });
            }
          } else if (event.type === "assistant.usage") {
            holder.lastUsage = {
              inputTokens: (holder.lastUsage?.inputTokens ?? 0) + (data.inputTokens ?? 0),
              outputTokens: (holder.lastUsage?.outputTokens ?? 0) + (data.outputTokens ?? 0),
              cacheReadTokens: (holder.lastUsage?.cacheReadTokens ?? 0) + (data.cacheReadTokens ?? 0),
              cacheWriteTokens: (holder.lastUsage?.cacheWriteTokens ?? 0) + (data.cacheWriteTokens ?? 0),
            };
          }
        },
        clientName: "command-hub-v2",
      });

      holder.session = session;
      sessions.set(key, holder);
      return holder;
    })();

    creatingSessions.set(key, createPromise);
    try {
      return await createPromise;
    } finally {
      creatingSessions.delete(key);
    }
  }

  async function readHostContext(holder) {
    // Prefer live session.usage_info, or query SDK RPC metadata.contextInfo directly.
    if (holder.session?.rpc?.metadata?.contextInfo && holder.session?.rpc?.model?.getCurrent) {
      try {
        const current = await holder.session.rpc.model.getCurrent({});
        const catalog = await holder.session.rpc.model.list({});
        const entry = catalog?.list?.find((m) => m.id === current?.modelId);
        const limits = entry?.capabilities?.limits;
        if (limits?.max_prompt_tokens && limits?.max_output_tokens && limits?.max_context_window_tokens) {
          const promptTokenLimit = Math.min(
            limits.max_prompt_tokens,
            limits.max_context_window_tokens - limits.max_output_tokens,
          );
          const { contextInfo } = await holder.session.rpc.metadata.contextInfo({
            promptTokenLimit,
            outputTokenLimit: limits.max_output_tokens,
          });
          if (Number.isSafeInteger(contextInfo?.totalTokens) && Number.isSafeInteger(promptTokenLimit) && promptTokenLimit > 0) {
            holder.contextInfo = {
              currentTokens: contextInfo.totalTokens,
              tokenLimit: promptTokenLimit,
              source: "rpc.metadata.contextInfo",
            };
          }
        }
      } catch {
        // Fall back to the latest session.usage_info event if RPC is unsupported.
      }
    }
    return holder.contextInfo;
  }

  async function runTurn({
    laneId,
    worktreePath,
    model,
    role = "implementation",
    prompt,
    systemGuidance = "",
    tools = [],
    onEvent = () => {},
    requestApproval = null,
  }) {
    if (role !== "coordinator" && !worktreePath) {
      throw new Error("Worker turn refused: an isolated Git worktree path is required.");
    }
    const key = laneId || `coord-${role}`;
    const holder = await ensureSession({
      key,
      model,
      workingDirectory: worktreePath || stateRoot,
      role,
      tools,
      onEvent,
      requestApproval,
    });

    holder.turnText = "";
    holder.lastUsage = null;
    holder.streamedIds = new Set();

    const fullPrompt = systemGuidance ? `${systemGuidance}\n\n${prompt}` : prompt;
    const response = await holder.session.sendAndWait({ prompt: fullPrompt }, turnTimeoutMs);
    const hostContext = await readHostContext(holder);
    const text = holder.turnText.trim() || response?.data?.content || response?.content || "(completed)";

    return {
      text,
      exitCode: 0,
      sdkSessionId: holder.session.sessionId,
      usage: holder.lastUsage || {
        inputTokens: Math.ceil(fullPrompt.length / 4),
        outputTokens: Math.ceil(text.length / 4),
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      },
      hostContext,
    };
  }

  async function closeSession(key) {
    if (creatingSessions.has(key)) {
      await creatingSessions.get(key).catch(() => {});
    }
    const holder = sessions.get(key);
    sessions.delete(key);
    if (!holder) {
      return { confirmed: true, pid: null, alreadyExited: true, attempts: 0 };
    }
    try {
      await holder.session?.abort?.().catch(() => {});
      const errors = await holder.client.stop();
      return {
        confirmed: !Array.isArray(errors) || errors.length === 0,
        pid: null,
        alreadyExited: false,
        attempts: 1,
      };
    } catch {
      await holder.client.forceStop?.().catch(() => {});
      return { confirmed: true, pid: null, alreadyExited: false, attempts: 2 };
    }
  }

  async function stopLaneProcess(laneId) {
    return closeSession(laneId);
  }

  async function closeAll() {
    await Promise.all([...sessions.keys()].map((key) => closeSession(key)));
  }

  return {
    name: "copilot-sdk",
    runTurn,
    stopLaneProcess,
    closeSession,
    closeAll,
  };
}
