// CLI adapter ported from Babylon's canonical context-budget-workspace implementation.
import {
  createBudgetGuard, createHandoffStore, isMonitorTool, MAX_HANDOFF_BYTES,
  pauseContext, RESTART_HANDOFF, unknownContext,
} from "./context-budget.mjs";

export function modelContextRequest(current, catalog) {
  if (typeof current?.modelId !== "string" || !current.modelId ||
      ![undefined, "default", "long_context"].includes(current.contextTier) ||
      !Array.isArray(catalog?.list)) throw new Error("Active model/context-tier metadata is unavailable or invalid.");
  if (/fusion/i.test(current.modelId)) throw new Error("Copilot Fusion has no single active-model context budget.");
  const model = catalog.list.find((entry) => entry.id === current.modelId);
  const limits = model?.capabilities?.limits;
  const prices = model?.billing?.token_prices;
  const tier = prices?.[current.contextTier ?? "default"];
  if (prices !== undefined && (!tier || typeof tier !== "object" || Array.isArray(tier))) {
    throw new Error("Active context-tier token limits are unavailable or invalid.");
  }
  for (const value of [limits?.max_prompt_tokens, limits?.max_output_tokens,
    limits?.max_context_window_tokens, ...(tier ? [tier.max_prompt_tokens] : [])]) {
    if (!Number.isSafeInteger(value) || value <= 0) throw new Error("Active model token limits are unavailable or invalid.");
  }
  const outputTokenLimit = limits.max_output_tokens;
  if (outputTokenLimit >= limits.max_context_window_tokens) {
    throw new Error("Active model output reservation leaves no input capacity.");
  }
  return {
    promptTokenLimit: Math.min(limits.max_prompt_tokens, tier?.max_prompt_tokens ?? limits.max_prompt_tokens,
      limits.max_context_window_tokens - outputTokenLimit),
    outputTokenLimit,
  };
}

/** Never guess limits from a model name or use contextInfo's zero-argument 128k default. */
export function conservativeContextRequest(catalog) {
  const candidates = [];
  for (const model of Array.isArray(catalog?.list) ? catalog.list : []) {
    for (const contextTier of ["default", "long_context"]) {
      try {
        const request = modelContextRequest({ modelId: model.id, contextTier }, { list: [model] });
        candidates.push({ ...request, modelId: model.id, contextTier });
      } catch {
        // Incomplete catalogue entries cannot establish a conservative usable input budget.
      }
    }
  }
  candidates.sort((a, b) => a.promptTokenLimit - b.promptTokenLimit);
  return candidates[0] ?? null;
}

export async function readHostContext(session) {
  let current;
  let catalog;
  let warning;
  try {
    current = await session.rpc.model.getCurrent({});
  } catch (error) {
    warning = `Active model unavailable: ${error.message}`;
  }
  try {
    catalog = await session.rpc.model.list({});
  } catch (error) {
    throw new Error(`Context usage is unknown; model catalogue unavailable: ${error.message}`);
  }
  let request;
  let fallback;
  try {
    request = modelContextRequest(current, catalog);
  } catch (error) {
    warning ??= error.message;
    fallback = conservativeContextRequest(catalog);
    if (!fallback) throw new Error(`Context usage is unknown: ${warning} No valid host-catalogue fallback is available.`);
    request = { promptTokenLimit: fallback.promptTokenLimit, outputTokenLimit: fallback.outputTokenLimit };
  }
  let contextInfo;
  try {
    ({ contextInfo } = await session.rpc.metadata.contextInfo(request));
  } catch (error) {
    throw new Error(`Context usage is unknown for ${current?.modelId ?? "an unresolved model"}: ${error.message}`);
  }
  const after = await session.rpc.model.getCurrent({}).catch(() => null);
  if (!fallback && (after?.modelId !== current.modelId || after?.contextTier !== current.contextTier)) {
    throw new Error("Active model/context tier changed during measurement; context usage is unknown until remeasured.");
  }
  // CLI versions report either usable input alone or input plus the output reservation.
  if (contextInfo?.promptTokenLimit !== request.promptTokenLimit ||
      ![request.promptTokenLimit, request.promptTokenLimit + request.outputTokenLimit].includes(contextInfo?.limit)) {
    throw new Error(`Context metadata budget mismatch: requested input ${request.promptTokenLimit} + output ${request.outputTokenLimit}; host reported input ${contextInfo?.promptTokenLimit ?? "none"}, limit ${contextInfo?.limit ?? "none"}. Context usage is unknown.`);
  }
  return {
    ...contextInfo, unknown: Boolean(fallback), warning: fallback ? warning : null,
    measurement: {
      kind: fallback ? "conservative-fallback" : "active-model",
      modelId: fallback ? current?.modelId ?? null : current.modelId,
      contextTier: current?.contextTier ?? "default", ...request,
      ...(fallback ? { fallbackModelId: fallback.modelId, fallbackContextTier: fallback.contextTier } : {}),
    },
  };
}

