import { execFile } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { loadModelRoutingConfig } from "../src/hub/model-routing.mjs";
import { createHubStore } from "../src/hub/store.mjs";
import { createHubServer } from "../src/hub/server.mjs";
import { createGitHubIssueService } from "../src/hub/github-issues.mjs";
import { createCopilotAdapter } from "../src/runner/copilot-adapter.mjs";
import { createLocalRunner } from "../src/runner/local-runner.mjs";

const execFileAsync = promisify(execFile);
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HUB_WORLD_PATH = process.env.HUB_WORLD_PATH || resolve(REPO_ROOT, "..", "hub-world");
const SCREENSHOT_PATH = join(REPO_ROOT, ".local-preview", "ui-screenshot.png");

const registry = loadModelRoutingConfig();
const store = createHubStore(":memory:");
const issueService = createGitHubIssueService();

// Enroll hub-world (full-color icon) + command-hub-v2 + a personal sandbox to verify multi-project splines & Work/Personal split.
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
});
store.updateProjectCoordinatorContext("hub-world", { tokens: 619000, limit: 983040, percent: 63.0 });
store.upsertProject({
  id: "command-hub-v2",
  name: "command-hub-v2",
  shortName: "command-hub",
  repo: "PatrickRyanMS/command-hub-v2",
  localPath: REPO_ROOT,
  category: "work",
  includeInWeekly: true,
});
store.upsertProject({
  id: "personal-sandbox",
  name: "personal-sandbox",
  shortName: "personal-box",
  repo: "PatrickRyanMS/personal-sandbox",
  localPath: REPO_ROOT,
  category: "personal",
  includeInWeekly: false,
});

// Seed realistic active lanes, Needs-You approval, coordinator chat, and observed spend for visual critique.
const lane1 = store.createLane({
  id: "lane-151",
  projectId: "hub-world",
  issueNumber: 151,
  title: "Add local open without build step section to README.md",
  stage: "coding",
  status: "paused",
  branch: "hub/lane-151",
  activeRole: "implementation",
  activeModel: "gpt-6.1-terra",
  authorModel: "gpt-6.1-terra",
  contextLimit: 256000,
});
store.updateLane(lane1.id, { contextTokens: 162000, contextPercent: 63.3 });
store.addLaneEvent({ laneId: lane1.id, kind: "approval.requested", summary: "Waiting for permission to write README.md in isolated worktree." });

const lane2 = store.createLane({
  id: "lane-147",
  projectId: "hub-world",
  issueNumber: 147,
  title: "Add concise README.md note on collection storage and persistence",
  stage: "review",
  status: "running",
  branch: "hub/lane-147",
  activeRole: "review",
  activeModel: "mai-code-2-flash",
  authorModel: "gpt-6.1-terra",
  reviewerModel: "mai-code-2-flash",
  reviewRound: 1,
  contextLimit: 256000,
});
store.updateLane(lane2.id, { contextTokens: 48000, contextPercent: 18.8 });
store.addLaneEvent({ laneId: lane2.id, kind: "review.assigned", summary: "Cross-family reviewer mai-code-2-flash (mai) reviewing round 1." });

store.createApproval({
  laneId: lane1.id,
  projectId: "hub-world",
  kind: "permission",
  title: "Approve write — README.md (lane-151)",
  prompt: "Copilot SDK (gpt-6.1-terra) requested write permission in isolated worktree.",
  commandPreview: "write: .local-preview\\worktrees\\hub-world\\lane-151\\README.md",
});

store.addCoordinatorMessage({ projectId: "hub-world", role: "user", content: "Status on hub-world lanes?" });
store.addCoordinatorMessage({
  projectId: "hub-world",
  role: "assistant",
  model: "gemini-4-neon",
  content: "Issue #147 is in cross-family review with mai-code-2-flash (19% ctx). Issue #151 is paused at 63% context waiting for your README.md write approval in Needs-You.",
});

store.recordUsage({
  projectId: "hub-world",
  laneId: lane1.id,
  provider: "openai",
  model: "gpt-6.1-terra",
  role: "implementation",
  tier: "worker",
  inputTokens: 82000,
  outputTokens: 6400,
  costUsd: 0.2152,
});
store.recordUsage({
  projectId: "hub-world",
  provider: "google",
  model: "gemini-4-neon",
  role: "coordinator",
  tier: "frontier",
  inputTokens: 12000,
  outputTokens: 1400,
  costUsd: 0.0616,
});

const adapter = createCopilotAdapter({ mode: "simulated" });
const runner = createLocalRunner({ store, registry, adapter, worktreesRoot: join(REPO_ROOT, ".local-preview", "tmp-wt") });
const { server, closeAllSse } = createHubServer({ store, registry, runner, issueService });

await new Promise((r) => server.listen(0, "127.0.0.1", r));
const { port } = server.address();

try {
  const candidates = [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ];
  const browser = candidates.find((p) => existsSync(p));
  if (!browser) throw new Error("No headless Edge/Chrome binary found");
  mkdirSync(dirname(SCREENSHOT_PATH), { recursive: true });
  await execFileAsync(
    browser,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--window-size=1440,880",
      "--virtual-time-budget=2500",
      `--screenshot=${SCREENSHOT_PATH}`,
      `http://127.0.0.1:${port}/?snapshot=1&project=hub-world`,
    ],
    { windowsHide: true, timeout: 25_000 },
  );
  console.log(`Captured project view screenshot: ${SCREENSHOT_PATH}`);
} finally {
  closeAllSse();
  await new Promise((r) => server.close(r));
  store.close();
}
