import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createSecurityBoundary } from "./security.mjs";
import { buildSpendSummary } from "./spend.mjs";
import { VALID_STAGES } from "./store.mjs";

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
      const lanes = store.listLanes(null)
        .filter((lane) => lane.stage !== "done")
        .map((lane) => ({
          ...lane,
          events: store.listLaneEvents(lane.id, 12),
        }));
      const projectIssues = issueService ? await issueService.listForProjects(projects) : {};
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
        });
        return sendJson(res, 200, resolved);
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
