// Adapted from PatrickRyanMS/babylon-2d-editor setup/command-policy-hook.mjs (2026-11-10).
import { lstatSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";
import { homedir, tmpdir } from "node:os";
import { fileURLToPath } from "node:url";

const GIT_COMMANDS = new Set([
  "add", "branch", "commit", "config", "diff", "fetch", "log", "ls-files", "ls-tree",
  "pull", "push", "rebase", "remote", "rev-list", "rev-parse", "show", "stash",
  "status", "switch", "worktree",
]);
const DENY = reason => ({ permissionDecision: "deny", permissionDecisionReason: reason });
const FILE_TOOLS = new Set(["view", "grep", "glob", "edit", "create"]);
const READ_TOOLS = new Set(["view", "grep", "glob"]);
const OUTSIDE_PATH = "Path is outside the Command Hub checkout; use a repository-relative path such as scripts\\example.mjs.";
const within = (root, path) => {
  const rel = relative(root, path);
  return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
};

function realFileToolPath(path, cwd) {
  if (typeof path !== "string" || !path || path.includes("\0") ||
      (process.platform === "win32" && /^[A-Za-z]:(?![\\/])/u.test(path))) {
    throw new Error("Invalid file path.");
  }
  const absolute = isAbsolute(path) ? path : `${cwd}${sep}${path}`;
  const prefix = parse(absolute).root;
  let current = resolve(cwd, prefix);
  // Resolve links before processing ".."; normalizing first could hide an escape.
  for (const part of absolute.slice(prefix.length).split(process.platform === "win32" ? /[\\/]/u : "/")) {
    if (!part || part === ".") continue;
    if (part === "..") { current = dirname(current); continue; }
    current = join(current, part);
    try { current = realpathSync.native(current); }
    catch (error) {
      if (error.code !== "ENOENT") throw error;
      try { lstatSync(current); }
      catch (missing) {
        if (missing.code === "ENOENT") continue;
        throw missing;
      }
      throw error; // An existing but unresolvable link is not a missing file.
    }
  }
  return current;
}

function decideFileTool(name, rawArgs, root, cwd, exceptionPrefixes) {
  let args = rawArgs;
  if (typeof args === "string") {
    try { args = JSON.parse(args); } catch { return DENY("File tool arguments must be a JSON object."); }
  }
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    return DENY("File tool arguments must be a JSON object.");
  }
  const raw = name === "grep" || name === "glob" ? (args.paths === undefined ? cwd : args.paths) : args.path;
  const paths = Array.isArray(raw) && (name === "grep" || name === "glob") ? raw : [raw];
  for (const path of paths) {
    try {
      const target = realFileToolPath(path, cwd);
      if (within(root, target)) continue;
      if (READ_TOOLS.has(name) && exceptionPrefixes.some(getPrefix => {
        try {
          const prefix = getPrefix();
          return typeof prefix === "string" && isAbsolute(prefix) &&
            within(realFileToolPath(prefix, cwd), target);
        } catch {
          return false;
        }
      })) continue;
    } catch {
      return DENY(OUTSIDE_PATH);
    }
    return DENY(OUTSIDE_PATH);
  }
  return {};
}

