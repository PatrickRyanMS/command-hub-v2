import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadModelRoutingConfig } from "../src/hub/model-routing.mjs";
import { createHubStore } from "../src/hub/store.mjs";
import { createHubServer } from "../src/hub/server.mjs";
import { createCopilotAdapter } from "../src/runner/copilot-adapter.mjs";
import { createLocalRunner } from "../src/runner/local-runner.mjs";

function initTempGitRepo(dir) {
  execFileSync("git", ["init", "-b", "main"], { cwd: dir, windowsHide: true });
  execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: dir, windowsHide: true });
  execFileSync("git", ["config", "user.name", "Hub Test"], { cwd: dir, windowsHide: true });
  writeFileSync(join(dir, "README.md"), "# hub-world test fixture\n");
  execFileSync("git", ["add", "README.md"], { cwd: dir, windowsHide: true });
  execFileSync("git", ["commit", "-m", "initial"], { cwd: dir, windowsHide: true });
}

describe("Phase 1 End-to-End Exit Gate", () => {
  it("supports isolated worktrees, Needs-you approvals, non-blocking coordinator chat, 60%/70% context handoff, and Stream Deck spend JSON", async () => {
    const tempRoot = mkdtempSync(join(tmpdir(), "hub-v2-e2e-"));
    const repoDir = join(tempRoot, "hub-world");
    const worktreesDir = join(tempRoot, "worktrees");
    execFileSync("git", ["init", "-b", "main", repoDir], { windowsHide: true });
    initTempGitRepo(repoDir);

    const registry = loadModelRoutingConfig();
    const store = createHubStore(":memory:");
    store.upsertProject({
      id: "hub-world",
      name: "hub-world",
      repo: "PatrickRyanMS/hub-world",
      localPath: repoDir,
    });

    let emitRef = () => {};
    const adapter = createCopilotAdapter({ mode: "simulated" });
    const runner = createLocalRunner({
      store,
      registry,
      adapter,
      worktreesRoot: worktreesDir,
      emit: (evt) => emitRef(evt),
    });
    const { server, emitSse, closeAllSse } = createHubServer({ store, registry, runner });
    emitRef = emitSse;

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;

    try {
      // 1. UI serves cleanly with security headers
      const uiRes = await fetch(`${base}/`);
      assert.equal(uiRes.status, 200);
      assert.equal(uiRes.headers.get("x-frame-options"), "DENY");
      const html = await uiRes.text();
      assert.match(html, /Command Hub/);

      // 2. Bootstrap provides CSRF token; missing CSRF is rejected
      const boot = await (await fetch(`${base}/api/bootstrap`)).json();
      assert.ok(boot.csrfToken);
      const badCsrf = await fetch(`${base}/api/lanes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: "hub-world", title: "Blocked without CSRF" }),
      });
      assert.equal(badCsrf.status, 403);

      const post = async (path, body) => {
        const res = await fetch(`${base}${path}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-CH-CSRF": boot.csrfToken },
          body: JSON.stringify(body),
        });
        return { status: res.status, data: await res.json() };
      };

      // 3. Create worker lane in isolated Git worktree
      const created = await post("/api/lanes", {
        projectId: "hub-world",
        title: "Add clear-search button and unit test",
        issueNumber: 101,
      });
      assert.equal(created.status, 201);
      const laneId = created.data.id;
      assert.ok(created.data.worktreePath);
      assert.match(created.data.branch, /^hub\/lane-/);

      // Edit a file inside the isolated worktree and verify /diff returns it
      writeFileSync(join(created.data.worktreePath, "README.md"), "# hub-world test fixture\nUpdated in worktree.\n");
      const diffData = await (await fetch(`${base}/api/lanes/${laneId}/diff`)).json();
      assert.match(diffData.diff, /Updated in worktree/);

      // 4. Start a worker turn that triggers a permission prompt -> pauses lane
      const runPerm = await post(`/api/lanes/${laneId}/run`, {
        prompt: "Please approve and run tests for clear-search button",
      });
      assert.equal(runPerm.status, 202);

      // Wait briefly for pending approval to appear
      let pendingApproval = null;
      for (let i = 0; i < 20; i += 1) {
        const b = await (await fetch(`${base}/api/bootstrap`)).json();
        pendingApproval = b.approvals.find((a) => a.status === "pending");
        if (pendingApproval) break;
        await new Promise((r) => setTimeout(r, 25));
      }
      assert.ok(pendingApproval, "Expected pending permission approval in Needs-you inbox");

      // 5. Chat with Coordinator WHILE worker is paused/active -> non-blocking!
      const chat = await post("/api/coordinator/chat", {
        projectId: "hub-world",
        content: "What should we tackle after issue 101?",
      });
      assert.equal(chat.status, 200);
      assert.match(chat.data.assistantMsg.content, /gemini-4-neon/);

      // 6. Approve the permission prompt from Needs-you inbox -> worker completes turn
      const decided = await post(`/api/approvals/${pendingApproval.id}/decide`, { status: "approved" });
      assert.equal(decided.status, 200);
      assert.equal(decided.data.status, "approved");

      // Wait for lane to return to idle
      for (let i = 0; i < 20; i += 1) {
        const b = await (await fetch(`${base}/api/bootstrap`)).json();
        if (b.lanes.find((l) => l.id === laneId)?.status === "idle") break;
        await new Promise((r) => setTimeout(r, 25));
      }

      // 7. Trigger 70% context latched stop, verify further runs are blocked, then Checkpoint & Restart
      await post(`/api/lanes/${laneId}/run`, { prompt: "Continue work context:72%" });
      let latchedLane = null;
      for (let i = 0; i < 20; i += 1) {
        const b = await (await fetch(`${base}/api/bootstrap`)).json();
        latchedLane = b.lanes.find((l) => l.id === laneId);
        if (latchedLane?.contextStopped) break;
        await new Promise((r) => setTimeout(r, 25));
      }
      assert.equal(latchedLane.contextStopped, true);
      assert.equal(latchedLane.status, "stopped");

      const blockedRun = await post(`/api/lanes/${laneId}/run`, { prompt: "Should be blocked while latched" });
      assert.equal(blockedRun.status, 400);
      assert.match(blockedRun.data.error, /Checkpoint & Restart/i);

      const restarted = await post(`/api/lanes/${laneId}/checkpoint-restart`, {});
      assert.equal(restarted.status, 200);
      assert.equal(restarted.data.lane.contextStopped, false);
      assert.equal(restarted.data.lane.contextPercent, 0);
      assert.equal(restarted.data.lane.handoffAcked, true);
      assert.notEqual(restarted.data.lane.sessionId, latchedLane.sessionId);

      // 8. Cross-family review transition works
      const reviewed = await post(`/api/lanes/${laneId}/stage`, { action: "send_to_review" });
      assert.equal(reviewed.status, 200);
      assert.equal(reviewed.data.lane.stage, "review");
      assert.notEqual(reviewed.data.reviewer.family, "gpt");

      // 9. Stream Deck JSON endpoint reflects live spend
      const spend = await (await fetch(`${base}/api/spend/summary`)).json();
      assert.ok(spend.streamDeck.mtdTokens > 0);
      assert.ok(spend.streamDeck.mtdUsd > 0);
    } finally {
      closeAllSse();
      await new Promise((resolve) => server.close(resolve));
      store.close();
      rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
