import { lstatSync, realpathSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const key = (path) => process.platform === "win32" ? path.toLowerCase() : path;

/** Project discovery also finds extensions in worktrees; only the physical main root attaches. */
export function projectMonitorRoot(entryUrl, cwd = process.cwd()) {
  const entry = fileURLToPath(entryUrl);
  const root = resolve(dirname(entry), "../../..");
  try {
    if (key(resolve(cwd)) !== key(root) || key(realpathSync(cwd)) !== key(root) ||
        key(realpathSync(root)) !== key(root)) return null;
    for (const path of [
      join(root, ".git"), join(root, ".github"), join(root, ".github", "extensions"),
      join(root, ".github", "extensions", "conversation-monitor"),
    ]) {
      const stat = lstatSync(path);
      if (!stat.isDirectory() || stat.isSymbolicLink()) return null;
    }
    const stat = lstatSync(entry);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 ||
        key(entry) !== key(join(root, ".github", "extensions", "conversation-monitor", "extension.mjs"))) return null;
    return root;
  } catch {
    return null;
  }
}

export async function attachProjectMonitor(joinSession, entryUrl, {
  cwd = process.cwd(),
  loadRuntime = (root) => import(pathToFileURL(join(root, "setup", "context-monitor", "runtime.mjs")).href),
} = {}) {
  const root = projectMonitorRoot(entryUrl, cwd);
  if (!root) return { session: await joinSession(), inactive: true };
  const { registerContextBudget } = await loadRuntime(root);
  return registerContextBudget(joinSession, root);
}
