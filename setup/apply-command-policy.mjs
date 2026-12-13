// Writes a dedicated user hook registration for this checkout, not shared permissions.
import { createHash, randomUUID } from "node:crypto";
import {
  closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync,
  renameSync, unlinkSync, writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

function plainPath(path, leafKind, boundary = null) {
  for (let cursor = resolve(path); ; cursor = dirname(cursor)) {
    try {
      const stat = lstatSync(cursor);
      if (stat.isSymbolicLink() ||
          (cursor === resolve(path) && leafKind === "file" ? !stat.isFile() : !stat.isDirectory())) {
        throw new Error(`Linked or unexpected path refused: ${cursor}`);
      }
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (cursor === boundary || dirname(cursor) === cursor) break;
  }
}

function readOptional(path, boundary = null) {
  plainPath(path, "file", boundary);
  if (!existsSync(path)) return null;
  if (lstatSync(path).size > 64 * 1024) throw new Error("Existing hook registration is too large.");
  return readFileSync(path);
}

function same(left, right) {
  return left === null || right === null ? left === right : left.equals(right);
}

function inside(root, path) {
  const rel = relative(root, path);
  return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

function registration(hook, root, nodePath, blockAskUser, legacy = false) {
  return {
    version: 1,
    hooks: {
      preToolUse: [{
        type: "command",
        matcher: legacy ? "powershell|bash|web_fetch|ask_user" :
          "powershell|bash|web_fetch|ask_user|view|grep|glob|edit|create",
        exec: nodePath,
        args: [hook, root, ...(blockAskUser ? ["--block-ask-user"] : [])],
        timeoutSec: 5,
      }],
    },
  };
}

function digestPlan(plan) {
  return createHash("sha256").update(JSON.stringify([
    "command-hub-hook-plan-v1", plan.root, plan.target, plan.hook,
    plan.hookHash, plan.original?.toString("base64") ?? null,
    plan.next?.toString("base64") ?? null,
  ])).digest("hex");
}

export function planCommandPolicy({ root, configDir, nodePath, blockAskUser = false, disable = false }) {
  if (![root, configDir, nodePath].every(isAbsolute)) throw new Error("Expected absolute paths.");
  plainPath(root, "directory", root);
  const boundary = inside(root, configDir) ? root : null;
  plainPath(configDir, "directory", boundary);
  const hook = join(root, "setup", "command-policy-hook.mjs");
  plainPath(hook, "file", root);
  if (!existsSync(hook)) throw new Error("Command policy source is missing.");
  const hookHash = createHash("sha256").update(readFileSync(hook)).digest("hex");
  if (inside(root, nodePath)) {
    throw new Error("Node executable must be outside the writable repository.");
  }
  let realNode;
  try { realNode = realpathSync(nodePath); } catch { throw new Error("Node executable must exist."); }
  if (inside(realpathSync(root), realNode) || !lstatSync(realNode).isFile()) {
    throw new Error("Node executable must resolve to a file outside the writable repository.");
  }
  const key = process.platform === "win32" ? root.toLowerCase() : root;
  const hash = createHash("sha256").update(key).digest("hex").slice(0, 24);
  const directory = join(configDir, "hooks");
  const target = join(directory, `command-hub-${hash}.json`);
  const original = readOptional(target, boundary);
  if (original !== null) {
    let existing;
    try { existing = JSON.parse(original.toString("utf8").replace(/^\uFEFF/u, "")); } catch {
      throw new Error("Existing registration is invalid; no replacement was made.");
    }
    if (![false, true].some(blocked => [nodePath, realNode].some(exec =>
      [false, true].some(legacy => isDeepStrictEqual(existing, registration(hook, root, exec, blocked, legacy)))))) {
      throw new Error("Existing registration is not owned by this checkout; no replacement was made.");
    }
  }
  // Register the resolved executable so retargeting a link after planning cannot change what runs.
  const config = registration(hook, root, realNode, blockAskUser);
  const next = disable ? null : Buffer.from(`${JSON.stringify(config, null, 2)}\n`);
  const plan = { root, target, directory, boundary, hook, hookHash, original, next, changed: !same(original, next), disable };
  plan.digest = digestPlan(plan);
  return plan;
}

function assertUnchanged(plan) {
  if (!same(readOptional(plan.target, plan.boundary), plan.original)) throw new Error("Hook registration changed after preview.");
  const source = readOptional(plan.hook, plan.root);
  if (source === null || createHash("sha256").update(source).digest("hex") !== plan.hookHash) {
    throw new Error("Hook source changed after preview.");
  }
}

function writeExclusive(path, bytes) {
  const fd = openSync(path, "wx", 0o600);
  let failure;
  try {
    writeFileSync(fd, bytes);
    fsyncSync(fd);
  } catch (error) {
    failure = error;
  } finally {
    closeSync(fd);
  }
  if (failure) {
    try { unlinkSync(path); } catch {
      throw new Error(`Incomplete file remains at ${path}; inspect it before recovery.`, { cause: failure });
    }
    throw failure;
  }
}

export function applyCommandPolicy(plan, expectedDigest) {
  if (typeof expectedDigest !== "string" || !/^[0-9a-f]{64}$/u.test(expectedDigest) ||
      expectedDigest !== plan.digest || expectedDigest !== digestPlan(plan)) {
    throw new Error("A matching dry-run digest is required; preview again.");
  }
  assertUnchanged(plan);
  if (!plan.changed) return { changed: false, backup: null };
  mkdirSync(plan.directory, { recursive: true });
  plainPath(plan.directory, "directory", plan.boundary);
  const lockPath = `${plan.target}.lock`;
  let lock;
  try { lock = openSync(lockPath, "wx", 0o600); } catch {
    throw new Error("Hook registration is locked or unavailable.");
  }
  const temporary = `${plan.target}.${randomUUID()}.tmp`;
  let backup = null, temporaryCreated = false;
  try {
    assertUnchanged(plan);
    if (plan.original !== null) {
      const backupPath = `${plan.target}.${randomUUID()}.bak`;
      writeExclusive(backupPath, plan.original);
      backup = backupPath;
    }
    if (plan.next === null) {
      assertUnchanged(plan);
      unlinkSync(plan.target);
    } else {
      writeExclusive(temporary, plan.next);
      temporaryCreated = true;
      assertUnchanged(plan);
      renameSync(temporary, plan.target);
      temporaryCreated = false;
    }
    if (!same(readOptional(plan.target, plan.boundary), plan.next)) throw new Error("Hook registration verification failed.");
    return { changed: true, backup };
  } catch (error) {
    if (backup && existsSync(backup)) throw new Error(`${error.message} Backup preserved: ${backup}`, { cause: error });
    throw error;
  } finally {
    closeSync(lock);
    if (temporaryCreated && existsSync(temporary)) unlinkSync(temporary);
    unlinkSync(lockPath);
  }
}

function main(args) {
  let apply = false, blockAskUser = false, disable = false, expectedDigest;
  let configDir = resolve(process.env.COPILOT_HOME || join(homedir(), ".copilot"));
  const seen = new Set();
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (seen.has(arg)) throw new Error(`Repeated option: ${arg}`);
    seen.add(arg);
    if (arg === "--apply") apply = true;
    else if (arg === "--dry-run") {}
    else if (arg === "--block-ask-user") blockAskUser = true;
    else if (arg === "--disable") disable = true;
    else if (arg === "--config-dir" && args[i + 1] && !args[i + 1].startsWith("--")) configDir = resolve(args[++i]);
    else if (arg === "--expected-digest" && args[i + 1] && !args[i + 1].startsWith("--")) expectedDigest = args[++i];
    else throw new Error("Usage: node setup\\apply-command-policy.mjs [--dry-run | --apply --expected-digest SHA256] [--disable | --block-ask-user] [--config-dir DIRECTORY]");
  }
  if ((seen.has("--dry-run") && apply) || (disable && blockAskUser) || (!apply && expectedDigest !== undefined)) {
    throw new Error("Conflicting options.");
  }
  if (apply && (typeof expectedDigest !== "string" || !/^[0-9a-f]{64}$/u.test(expectedDigest))) {
    throw new Error("--apply requires the SHA256 digest printed by the matching dry-run.");
  }
  const root = realpathSync(dirname(dirname(fileURLToPath(import.meta.url))));
  const plan = planCommandPolicy({ root, configDir, nodePath: process.execPath, blockAskUser, disable });
  if (apply) {
    const result = applyCommandPolicy(plan, expectedDigest);
    console.log(JSON.stringify({ mode: "apply", root, destination: plan.target, digest: plan.digest, ...result }, null, 2));
  } else {
    console.log(JSON.stringify({
      mode: "dry-run", root, destination: plan.target, digest: plan.digest,
      wouldChange: plan.changed, registration: plan.next ? JSON.parse(plan.next.toString("utf8")) : null,
    }, null, 2));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
