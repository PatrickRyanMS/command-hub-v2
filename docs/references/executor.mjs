import { execFile, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { lstat, open, realpath, stat } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep, win32 } from "node:path";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { snapshotProcesses } from "../../scripts/task-supervisor.mjs";

const execute = promisify(execFile);
const marker = Buffer.from("\n[runner log truncated]\n");
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const secret = /(?:TOKEN|SECRET|KEY|CREDENTIAL|PASSWORD|AUTH|COOKIE)|^COPILOT|^GITHUB|^GH_|^CF_ACCESS|^HUB/i;
const ownedProcesses = new WeakMap();
const childHasExited = (child) => child?.exitCode != null || child?.signalCode != null;
// Windows Date.now() lags precise kernel creation times by up to a ~15.6 ms tick;
// other processes change timer resolution, making the discrepancy intermittent.
const WINDOWS_CLOCK_TICK_ALLOWANCE_MS = 16;

/** Source is explicit, never merged with process.env. Extra names are local policy, not job data. */
export function scrubEnvironment(source = {}, extras = []) {
  if (!Array.isArray(extras) || extras.some((key) => typeof key !== "string")) {
    throw new Error("envAllowlist must be an array of names.");
  }
  const allowed = new Set(["PATH", "HOME", "LANG", "TMPDIR", ...extras.map((key) => key.toUpperCase())]);
  const env = {};
  for (const [key, value] of Object.entries(source)) {
    const canonicalName = key.toUpperCase();
    if (!secret.test(canonicalName) && allowed.has(canonicalName) &&
        typeof value === "string" && !value.includes("\0")) env[key] = value;
  }
  return env;
}

