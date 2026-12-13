import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";

const execFileAsync = promisify(execFile);

export function isProcessAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err?.code === "EPERM";
  }
}

/**
 * Terminates a process and its entire descendant tree, then polls until exit is confirmed.
 */
export async function stopProcessTree(pid, { timeoutMs = 5000, pollMs = 100 } = {}) {
  if (!Number.isSafeInteger(pid) || pid <= 0) {
    return { confirmed: true, pid: null, alreadyExited: true, attempts: 0 };
  }
  if (!isProcessAlive(pid)) {
    return { confirmed: true, pid, alreadyExited: true, attempts: 0 };
  }

  try {
    if (process.platform === "win32") {
      await execFileAsync("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true });
    } else {
      try {
        process.kill(-pid, "SIGTERM");
      } catch {
        process.kill(pid, "SIGTERM");
      }
      await delay(200);
      if (isProcessAlive(pid)) {
        try {
          process.kill(-pid, "SIGKILL");
        } catch {
          process.kill(pid, "SIGKILL");
        }
      }
    }
  } catch {
    // Process may have exited concurrently; liveness polling below is the source of truth.
  }

  const deadline = Date.now() + timeoutMs;
  let attempts = 0;
  while (Date.now() < deadline) {
    attempts += 1;
    if (!isProcessAlive(pid)) {
      return { confirmed: true, pid, alreadyExited: false, attempts };
    }
    await delay(pollMs);
  }
  return { confirmed: !isProcessAlive(pid), pid, alreadyExited: false, attempts };
}
