import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";

const ENV_KEYS = new Set([
  "PATH", "PATHEXT", "SYSTEMROOT", "WINDIR", "COMSPEC",
  "HOME", "USERPROFILE", "APPDATA", "LOCALAPPDATA",
  "TEMP", "TMP", "PROGRAMDATA", "PROGRAMFILES", "GH_CONFIG_DIR",
  "GITHUB_TOKEN", "GH_TOKEN",
]);

export function hasShellChainingOrEval(commandText) {
  if (typeof commandText !== "string") return false;
  return (
    /[;&|]/.test(commandText) ||
    /^\s*\$[a-z_][a-z0-9_]*\s*=/i.test(commandText) ||
    /\b(?:node|python|python3)\s+[^;\n]*\s(?:-e|--eval|-c)\b/i.test(commandText)
  );
}

export function isSafeAutonomousShell(commandText) {
  if (typeof commandText !== "string" || !commandText.trim()) return false;
  // Enforce standalone commands only: never auto-approve chained/piped commands or inline evals.
  if (hasShellChainingOrEval(commandText)) return false;
  // Reject destructive/network/install/push operations; allow only safe standalone local read/test/build/git-inspect commands.
  if (/\b(push|reset\s+--hard|clean\s+-fd|rm\s+-rf|Remove-Item|npm\s+(?:install|i|ci|publish|uninstall)|cargo\s+install|curl|Invoke-WebRequest|iwr)\b/i.test(commandText)) {
    return false;
  }
  const cmd = commandText.trim();
  const SAFE_COMMAND = /^(?:git\s+(?:--no-pager\s+)?(?:status|diff|log|show|rev-parse|branch|ls-files|ls-tree|grep|cat-file|describe|shortlog|check-ignore)|node\s+(?:--test|--check|--version|-v|(?:\.[\\/])?scripts[\\/][^\s]+\.(?:mjs|cjs|js))|npm\s+(?:--version|-v|test|view|info|show|ls|run\s+(?:test|build|lint|typecheck|check|verify)(?::[a-z0-9_-]+)?)|(?:rustc|cargo|python)\s+--version|gh\s+issue\s+(?:view|list)|Get-Command|Get-Content|Select-String|Get-ChildItem)\b/i;
  return SAFE_COMMAND.test(cmd) && !cmd.includes("..");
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

export function normalizeUrlHost(urlText) {
  if (typeof urlText !== "string" || !urlText.trim()) return null;
  try {
    const u = new URL(urlText.trim());
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

export function classifyWorktreePath(workingDirectory, targetPath, { allowGitMetaDirs = [] } = {}) {
  if (typeof targetPath !== "string" || !targetPath.trim()) {
    return { status: "malformed", reason: "Empty file path. Retry using a repository-relative path inside the worktree." };
  }
  if (/[\u0000-\u001f\u007f?*]/.test(targetPath)) {
    return {
      status: "malformed",
      reason: `Malformed path "${targetPath}" (contains control characters or wildcards). Retry using a clean repository-relative path inside the worktree (e.g. "src/index.mjs").`,
    };
  }
  if (isPathInside(workingDirectory, targetPath) || allowGitMetaDirs.some((d) => isPathInside(d, targetPath))) {
    return { status: "inside" };
  }
  return { status: "outside" };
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
  if (request?.url) return `url: ${String(request.url)}`;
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
  turnTimeoutMs = 600_000,
  isUrlHostAllowed = null,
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
        ...(isCoordinator || tools.length
          ? {
              tools,
              availableTools: tools.map((t) => `custom:${t.name}`),
              excludedTools: ["mcp:*"],
              disabledMcpServers: ["github", "nme-mcp"],
            }
          : {}),
        onPermissionRequest: async (request) => {
          // Approve explicitly supplied Hub custom tools (coordinator & read-only researcher sessions).
          if (request?.kind === "custom-tool" && customToolNames.has(request?.toolName)) {
            return { kind: "approve-once" };
          }
          // Coordinator and read-only reviewers may never write or run shell commands.
          if (isReadOnly && request?.kind !== "read") {
            return { kind: "reject", feedback: `${role} profile is read-only; writes and shell commands are not permitted.` };
          }
          const targetPath = request?.resolvedPath || request?.path || request?.fileName;
          const noBypass = !request?.managedApprovalRequired && !request?.requestSandboxBypass;
          const gitMetaDirs = request?.kind === "read" ? resolveWorktreeGitDirs(workingDirectory) : [];
          // Auto-reject malformed paths (e.g. \t tab escapes, ?/* wildcards) with retry feedback,
          // auto-approve clean in-worktree paths, and route clean outside-worktree paths (e.g. Stream Deck OS folder) to Needs-You.
          if ((request?.kind === "read" || request?.kind === "write") && targetPath) {
            const pathClass = classifyWorktreePath(workingDirectory, String(targetPath), {
              allowGitMetaDirs: request?.kind === "read" ? gitMetaDirs : [],
            });
            if (pathClass.status === "malformed") {
              return { kind: "reject", feedback: pathClass.reason };
            }
            if (pathClass.status === "inside" && autoApproveReads && noBypass && (request?.kind === "read" || !isReadOnly)) {
              return { kind: "approve-once" };
            }
          }
          // Auto-approve URL fetches whose base host was explicitly approved by the operator.
          if (request?.kind === "url" && request?.url && typeof isUrlHostAllowed === "function") {
            const host = normalizeUrlHost(String(request.url));
            if (host && isUrlHostAllowed(host)) {
              return { kind: "approve-once" };
            }
          }
          // Auto-reject speculative `npm ci` when dependencies are already linked or untouched
          // so workers run `node --test` / `npm test` directly instead of interrupting the operator.
          if (!isReadOnly && request?.kind === "shell") {
            const cmdText = request?.fullCommandText || request?.command || "";
            if (/^\s*npm\s+(?:ci|install|i)(?:\s+--[a-z0-9-]+)*\s*$/i.test(cmdText) && existsSync(join(workingDirectory, "node_modules"))) {
              return {
                kind: "reject",
                feedback:
                  "Dependencies are already linked in node_modules. Do NOT run 'npm ci' or bare 'npm install'—run 'node --test' or 'npm test' directly.",
              };
            }
            if (hasShellChainingOrEval(cmdText)) {
              return {
                kind: "reject",
                feedback:
                  "Do not chain or pipe shell commands (no ';', '&&', '||', or '|') and do not use inline 'node -e' / 'python -c' evals. Retry by running one standalone command per shell call (e.g. 'git status --short', 'node --test', 'npm run build').",
              };
            }
            if (noBypass && isSafeAutonomousShell(cmdText)) {
              return { kind: "approve-once" };
            }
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
              feedback:
                decision?.decisionNote ||
                "Denied by operator in Command Hub Needs-You inbox. Do not stop the task—retry using a valid repository-relative path or approved command inside your worktree.",
            };
          }
          return { kind: "reject", feedback: "No operator approval channel attached." };
        },
        onEvent: (event) => {
          const data = event?.data ?? {};
          const appendOutput = (chunk, msgId) => {
            if (!chunk) return;
            const newMessage = Boolean(msgId && holder.lastMessageId && msgId !== holder.lastMessageId);
            if ((holder.needsBreak || newMessage) && holder.turnText.trim().length > 0 && !holder.turnText.endsWith("\n\n")) {
              const sep = holder.turnText.endsWith("\n") ? "\n" : "\n\n";
              holder.turnText += sep;
              holder.onEvent?.({ type: "output", text: sep });
            }
            holder.needsBreak = false;
            if (msgId) holder.lastMessageId = msgId;
            holder.turnText += chunk;
            holder.onEvent?.({ type: "output", text: chunk });
          };
          if (event.type === "assistant.message_delta" && data.deltaContent) {
            if (data.messageId) holder.streamedIds.add(data.messageId);
            appendOutput(data.deltaContent, data.messageId);
          } else if (event.type === "assistant.message" && data.content && !holder.streamedIds.has(data.messageId)) {
            appendOutput(data.content, data.messageId);
          } else if (event.type === "tool.execution_start") {
            if (holder.turnText.trim().length > 0) holder.needsBreak = true;
            holder.onEvent?.({ type: "tool", phase: "start", toolName: data.toolName || "tool" });
          } else if (event.type === "tool.execution_complete") {
            if (holder.turnText.trim().length > 0) holder.needsBreak = true;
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
    holder.lastMessageId = null;
    holder.needsBreak = false;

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