function tokenize(command, shell) {
  if (typeof command !== "string" || !command.trim() ||
      /[\u0000-\u001f\u007f$`;&|<>()\[\]{}@,%#*?~!^]/u.test(command) || /[^\S ]/u.test(command) ||
      // PowerShell treats Unicode quotes and dashes as syntax; admit printable ASCII only.
      /[^\u0020-\u007e]/u.test(command) ||
      (shell === "bash" && command.includes("\\"))) return null;
  const tokens = [];
  let token = "", quote = null, started = false, closedQuote = false, quoted = false;
  for (const char of command) {
    if (quote) {
      if (char === quote) {
        quote = null;
        closedQuote = true;
      }
      else if (char === "'" || char === '"') return null;
      else token += char;
    } else if (char === "'" || char === '"') {
      if (started || closedQuote) return null;
      quote = char;
      started = true;
      quoted = true;
    } else if (char === " ") {
      if (started) tokens.push({ value: token, quoted });
      token = "";
      started = false;
      closedQuote = false;
      quoted = false;
    } else {
      if (closedQuote) return null;
      token += char;
      started = true;
    }
  }
  if (quote) return null;
  if (started) tokens.push({ value: token, quoted });
  return tokens;
}

function regularRepositoryFile(root, raw, category) {
  if (typeof raw !== "string" || !raw || isAbsolute(raw) || /^[A-Za-z]:/u.test(raw) ||
      (process.platform !== "win32" && raw.includes("\\"))) return false;
  const parts = raw.replaceAll("\\", "/").split("/");
  if (parts.some(part => !part || part === "." || part === ".." || part.includes(":"))) return false;
  const name = parts.join("/");
  const script = /^(?:scripts\/[^/]+|scripts\/github\/[^/]+|setup\/[^/]+|experiments\/copilot-sdk\/[^/]+)\.mjs$/u.test(name) ||
    name === "services/local-preview/server.mjs";
  const test = /^tests\/(?:[^/]+\/)*[^/]+\.(?:mjs|cjs|js)$/u.test(name);
  if (category === "script" ? !script : !test) return false;
  let path = root;
  try {
    for (let i = 0; i < parts.length; i += 1) {
      path = join(path, parts[i]);
      const stat = lstatSync(path);
      if (stat.isSymbolicLink() || (i === parts.length - 1 ? !stat.isFile() : !stat.isDirectory())) return false;
    }
    return true;
  } catch {
    return false;
  }
}

export function decideWorkspaceTool(input, workspaceRoot, {
  blockAskUser = false,
  fileToolExceptionPrefixes = [tmpdir, () => join(homedir(), ".copilot", "session-state")],
} = {}) {
  const name = input?.toolName;
  if (!["powershell", "bash", "web_fetch", "ask_user"].includes(name) && !FILE_TOOLS.has(name)) return {};
  if (name === "ask_user" && !blockAskUser) return {};
  if (FILE_TOOLS.has(name)) {
    if (typeof input?.cwd !== "string" || !isAbsolute(input.cwd) ||
        typeof workspaceRoot !== "string" || !isAbsolute(workspaceRoot)) return {};
    let root, cwd;
    try {
      root = realpathSync(workspaceRoot);
      cwd = realpathSync.native(input.cwd);
      if (!statSync(root).isDirectory() || !statSync(cwd).isDirectory() || !within(root, cwd)) return {};
    } catch {
      return {};
    }
    return decideFileTool(name, input.toolArgs, root, cwd, fileToolExceptionPrefixes);
  }
  if (typeof input?.cwd !== "string" || !isAbsolute(input.cwd) ||
      typeof workspaceRoot !== "string" || !isAbsolute(workspaceRoot)) {
    return DENY("Command Hub policy requires an absolute working directory.");
  }
  const lexical = relative(resolve(workspaceRoot), resolve(input.cwd));
  const lexicallyOutside = lexical === ".." || lexical.startsWith(`..${sep}`) || isAbsolute(lexical);
  let root, cwd;
  try {
    root = realpathSync(workspaceRoot);
  } catch {
    return lexicallyOutside ? {} : DENY("Command Hub policy could not resolve the working directory.");
  }
  // A missing cwd is scoped by the real path of its nearest existing ancestor, so links cannot flip scope.
  let probe = resolve(input.cwd), rest = [];
  try { cwd = realpathSync.native(input.cwd); }
  catch {
    // ".." after a link can't be resolved without the OS; only an in-checkout spelling is denied.
    if (input.cwd.split(/[\\/]/u).includes("..")) {
      return lexicallyOutside ? {} : DENY("Command Hub policy could not resolve the working directory.");
    }
    for (;;) {
      try { cwd = join(realpathSync(probe), ...rest); break; }
      catch {
        const parent = dirname(probe);
        if (parent === probe) return lexicallyOutside ? {} : DENY("Command Hub policy could not resolve the working directory.");
        rest.unshift(basename(probe));
        probe = parent;
      }
    }
  }
  const outside = (value => value === ".." || value.startsWith(`..${sep}`) || isAbsolute(value))(relative(root, cwd));
  if (outside) return {};
  try {
    if (rest.length || !statSync(root).isDirectory() || !statSync(cwd).isDirectory()) {
      return DENY(rest.length ? "Command Hub policy could not resolve the working directory." :
        "Command Hub policy requires a directory as the working directory.");
    }
  } catch {
    return DENY("Command Hub policy could not resolve the working directory.");
  }
  const rel = relative(root, cwd);
  // The registration is user-wide; sessions outside this checkout are not ours to police.
  if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) return {};
  if (name === "web_fetch") return DENY("Direct URL fetching is blocked; report the missing access instead of bypassing policy.");
  if (name === "ask_user") return DENY("Interactive questions are disabled for this policy.");
  if (rel) return DENY("Run reviewed commands from the repository root.");

  let args = input.toolArgs;
  if (typeof args === "string") {
    try { args = JSON.parse(args); } catch { return DENY("Shell tool arguments must be a JSON object."); }
  }
  if (!args || typeof args !== "object" || Array.isArray(args)) return DENY("Shell tool arguments must be a JSON object.");
  const tokens = tokenize(args.command, name);
  if (!tokens?.length) return DENY("Use one standalone reviewed command without shell expansion, operators or redirection.");
  const literal = (index, value) => tokens[index]?.value === value && !tokens[index].quoted;
  if (literal(0, "node")) {
    if (literal(1, "--test") && tokens.length >= 3 &&
        tokens.slice(2).every(token => !token.quoted && regularRepositoryFile(root, token.value, "test"))) {
      return { permissionDecision: "allow" };
    }
    if (tokens.length >= 2 && !tokens[1].quoted && regularRepositoryFile(root, tokens[1].value, "script")) {
      return { permissionDecision: "allow" };
    }
  }
  if (literal(0, "git") && tokens[1] && !tokens[1].quoted && GIT_COMMANDS.has(tokens[1].value)) {
    return { permissionDecision: "allow" };
  }
  if (literal(0, "gh") && ((literal(1, "auth") && literal(2, "status") && tokens.length === 3) ||
      literal(1, "issue") || literal(1, "project"))) return { permissionDecision: "allow" };
  return DENY("Command is outside the reviewed Command Hub allowlist; report the blocker.");
}

async function main() {
  try {
    const root = process.argv[2];
    if (!root || process.argv.slice(3).some(arg => arg !== "--block-ask-user")) throw new Error("Invalid hook arguments.");
    let payload = "";
    process.stdin.setEncoding("utf8");
    for await (const chunk of process.stdin) {
      payload += chunk;
      // Generous bound: the hook must parse cwd to know whether this session is even ours.
      if (payload.length > 64 * 1024 * 1024) throw new Error("Hook input is too large.");
    }
    console.log(JSON.stringify(decideWorkspaceTool(JSON.parse(payload), root, {
      blockAskUser: process.argv.includes("--block-ask-user"),
    })));
  } catch {
    console.log(JSON.stringify(DENY("Command Hub policy could not evaluate the tool request.")));
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
