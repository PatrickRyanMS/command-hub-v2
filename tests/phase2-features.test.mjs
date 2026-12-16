import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadModelRoutingConfig } from "../src/hub/model-routing.mjs";
import { createHubStore } from "../src/hub/store.mjs";
import { createHubServer } from "../src/hub/server.mjs";
import { createGitHubIssueService, normalizeIssueTriage } from "../src/hub/github-issues.mjs";
import { createCopilotAdapter } from "../src/runner/copilot-adapter.mjs";
import { createLocalRunner, isReviewApproved } from "../src/runner/local-runner.mjs";

async function startTestHub({ projectDir, personalDir }) {
  const registry = loadModelRoutingConfig();
  const store = createHubStore(":memory:");
  let nextIssueNum = 200;
  const issueService = createGitHubIssueService({
    fetcher: async (repo) => ({ repo, issues: [], error: null, fetchedAt: new Date().toISOString() }),
    creator: async (repo, opts) => ({
      number: nextIssueNum++,
      title: opts.title,
      body: opts.body,
      state: "OPEN",
      url: `https://github.com/${repo}/issues/${nextIssueNum - 1}`,
      labels: opts.labels,
    }),
    triager: async (repo, num, opts) => ({ triaged: true, number: num, repo, ...opts }),
  });

  store.upsertProject({
    id: "hub-world",
    name: "hub-world",
    repo: "PatrickRyanMS/hub-world",
    localPath: projectDir,
    category: "work",
    includeInWeekly: true,
  });
  store.upsertProject({
    id: "personal-side",
    name: "Personal Side",
    repo: "PatrickRyanMS/personal-side",
    localPath: personalDir,
    category: "personal",
    includeInWeekly: false,
  });

  let emitRef = () => {};
  const adapter = createCopilotAdapter({ mode: "simulated" });
  const runner = createLocalRunner({
    store,
    registry,
    adapter,
    issueService,
    worktreesRoot: join(projectDir, ".wt"),
    emit: (e) => emitRef(e),
  });
  const { server, emitSse, closeAllSse, csrfToken } = createHubServer({
    store,
    registry,
    runner,
    issueService,
  });
  emitRef = emitSse;

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  async function req(path, { method = "GET", body = null } = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(method !== "GET" ? { "X-CH-CSRF": csrfToken } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json();
    return { status: res.status, data };
  }

  async function close() {
    closeAllSse();
    await new Promise((resolve) => server.close(resolve));
    store.close();
  }

  return { req, close, store };
}

describe("Phase 2 — Issue Spine, Capability Library, Weekly Updates & Knowledge Base", () => {
  it("enforces P0/P1-only bugs, files manual issues, and tracks triage & lane claims", async () => {
    assert.throws(() => normalizeIssueTriage({ type: "bug", priority: "P2" }), /P0 or P1/);
    assert.equal(normalizeIssueTriage({ type: "bug", priority: "P1" }).priority, "P1");

    const tmp = mkdtempSync(join(tmpdir(), "chv2-p2-issues-"));
    const workDir = join(tmp, "hub-world");
    const persDir = join(tmp, "personal");
    const { req, close } = await startTestHub({ projectDir: workDir, personalDir: persDir });
    try {
      // Reject P2 bug via API
      const badBug = await req("/api/projects/hub-world/issues", {
        method: "POST",
        body: { title: "Minor visual glitch", type: "bug", priority: "P2" },
      });
      assert.equal(badBug.status, 400);

      // File P1 bug with lane tag
      const filed = await req("/api/projects/hub-world/issues", {
        method: "POST",
        body: { title: "Fix spline gradient on single project", type: "bug", priority: "P1", lane: "ui" },
      });
      assert.equal(filed.status, 201);
      assert.equal(filed.data.issue.number, 200);
      assert.equal(filed.data.claim.priority, "P1");
      assert.equal(filed.data.claim.laneTag, "ui");

      // Triage & release claim
      const triaged = await req("/api/projects/hub-world/issues/200/triage", {
        method: "POST",
        body: { type: "bug", priority: "P0", lane: "canvas" },
      });
      assert.equal(triaged.status, 200);
      assert.equal(triaged.data.claim.priority, "P0");

      const released = await req("/api/projects/hub-world/issues/200/claim", {
        method: "POST",
        body: { release: true },
      });
      assert.equal(released.status, 200);
      assert.equal(released.data.released, true);
    } finally {
      await close();
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("syncs canonical Hub Capability Library to projects and detects drift", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "chv2-p2-lib-"));
    const workDir = join(tmp, "hub-world");
    const persDir = join(tmp, "personal");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(workDir, { recursive: true });
    mkdirSync(persDir, { recursive: true });

    const { req, close } = await startTestHub({ projectDir: workDir, personalDir: persDir });
    try {
      const before = await req("/api/library/manifest");
      assert.equal(before.status, 200);
      assert.ok(before.data.assetCount >= 10, "should include canonical agent-docs, design skills, and routing");
      const hwBefore = before.data.projects.find((p) => p.projectId === "hub-world");
      assert.equal(hwBefore.status, "never_synced");

      const synced = await req("/api/library/sync", { method: "POST", body: { projectId: "hub-world" } });
      assert.equal(synced.status, 200);
      assert.equal(synced.data.results[0].ok, true);
      assert.ok(existsSync(join(workDir, ".command-hub", "library-manifest.json")));
      assert.ok(existsSync(join(workDir, ".command-hub", "library", "config", "model-routing.json")));

      const after = await req("/api/library/manifest");
      assert.equal(after.data.projects.find((p) => p.projectId === "hub-world").status, "up_to_date");

      // Introduce drift on one synced file and confirm detection
      const routingCopy = join(workDir, ".command-hub", "library", "config", "model-routing.json");
      writeFileSync(routingCopy, readFileSync(routingCopy, "utf8") + "\n// local drift\n");
      const drifted = await req("/api/library/manifest");
      const hwDrift = drifted.data.projects.find((p) => p.projectId === "hub-world");
      assert.equal(hwDrift.status, "drift");
      assert.ok(hwDrift.driftedFiles.includes("config/model-routing.json"));
    } finally {
      await close();
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("runs the 5->3 Stoplight Weekly Updates flow, excludes personal projects, and builds monthly narratives", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "chv2-p2-wk-"));
    const { req, close } = await startTestHub({ projectDir: tmp, personalDir: tmp });
    try {
      // Personal projects cannot be toggled into work weekly updates
      const blockedPersonal = await req("/api/projects/personal-side/weekly-inclusion", {
        method: "POST",
        body: { includeInWeekly: true },
      });
      assert.equal(blockedPersonal.status, 400);

      // Log 4 work events + 1 duplicate (idempotent) + 1 personal event (must be excluded)
      const e1 = await req("/api/weekly/events", {
        method: "POST",
        body: {
          idempotencyKey: "wk-e1",
          projectId: "hub-world",
          eventDate: "2026-12-10",
          headline: "Added visual spline canvas for active lanes",
          outcome: "Added a visual spline canvas so active issues and progress are visible at a glance.",
          stageLabel: "shipped",
        },
      });
      assert.equal(e1.status, 201);
      assert.equal(e1.data.deduplicated, false);

      const e1Dup = await req("/api/weekly/events", {
        method: "POST",
        body: {
          idempotencyKey: "wk-e1",
          projectId: "hub-world",
          eventDate: "2026-12-10",
          headline: "Added visual spline canvas for active lanes",
          outcome: "Duplicate should be ignored.",
          stageLabel: "shipped",
        },
      });
      assert.equal(e1Dup.status, 200);
      assert.equal(e1Dup.data.deduplicated, true);

      for (const [key, date, outcome] of [
        ["wk-e2", "2026-12-11", "Built one-click bug and feature filing with automatic triage tags."],
        ["wk-e3", "2026-12-12", "Connected cross-family code review before merging changes."],
        ["wk-e4", "2026-12-13", "Prototyped central library sync so improvements roll out across projects."],
      ]) {
        await req("/api/weekly/events", {
          method: "POST",
          body: { idempotencyKey: key, projectId: "hub-world", eventDate: date, headline: outcome, outcome, stageLabel: "shipped" },
        });
      }
      await req("/api/weekly/events", {
        method: "POST",
        body: {
          idempotencyKey: "wk-pers",
          projectId: "personal-side",
          eventDate: "2026-12-12",
          headline: "Personal secret hobby experiment",
          outcome: "Personal secret hobby experiment that must never appear in work email.",
          stageLabel: "shipped",
        },
      });

      const prep = await req("/api/weekly/drafts/prepare", {
        method: "POST",
        body: { startDate: "2026-12-08", endDate: "2026-12-13" },
      });
      assert.equal(prep.status, 201);
      assert.equal(prep.data.candidates.length, 4);
      assert.ok(prep.data.candidates.every((c) => c.projectId !== "personal-side"));

      // Reject >3 selected highlights
      const tooMany = await req(`/api/weekly/drafts/${prep.data.id}/select`, {
        method: "POST",
        body: { selectedIndices: [1, 2, 3, 4] },
      });
      assert.equal(tooMany.status, 400);

      // Select 3 with a wording edit
      const selected = await req(`/api/weekly/drafts/${prep.data.id}/select`, {
        method: "POST",
        body: {
          selectedIndices: [1, 2, 3],
          wordingEdits: { 1: "Added a visual map so active project work is clear at a glance." },
        },
      });
      assert.equal(selected.status, 200);
      assert.equal(selected.data.status, "wording_review");

      // Approve & compose Outlook-ready email + Monthly Narratives
      const approved = await req(`/api/weekly/drafts/${prep.data.id}/approve`, { method: "POST", body: {} });
      assert.equal(approved.status, 200);
      assert.equal(approved.data.status, "approved");
      assert.match(approved.data.emailMarkdown, /Hey all,/);
      assert.match(approved.data.emailMarkdown, /\*\*Stoplight Summary\*\*/);
      assert.match(approved.data.emailMarkdown, /visual map so active project work is clear at a glance\./);
      assert.doesNotMatch(approved.data.emailMarkdown, /Personal secret hobby/);
      assert.match(approved.data.emailHtml, /<strong>Stoplight Summary<\/strong>/);
      assert.equal(approved.data.monthlyNarratives.length, 1);
      assert.equal(approved.data.monthlyNarratives[0].month, "2026-12");
    } finally {
      await close();
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("supports Shared Knowledge Base global & project notes CRUD and search", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "chv2-p2-kb-"));
    const { req, close } = await startTestHub({ projectDir: tmp, personalDir: tmp });
    try {
      const gNote = await req("/api/knowledge", {
        method: "POST",
        body: {
          scope: "global",
          title: "Cross-family review rule",
          tags: ["routing", "review"],
          content: "Always pair authors and reviewers from different model families.",
        },
      });
      assert.equal(gNote.status, 200);
      assert.equal(gNote.data.scope, "global");

      const pNote = await req("/api/knowledge", {
        method: "POST",
        body: {
          scope: "project",
          projectId: "hub-world",
          title: "Canvas preview port",
          tags: ["preview"],
          content: "hub-world serves static assets directly without a bundler.",
        },
      });
      assert.equal(pNote.status, 200);
      assert.equal(pNote.data.projectId, "hub-world");

      const search = await req("/api/knowledge?q=bundler");
      assert.equal(search.status, 200);
      assert.equal(search.data.notes.length, 1);
      assert.equal(search.data.notes[0].title, "Canvas preview port");

      const del = await req(`/api/knowledge/${pNote.data.id}`, { method: "DELETE" });
      assert.equal(del.status, 200);
      assert.equal(del.data.deleted, true);
    } finally {
      await close();
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("auto-injects prior Coordinator transcript, knowledge notes, and status events once after a server restart", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "chv2-p2-recover-"));
    const registry = loadModelRoutingConfig();
    const store = createHubStore(":memory:");
    store.upsertProject({
      id: "hub-world",
      name: "hub-world",
      repo: "PatrickRyanMS/hub-world",
      localPath: tmp,
      category: "work",
    });
    store.addCoordinatorMessage({ projectId: "hub-world", role: "user", content: "We pivoted to Babylon Lite + Tauri." });
    store.addCoordinatorMessage({ projectId: "hub-world", role: "assistant", content: "Understood — ADR-001 recorded.", model: "gemini-4-neon" });
    store.upsertKnowledgeNote({ scope: "project", projectId: "hub-world", title: "ADR-001", content: "Use Babylon Lite renderer shell." });
    store.recordStatusEvent({
      idempotencyKey: "sev-recover-1",
      projectId: "hub-world",
      headline: "Shipped Babylon Lite Renderer Shell",
      outcome: "Shipped Babylon Lite Renderer Shell.",
    });

    const capturedGuidance = [];
    const fakeAdapter = {
      name: "fake-sdk",
      async runTurn({ systemGuidance }) {
        capturedGuidance.push(systemGuidance);
        return { text: "Recovered and ready.", usage: { inputTokens: 100, outputTokens: 20 } };
      },
      async stopLaneProcess() {
        return { confirmed: true };
      },
    };
    const runner = createLocalRunner({ store, registry, adapter: fakeAdapter, worktreesRoot: join(tmp, ".wt") });
    try {
      // First turn after restart must include the recovery handoff
      await runner.sendCoordinatorMessage({ projectId: "hub-world", content: "What did we decide?" });
      assert.equal(capturedGuidance.length, 1);
      assert.match(capturedGuidance[0], /SESSION RECOVERY HANDOFF/);
      assert.match(capturedGuidance[0], /Babylon Lite \+ Tauri/);
      assert.match(capturedGuidance[0], /ADR-001/);
      assert.match(capturedGuidance[0], /Shipped Babylon Lite Renderer Shell/);

      // Second turn in the same live session must NOT duplicate the recovery handoff
      await runner.sendCoordinatorMessage({ projectId: "hub-world", content: "Next step?" });
      assert.equal(capturedGuidance.length, 2);
      assert.doesNotMatch(capturedGuidance[1], /SESSION RECOVERY HANDOFF/);
    } finally {
      store.close();
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("parses APPROVED review verdicts accurately even when body prose mentions 'rejected'", () => {
    assert.equal(
      isReviewApproved("Verified that null arrays are properly rejected by validation and 10/10 tests pass.\n\n**APPROVED**"),
      true,
    );
    assert.equal(isReviewApproved("Found a bug in input validation.\n\nNOT APPROVED"), false);
    assert.equal(isReviewApproved("Please fix the edge case.\n\nCHANGES REQUESTED"), false);
    assert.equal(isReviewApproved("Verdict: REJECTED"), false);
  });

  it("surfaces environment warnings, pending friction, and Project-to-Hub toolchain escalations to Coordinators", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "chv2-p2-ops-"));
    writeFileSync(join(tmp, "package.json"), JSON.stringify({ name: "demo", dependencies: { foo: "1.0.0" } }));
    writeFileSync(join(tmp, "package-lock.json"), JSON.stringify({ name: "demo", lockfileVersion: 3 }));
    const registry = loadModelRoutingConfig();
    const store = createHubStore(":memory:");
    store.upsertProject({
      id: "hub-world",
      name: "hub-world",
      repo: "PatrickRyanMS/hub-world",
      localPath: tmp,
      category: "work",
    });
    store.createApproval({
      projectId: "hub-world",
      kind: "permission",
      title: "Approve shell — Restore dependencies",
      prompt: "Worker requested npm ci",
      commandPreview: "npm ci",
    });

    const captured = [];
    const fakeAdapter = {
      name: "fake-sdk",
      async runTurn({ laneId, systemGuidance, tools }) {
        captured.push({ laneId, systemGuidance, tools });
        return { text: "Acknowledged.", usage: { inputTokens: 80, outputTokens: 15 } };
      },
      async stopLaneProcess() {
        return { confirmed: true };
      },
    };
    const runner = createLocalRunner({ store, registry, adapter: fakeAdapter, worktreesRoot: join(tmp, ".wt") });
    try {
      await runner.sendCoordinatorMessage({ projectId: "hub-world", content: "Status?" });
      assert.equal(captured.length, 1);
      assert.match(captured[0].systemGuidance, /LIVE OPERATIONAL TELEMETRY/);
      assert.match(captured[0].systemGuidance, /missing_shared_node_modules/);
      assert.match(captured[0].systemGuidance, /npm ci/);

      // Project Coordinator escalates a toolchain gap to Hub Coordinator (idempotent by title)
      const escTool = captured[0].tools.find((t) => t.name === "hub_escalate_to_hub");
      assert.ok(escTool);
      const e1 = await escTool.handler({
        title: "Worktrees missing shared node_modules",
        category: "environment",
        summary: "Workers keep prompting for npm ci because main checkout lacks node_modules.",
        suggestedFix: "Add 1-click repo dependency bootstrap.",
      });
      const e2 = await escTool.handler({
        title: "Worktrees missing shared node_modules",
        category: "environment",
        summary: "Updated summary with 2nd lane hit.",
      });
      assert.equal(e1.escalation.id, e2.escalation.id);
      assert.equal(store.listHubMessages(10).some((m) => m.role === "system" && /Worktrees missing shared node_modules/.test(m.content)), true);

      // Hub Coordinator sees the open escalation in live telemetry and resolves it
      await runner.sendCoordinatorMessage({ projectId: "__hub__", content: "Check escalations" });
      assert.equal(captured.length, 2);
      assert.match(captured[1].systemGuidance, /Open toolchain escalations \(1\)/);
      assert.match(captured[1].systemGuidance, /Worktrees missing shared node_modules/);

      const resolveTool = captured[1].tools.find((t) => t.name === "hub_resolve_escalation");
      assert.ok(resolveTool);
      const res = await resolveTool.handler({
        escalationId: e1.escalation.id,
        resolution: "Installed shared node_modules in main checkout.",
      });
      assert.equal(res.resolved, true);
      assert.equal(store.listToolchainEscalations({ status: "open" }).length, 0);
      assert.equal(
        store.listCoordinatorMessages("hub-world", 10).some((m) => m.role === "system" && /Hub Escalation Resolved/.test(m.content)),
        true,
      );
    } finally {
      store.close();
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
