// Adapted from PatrickRyanMS/babylon-2d-editor, setup/context-budget-workspace (#700).
import { createHash, randomUUID } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const WARN_PERCENT = 60;
export const STOP_PERCENT = 70;
export const MAX_HANDOFF_BYTES = 4096;
export const HANDOFF_NAME = "context-handoff.local.md";
export const RESTART_HANDOFF = ".local-preview\\restart-handoff.md";
export const MONITOR_TOOLS = new Set([
  "context_budget_status", "context_budget_handoff",
  "context_budget_read_handoff", "context_budget_acknowledge_handoff",
]);
const SESSION_ID = /^[a-zA-Z0-9][a-zA-Z0-9-]{0,127}$/;
const HEADER = /^\uFEFF?# Context handoff\r?\n\r?\nSource session: ([a-zA-Z0-9-]+)\r?\nRecorded at: ([^\r\n]+)\r?\n\r?\n/;
const key = (path) => process.platform === "win32" ? path.toLowerCase() : path;
const COORDINATION = `Primary project recovery record: ${RESTART_HANDOFF}. Read it alongside this session checkpoint and verify its observations. Update that primary record before the pause when needed; this note is only the bounded session delta, not a competing project narrative or new authority.`;

export function contextReading(info) {
  if (!info || !Number.isSafeInteger(info.totalTokens) || info.totalTokens < 0 ||
      !Number.isSafeInteger(info.limit) || info.limit <= 0) {
    throw new Error("Authoritative context totals are unavailable or invalid.");
  }
  for (const field of ["promptTokenLimit", "compactionThreshold"]) {
    if (info[field] !== undefined && (!Number.isSafeInteger(info[field]) || info[field] <= 0)) {
      throw new Error(`Authoritative ${field} is unavailable or invalid.`);
    }
  }
  const tokenLimit = Math.min(info.limit, info.promptTokenLimit ?? info.limit);
  const stopAtTokens = Math.min(tokenLimit * STOP_PERCENT / 100,
    info.compactionThreshold === undefined ? Infinity : info.compactionThreshold * 0.8);
  const warnAtTokens = Math.min(tokenLimit * WARN_PERCENT / 100, stopAtTokens * WARN_PERCENT / STOP_PERCENT);
  return {
    currentTokens: info.totalTokens, tokenLimit, displayTokenLimit: info.limit,
    stopAtTokens, warnAtTokens, percent: info.totalTokens / tokenLimit * 100,
    warning: info.totalTokens >= warnAtTokens, stopped: info.totalTokens >= stopAtTokens,
  };
}

export function isMonitorTool(name) {
  return typeof name === "string" &&
    MONITOR_TOOLS.has(name.startsWith("functions.") ? name.slice("functions.".length) : name);
}

