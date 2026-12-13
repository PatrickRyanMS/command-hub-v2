import { createHash } from "node:crypto";

export const CONTEXT_WARN_PERCENT = 60;
export const CONTEXT_STOP_PERCENT = 70;
export const MAX_HANDOFF_BYTES = 4096;

/**
 * Computes live context occupancy from host-reported token totals (never billing estimates).
 */
export function evaluateContextReading({ currentTokens, tokenLimit, warnPercent = CONTEXT_WARN_PERCENT, stopPercent = CONTEXT_STOP_PERCENT }) {
  if (!Number.isSafeInteger(currentTokens) || currentTokens < 0 || !Number.isSafeInteger(tokenLimit) || tokenLimit <= 0) {
    return {
      unknown: true,
      currentTokens: null,
      tokenLimit: null,
      percent: null,
      status: "unknown",
      warning: false,
      stopped: false,
    };
  }
  const percent = Math.round((currentTokens / tokenLimit) * 10000) / 100;
  const stopped = percent >= stopPercent;
  const warning = percent >= warnPercent;
  const status = stopped ? "stopped" : warning ? "warning" : "healthy";
  return {
    unknown: false,
    currentTokens,
    tokenLimit,
    warnAtTokens: Math.floor((tokenLimit * warnPercent) / 100),
    stopAtTokens: Math.floor((tokenLimit * stopPercent) / 100),
    percent,
    status,
    warning,
    stopped,
  };
}

/**
 * Formats and hashes a bounded (<= 4 KiB) session handoff note.
 */
export function buildHandoffNote({ laneId, sourceSessionId, summary, nextSteps, changedFiles = [], validation = "Pending verification" }) {
  const sections = [
    `# Context Handoff — Lane ${laneId}`,
    `Source session: ${sourceSessionId || "manual-checkpoint"}`,
    `Recorded at: ${new Date().toISOString()}`,
    "",
    "## Task & Progress",
    (summary || "Paused at context threshold for clean restart.").trim(),
    "",
    "## Changed Files",
    changedFiles.length ? changedFiles.map((f) => `- ${f}`).join("\n") : "- None reported yet",
    "",
    "## Validation",
    String(validation).trim(),
    "",
    "## Next",
    (nextSteps || "Verify current worktree status and continue the lane task.").trim(),
  ];
  let body = sections.join("\n").trim() + "\n";
  if (Buffer.byteLength(body, "utf8") > MAX_HANDOFF_BYTES) {
    // Truncate safely on UTF-8 byte boundary while preserving a clear truncation marker.
    const marker = "\n...[truncated to 4 KiB handoff limit]\n";
    const limit = MAX_HANDOFF_BYTES - Buffer.byteLength(marker, "utf8");
    const buf = Buffer.from(body, "utf8");
    let end = limit;
    while (end > 0 && (buf[end] & 0xc0) === 0x80) end -= 1;
    body = buf.subarray(0, end).toString("utf8") + marker;
  }
  const digest = createHash("sha256").update(body, "utf8").digest("hex");
  return { body, digest, bytes: Buffer.byteLength(body, "utf8") };
}

export function verifyHandoffAck(expectedDigest, providedDigest) {
  if (typeof expectedDigest !== "string" || !/^[a-f0-9]{64}$/.test(expectedDigest)) {
    throw new Error("No valid pending handoff digest exists.");
  }
  if (providedDigest !== expectedDigest) {
    throw new Error("Handoff digest mismatch: fresh session must acknowledge the exact SHA-256 digest before resuming.");
  }
  return true;
}
