import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHubStore } from "../src/hub/store.mjs";
import { getWorktreeDiff, removeLaneWorktree } from "../src/runner/worktree.mjs";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const store = createHubStore(join(ROOT, ".local-preview", "hub.sqlite"));

const seenByIssue = new Set();
for (const lane of store.listLanes(null)) {
  const key = lane.issueNumber ? `${lane.projectId}#${lane.issueNumber}` : null;
  const isDuplicate = key && seenByIssue.has(key);
  if (key) seenByIssue.add(key);

  const diff = lane.worktreePath ? await getWorktreeDiff(lane.worktreePath).catch(() => ({ changedFiles: [] })) : { changedFiles: [] };
  if (isDuplicate || (lane.status === "idle" && (lane.contextTokens || 0) === 0 && diff.changedFiles.length === 0)) {
    const project = store.getProject(lane.projectId);
    if (project?.localPath && lane.worktreePath) {
      await removeLaneWorktree({ repoPath: project.localPath, worktreePath: lane.worktreePath }).catch(() => {});
    }
    store.deleteLane(lane.id);
    console.log(`Removed ${isDuplicate ? "duplicate" : "stale empty"} lane ${lane.id} (${lane.title})`);
  }
}
store.close();