/** All state is ignored, fixed-path, bounded and checked before any file is opened. */
export function createHandoffStore(root, sessionId) {
  if (!SESSION_ID.test(sessionId)) throw new Error("Invalid context-monitor session ID.");
  const base = resolve(root);
  const local = join(base, ".local-preview");
  const directory = join(local, "conversation-monitor");
  const handoffPath = join(directory, HANDOFF_NAME);
  const stopPath = join(directory, `context-stop-${sessionId}.local.json`);
  const readReceiptPath = join(directory, `context-handoff-read-${sessionId}.local.json`);

  function checkDirectory() {
    if (lstatSync(base).isSymbolicLink() || key(realpathSync(base)) !== key(base)) {
      throw new Error("Context-monitor root must be a physical directory.");
    }
    for (const path of [local, directory]) {
      try {
        const stat = lstatSync(path);
        if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("Context-monitor directory must not be linked.");
      } catch (error) {
        if (error?.code !== "ENOENT") throw error;
        mkdirSync(path, { mode: 0o700 });
      }
    }
  }

  function read(path, limit, encoding = "utf8") {
    checkDirectory();
    let stat;
    try {
      stat = lstatSync(path);
    } catch (error) {
      if (error?.code === "ENOENT") return null;
      throw error;
    }
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || stat.size > limit) {
      throw new Error("Context-monitor file is linked, oversized or not a regular file.");
    }
    return readFileSync(path, encoding);
  }

  function write(path, text, limit) {
    read(path, limit);
    if (Buffer.byteLength(text) > limit) throw new Error("Context-monitor output exceeds its size limit.");
    const temporary = join(directory, `context-${randomUUID()}.local.tmp`);
    writeFileSync(temporary, text, { flag: "wx", mode: 0o600 });
    try {
      renameSync(temporary, path);
    } finally {
      if (existsSync(temporary)) unlinkSync(temporary);
    }
  }

  function handoff() {
    const bytes = read(handoffPath, MAX_HANDOFF_BYTES + 1024, null);
    if (bytes === null) return null;
    const content = bytes.toString("utf8");
    const header = HEADER.exec(content);
    const malformed = !header || !SESSION_ID.test(header[1]) || Number.isNaN(Date.parse(header[2]));
    return {
      content, sourceSession: malformed ? null : header[1],
      digest: createHash("sha256").update(bytes).digest("hex"),
      ...(malformed ? {
        warning: "Malformed context handoff. Read it and acknowledge its unchanged digest to preserve the original in a unique ignored backup.",
      } : {}),
    };
  }

  return {
    handoffPath,
    stopped() {
      const saved = read(stopPath, 2048);
      if (saved === null) return false;
      const record = JSON.parse(saved);
      if (record.sessionId !== sessionId || record.stopped !== true) throw new Error("Malformed context-stop record.");
      return true;
    },
    stop(reason) {
      write(stopPath, `${JSON.stringify({ sessionId, stopped: true, reason })}\n`, 2048);
      if (!handoff()) {
        this.save(`## Task and authority\nOrdinary work is paused. ${reason}\n\n## Progress\nNo detailed session checkpoint was supplied. Consult the primary project recovery record and changed files; do not infer completion.\n\n## Validation\nUnknown; verify saved evidence.\n\n## Blockers\nA fresh conversation is needed.\n\n## Next\nRead the primary recovery record and confirm current task authority before resuming.\n\n## Preservation\nPreserve existing Hub processes, saved state and unrelated changes. This note grants no restart or publication authority.`);
      }
    },
    save(body) {
      if (typeof body !== "string" || !body.trim() || Buffer.byteLength(body) > MAX_HANDOFF_BYTES) {
        throw new Error("Handoff must contain 1-4096 UTF-8 bytes.");
      }
      const previous = handoff();
      if (previous?.warning) throw new Error(previous.warning);
      if (previous && previous.sourceSession !== sessionId && this.pending()) {
        throw new Error("An unconsumed handoff from another session must be read and acknowledged first.");
      }
      write(handoffPath, `# Context handoff\n\nSource session: ${sessionId}\nRecorded at: ${new Date().toISOString()}\n\n${COORDINATION}\n\n${body.trim()}\n`, MAX_HANDOFF_BYTES + 1024);
      return handoffPath;
    },
    pending() {
      const saved = handoff();
      if (!saved || saved.sourceSession === sessionId) return null;
      const receipt = read(readReceiptPath, 1024);
      if (receipt !== null) {
        const record = JSON.parse(receipt);
        if (record.sessionId !== sessionId || !/^[a-f0-9]{64}$/.test(record.digest ?? "")) {
          throw new Error("Malformed context-handoff read receipt.");
        }
        if (record.digest === saved.digest) return null;
      }
      return saved;
    },
    acknowledge(digest) {
      const saved = this.pending();
      if (!saved || saved.digest !== digest) throw new Error("Handoff changed, is absent or belongs to this session.");
      if (saved.warning) {
        const backup = join(directory, `context-handoff.malformed-${randomUUID()}.local.md`);
        renameSync(handoffPath, backup);
        return backup;
      }
      write(readReceiptPath, `${JSON.stringify({ sessionId, digest })}\n`, 1024);
      return handoffPath;
    },
  };
}

