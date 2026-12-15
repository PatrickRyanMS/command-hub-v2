import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createSecurityBoundary } from "./security.mjs";
import { buildSpendSummary } from "./spend.mjs";
import { VALID_STAGES } from "./store.mjs";
import { buildLibraryManifest, inspectProjectLibraryStatus, syncLibraryToProject } from "./capability-library.mjs";
import {
  approveAndComposeWeeklyEmail,
  getEligibleWeeklyProjects,
  prepareWeeklyDraft,
  selectWeeklyCandidates,
} from "./weekly-updates.mjs";

const UI_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "ui");
const FLUENT_ICONS_DIR = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "node_modules", "@fluentui", "svg-icons", "icons");

const STATIC_ASSETS = new Map([
  ["/", { file: "index.html", type: "text/html; charset=utf-8" }],
  ["/index.html", { file: "index.html", type: "text/html; charset=utf-8" }],
  ["/styles.css", { file: "styles.css", type: "text/css; charset=utf-8" }],
  ["/app.mjs", { file: "app.mjs", type: "text/javascript; charset=utf-8" }],
]);

export function createHubServer({ store, registry, runner, issueService = null, previewManager = null, allowedOrigin = null }) {
  const security = createSecurityBoundary({ allowedOrigin });
  const sseClients = new Set();

  function emitSse(event) {
    const payload = `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(payload);
      } catch {
        sseClients.delete(res);
      }
    }
  }

  function sendJson(res, status, data) {
    const body = JSON.stringify(data);
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Length": Buffer.byteLength(body),
    });
    res.end(body);
  }

  function sendError(res, status, message) {
    sendJson(res, status, { error: message });
  }

  const server = createServer(async (req, res) => {
    security.setSecurityHeaders(res);

    const url = new URL(req.url || "/", "http://127.0.0.1");
    const path = url.pathname;
    const method = req.method || "GET";

    if (!security.verifyOrigin(req)) {
      return sendError(res, 403, "Cross-origin request rejected.");
    }

    // Static Fluent 2 UI assets
    if (method === "GET" && STATIC_ASSETS.has(path)) {
      const asset = STATIC_ASSETS.get(path);
      try {
        const content = readFileSync(join(UI_DIR, asset.file));
        res.writeHead(200, {
          "Content-Type": asset.type,
          "Cache-Control": "no-store",
          "Content-Length": content.byteLength,
        });
        res.end(content);
      } catch {
        sendError(res, 404, "UI asset not found.");
      }
      return;
    }

    // Official @fluentui/svg-icons static route (strictly validated filename)
    const iconMatch = method === "GET" && path.match(/^\/icons\/([a-z0-9_]+)\.svg$/);
    if (iconMatch) {
      try {
        const svg = readFileSync(join(FLUENT_ICONS_DIR, `${iconMatch[1]}.svg`));
        res.writeHead(200, {
          "Content-Type": "image/svg+xml; charset=utf-8",
          "Cache-Control": "public, max-age=86400",
          "Content-Length": svg.byteLength,
        });
        res.end(svg);
      } catch {
        sendError(res, 404, "Fluent icon not found (run npm install for @fluentui/svg-icons).");
      }
      return;
    }

    // Live SSE event stream
    if (method === "GET" && path === "/api/events") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, timestamp: new Date().toISOString() })}\n\n`);
      sseClients.add(res);
      req.on("close", () => sseClients.delete(res));
      return;
    }

    // Read-only Stream Deck JSON endpoint
    if (method === "GET" && path === "/api/spend/summary") {
      return sendJson(res, 200, buildSpendSummary(store, registry.budgets));
    }

    if (method === "GET" && path === "/api/routing") {
      return sendJson(res, 200, registry.snapshot());
    }

    if (method === "GET" && path === "/api/health") {
      return sendJson(res, 200, { ok: true, service: "command-hub-v2", timestamp: new Date().toISOString() });
    }

    if (method === "GET" && path === "/api/bootstrap") {
      const projectId = url.searchParams.get("projectId");
      const allProjects = store.listProjects({ includeArchived: true });
      const projects = allProjects.filter((p) => !p.archived);
      const archivedProjects = allProjects.filter((p) => p.archived);
      const activeProjectId = projectId || "__hub__";
      const projectIssues = issueService ? await issueService.listForProjects(projects) : {};
      // Auto state recovery: reconcile any idle zero-diff lanes whose GitHub issue is already closed.
      if (runner?.reconcileClosedIssueLanes) {
        for (const p of projects) {
          const info = projectIssues[p.id];
          if (info && !info.error && Array.isArray(info.issues)) {
            const openNums = new Set(info.issues.map((iss) => iss.number));
            await runner.reconcileClosedIssueLanes(p.id, openNums).catch(() => {});
          }
        }
      }
      const lanes = store.listLanes(null)
        .filter((lane) => lane.stage !== "done")
        .map((lane) => ({
          ...lane,
          events: store.listLaneEvents(lane.id, 12),
        }));
      const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const now = new Date();
      return sendJson(res, 200, {
        csrfToken: security.csrfToken,
        projects,
        archivedProjects,
        activeProjectId,
        projectIssues,
        lanes,
        approvals: store.listApprovals({}),
        hubMessages: store.listHubMessages(),
        coordinatorMessages: activeProjectId === "__hub__"
          ? store.listHubMessages()
          : store.listCoordinatorMessages(activeProjectId),
        routing: registry.snapshot(),
        spend: buildSpendSummary(store, registry.budgets, now, { category: "all" }),
        spendByCategory: {
          work: buildSpendSummary(store, registry.budgets, now, { category: "work" }),
          personal: buildSpendSummary(store, registry.budgets, now, { category: "personal" }),
        },
        turns24h: store.countRecentTurns(since24h),
        machines: store.listMachines(),
        previews: previewManager ? previewManager.statusAll() : {},
        issueClaims: store.listIssueClaims(null, { activeOnly: true }),
      });
    }

    // --- Phase 2: Read-only Capability Library, Weekly Updates, and Shared Knowledge routes ---
    if (method === "GET" && path === "/api/library/manifest") {
      const manifest = buildLibraryManifest();
      const projects = store.listProjects({ includeArchived: false });
      const projectStatus = projects.map((p) => inspectProjectLibraryStatus(p, manifest));
      return sendJson(res, 200, {
        version: manifest.version,
        assetCount: manifest.assetCount,
        byCategory: manifest.byCategory,
        assets: manifest.assets,
        projects: projectStatus,
      });
    }

    if (method === "GET" && path === "/api/weekly/overview") {
      const projects = store.listProjects({ includeArchived: false });
      const eligible = getEligibleWeeklyProjects(projects);
      return sendJson(res, 200, {
        projects: projects.map((p) => ({
          id: p.id,
          name: p.name,
          category: p.category,
          includeInWeekly: p.includeInWeekly,
          lockedExcluded: p.category === "personal",
        })),
        eligibleProjectIds: eligible.map((p) => p.id),
        events: store.listStatusEvents({ limit: 80 }),
        drafts: store.listWeeklyDrafts(12),
      });
    }

    if (method === "GET" && path === "/api/knowledge") {
      const scope = url.searchParams.get("scope") || null;
      const projectId = url.searchParams.get("projectId") || null;
      const query = url.searchParams.get("q") || null;
      return sendJson(res, 200, {
        notes: store.listKnowledgeNotes({ scope, projectId, query }),
      });
    }

    const diffMatch = method === "GET" && path.match(/^\/api\/lanes\/([^/]+)\/diff$/);
    if (diffMatch) {
      try {
        const lane = store.getLane(decodeURIComponent(diffMatch[1]));
        if (!lane) return sendError(res, 404, "Lane not found.");
        const diff = await runner.getWorktreeDiff(lane.worktreePath);
        return sendJson(res, 200, { laneId: lane.id, branch: lane.branch, worktreePath: lane.worktreePath, ...diff });
      } catch (err) {
        return sendError(res, 500, err.message || "Failed to read worktree diff.");
      }
    }

    // All mutating API routes require CSRF token
    if (["POST", "PATCH", "PUT", "DELETE"].includes(method)) {
      if (!security.verifyCsrf(req)) {
        return sendError(res, 403, "Missing or invalid CSRF token.");
      }
    }

    try {
      if (method === "POST" && path === "/api/projects") {
        const body = await security.readJsonBody(req);
        if (!body.name || !body.repo || !body.localPath) {
          return sendError(res, 400, "Project requires name, repo, and localPath.");
        }
        if (typeof body.iconSvg === "string" && /<script|on[a-z]+\s*=/i.test(body.iconSvg)) {
          return sendError(res, 400, "Project icon SVG must not contain scripts or event handlers.");
        }
        const project = store.upsertProject(body);
        emitSse({ type: "project.updated", payload: project, timestamp: new Date().toISOString() });
        return sendJson(res, 200, project);
      }

      const autoMergeMatch = method === "POST" && path.match(/^\/api\/projects\/([^/]+)\/auto-merge$/);
      if (autoMergeMatch) {
        const projectId = decodeURIComponent(autoMergeMatch[1]);
        const body = await security.readJsonBody(req);
        const updated = store.setProjectAutoMerge(projectId, Boolean(body.enabled));
        if (!updated) return sendError(res, 404, "Project not found.");
        emitSse({ type: "project.updated", payload: updated, timestamp: new Date().toISOString() });
        return sendJson(res, 200, updated);
      }

      const shipDecisionMatch = method === "POST" && path.match(/^\/api\/lanes\/([^/]+)\/ship-decision$/);
      if (shipDecisionMatch) {
        const laneId = decodeURIComponent(shipDecisionMatch[1]);
        const body = await security.readJsonBody(req);
        const result = await runner.resolveShipDecision({
          laneId,
          approvalId: body.approvalId || null,
          action: body.action || "ship",
          checklistResults: Array.isArray(body.checklistResults) ? body.checklistResults : [],
          note: body.note || "",
        });
        return sendJson(res, 200, result);
      }

      const archiveMatch = method === "POST" && path.match(/^\/api\/projects\/([^/]+)\/archive$/);
      if (archiveMatch) {
        const projectId = decodeURIComponent(archiveMatch[1]);
        const body = await security.readJsonBody(req);
        const updated = store.archiveProject(projectId, body.archived !== false);
        if (!updated) return sendError(res, 404, "Project not found.");
        emitSse({ type: "project.updated", payload: updated, timestamp: new Date().toISOString() });
        return sendJson(res, 200, updated);
      }

      const syncMatch = method === "POST" && path.match(/^\/api\/projects\/([^/]+)\/sync-issues$/);
      if (syncMatch) {
        const project = store.getProject(decodeURIComponent(syncMatch[1]));
        if (!project) return sendError(res, 404, "Project not found.");
        const synced = issueService
          ? await issueService.listForProject(project, { force: true })
          : { repo: project.repo, issues: [], error: null };
        emitSse({ type: "project.updated", payload: project, timestamp: new Date().toISOString() });
        return sendJson(res, 200, synced);
      }

      if (method === "POST" && path === "/api/lanes") {
        const body = await security.readJsonBody(req);
        if (!body.projectId || !body.title) {
          return sendError(res, 400, "Lane requires projectId and title.");
        }
        const lane = await runner.createLane({
          projectId: body.projectId,
          title: String(body.title).trim(),
          issueNumber: body.issueNumber ? Number(body.issueNumber) : null,
          preferredModel: body.preferredModel || null,
          createWorktree: body.createWorktree !== false,
        });
        return sendJson(res, 201, lane);
      }

      const runMatch = method === "POST" && path.match(/^\/api\/lanes\/([^/]+)\/run$/);
      if (runMatch) {
        const laneId = decodeURIComponent(runMatch[1]);
        const body = await security.readJsonBody(req);
        if (!body.prompt || !String(body.prompt).trim()) {
          return sendError(res, 400, "Prompt is required.");
        }
        const { lane } = runner.startLaneTurn(laneId, { prompt: String(body.prompt).trim() });
        return sendJson(res, 202, lane);
      }

      const stageMatch = method === "POST" && path.match(/^\/api\/lanes\/([^/]+)\/stage$/);
      if (stageMatch) {
        const laneId = decodeURIComponent(stageMatch[1]);
        const body = await security.readJsonBody(req);
        if (body.stage && !VALID_STAGES.includes(body.stage)) {
          return sendError(res, 400, `Invalid stage "${body.stage}".`);
        }
        const result = runner.transitionLaneStage(laneId, {
          stage: body.stage,
          action: body.action || null,
          preferredReviewer: body.preferredReviewer || null,
        });
        return sendJson(res, 200, result);
      }

      const checkpointMatch = method === "POST" && path.match(/^\/api\/lanes\/([^/]+)\/checkpoint-restart$/);
      if (checkpointMatch) {
        const laneId = decodeURIComponent(checkpointMatch[1]);
        const body = await security.readJsonBody(req);
        const result = await runner.checkpointAndRestartLane(laneId, {
          summary: body.summary || null,
          nextSteps: body.nextSteps || null,
        });
        return sendJson(res, 200, result);
      }

      const stopMatch = method === "POST" && path.match(/^\/api\/lanes\/([^/]+)\/stop$/);
      if (stopMatch) {
        const laneId = decodeURIComponent(stopMatch[1]);
        const result = await runner.stopLane(laneId);
        return sendJson(res, 200, result);
      }

      const stopAllMatch = method === "POST" && path.match(/^\/api\/projects\/([^/]+)\/lanes\/stop-all$/);
      if (stopAllMatch) {
        const projectId = decodeURIComponent(stopAllMatch[1]);
        const targets = store
          .listLanes(projectId === "__hub__" ? null : projectId)
          .filter((l) => l.stage !== "done" && (l.status === "running" || l.status === "paused"));
        const stopped = [];
        for (const l of targets) {
          stopped.push(await runner.stopLane(l.id));
        }
        return sendJson(res, 200, { count: stopped.length, stopped });
      }

      async function buildResumePrompt(lane) {
        const project = store.getProject(lane.projectId);
        let issueSection = "";
        if (lane.issueNumber && project && issueService) {
          const issue = await issueService.getIssue(project.repo, lane.issueNumber).catch(() => null);
          if (issue && !issue.error) {
            issueSection = [
              `GitHub Issue #${issue.number}: ${issue.title}`,
              issue.body ? `\nIssue Body:\n${issue.body.slice(0, 4000)}` : "",
            ].join("\n");
          }
        }
        if (!issueSection) {
          const firstStart = store.listLaneEvents(lane.id, 30).find((e) => e.kind === "turn.started");
          issueSection = firstStart?.summary
            ? `Task: ${lane.title}\nOriginal prompt: ${firstStart.summary}`
            : `Task: ${lane.title}`;
        }
        return [
          issueSection,
          "\nResume implementation in this isolated Git worktree. Inspect `git status --short` first; if the worktree has no changes yet, implement the full issue from scratch, add/run focused tests (`node --test`), and summarize.",
        ].join("\n");
      }

      const resumeOneMatch = method === "POST" && path.match(/^\/api\/lanes\/([^/]+)\/resume$/);
      if (resumeOneMatch) {
        const laneId = decodeURIComponent(resumeOneMatch[1]);
        const lane = store.getLane(laneId);
        if (!lane) return sendError(res, 404, "Lane not found.");
        const prompt = await buildResumePrompt(lane);
        const { lane: running } = runner.startLaneTurn(lane.id, { prompt });
        return sendJson(res, 202, running);
      }

      const resumeAllMatch = method === "POST" && path.match(/^\/api\/projects\/([^/]+)\/lanes\/resume-all$/);
      if (resumeAllMatch) {
        const projectId = decodeURIComponent(resumeAllMatch[1]);
        const targets = store
          .listLanes(projectId === "__hub__" ? null : projectId)
          .filter((l) => l.stage !== "done" && l.worktreePath && !l.contextStopped && (l.status === "stopped" || l.status === "idle"));
        const resumed = [];
        for (const l of targets) {
          const prompt = await buildResumePrompt(l);
          const { lane } = runner.startLaneTurn(l.id, { prompt });
          resumed.push(lane);
        }
        return sendJson(res, 200, { count: resumed.length, resumed });
      }

      const discardMatch = method === "POST" && path.match(/^\/api\/lanes\/([^/]+)\/discard$/);
      if (discardMatch) {
        const laneId = decodeURIComponent(discardMatch[1]);
        const result = await runner.discardLane(laneId);
        return sendJson(res, 200, result);
      }

      const previewMatch = method === "POST" && path.match(/^\/api\/projects\/([^/]+)\/preview\/(start|stop)$/);
      if (previewMatch) {
        const projectId = decodeURIComponent(previewMatch[1]);
        const action = previewMatch[2];
        const project = store.getProject(projectId);
        if (!project) return sendError(res, 404, "Project not found.");
        if (!previewManager) return sendError(res, 501, "Preview manager is not enabled.");
        const result = action === "start" ? await previewManager.start(project) : await previewManager.stop(project.id);
        emitSse({ type: "project.updated", payload: { projectId: project.id, preview: result }, timestamp: new Date().toISOString() });
        return sendJson(res, 200, result);
      }

      const restartCoordMatch = method === "POST" && path.match(/^\/api\/projects\/([^/]+)\/restart-coordinator$/);
      if (restartCoordMatch) {
        const projectId = decodeURIComponent(restartCoordMatch[1]);
        const result = await runner.restartProjectCoordinator(projectId);
        return sendJson(res, 200, result);
      }

      if (method === "POST" && path === "/api/coordinator/chat") {
        const body = await security.readJsonBody(req);
        if (!body.content || !String(body.content).trim()) {
          return sendError(res, 400, "Coordinator chat requires content.");
        }
        const result = await runner.sendCoordinatorMessage({
          projectId: body.projectId || "__hub__",
          content: String(body.content).trim(),
        });
        return sendJson(res, 200, result);
      }

      const approveMatch = method === "POST" && path.match(/^\/api\/approvals\/([^/]+)\/decide$/);
      if (approveMatch) {
        const approvalId = decodeURIComponent(approveMatch[1]);
        const body = await security.readJsonBody(req);
        if (!["approved", "denied", "answered"].includes(body.status)) {
          return sendError(res, 400, "Approval decision status must be approved, denied, or answered.");
        }
        const resolved = runner.decideApproval(approvalId, {
          status: body.status,
          decisionNote: body.decisionNote || null,
          allowUrlHost: body.allowUrlHost || null,
        });
        return sendJson(res, 200, resolved);
      }

      // --- Phase 2: Manual Bug/Feature/Epic Filing, Triage & Claims ---
      const fileIssueMatch = method === "POST" && path.match(/^\/api\/projects\/([^/]+)\/issues$/);
      if (fileIssueMatch) {
        const project = store.getProject(decodeURIComponent(fileIssueMatch[1]));
        if (!project) return sendError(res, 404, "Project not found.");
        if (!issueService) return sendError(res, 501, "GitHub issue service is not configured.");
        const body = await security.readJsonBody(req);
        const created = await issueService.createIssue(project.repo, {
          title: body.title,
          body: body.body || "",
          type: body.type || "feature",
          priority: body.priority || null,
          lane: body.lane || null,
          labels: Array.isArray(body.labels) ? body.labels : [],
        });
        let claim = null;
        let spawnedLane = null;
        if (created.number) {
          claim = store.claimIssue({
            projectId: project.id,
            issueNumber: created.number,
            claimant: body.startWorker ? "worker" : "operator",
            issueType: created.type,
            priority: created.priority,
            laneTag: created.lane,
          });
          if (body.startWorker) {
            spawnedLane = await runner.createLane({
              projectId: project.id,
              title: created.title,
              issueNumber: created.number,
              role: created.type === "bug" ? "implementation" : "implementation",
              createWorktree: body.createWorktree !== false,
            });
            runner.startLaneTurn(spawnedLane.id, {
              prompt: [
                `GitHub Issue #${created.number} (${created.type}, ${created.priority}): ${created.title}`,
                body.body ? `\nDetails:\n${String(body.body).trim()}` : "",
                "\nImplement the fix/feature in this isolated worktree, verify with tests, and summarize.",
              ].join("\n"),
            });
          }
        }
        emitSse({ type: "project.updated", payload: project, timestamp: new Date().toISOString() });
        return sendJson(res, 201, { issue: created, claim, lane: spawnedLane });
      }

      const triageIssueMatch = method === "POST" && path.match(/^\/api\/projects\/([^/]+)\/issues\/(\d+)\/triage$/);
      if (triageIssueMatch) {
        const project = store.getProject(decodeURIComponent(triageIssueMatch[1]));
        if (!project) return sendError(res, 404, "Project not found.");
        if (!issueService) return sendError(res, 501, "GitHub issue service is not configured.");
        const issueNumber = Number(triageIssueMatch[2]);
        const body = await security.readJsonBody(req);
        const triaged = await issueService.triageIssue(project.repo, issueNumber, {
          type: body.type || "feature",
          priority: body.priority || null,
          lane: body.lane || null,
          comment: body.comment || "",
        });
        const claim = store.claimIssue({
          projectId: project.id,
          issueNumber,
          claimant: body.claimant || "triaged",
          issueType: triaged.type,
          priority: triaged.priority,
          laneTag: triaged.lane,
        });
        emitSse({ type: "issue.claimed", payload: claim, timestamp: new Date().toISOString() });
        return sendJson(res, 200, { triaged, claim });
      }

      const claimIssueMatch = method === "POST" && path.match(/^\/api\/projects\/([^/]+)\/issues\/(\d+)\/claim$/);
      if (claimIssueMatch) {
        const project = store.getProject(decodeURIComponent(claimIssueMatch[1]));
        if (!project) return sendError(res, 404, "Project not found.");
        const issueNumber = Number(claimIssueMatch[2]);
        const body = await security.readJsonBody(req);
        if (body.release) {
          const released = store.releaseIssueClaim({ projectId: project.id, issueNumber });
          emitSse({ type: "issue.claimed", payload: released, timestamp: new Date().toISOString() });
          return sendJson(res, 200, released);
        }
        const claim = store.claimIssue({
          projectId: project.id,
          issueNumber,
          laneId: body.laneId || null,
          claimant: body.claimant || "operator",
          issueType: body.type || "feature",
          priority: body.priority || "P2",
          laneTag: body.lane || null,
        });
        emitSse({ type: "issue.claimed", payload: claim, timestamp: new Date().toISOString() });
        return sendJson(res, 200, claim);
      }

      // --- Phase 2: Capability Library Sync ---
      if (method === "POST" && path === "/api/library/sync") {
        const body = await security.readJsonBody(req);
        const targets = body.projectId
          ? [store.getProject(body.projectId)].filter(Boolean)
          : store.listProjects({ includeArchived: false });
        if (body.projectId && targets.length === 0) {
          return sendError(res, 404, "Project not found.");
        }
        const results = [];
        for (const proj of targets) {
          try {
            const resSync = syncLibraryToProject(proj, { dryRun: Boolean(body.dryRun) });
            if (!body.dryRun) {
              store.recordLibrarySync({
                projectId: proj.id,
                version: resSync.version,
                syncedFiles: resSync.totalFiles,
                status: "up_to_date",
                syncedAt: resSync.syncedAt,
              });
            }
            results.push({ ok: true, ...resSync });
          } catch (err) {
            results.push({ ok: false, projectId: proj.id, projectName: proj.name, error: err.message });
          }
        }
        emitSse({ type: "library.synced", payload: { results }, timestamp: new Date().toISOString() });
        return sendJson(res, 200, { results });
      }

      // --- Phase 2: Weekly Updates (1-click toggle, idempotent events, 5->3 Stoplight flow) ---
      const weeklyToggleMatch = method === "POST" && path.match(/^\/api\/projects\/([^/]+)\/weekly-inclusion$/);
      if (weeklyToggleMatch) {
        const projectId = decodeURIComponent(weeklyToggleMatch[1]);
        const body = await security.readJsonBody(req);
        const updated = store.setProjectWeeklyInclusion(projectId, Boolean(body.includeInWeekly));
        if (!updated) return sendError(res, 404, "Project not found.");
        emitSse({ type: "project.updated", payload: updated, timestamp: new Date().toISOString() });
        return sendJson(res, 200, updated);
      }

      if (method === "POST" && path === "/api/weekly/events") {
        const body = await security.readJsonBody(req);
        if (!body.projectId || !body.headline) {
          return sendError(res, 400, "Status event requires projectId and headline.");
        }
        if (!store.getProject(body.projectId)) return sendError(res, 404, "Project not found.");
        const recorded = store.recordStatusEvent({
          idempotencyKey: body.idempotencyKey || undefined,
          projectId: body.projectId,
          laneId: body.laneId || null,
          issueNumber: body.issueNumber ? Number(body.issueNumber) : null,
          eventDate: body.eventDate || undefined,
          stoplight: body.stoplight || "green",
          headline: String(body.headline).trim(),
          outcome: String(body.outcome || body.headline).trim(),
          stageLabel: body.stageLabel || "shipped",
        });
        return sendJson(res, recorded.deduplicated ? 200 : 201, recorded);
      }

      if (method === "POST" && path === "/api/weekly/drafts/prepare") {
        const body = await security.readJsonBody(req);
        const draft = prepareWeeklyDraft(store, {
          startDate: body.startDate || null,
          endDate: body.endDate || null,
          signoffMode: body.signoffMode || "weekend",
          introLine: body.introLine || null,
        });
        return sendJson(res, 201, draft);
      }

      const weeklySelectMatch = method === "POST" && path.match(/^\/api\/weekly\/drafts\/([^/]+)\/select$/);
      if (weeklySelectMatch) {
        const draftId = decodeURIComponent(weeklySelectMatch[1]);
        const body = await security.readJsonBody(req);
        const updated = selectWeeklyCandidates(store, draftId, {
          selectedIndices: Array.isArray(body.selectedIndices) ? body.selectedIndices : [],
          wordingEdits: body.wordingEdits || {},
          introLine: body.introLine || null,
          signoffMode: body.signoffMode || null,
        });
        return sendJson(res, 200, updated);
      }

      const weeklyApproveMatch = method === "POST" && path.match(/^\/api\/weekly\/drafts\/([^/]+)\/approve$/);
      if (weeklyApproveMatch) {
        const draftId = decodeURIComponent(weeklyApproveMatch[1]);
        const body = await security.readJsonBody(req);
        const composed = approveAndComposeWeeklyEmail(store, draftId, {
          introLine: body.introLine || null,
          signoffMode: body.signoffMode || null,
        });
        return sendJson(res, 200, composed);
      }

      // --- Phase 2: Shared Knowledge Base ---
      if (method === "POST" && path === "/api/knowledge") {
        const body = await security.readJsonBody(req);
        if (!body.title || !body.content) {
          return sendError(res, 400, "Knowledge note requires title and content.");
        }
        const note = store.upsertKnowledgeNote({
          id: body.id || null,
          scope: body.scope === "global" ? "global" : "project",
          projectId: body.projectId || null,
          title: String(body.title).trim(),
          tags: body.tags || [],
          content: String(body.content).trim(),
          author: body.author || "operator",
        });
        emitSse({ type: "knowledge.updated", payload: note, timestamp: new Date().toISOString() });
        return sendJson(res, 200, note);
      }

      const deleteKnowledgeMatch = method === "DELETE" && path.match(/^\/api\/knowledge\/([^/]+)$/);
      if (deleteKnowledgeMatch) {
        const noteId = decodeURIComponent(deleteKnowledgeMatch[1]);
        const removed = store.deleteKnowledgeNote(noteId);
        emitSse({ type: "knowledge.updated", payload: removed, timestamp: new Date().toISOString() });
        return sendJson(res, 200, removed);
      }

      return sendError(res, 404, "Endpoint not found.");
    } catch (err) {
      return sendError(res, err.statusCode || 400, err.message || "Request failed.");
    }
  });

  function closeAllSse() {
    for (const res of sseClients) {
      try {
        res.end();
      } catch {}
    }
    sseClients.clear();
  }

  return { server, emitSse, closeAllSse, csrfToken: security.csrfToken };
}