function within(root, target) {
  const rel = relative(root, target);
  return rel === "" || rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

async function confined(root, name, missing = false) {
  if (typeof name !== "string" || !name || name.includes("\0") ||
      isAbsolute(name) || win32.isAbsolute(name) || /^[a-z]:/i.test(name)) {
    throw new Error("Profile paths must be relative to workdir.");
  }
  const target = resolve(root, name);
  if (!within(root, target)) throw new Error("Profile path escapes workdir.");
  let probe = target;
  while (true) {
    try {
      if (!within(root, await realpath(probe))) throw new Error("Profile path escapes workdir through a symlink.");
      return target;
    } catch (error) {
      if (!missing || error.code !== "ENOENT" || probe === root) throw error;
      // A dangling symlink must not masquerade as an as-yet-uncreated output.
      try {
        if ((await lstat(probe)).isSymbolicLink()) throw new Error("Dangling artifact symlink.");
      } catch (failure) { if (failure.code !== "ENOENT") throw failure; }
      probe = dirname(probe);
    }
  }
}

function positive(value, fallback, name, minimum = 1) {
  value ??= fallback;
  if (!Number.isSafeInteger(value) || value < minimum || value > 2 ** 31 - 1) throw new Error(`Invalid ${name}.`);
  return value;
}

export function parsePosixStart(start) {
  if (typeof start !== "string") return NaN;
  const lstart = /^\s*\w{3}\s+\w{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2}\s+\d{4}\s*$/;
  return Date.parse(lstart.test(start) ? `${start.trim()} UTC` : start);
}

function parsePosixSnapshot(output) {
  const entries = [];
  for (const line of output.split(/\r?\n/)) {
    const match = /^\s*(\d+)\s+(\d+)\s+(\d+)\s+((?:\S+\s+){3}\S+\s+\d{4})\s+(\S+)\s+(\S+)/.exec(line);
    if (!match) continue;
    entries.push({ pid: Number(match[1]), ppid: Number(match[2]), pgid: Number(match[3]),
      start: match[4], elapsed: match[5], state: match[6] });
  }
  return entries;
}

function readNativeProcessSnapshot(platform = process.platform) {
  if (platform === "win32") {
    if (!process.env.SystemRoot) return null;
    const env = { SystemRoot: process.env.SystemRoot };
    return snapshotProcesses("win32", (program, args, options) =>
      spawnSync(program, args, { ...options, env }));
  }
  const result = spawnSync("/bin/ps",
    ["-A", "-o", "pid=", "-o", "ppid=", "-o", "pgid=", "-o", "lstart=", "-o", "etime=", "-o", "stat="],
    { shell: false, encoding: "utf8", timeout: 2000, maxBuffer: 4 * 1024 * 1024, env: { LC_ALL: "C", TZ: "UTC" } });
  if (result.error || result.status !== 0) return null;
  return parsePosixSnapshot(result.stdout);
}

export function trackOwnedProcess(child, startedAt, { platform = process.platform, processSnapshot = null } = {}) {
  const ownership = { startedAt, spawnedAt: Date.now(), platform, initialSnapshot: null,
    root: null, known: new Map() };
  ownedProcesses.set(child, ownership);
  const capture = () => {
    try {
      if (childHasExited(child)) return;
      const snapshot = (processSnapshot ?? (() => readNativeProcessSnapshot(platform)))();
      if (Array.isArray(snapshot) && snapshot.some(entry =>
        Number(entry.pid) === child.pid) && !ownership.initialSnapshot) {
        ownership.initialSnapshot = snapshot.map(processIdentity).filter(Boolean);
      }
    } catch { /* A missing early snapshot is handled fail-closed at termination. */ }
  };
  capture();
  child?.once?.("spawn", capture);
  return child;
}

export function assertWindowsOwnedProcessStart(root, ownership) {
  const ticks = (milliseconds) => BigInt(milliseconds) * 10_000n + 621355968000000000n;
  const earliest = ticks(ownership.startedAt - 1);
  const latest = ticks(ownership.spawnedAt + 1 + WINDOWS_CLOCK_TICK_ALLOWANCE_MS);
  if (root && (BigInt(root.start) < earliest || BigInt(root.start) > latest)) {
    throw new Error("Original process PID was reused; fence this runner before reuse.");
  }
  return earliest;
}

function sameProcess(entry, known, platform, knownProcesses, current) {
  if (!entry || !known || Number(entry.pid) !== known.pid ||
      String(entry.start) !== String(known.start) || Number(entry.ppid) !== known.ppid &&
      !(knownProcesses?.has(known.ppid) && current && !current.has(known.ppid)) ||
      platform !== "win32" && Number(entry.pgid) !== known.pgid) return false;
  return true;
}

function startsAfter(entry, known, platform) {
  if (!entry?.start || !known?.start) return false;
  try {
    if (platform === "win32") return BigInt(entry.start) >= BigInt(known.start);
    return parsePosixStart(entry.start) >= parsePosixStart(known.start);
  } catch { return false; }
}

function assertPosixOwnedProcessStart(root, ownership) {
  const started = parsePosixStart(root?.start);
  if (!root || !Number.isFinite(started) ||
      started < Math.floor(ownership.startedAt / 1000) * 1000 - 1000 ||
      started > ownership.spawnedAt + 2000) {
    throw new Error("Original process identity is unavailable; fence this runner before reuse.");
  }
}

function processIdentity(entry) {
  return entry && { pid: Number(entry.pid), ppid: Number(entry.ppid), pgid: Number(entry.pgid) || 0,
    start: String(entry.start), state: typeof entry.state === "string" ? entry.state : "" };
}

function discoverOwnedLineage(known, snapshot, platform, allowNew = true) {
  const current = new Map(snapshot.map(entry => [Number(entry.pid), processIdentity(entry)]));
  for (const [pid, identity] of known) {
    if (current.has(pid) && !sameProcess(current.get(pid), identity, platform, known, current))
      throw new Error("Owned process PID was reused; identity is unconfirmed.");
  }
  let changed;
  do {
    changed = false;
    if (!allowNew) break;
    for (const entry of snapshot) {
      const child = processIdentity(entry);
      if (!child || !Number.isSafeInteger(child.pid) || child.pid <= 0 || !child.start ||
          known.has(child.pid)) continue;
      const parent = known.get(child.ppid);
      const visibleParent = current.get(child.ppid);
      if (!parent || !sameProcess(visibleParent, parent, platform, known, current)) continue;
      if (!startsAfter(child, parent, platform)) {
        throw new Error("Possible owned descendant has an ambiguous start time; identity is unconfirmed.");
      }
      known.set(child.pid, child);
      changed = true;
    }
  } while (changed);
  if (!allowNew && snapshot.some(entry => !known.has(Number(entry.pid)) && known.has(Number(entry.ppid)))) {
    throw new Error("Unrecorded descendant after root exit; identity is unconfirmed.");
  }
  if (snapshot.some(entry => !known.has(Number(entry.pid)) && known.has(Number(entry.ppid)) &&
      !current.has(Number(entry.ppid)))) {
    throw new Error("Possible orphan with an absent owned parent; identity is unconfirmed.");
  }
  return current;
}

function liveOwnedEntries(known, current, platform) {
  return [...known.values()].filter(entry => {
    const live = current.get(entry.pid);
    return sameProcess(live, entry, platform, known, current) && !live.state.startsWith("Z");
  });
}

function lineageDepth(entry, known) {
  let depth = 0, parent = known.get(entry.ppid);
  const seen = new Set([entry.pid]);
  while (parent && !seen.has(parent.pid)) {
    seen.add(parent.pid);
    depth++;
    parent = known.get(parent.ppid);
  }
  return depth;
}

/** Shared by local runtime/build execution and the Git broker; overrides are for deterministic tests. */
export async function terminateOwnedProcess(child, { platform = process.platform,
  processSnapshot = null, killProcess = null } = {}) {
  const report = { confirmed: false, processHierarchyConfirmed: false,
    mechanism: platform === "win32" ? "host-runner/windows-taskkill-tree" : "host-runner/posix-process-group",
    pid: child?.pid ?? null, descendantsFound: 0, descendantsTerminated: 0 };
  const ownership = ownedProcesses.get(child);
  const descendants = new Set();
  const known = ownership?.known ?? new Map();
  const rootExited = () => childHasExited(child);
  let lastCurrent = null;
  const updateReport = () => {
    for (const pid of known.keys()) if (pid !== child.pid) descendants.add(pid);
    report.descendantsFound = descendants.size;
  };
  const assertChildNotRunning = () => {
    if (child.exitCode === null && child.signalCode === null) {
      throw new Error("direct child still running but not visible");
    }
  };
  const confirmed = () => {
    assertChildNotRunning();
    updateReport();
    // Snapshots miss unseen descendants reparented after their parent exits; full guarantees
    // require OS containment (Windows Job Objects, Linux cgroups/pidfds).
    report.confirmed = report.processHierarchyConfirmed = true;
    report.descendantsTerminated = descendants.size;
    return report;
  };
  try {
    if (!Number.isSafeInteger(child?.pid) || child.pid <= 0) throw new Error("Owned process PID is unavailable.");
    if (!ownership) throw new Error("Untracked process; tree termination refused.");
    const readSnapshot = processSnapshot ? () => processSnapshot() :
      (platform === "win32" ? (async () => {
        if (!process.env.SystemRoot) throw new Error("SystemRoot is required to inspect a Windows process tree.");
        const executable = resolve(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
        const args = ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command",
          "$ErrorActionPreference = 'Stop'; @(Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,@{Name='Start';Expression={if ($null -ne $_.CreationDate) { $_.CreationDate.ToUniversalTime().Ticks.ToString() }}}) | ConvertTo-Json -Compress"];
        const { stdout } = await execute(executable, args, { encoding: "utf8", windowsHide: true, shell: false,
          timeout: 15_000, maxBuffer: 8 * 1024 * 1024, env: { SystemRoot: process.env.SystemRoot } });
        const parsed = JSON.parse(stdout);
        return (Array.isArray(parsed) ? parsed : [parsed]).map((entry) => ({
          pid: Number(entry.ProcessId), ppid: Number(entry.ParentProcessId),
          start: entry.Start == null ? null : String(entry.Start),
        }));
      }) :
        (async () => {
          const { stdout } = await execute("/bin/ps",
            ["-A", "-o", "pid=", "-o", "ppid=", "-o", "pgid=", "-o", "lstart=", "-o", "etime=", "-o", "stat="],
            { shell: false, encoding: "utf8", timeout: 2000, maxBuffer: 4 * 1024 * 1024,
              env: { LC_ALL: "C", TZ: "UTC" } });
          return parsePosixSnapshot(stdout);
        }));
    const remember = async () => {
      if (ownership.ambiguity) throw new Error(ownership.ambiguity);
      const snapshot = (await readSnapshot()).map(processIdentity).filter(Boolean);
      lastCurrent = new Map(snapshot.map(entry => [entry.pid, entry]));
      const root = snapshot.find(entry => entry.pid === child.pid);
      if (ownership.initialSnapshot && ownership.platform === platform && !ownership.initialObserved) {
        const initial = ownership.initialSnapshot;
        const initialRoot = initial.find(entry => entry.pid === child.pid);
        if (platform === "win32") assertWindowsOwnedProcessStart(initialRoot, ownership);
        else assertPosixOwnedProcessStart(initialRoot, ownership);
        ownership.root = initialRoot;
        known.set(child.pid, initialRoot);
        discoverOwnedLineage(known, initial, platform);
        ownership.initialObserved = true;
      }
      if (root && (!ownership.root || !sameProcess(root, ownership.root, platform, known, lastCurrent))) {
        throw new Error("Owned process PID was reused or its initial identity is unavailable.");
      }
      if (!ownership.root) {
        if (!ownership.initialSnapshot && !known.size && !snapshot.some(entry => entry.ppid === child.pid)) {
          return { current: lastCurrent, live: [], noHierarchyIdentity: true };
        }
        throw new Error("Original process identity is unavailable; hierarchy termination is unconfirmed.");
      }
      const current = discoverOwnedLineage(known, snapshot, platform, !rootExited());
      lastCurrent = current;
      updateReport();
      return { current, live: liveOwnedEntries(known, current, platform) };
    };

    if (platform === "win32") {
      if ((!processSnapshot || !killProcess) && !process.env.SystemRoot)
        throw new Error("SystemRoot is required for process-tree termination.");
      const kill = killProcess ?? ((pid) => {
        const result = spawnSync(resolve(process.env.SystemRoot, "System32", "taskkill.exe"),
          ["/PID", String(pid), "/F"],
          { shell: false, windowsHide: true, encoding: "utf8", timeout: 10_000, maxBuffer: 64 * 1024,
            env: { SystemRoot: process.env.SystemRoot } });
        if (!result.error && result.status === 0) return;
        try { process.kill(pid, 0); }
        catch (error) { if (error.code === "ESRCH") return; throw error; }
        throw result.error ?? new Error(`taskkill failed for owned PID ${pid}.`);
      });
      for (let attempt = 0; attempt < 8; attempt++) {
        const snapshot = await remember();
        const { live, noHierarchyIdentity } = snapshot;
        if (noHierarchyIdentity) {
          assertChildNotRunning();
          if (!rootExited()) {
            throw new Error("Direct child exit is unproven; process-tree termination unconfirmed.");
          }
          report.confirmed = true;
          report.reason = "Direct child exited, but no hierarchy identity was recorded.";
          return report;
        }
        if (!live.length) return confirmed();
        live.sort((left, right) => lineageDepth(right, known) - lineageDepth(left, known));
        for (let index = 0; index < live.length; index++) {
          const entry = live[index];
          const checked = index === 0 ? snapshot : await remember();
          if (entry.pid === child.pid && rootExited()) continue;
          if (!checked.live.some(current => sameProcess(current, entry, platform, known, checked.current))) continue;
          await kill(entry.pid);
        }
        await delay(25);
      }
      throw new Error("Process-tree termination unconfirmed; owned descendants remain.");
    } else {
      const kill = killProcess ?? ((pid) => process.kill(pid, "SIGKILL"));
      for (let attempt = 0; attempt < 20; attempt++) {
        const { live, noHierarchyIdentity } = await remember();
        if (noHierarchyIdentity) {
          assertChildNotRunning();
          if (!rootExited()) {
            throw new Error("Direct child exit is unproven; process-tree termination unconfirmed.");
          }
          report.confirmed = true;
          report.reason = "Direct child exited, but no hierarchy identity was recorded.";
          return report;
        }
        if (!live.length) return confirmed();
        const groups = new Set();
        for (const entry of live) {
          const leader = entry.pgid > 0 && live.find(candidate => candidate.pid === entry.pgid);
          if (leader && sameProcess(leader, known.get(leader.pid), platform, known, lastCurrent))
            groups.add(leader.pgid);
        }
        for (const pgid of groups) {
          const checked = await remember();
          if (rootExited()) { groups.delete(pgid); continue; }
          const leader = checked.current.get(pgid);
          if (!leader || !sameProcess(leader, known.get(pgid), platform, known, checked.current) ||
              leader.pgid !== pgid) continue;
          if ([...checked.current.values()].some(entry => entry.pgid === pgid &&
              !sameProcess(entry, known.get(entry.pid), platform, known, checked.current))) {
            groups.delete(pgid); continue;
          }
          try { await kill(-pgid); }
          catch (error) { if (error.code !== "ESRCH") throw error; }
        }
        const checked = await remember();
        for (const entry of checked.live.filter(entry => entry.pid !== child.pid).sort((left, right) =>
          lineageDepth(right, known) - lineageDepth(left, known))) {
          const latest = await remember();
          if (!latest.live.some(current => sameProcess(current, entry, platform, known, latest.current))) continue;
          try { await kill(entry.pid); }
          catch (error) { if (error.code !== "ESRCH") throw error; }
        }
        if (checked.live.some(entry => entry.pid === child.pid && !groups.has(entry.pgid))) {
          try {
            const latest = await remember();
            if (!rootExited() && latest.live.some(entry => entry.pid === child.pid)) await kill(child.pid);
          }
          catch (error) {
            if (error.code !== "ESRCH") throw error;
          }
        }
        await delay(25);
      }
      throw new Error("Process-tree termination unconfirmed; owned lineage remains.");
    }
  } catch (error) {
    if (ownership && /reused|identity|possible orphan/i.test(error.message)) ownership.ambiguity = error.message;
    updateReport();
    report.descendantsTerminated = [...descendants].filter(pid => lastCurrent && !lastCurrent.has(pid)).length;
    report.reason = error.message;
    error.exit = report;
    error.preserveSnapshot = true;
    throw error;
  }
}

async function fileEvidence(root, name, budget, checkActive) {
  // Operator-reviewed scripts only: an intermediate directory can change between realpath/open.
  // This is not hostile-code confinement; OS isolation/dedicated build users are tracked separately.
  checkActive();
  const path = await confined(root, name);
  const before = await lstat(path);
  if (!before.isFile() || before.isSymbolicLink()) throw new Error("Only regular artifact files are supported (no directories or symlinks).");
  if (before.size > budget) throw new Error("maxArtifactBytes exceeded.");
  const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const opened = await file.stat();
    if (!opened.isFile() || opened.ino !== before.ino || opened.dev !== before.dev) throw new Error("Artifact changed during collection.");
    const hash = createHash("sha256");
    let bytes = 0;
    for await (const chunk of file.createReadStream({ autoClose: false })) {
      checkActive();
      bytes += chunk.length;
      if (bytes > budget) throw new Error("maxArtifactBytes exceeded.");
      hash.update(chunk);
    }
    const after = await file.stat();
    await confined(root, name);
    const current = await lstat(path);
    if (bytes !== opened.size || after.size !== opened.size || after.mtimeMs !== opened.mtimeMs ||
        current.ino !== opened.ino || current.dev !== opened.dev || current.isSymbolicLink()) {
      throw new Error("Artifact changed during collection.");
    }
    checkActive();
    return { name, bytes, sha256: hash.digest("hex") };
  } finally { await file.close(); }
}