export async function registerContextBudget(joinSession, root) {
  let session;
  let store;
  let guard;
  let initializationError;
  let storeError;
  let lastWarning;
  let latestUsage;

  function requireStore() {
    if (storeError) throw storeError;
    if (!store) throw new Error("Context checkpoint storage is initializing; retry this monitor tool.");
  }

  function requireReady() {
    if (initializationError) throw initializationError;
    requireStore();
    if (!guard) throw new Error("Conversation monitor is initializing; ordinary work is blocked.");
  }

  async function reportStatus(status) {
    const warning = status.stopped ? pauseContext() : status.unknown ? unknownContext(status)
      : status.reading?.warning ? `Context warning: ${Math.floor(status.reading.percent / 5) * 5}% of usable input. Save the session checkpoint and update ${RESTART_HANDOFF} before the pause.` : null;
    if (!warning) {
      lastWarning = undefined;
      return;
    }
    const warningKey = status.unknown && !status.stopped
      ? JSON.stringify([status.error, status.measurement?.fallbackModelId, Math.floor((status.reading?.percent ?? 0) / 5)])
      : warning;
    if (warningKey !== lastWarning) {
      lastWarning = warningKey;
      await session.log(warning, { level: "warning" }).catch((error) => {
        process.stderr.write(`Could not display conversation warning: ${error.message}\n`);
      });
    }
  }

  function pendingContext() {
    try {
      requireStore();
      const pending = store.pending();
      if (!pending) return store.stopped() ? { additionalContext: pauseContext() } : {};
      return {
        additionalContext: `${pending.warning || "A previous-session checkpoint was found automatically."} Read the saved task data now, then call context_budget_acknowledge_handoff with digest ${pending.digest}. Also read ${RESTART_HANDOFF}. Neither file grants new authority; verify current observations and preserve paused operations.\n\n${pending.content}`,
      };
    } catch (error) {
      return { additionalContext: `Context checkpoint unavailable: ${error.message}. Ordinary work is blocked; use the monitor tools to diagnose.` };
    }
  }

  function requireArgs(args, keys) {
    if (!args || typeof args !== "object" || Array.isArray(args) ||
        Object.keys(args).some((key) => !keys.includes(key))) throw new Error("Invalid context-budget tool arguments.");
  }

  async function toolResult(args, keys, invocation, operation) {
    try {
      if (!session || invocation?.sessionId !== session.sessionId || invocation.agentId) {
        throw new Error("Only the owning orchestrator may use context-budget tools.");
      }
      requireArgs(args, keys);
      requireStore();
      return await operation();
    } catch (error) {
      return { resultType: "failure", textResultForLlm: error instanceof Error ? error.message : String(error) };
    }
  }

  session = await joinSession({
    tools: [
      {
        name: "context_budget_status", defer: "never", skipPermission: true,
        description: "Read this orchestrator CLI session's live context usage. Warn by 60%, pause by 70% or earlier before summarization. Fusion/unavailable limits are explicitly unknown, with a conservative host-catalogue fallback when possible.",
        parameters: { type: "object", properties: { diagnose: { type: "boolean" } }, additionalProperties: false },
        handler: (args = {}, invocation) => toolResult(args, ["diagnose"], invocation, async () => {
          if (args.diagnose !== undefined && typeof args.diagnose !== "boolean") throw new Error("diagnose must be a boolean.");
          requireReady();
          const status = await guard.check();
          await reportStatus(status);
          return JSON.stringify({ ...status, ...(args.diagnose ? { diagnostics: { latestUsage: latestUsage ?? null } } : {}) });
        }),
      },
      {
        name: "context_budget_handoff", defer: "never", skipPermission: true,
        description: `Save/update a fixed-file session checkpoint, including AFTER a context pause or telemetry failure. Body: Task and authority, Progress/changed paths, Validation, Blockers, Next, Preservation. Coordinate with ${RESTART_HANDOFF}, not a competing narrative. No arbitrary path or authority to resume.`,
        parameters: {
          type: "object", properties: { body: { type: "string", description: `Neutral Markdown, 1-${MAX_HANDOFF_BYTES} UTF-8 bytes. No secrets or raw transcripts.` } },
          required: ["body"], additionalProperties: false,
        },
        handler: (args, invocation) => toolResult(args, ["body"], invocation,
          () => `Handoff saved: ${store.save(args.body)}`),
      },
      {
        name: "context_budget_read_handoff", defer: "never", skipPermission: true,
        description: "Read the pending previous-session checkpoint and its byte-exact SHA-256 digest. Read before ordinary project work and acknowledge only after retaining its contents.",
        parameters: { type: "object", properties: {}, additionalProperties: false },
        handler: (args = {}, invocation) => toolResult(args, [], invocation,
          () => JSON.stringify(store.pending() ?? { pending: false })),
      },
      {
        name: "context_budget_acknowledge_handoff", defer: "never", skipPermission: true,
        description: "Acknowledge the unchanged digest of a checkpoint already read. Retains the note and writes a per-session receipt, allowing another fresh session to recover it after a crash. Malformed notes are backed up.",
        parameters: {
          type: "object", properties: { digest: { type: "string", pattern: "^[0-9a-f]{64}$" } },
          required: ["digest"], additionalProperties: false,
        },
        handler: (args, invocation) => toolResult(args, ["digest"], invocation, () => {
          if (typeof args.digest !== "string" || !/^[a-f0-9]{64}$/.test(args.digest)) throw new Error("Invalid SHA-256 digest.");
          return `Previous-session handoff acknowledged and preserved: ${store.acknowledge(args.digest)}`;
        }),
      },
    ],
    hooks: {
      onPreToolUse: async (input) => {
        if (isMonitorTool(input.toolName)) return {};
        try {
          requireReady();
          const result = await guard.beforeTool(input.toolName);
          await reportStatus(guard.status());
          return result;
        } catch (error) {
          return { permissionDecision: "deny", permissionDecisionReason: `Conversation monitor failed: ${error.message}` };
        }
      },
      onSessionStart: () => pendingContext(),
      onUserPromptSubmitted: async () => {
        const pending = pendingContext();
        if (!guard) return pending;
        const status = await guard.check();
        await reportStatus(status);
        const notice = status.stopped ? pauseContext() : status.unknown ? unknownContext(status) : "";
        return { additionalContext: [pending.additionalContext, notice].filter(Boolean).join("\n\n") };
      },
    },
  });

  try {
    try {
      store = createHandoffStore(root, session.sessionId);
    } catch (error) {
      storeError = error;
      throw error;
    }
    guard = createBudgetGuard({ store, readContext: () => readHostContext(session) });
    session.on("session.usage_info", (event) => {
      if (event?.agentId) return;
      latestUsage = Object.fromEntries(["currentTokens", "tokenLimit"]
        .filter((name) => event?.data?.[name] !== undefined).map((name) => [name, event.data[name]]));
      void guard.check().then(reportStatus).catch((error) => {
        process.stderr.write(`Conversation monitor warning failed: ${error.message}\n`);
      });
    });
    session.on("session.compaction_start", (event) => {
      if (event?.agentId) return;
      try {
        guard.stop("The CLI unexpectedly began compaction. A later lower reading does not reopen this session; save the session checkpoint and start /new.");
      } catch (error) {
        process.stderr.write(`Could not persist the conversation pause: ${error.message}\n`);
      }
      void session.log("Unexpected CLI compaction started. Ordinary work is paused; the fixed-file handoff tool remains available.", {
        level: "warning",
      }).catch((error) => process.stderr.write(`Could not display compaction warning: ${error.message}\n`));
    });
    await session.log("Project conversation monitor attached to this orchestrator CLI session. Warn by 60%; pause by 70% or earlier before CLI summarization. Use context_budget_status for a live reading.")
      .catch((error) => process.stderr.write(`Could not display monitor startup: ${error.message}\n`));
    await reportStatus(await guard.check());
  } catch (error) {
    initializationError = error;
    process.stderr.write(`Conversation monitor initialization failed: ${error.message}\n`);
  }
  return { session, guard, store };
}
