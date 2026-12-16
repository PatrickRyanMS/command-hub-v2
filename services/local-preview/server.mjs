import { writeFileSync, unlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { loadModelRoutingConfig } from "../../src/hub/model-routing.mjs";
import { createHubStore } from "../../src/hub/store.mjs";
import { createHubServer } from "../../src/hub/server.mjs";
import { createGitHubIssueService } from "../../src/hub/github-issues.mjs";
import { createProjectPreviewManager } from "../../src/hub/project-preview.mjs";
import { createCopilotSdkAdapter } from "../../src/runner/copilot-sdk-adapter.mjs";
import { createLocalRunner } from "../../src/runner/local-runner.mjs";

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const HOST = process.env.HUB_HOST || "127.0.0.1";
const PORT = Number(process.env.HUB_PORT || process.env.PORT || 4310);
const DB_PATH = process.env.HUB_DB_PATH || join(REPO_ROOT, ".local-preview", "hub.sqlite");
const WORKTREES_ROOT = process.env.HUB_WORKTREES_ROOT || join(REPO_ROOT, ".local-preview", "worktrees");
const SDK_STATE_ROOT = process.env.HUB_SDK_STATE_ROOT || join(REPO_ROOT, ".local-preview", "sdk-state");
const HUB_WORLD_PATH = process.env.HUB_WORLD_PATH || resolve(REPO_ROOT, "..", "hub-world");

const registry = loadModelRoutingConfig();
const store = createHubStore(DB_PATH);
const issueService = createGitHubIssueService();
const previewManager = createProjectPreviewManager();

// Expire orphaned pending permission prompts & running states left over from a previous server process.
for (const apr of store.listApprovals({ status: "pending" })) {
  if (apr.kind === "permission") {
    store.resolveApproval(apr.id, { status: "denied", decisionNote: "Expired on Hub server restart." });
  }
}
for (const lane of store.listLanes(null)) {
  if (lane.status === "running" || lane.status === "paused") {
    store.updateLane(lane.id, { status: "idle" });
    store.addLaneEvent({
      laneId: lane.id,
      kind: "lane.interrupted",
      summary: "Interrupted by Hub server restart — ask the Coordinator to resume or inspect diff.",
    });
  }
  // Clear already-shipped lanes (worktree removed after merge) off the active canvas.
  if (lane.stage === "ship" && !lane.worktreePath) {
    store.updateLane(lane.id, { stage: "done" });
  }
}

// Register the Phase 1 proving ground repository with a full-color project icon (never recolored by state).
const HUB_WORLD_ICON = `<svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg"><rect x="5" y="4" width="15" height="20" rx="2.5" fill="#2563EB" stroke="#93C5FD" stroke-width="1.5"/><rect x="12" y="8" width="15" height="20" rx="2.5" fill="#F59E0B" stroke="#FDE68A" stroke-width="1.5"/><circle cx="19.5" cy="18" r="3.5" fill="#FEF3C7"/></svg>`;

store.upsertProject({
  id: "hub-world",
  name: "hub-world",
  shortName: "hub-world",
  iconSvg: HUB_WORLD_ICON,
  repo: "PatrickRyanMS/hub-world",
  localPath: HUB_WORLD_PATH,
  category: "work",
  includeInWeekly: true,
  defaultBranch: "main",
  accountProfile: "work-microsoft",
});

let emitRef = () => {};
let isUrlHostAllowedRef = () => false;
const adapter = createCopilotSdkAdapter({
  stateRoot: SDK_STATE_ROOT,
  isUrlHostAllowed: (host) => isUrlHostAllowedRef(host),
});
const runner = createLocalRunner({
  store,
  registry,
  adapter,
  issueService,
  worktreesRoot: WORKTREES_ROOT,
  emit: (evt) => emitRef(evt),
});
isUrlHostAllowedRef = runner.isUrlHostAllowed;

const { server, emitSse, closeAllSse } = createHubServer({ store, registry, runner, issueService, previewManager });
emitRef = emitSse;

const PID_FILE = join(REPO_ROOT, ".local-preview", "server.pid");

server.listen(PORT, HOST, () => {
  try { writeFileSync(PID_FILE, `${process.pid}\n`, "utf8"); } catch {}
  console.log(`Command Hub v2 listening at http://${HOST}:${PORT}`);
  console.log(`  Runtime: real @github/copilot-sdk`);
  console.log(`  Proving ground project: hub-world (${HUB_WORLD_PATH})`);
  console.log(`  Stream Deck spend JSON: http://${HOST}:${PORT}/api/spend/summary`);
});

async function shutdown() {
  try { unlinkSync(PID_FILE); } catch {}
  closeAllSse();
  await previewManager.stopAll().catch(() => {});
  await adapter.closeAll().catch(() => {});
  server.close(() => {
    store.close();
    process.exit(0);
  });
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
