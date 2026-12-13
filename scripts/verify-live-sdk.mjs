import { execFile } from "node:child_process";
import { existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { loadModelRoutingConfig } from "../src/hub/model-routing.mjs";
import { createHubStore } from "../src/hub/store.mjs";
import { createHubServer } from "../src/hub/server.mjs";
import { createGitHubIssueService } from "../src/hub/github-issues.mjs";
import { createCopilotSdkAdapter } from "../src/runner/copilot-sdk-adapter.mjs";
import { createLocalRunner } from "../src/runner/local-runner.mjs";
import { removeLaneWorktree } from "../src/runner/worktree.mjs";

const execFileAsync = promisify(execFile);
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HUB_WORLD_PATH = process.env.HUB_WORLD_PATH || resolve(REPO_ROOT, "..", "hub-world");
const WORKTREES_ROOT = join(REPO_ROOT, ".local-preview", "verify-worktrees");
const SDK_STATE_ROOT = join(REPO_ROOT, ".local-preview", "verify-sdk-state");
const SCREENSHOT_PATH = join(REPO_ROOT, ".local-preview", "ui-screenshot.png");

async function captureScreenshot(url, outputPath) {
  const candidates = [
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ];
  const browser = candidates.find((p) => existsSync(p));
  if (!browser) return { captured: false, reason: "No headless Edge/Chrome binary found" };
  mkdirSync(dirname(outputPath), { recursive: true });
  await execFileAsync(
    browser,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--window-size=1440,900",
      "--virtual-time-budget=3500",
      `--screenshot=${outputPath}`,
      url,
    ],
    { windowsHide: true, timeout: 25_000 },
  );
  return { captured: existsSync(outputPath), path: outputPath, browser };
}

async function main() {
  const registry = loadModelRoutingConfig();
  const store = createHubStore(":memory:");
  const issueService = createGitHubIssueService();

  store.upsertProject({
    id: "hub-world",
    name: "hub-world",
    repo: "PatrickRyanMS/hub-world",
    localPath: HUB_WORLD_PATH,
    category: "work",
    includeInWeekly: true,
    defaultBranch: "main",
    accountProfile: "work-microsoft",
  });

  let emitRef = () => {};
  const adapter = createCopilotSdkAdapter({ stateRoot: SDK_STATE_ROOT });
  const runner = createLocalRunner({
    store,
    registry,
    adapter,
    worktreesRoot: WORKTREES_ROOT,
    emit: (evt) => emitRef(evt),
  });
  const { server, emitSse, closeAllSse } = createHubServer({ store, registry, runner, issueService });
  emitRef = emitSse;

  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  let createdLane = null;

  try {
    const boot = await (await fetch(`${base}/api/bootstrap`)).json();
    const post = async (path, body) => {
      const res = await fetch(`${base}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-CH-CSRF": boot.csrfToken },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(`${path} failed (${res.status}): ${data.error}`);
      return data;
    };

    console.log("1. Testing REAL @github/copilot-sdk Coordinator reply...");
    const chatRes = await post("/api/coordinator/chat", {
      projectId: "hub-world",
      content: "In one short sentence, confirm you are the Command Hub v2 coordinator for hub-world.",
    });
    console.log("   Coordinator reply:", chatRes.assistantMsg.content);
    console.log("   Coordinator live hostContext:", JSON.stringify(chatRes.hostContext));

    console.log("2. Creating real isolated Git worktree lane on hub-world...");
    createdLane = await post("/api/lanes", {
      projectId: "hub-world",
      issueNumber: 151,
      title: "Add local open without build step section to README.md",
      preferredModel: "gpt-6.1-terra",
    });
    console.log(`   Lane ${createdLane.id} on branch ${createdLane.branch} at ${createdLane.worktreePath}`);

    console.log("3. Running REAL @github/copilot-sdk worker turn (expecting Needs-You permission prompt + worktree edit)...");
    await post(`/api/lanes/${createdLane.id}/run`, {
      prompt: "Append a single HTML comment `<!-- command-hub-v2-sdk-proof -->` to the end of README.md in this worktree, then reply DONE.",
    });

    // Poll for Needs-You approval(s) and approve them through the real API while the worker runs.
    let approvedCount = 0;
    let finalLane = null;
    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
      const snap = await (await fetch(`${base}/api/bootstrap`)).json();
      const pending = snap.approvals.filter((a) => a.status === "pending" && a.laneId === createdLane.id);
      for (const apr of pending) {
        console.log(`   [Needs-You intercepted] kind=${apr.kind} title="${apr.title}" preview="${apr.commandPreview}"`);
        await post(`/api/approvals/${apr.id}/decide`, { status: "approved" });
        approvedCount += 1;
      }
      finalLane = snap.lanes.find((l) => l.id === createdLane.id);
      if (finalLane && finalLane.status === "idle" && finalLane.events?.some((e) => e.kind === "turn.completed" || e.kind === "turn.failed")) {
        break;
      }
      await new Promise((r) => setTimeout(r, 400));
    }

    const diffData = await (await fetch(`${base}/api/lanes/${createdLane.id}/diff`)).json();
    const spendData = await (await fetch(`${base}/api/spend/summary`)).json();

    console.log(`4. Verification results:`);
    console.log(`   Needs-You permissions intercepted & approved: ${approvedCount}`);
    console.log(`   Live host context reading: ${finalLane?.contextTokens}/${finalLane?.contextLimit} (${finalLane?.contextPercent}%)`);
    console.log(`   Worktree changed files: ${JSON.stringify(diffData.changedFiles)}`);
    console.log(`   Worktree diff snippet:\n${(diffData.diff || "").slice(0, 400)}`);
    console.log(`   Observed spend: MTD $${spendData.streamDeck.mtdUsd} (${spendData.streamDeck.mtdTokens} tokens)`);

    console.log("5. Capturing rendered UI screenshot for design self-critique...");
    const shot = await captureScreenshot(`${base}/`, SCREENSHOT_PATH);
    console.log("   Screenshot:", JSON.stringify(shot));
  } finally {
    await adapter.closeAll().catch(() => {});
    closeAllSse();
    await new Promise((r) => server.close(r));
    if (createdLane?.worktreePath) {
      await removeLaneWorktree({ repoPath: HUB_WORLD_PATH, worktreePath: createdLane.worktreePath }).catch(() => {});
    }
    rmSync(WORKTREES_ROOT, { recursive: true, force: true });
    rmSync(SDK_STATE_ROOT, { recursive: true, force: true });
    store.close();
  }
}

main().catch((err) => {
  console.error("LIVE VERIFICATION FAILED:", err.message);
  process.exit(1);
});
