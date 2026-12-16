import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PID_FILE = join(REPO_ROOT, ".local-preview", "server.pid");
const PORT = Number(process.env.HUB_PORT || process.env.PORT || 4310);

function findListeningPids(port) {
  const pids = new Set();
  if (existsSync(PID_FILE)) {
    const raw = Number(readFileSync(PID_FILE, "utf8").trim());
    if (Number.isInteger(raw) && raw > 0) pids.add(raw);
  }
  try {
    const out = execFileSync("netstat", ["-ano", "-p", "TCP"], { encoding: "utf8", windowsHide: true });
    for (const line of out.split(/\r?\n/)) {
      if (!line.includes(`:${port}`) || !/LISTENING/i.test(line)) continue;
      const parts = line.trim().split(/\s+/);
      const pid = Number(parts[parts.length - 1]);
      if (Number.isInteger(pid) && pid > 0) pids.add(pid);
    }
  } catch {
    // Ignore netstat errors
  }
  pids.delete(process.pid);
  return [...pids];
}

const pids = findListeningPids(PORT);
if (!pids.length) {
  console.log(`No preview server listening on port ${PORT}.`);
  process.exit(0);
}
for (const pid of pids) {
  try {
    process.kill(pid, "SIGTERM");
    console.log(`Stopped preview server PID ${pid} on port ${PORT}.`);
  } catch (err) {
    if (err?.code !== "ESRCH") {
      console.error(`Failed to stop PID ${pid}: ${err.message}`);
    }
  }
}
try {
  if (existsSync(PID_FILE)) unlinkSync(PID_FILE);
} catch {
  // Ignore
}
