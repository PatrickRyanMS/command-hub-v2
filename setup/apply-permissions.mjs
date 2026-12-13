// Adapted from the Agentic Dev Harness portable source -> exact Git root -> backed-up merge design.
// Provenance and the retained execution trust boundary are documented in permissions-setup.md.
import {
  closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, openSync,
  readFileSync, realpathSync, renameSync, unlinkSync, writeFileSync,
} from "node:fs";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PLACEHOLDER = "REPLACE_WITH_YOUR_REPO_GIT_ROOT";
const MAX_BYTES = 4 * 1024 * 1024;
const HUB_ISSUE_TOOLS = new Set([
  "hub_issue_find", "hub_issue_get", "hub_issue_create", "hub_issue_comment",
  "hub_issue_update", "hub_issue_close", "hub_issue_reopen",
]);

function object(value, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be a JSON object`);
  }
  return value;
}

function exactKeys(value, keys, label) {
  object(value, label);
  if (Object.keys(value).length !== keys.length ||
      keys.some((key) => !Object.hasOwn(value, key))) {
    throw new Error(`${label} must contain exactly: ${keys.join(", ")}`);
  }
}

function parseJson(bytes, label) {
  try {
    return object(JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/, "")), label);
  } catch (error) {
    throw new Error(`${label} is not a valid JSON object; no configuration was replaced`, { cause: error });
  }
}

function assertPlainPath(path, kind) {
  for (let current = resolve(path); ; current = dirname(current)) {
    let entry;
    try {
      entry = lstatSync(current);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (entry) {
      if (entry.isSymbolicLink()) throw new Error(`Linked path refused: ${current}`);
      const expected = current === resolve(path) ? kind : "directory";
      if (expected === "file" ? !entry.isFile() : !entry.isDirectory()) {
        throw new Error(`Expected a regular ${expected}: ${current}`);
      }
    }
    if (dirname(current) === current) break;
  }
}

function readOptional(path) {
  assertPlainPath(path, "file");
  if (!existsSync(path)) return null;
  if (lstatSync(path).size > MAX_BYTES) throw new Error(`Permission file exceeds ${MAX_BYTES} bytes`);
  return readFileSync(path);
}

function pathKey(path) {
  const normalized = resolve(path);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function sameBytes(left, right) {
  return left === null || right === null ? left === right : left.equals(right);
}

export function validateSource(source) {
  exactKeys(source, ["locations"], "permission source");
  exactKeys(source.locations, [PLACEHOLDER], "source locations");
  const entry = source.locations[PLACEHOLDER];
  exactKeys(entry, ["tool_approvals", "allowed_directories"], "source entry");
  if (!Array.isArray(entry.allowed_directories) || entry.allowed_directories.length !== 0) {
    throw new Error("Command Hub's baseline must not grant extra directories");
  }
  if (!Array.isArray(entry.tool_approvals)) throw new Error("tool_approvals must be an array");
  let commands = 0;
  const kinds = new Set();
  const mcpTools = new Set();
  for (const approval of entry.tool_approvals) {
    object(approval, "approval");
    if (approval.kind === "commands") {
      exactKeys(approval, ["kind", "commandIdentifiers"], "command approval");
      commands += 1;
      const identifiers = approval.commandIdentifiers;
      if (!Array.isArray(identifiers) || identifiers.length === 0 ||
          identifiers.some((id) => typeof id !== "string" || !id.trim() ||
            id !== id.trim() || /[\r\n]/.test(id)) ||
          new Set(identifiers).size !== identifiers.length) {
        throw new Error("Command identifiers must be unique, nonempty, single-line strings");
      }
    } else if (approval.kind === "mcp") {
      exactKeys(approval, ["kind", "serverName", "toolName"], "MCP approval");
      if (approval.serverName !== "hub-tools") throw new Error("Unknown MCP server");
      if (typeof approval.toolName !== "string" || !HUB_ISSUE_TOOLS.has(approval.toolName)) {
        throw new Error("Unknown MCP tool");
      }
      if (mcpTools.has(approval.toolName)) throw new Error("Duplicate MCP tool");
      mcpTools.add(approval.toolName);
      continue;
    } else if (approval.kind === "write" || approval.kind === "memory") {
      exactKeys(approval, ["kind"], "tool approval");
    } else {
      throw new Error(`Unsupported approval kind: ${String(approval.kind)}`);
    }
    if (kinds.has(approval.kind)) throw new Error("Duplicate approval kind");
    kinds.add(approval.kind);
  }
  if (commands !== 1 || !kinds.has("write") || !kinds.has("memory")) {
    throw new Error("Baseline requires one commands block, write, and memory");
  }
  return structuredClone(entry);
}

export function repositoryRoot(checkoutRoot) {
  const checkout = realpathSync(checkoutRoot);
  assertPlainPath(join(checkout, ".git"), "directory");
  if (!existsSync(join(checkout, ".git"))) throw new Error("Apply from the main Git checkout");
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  const common = resolve(execFileSync("git", [
    "rev-parse", "--path-format=absolute", "--git-common-dir",
  ], { cwd: checkout, env, encoding: "utf8", windowsHide: true }).trim());
  if (pathKey(common) !== pathKey(join(checkout, ".git"))) {
    throw new Error("Apply from a standard main checkout, not a linked worktree or separate Git directory");
  }
  return checkout;
}

export function planPermissions({ root, sourcePath, configDir }) {
  if (![root, sourcePath, configDir].every(isAbsolute)) {
    throw new Error("Permission planning requires absolute resolved paths");
  }
  assertPlainPath(root, "directory");
  assertPlainPath(configDir, "directory");
  const sourceBytes = readOptional(sourcePath);
  if (sourceBytes === null) throw new Error("Repository permission source is missing");
  const entry = validateSource(parseJson(sourceBytes, "permission source"));
  const configPath = join(configDir, "permissions-config.json");
  const original = readOptional(configPath);
  if (original === null && existsSync(join(configDir, "permissions-config"))) {
    throw new Error("Legacy extensionless permissions-config exists; migrate it deliberately before applying");
  }
  const config = original === null ? { locations: {} } : parseJson(original, "existing permissions");
  const locations = object(config.locations ?? {}, "existing locations");
  if (Object.hasOwn(config, "locations") && config.locations === null) {
    throw new Error("Existing locations must not be null");
  }
  const matching = Object.keys(locations).filter((key) => isAbsolute(key) && pathKey(key) === pathKey(root));
  if (matching.length > 1) throw new Error("Multiple location keys refer to this repository; reconcile them first");
  const nextLocations = { ...locations };
  for (const key of matching) delete nextLocations[key];
  nextLocations[root] = entry;
  const next = Buffer.from(`${JSON.stringify({ ...config, locations: nextLocations }, null, 2)}\n`);
  return {
    root, sourcePath, sourceBytes, configDir, configPath, original, next, entry,
    changed: !sameBytes(original, next),
  };
}

function assertUnchanged(plan) {
  if (!sameBytes(readOptional(plan.sourcePath), plan.sourceBytes)) {
    throw new Error("Permission source changed after preview; regenerate the plan");
  }
  if (!sameBytes(readOptional(plan.configPath), plan.original)) {
    throw new Error("User permissions changed after preview; no configuration was replaced");
  }
  if (plan.original === null && existsSync(join(plan.configDir, "permissions-config"))) {
    throw new Error("Legacy permissions appeared after preview; no configuration was replaced");
  }
}

function writeExclusive(path, bytes) {
  const descriptor = openSync(path, "wx", 0o600);
  try {
    writeFileSync(descriptor, bytes);
    fsyncSync(descriptor);
  } finally {
    closeSync(descriptor);
  }
}

export function applyPlan(plan) {
  assertPlainPath(plan.configDir, "directory");
  assertUnchanged(plan);
  if (!plan.changed) return { changed: false, backup: null };
  mkdirSync(plan.configDir, { recursive: true });
  assertPlainPath(plan.configDir, "directory");
  const lockPath = join(plan.configDir, "permissions-config.command-hub.lock");
  let lock;
  try {
    lock = openSync(lockPath, "wx", 0o600);
  } catch (error) {
    throw new Error("Permission application is locked or unavailable; do not remove a live writer's lock", {
      cause: error,
    });
  }
  const temporary = join(plan.configDir, `permissions-config.${randomUUID()}.tmp`);
  let backup = null;
  try {
    writeFileSync(lock, JSON.stringify({ pid: process.pid, root: plan.root }));
    assertUnchanged(plan);
    if (plan.original !== null) {
      backup = join(plan.configDir, `permissions-config.command-hub.${randomUUID()}.bak`);
      writeExclusive(backup, plan.original);
    }
    writeExclusive(temporary, plan.next);
    assertUnchanged(plan);
    renameSync(temporary, plan.configPath);
    if (!sameBytes(readOptional(plan.configPath), plan.next)) {
      throw new Error("Permission verification failed; retain the backup and inspect concurrent writers");
    }
    return { changed: true, backup };
  } finally {
    closeSync(lock);
    if (existsSync(temporary)) unlinkSync(temporary);
    unlinkSync(lockPath);
  }
}

function main(args) {
  let apply = false;
  let configDir = resolve(process.env.COPILOT_HOME || join(homedir(), ".copilot"));
  const seen = new Set();
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    if (seen.has(arg)) throw new Error(`Repeated option: ${arg}`);
    seen.add(arg);
    if (arg === "--apply") apply = true;
    else if (arg === "--config-dir" && args[index + 1] && !args[index + 1].startsWith("--")) {
      configDir = resolve(args[++index]);
    } else {
      throw new Error("Usage: node setup\\apply-permissions.mjs [--apply] [--config-dir DIRECTORY]");
    }
  }
  const root = repositoryRoot(dirname(dirname(fileURLToPath(import.meta.url))));
  const plan = planPermissions({
    root, sourcePath: join(root, "setup", "agent-permissions.json"), configDir,
  });
  console.log(JSON.stringify({
    mode: apply ? "apply" : "preview",
    location: plan.root,
    destination: plan.configPath,
    changed: plan.changed,
    replacement: plan.entry,
  }, null, 2));
  if (!apply) {
    console.log("Preview only. Stop Copilot sessions that could update permissions before using --apply.");
    return;
  }
  const result = applyPlan(plan);
  console.log(result.changed ? "Applied this repository's profile; other locations preserved." : "Already applied.");
  if (result.backup) console.log(`Previous configuration backup: ${result.backup}`);
  console.log("Restart Copilot in the main checkout to load the saved approvals. Keep Allow All disabled.");
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