/**
 * Local profiles: {id: {argv, cwd: ".", artifacts: ["dist/app.zip"], requiredPlatform}}.
 * limits: timeoutMs, maxLogBytes (includes truncation marker), maxArtifactBytes
 * (aggregate), envAllowlist. signal (or job.signal) is an AbortSignal.
 * Required journal: start(leaseId,{jobId}) must atomically refuse an existing lease;
 * finish(leaseId,receipt), both durable promises. A journal is never optional.
 * Returns a receipt plus bounded `log` Buffer for an injected transport to upload.
 * logBytes counts all observed bytes; logDigest hashes exactly the retained log.
 * Directories/globs are refused; list individual regular files in the local manifest.
 * Run under a separate unprivileged build identity: this is not an OS sandbox.
 * POSIX groups/taskkill cannot contain deliberately detached descendants.
 */
export async function runJob({ job, profiles, workdir, env = {}, limits = {}, journal, signal = job?.signal }) {
  if (!journal || typeof journal.start !== "function" || typeof journal.finish !== "function") {
    throw new Error("A durable lease journal with start and finish is required.");
  }
  const profile = profiles && Object.hasOwn(profiles, job?.commandProfile) ? profiles[job.commandProfile] : undefined;
  if (!profile) throw new Error("Unknown command profile.");
  if (profile.requiredPlatform !== process.platform) throw new Error("Command profile platform mismatch.");
  if (!Array.isArray(profile.argv) || !profile.argv.length ||
      profile.argv.some((value) => typeof value !== "string" || value.includes("\0")) || !profile.argv[0]) {
    throw new Error("Profile argv must be a non-empty array of strings.");
  }
  const argv = [...profile.argv];
  if (!Array.isArray(profile.artifacts)) throw new Error("Profile artifacts must be an array.");
  const names = [...profile.artifacts];
  if (names.some((name) => typeof name !== "string" || /[*?[\]{}]/.test(name)) || new Set(names).size !== names.length) {
    throw new Error("Artifact paths must be unique and glob-free.");
  }
  if (typeof job.leaseId !== "string" || !job.leaseId) throw new Error("A job leaseId is required.");
  const leaseId = job.leaseId, jobId = job.id;
  if (signal && (typeof signal.addEventListener !== "function" || typeof signal.aborted !== "boolean")) {
    throw new Error("Cancellation requires an AbortSignal.");
  }
  const timeoutMs = positive(limits.timeoutMs, 60 * 60_000, "timeoutMs");
  const maxLogBytes = positive(limits.maxLogBytes, 10 * 1024 * 1024, "maxLogBytes", marker.length);
  const maxArtifactBytes = positive(limits.maxArtifactBytes, 1024 * 1024 * 1024, "maxArtifactBytes", 0);
  const childEnv = scrubEnvironment(env, limits.envAllowlist);
  const root = await realpath(workdir);
  const cwdName = profile.cwd ?? ".";
  const cwd = await confined(root, cwdName);
  if (!(await stat(cwd)).isDirectory()) throw new Error("Profile cwd must be a directory.");
  for (const name of names) {
    const path = await confined(root, name, true);
    try {
      const info = await lstat(path);
      if (!info.isFile() || info.isSymbolicLink()) throw new Error("Only regular artifact files are supported (no directories or symlinks).");
    } catch (error) { if (error.code !== "ENOENT") throw error; }
  }
  await journal.start(leaseId, { jobId });
  const deadline = performance.now() + timeoutMs;
  const inactive = () => signal?.aborted ? "cancelled" : performance.now() >= deadline ? "expired" : null;
  const checkActive = () => {
    const status = inactive();
    if (status) throw Object.assign(new Error(`Job ${status}.`), { jobStatus: status });
  };
  let logBytes = 0, retained = 0;
  const chunks = [];
  const append = (value) => {
    const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
    logBytes += chunk.length;
    const keep = Math.min(chunk.length, maxLogBytes - retained);
    if (keep > 0) { chunks.push(Buffer.from(chunk.subarray(0, keep))); retained += keep; }
  };
  let status, exitCode = null;
  if (signal?.aborted) {
    status = "cancelled";
  } else {
    // Revalidate after the durable start: the broker must own these bindings.
    await confined(root, cwdName);
    const outcome = await new Promise((resolveResult, reject) => {
      const startedAt = Date.now();
      const child = trackOwnedProcess(spawn(argv[0], argv.slice(1), { cwd, env: childEnv, shell: false,
        detached: process.platform !== "win32", windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }), startedAt);
      let reason, timer, watchdog, stopping, spawnError, settled = false;
      const cleanup = () => {
        clearTimeout(timer);
        clearTimeout(watchdog);
        signal?.removeEventListener("abort", cancel);
      };
      const fail = (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        child.stdout.destroy();
        child.stderr.destroy();
        reject(error);
      };
      const terminate = () => {
        if (!stopping) {
          watchdog = setTimeout(() => fail(new Error("Process-tree termination unconfirmed; fence this runner before reuse.")), 15_000);
          stopping = terminateOwnedProcess(child);
          stopping.catch(fail);
        }
        return stopping;
      };
      const finish = async (code) => {
        try {
          if (child.pid) await terminate();
          if (settled) return;
          settled = true;
          cleanup();
          if (spawnError) append(`\n[runner spawn failed: ${spawnError.code ?? "unknown"}]\n`);
          resolveResult({ status: reason ?? (code === 0 && !spawnError ? "succeeded" : "failed"), exitCode: code });
        } catch (error) { fail(error); }
      };
      const stop = (why) => {
        if (reason || settled) return;
        reason = why;
        void terminate();
      };
      const cancel = () => stop("cancelled");
      child.stdout.on("data", append);
      child.stderr.on("data", append);
      child.on("error", (error) => { spawnError = error; });
      child.once("exit", () => { void terminate(); });
      child.once("close", (code) => { void finish(code); });
      timer = setTimeout(() => stop("expired"), Math.max(1, deadline - performance.now()));
      signal?.addEventListener("abort", cancel, { once: true });
      if (signal?.aborted) cancel();
    });
    ({ status, exitCode } = outcome);
  }
  const artifacts = [];
  if (status === "succeeded") {
    try {
      let bytes = 0;
      for (const name of names) {
        const artifact = await fileEvidence(root, name, maxArtifactBytes - bytes, checkActive);
        bytes += artifact.bytes;
        artifacts.push(artifact);
      }
    } catch (error) {
      status = error.jobStatus ?? "failed";
      artifacts.length = 0;
      append(`\n[runner artifact collection failed: ${error.message}]\n`);
    }
    if (status === "succeeded" && inactive()) {
      status = inactive();
      artifacts.length = 0;
    }
  }
  const truncated = logBytes > maxLogBytes;
  const raw = Buffer.concat(chunks, retained);
  const log = truncated ? Buffer.concat([raw.subarray(0, maxLogBytes - marker.length), marker]) : raw;
  const receipt = { status, exitCode, logDigest: digest(log), logBytes, truncated, artifacts };
  await journal.finish(leaseId, receipt);
  return { ...receipt, log };
}