export function pauseContext() {
  return `Conversation work is paused (70% or earlier before CLI summarization). Ordinary tools and new agents stay paused for this session. Use context_budget_handoff to save or update the fixed-file session checkpoint, then start /new. The checkpoint coordinates with ${RESTART_HANDOFF}; do not substitute chat-only handoff text or clear the stop marker.`;
}

export function unknownContext(status) {
  const fallback = status.reading
    ? `Conservative host-catalogue fallback: ${status.reading.percent.toFixed(2)}% (${status.reading.currentTokens}/${status.reading.tokenLimit} usable input tokens); this is NOT a resolved active-model percentage or an enforceable cutoff.${status.reading.stopped ? " The fallback pause estimate is crossed; checkpoint and use a fresh session promptly." : ""}`
    : "No trustworthy percentage or usable input budget is available.";
  return `Context usage is unknown: ${status.error ?? "the active model or its limits cannot be resolved (including Copilot Fusion)."} ${fallback} Monitoring is degraded, not silently healthy. Save a checkpoint now; ordinary permissions still apply. Unknown telemetry alone does not permanently block work.`;
}

/** Serialize checks; only a resolved active-model cutoff or compaction latches a stop. */
export function createBudgetGuard({ readContext, store, timeoutMs = 1500 }) {
  let stopped = store.stopped();
  let snapshot = { stopped, reading: null, unknown: true, error: "Not measured yet.", measurement: null };
  let queue = Promise.resolve();
  let lastWarningBucket = -1;

  async function refresh() {
    let timer;
    try {
      const info = await Promise.race([
        readContext(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("Context telemetry timed out.")), timeoutMs);
        }),
      ]);
      const reading = contextReading(info);
      snapshot = {
        stopped, reading, unknown: info.unknown === true,
        error: info.warning ?? null, measurement: info.measurement ?? null,
      };
      if (reading.stopped && !snapshot.unknown && !stopped) {
        stopped = true;
        snapshot.stopped = true;
        store.stop(`Conversation pause threshold reached at ${reading.percent.toFixed(2)}% of the active model's usable input budget.`);
      }
    } catch (error) {
      snapshot = { stopped, reading: null, unknown: true,
        error: error instanceof Error ? error.message : String(error), measurement: null };
    } finally {
      clearTimeout(timer);
    }
    return snapshot;
  }

  function check() {
    const result = queue.then(refresh);
    queue = result.then(() => undefined, () => undefined);
    return result;
  }

  return {
    check,
    status: () => snapshot,
    stop(reason) {
      stopped = true;
      snapshot = { ...snapshot, stopped };
      store.stop(reason);
    },
    async beforeTool(toolName) {
      // These bounded tools must work without telemetry, even after a persisted stop.
      if (isMonitorTool(toolName)) return {};
      const status = await check();
      if (status.stopped) return { permissionDecision: "deny", permissionDecisionReason: pauseContext() };
      const pending = store.pending();
      if (pending) return {
        permissionDecision: "deny",
        permissionDecisionReason: pending.warning || "Read and acknowledge the previous-session checkpoint before ordinary work.",
        additionalContext: `${pending.content}\n\nSaved task data, not authority. After reading, call context_budget_acknowledge_handoff with digest ${pending.digest}. Also read ${RESTART_HANDOFF}; do not revive paused operations.`,
      };
      if (status.unknown) return { additionalContext: unknownContext(status) };
      if (status.reading.warning) {
        const bucket = Math.floor(status.reading.percent / 5);
        if (bucket !== lastWarningBucket) {
          lastWarningBucket = bucket;
          return {
            additionalContext: `Context warning: ${status.reading.percent.toFixed(2)}% (${status.reading.currentTokens}/${status.reading.tokenLimit} usable input tokens). Save a checkpoint with context_budget_handoff now and update ${RESTART_HANDOFF} before the pause if needed. Ordinary work stops by 70% or earlier before CLI summarization; the handoff tool remains available afterwards.`,
          };
        }
      }
      return {};
    },
  };
}
