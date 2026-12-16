import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export const VALID_STAGES = [
  "plan",
  "build",
  "verify",
  "review",
  "ship",
  "blocked",
  // Researcher work-type phases
  "scan",
  "read",
  "report",
  // Issue Triage work-type phases
  "inspect",
  "classify",
  "sync",
  // Legacy aliases retained for existing lanes
  "triage",
  "coding",
  "testing",
  "ready_to_merge",
  "done",
];

export function createHubStore(dbPath = ":memory:") {
  if (dbPath !== ":memory:") {
    mkdirSync(dirname(dbPath), { recursive: true });
  }
  const db = new DatabaseSync(dbPath);
  if (dbPath !== ":memory:") {
    db.exec("PRAGMA journal_mode = WAL;");
  }
  db.exec("PRAGMA foreign_keys = ON;");

  db.exec(`
    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      short_name TEXT,
      icon_svg TEXT,
      repo TEXT NOT NULL,
      local_path TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('work', 'personal')) DEFAULT 'work',
      include_in_weekly INTEGER NOT NULL DEFAULT 1,
      default_branch TEXT NOT NULL DEFAULT 'main',
      account_profile TEXT NOT NULL DEFAULT 'work-microsoft',
      archived INTEGER NOT NULL DEFAULT 0,
      coordinator_context_tokens INTEGER NOT NULL DEFAULT 0,
      coordinator_context_limit INTEGER NOT NULL DEFAULT 983040,
      coordinator_context_percent REAL NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS hub_messages (
      id TEXT PRIMARY KEY,
      role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
      content TEXT NOT NULL,
      model TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lanes (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      issue_number INTEGER,
      title TEXT NOT NULL,
      stage TEXT NOT NULL DEFAULT 'triage',
      status TEXT NOT NULL DEFAULT 'idle',
      worktree_path TEXT,
      branch TEXT,
      active_role TEXT NOT NULL DEFAULT 'implementation',
      active_model TEXT NOT NULL,
      author_model TEXT NOT NULL,
      reviewer_model TEXT,
      review_round INTEGER NOT NULL DEFAULT 0,
      failure_count INTEGER NOT NULL DEFAULT 0,
      session_id TEXT,
      context_tokens INTEGER NOT NULL DEFAULT 0,
      context_limit INTEGER NOT NULL DEFAULT 256000,
      context_percent REAL NOT NULL DEFAULT 0,
      context_stopped INTEGER NOT NULL DEFAULT 0,
      handoff_digest TEXT,
      handoff_body TEXT,
      handoff_acked INTEGER NOT NULL DEFAULT 1,
      last_activity_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lane_events (
      id TEXT PRIMARY KEY,
      lane_id TEXT NOT NULL REFERENCES lanes(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      summary TEXT NOT NULL,
      detail_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS coordinator_messages (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
      content TEXT NOT NULL,
      model TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS approvals (
      id TEXT PRIMARY KEY,
      lane_id TEXT REFERENCES lanes(id) ON DELETE CASCADE,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      kind TEXT NOT NULL CHECK(kind IN ('permission', 'question', 'handoff', 'escalation')),
      title TEXT NOT NULL,
      prompt TEXT NOT NULL,
      command_preview TEXT,
      status TEXT NOT NULL CHECK(status IN ('pending', 'approved', 'denied', 'answered')) DEFAULT 'pending',
      decision_note TEXT,
      created_at TEXT NOT NULL,
      resolved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS usage_ledger (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      lane_id TEXT REFERENCES lanes(id) ON DELETE SET NULL,
      machine_id TEXT NOT NULL DEFAULT 'local',
      account_profile TEXT NOT NULL DEFAULT 'work-microsoft',
      provider TEXT NOT NULL,
      model TEXT NOT NULL,
      role TEXT NOT NULL,
      tier TEXT NOT NULL CHECK(tier IN ('frontier', 'worker', 'routine')),
      input_tokens INTEGER NOT NULL DEFAULT 0,
      output_tokens INTEGER NOT NULL DEFAULT 0,
      cache_read_tokens INTEGER NOT NULL DEFAULT 0,
      cache_write_tokens INTEGER NOT NULL DEFAULT 0,
      cost_usd REAL NOT NULL DEFAULT 0,
      recorded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS machines (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'primary',
      account_profile TEXT NOT NULL DEFAULT 'work-microsoft',
      status TEXT NOT NULL DEFAULT 'online',
      capabilities_json TEXT NOT NULL DEFAULT '{}',
      last_seen_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS issue_claims (
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      issue_number INTEGER NOT NULL,
      lane_id TEXT REFERENCES lanes(id) ON DELETE SET NULL,
      claimant TEXT NOT NULL DEFAULT 'hub',
      issue_type TEXT NOT NULL DEFAULT 'feature',
      priority TEXT NOT NULL DEFAULT 'P2',
      lane_tag TEXT,
      claimed_at TEXT NOT NULL,
      released_at TEXT,
      PRIMARY KEY (project_id, issue_number)
    );

    CREATE TABLE IF NOT EXISTS library_syncs (
      project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
      version TEXT NOT NULL,
      synced_files INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'synced',
      synced_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS status_events (
      id TEXT PRIMARY KEY,
      idempotency_key TEXT UNIQUE NOT NULL,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      lane_id TEXT REFERENCES lanes(id) ON DELETE SET NULL,
      issue_number INTEGER,
      event_date TEXT NOT NULL,
      stoplight TEXT NOT NULL CHECK(stoplight IN ('green', 'yellow', 'red')) DEFAULT 'green',
      headline TEXT NOT NULL,
      outcome TEXT NOT NULL,
      stage_label TEXT NOT NULL DEFAULT 'shipped',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS weekly_drafts (
      id TEXT PRIMARY KEY,
      start_date TEXT NOT NULL,
      end_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('candidates', 'wording_review', 'approved', 'delivered')) DEFAULT 'candidates',
      candidates_json TEXT NOT NULL DEFAULT '[]',
      selected_indices_json TEXT NOT NULL DEFAULT '[]',
      approved_highlights_json TEXT NOT NULL DEFAULT '[]',
      intro_line TEXT,
      signoff_mode TEXT NOT NULL DEFAULT 'weekend',
      email_markdown TEXT,
      email_html TEXT,
      monthly_narratives_json TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS knowledge_notes (
      id TEXT PRIMARY KEY,
      scope TEXT NOT NULL CHECK(scope IN ('global', 'project')) DEFAULT 'project',
      project_id TEXT REFERENCES projects(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      tags_json TEXT NOT NULL DEFAULT '[]',
      content TEXT NOT NULL,
      author TEXT NOT NULL DEFAULT 'operator',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS toolchain_escalations (
      id TEXT PRIMARY KEY,
      project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      category TEXT NOT NULL DEFAULT 'toolchain',
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      suggested_fix TEXT,
      status TEXT NOT NULL CHECK(status IN ('open', 'resolved')) DEFAULT 'open',
      resolution TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      resolved_at TEXT
    );
  `);

  // Idempotent column migrations for existing .local-preview/hub.sqlite databases
  const projectCols = new Set(db.prepare("PRAGMA table_info(projects)").all().map((c) => c.name));
  for (const [col, def] of [
    ["short_name", "TEXT"],
    ["icon_svg", "TEXT"],
    ["archived", "INTEGER NOT NULL DEFAULT 0"],
    ["auto_merge", "INTEGER NOT NULL DEFAULT 0"],
    ["coordinator_context_tokens", "INTEGER NOT NULL DEFAULT 0"],
    ["coordinator_context_limit", "INTEGER NOT NULL DEFAULT 983040"],
    ["coordinator_context_percent", "REAL NOT NULL DEFAULT 0"],
  ]) {
    if (!projectCols.has(col)) {
      db.exec(`ALTER TABLE projects ADD COLUMN ${col} ${def};`);
    }
  }
  const approvalCols = new Set(db.prepare("PRAGMA table_info(approvals)").all().map((c) => c.name));
  if (!approvalCols.has("payload_json")) {
    db.exec("ALTER TABLE approvals ADD COLUMN payload_json TEXT;");
  }

  const nowIso = () => new Date().toISOString();

  function upsertProject({
    id,
    name,
    shortName = null,
    iconSvg = null,
    repo,
    localPath,
    category = "work",
    includeInWeekly = category === "work",
    defaultBranch = "main",
    accountProfile = category === "personal" ? "personal-claude" : "work-microsoft",
    archived = false,
  }) {
    const projectId = id || name.toLowerCase().replace(/[^a-z0-9-]+/g, "-");
    // Personal projects are permanently excluded from work weekly updates.
    const weeklyFlag = category === "personal" ? 0 : includeInWeekly ? 1 : 0;
    const label = shortName || name;
    const existing = db.prepare("SELECT id, icon_svg FROM projects WHERE id = ?").get(projectId);
    if (existing) {
      db.prepare(`
        UPDATE projects
        SET name = ?, short_name = ?, icon_svg = ?, repo = ?, local_path = ?, category = ?,
            include_in_weekly = ?, default_branch = ?, account_profile = ?, archived = ?
        WHERE id = ?
      `).run(name, label, iconSvg ?? existing.icon_svg, repo, localPath, category, weeklyFlag, defaultBranch, accountProfile, archived ? 1 : 0, projectId);
    } else {
      db.prepare(`
        INSERT INTO projects (id, name, short_name, icon_svg, repo, local_path, category, include_in_weekly, default_branch, account_profile, archived, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(projectId, name, label, iconSvg, repo, localPath, category, weeklyFlag, defaultBranch, accountProfile, archived ? 1 : 0, nowIso());
    }
    return getProject(projectId);
  }

  function archiveProject(id, archived = true) {
    db.prepare("UPDATE projects SET archived = ? WHERE id = ?").run(archived ? 1 : 0, id);
    return getProject(id);
  }

  function setProjectAutoMerge(id, enabled = false) {
    db.prepare("UPDATE projects SET auto_merge = ? WHERE id = ?").run(enabled ? 1 : 0, id);
    return getProject(id);
  }

  function setProjectWeeklyInclusion(id, includeInWeekly = true) {
    const project = getProject(id);
    if (!project) return null;
    if (project.category === "personal" && includeInWeekly) {
      const err = new Error("Personal projects are permanently excluded from work weekly updates.");
      err.statusCode = 400;
      throw err;
    }
    const flag = project.category === "personal" ? 0 : includeInWeekly ? 1 : 0;
    db.prepare("UPDATE projects SET include_in_weekly = ? WHERE id = ?").run(flag, id);
    return getProject(id);
  }

  function updateProjectCoordinatorContext(id, { tokens = 0, limit = 983040, percent = 0 }) {
    db.prepare(`
      UPDATE projects
      SET coordinator_context_tokens = ?, coordinator_context_limit = ?, coordinator_context_percent = ?
      WHERE id = ?
    `).run(tokens, limit, percent, id);
    return getProject(id);
  }

  function getProject(id) {
    const row = db.prepare("SELECT * FROM projects WHERE id = ?").get(id);
    return row ? mapProject(row) : null;
  }

  function listProjects({ includeArchived = false } = {}) {
    const sql = includeArchived
      ? "SELECT * FROM projects ORDER BY created_at ASC"
      : "SELECT * FROM projects WHERE archived = 0 ORDER BY created_at ASC";
    return db.prepare(sql).all().map(mapProject);
  }

  function createLane({
    id = `lane-${randomUUID().slice(0, 8)}`,
    projectId,
    issueNumber = null,
    title,
    stage = "triage",
    status = "idle",
    worktreePath = null,
    branch = null,
    activeRole = "implementation",
    activeModel,
    authorModel = activeModel,
    reviewerModel = null,
    contextLimit = 256000,
    sessionId = `sess-${randomUUID().slice(0, 8)}`,
  }) {
    const ts = nowIso();
    db.prepare(`
      INSERT INTO lanes (
        id, project_id, issue_number, title, stage, status, worktree_path, branch,
        active_role, active_model, author_model, reviewer_model, context_limit,
        session_id, last_activity_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, projectId, issueNumber, title, stage, status, worktreePath, branch,
      activeRole, activeModel, authorModel, reviewerModel, contextLimit,
      sessionId, ts, ts, ts,
    );
    return getLane(id);
  }

  function getLane(id) {
    const row = db.prepare("SELECT * FROM lanes WHERE id = ?").get(id);
    return row ? mapLane(row) : null;
  }

  function deleteLane(id) {
    db.prepare("DELETE FROM lanes WHERE id = ?").run(id);
    return { id, deleted: true };
  }

  function listLanes(projectId = null) {
    // Stable creation order so lanes never shuffle positions when an agent updates a turn.
    const rows = projectId
      ? db.prepare("SELECT * FROM lanes WHERE project_id = ? ORDER BY created_at ASC").all(projectId)
      : db.prepare("SELECT * FROM lanes ORDER BY created_at ASC").all();
    return rows.map(mapLane);
  }

  function updateLane(id, patch) {
    const allowed = {
      title: "title",
      stage: "stage",
      status: "status",
      worktreePath: "worktree_path",
      branch: "branch",
      activeRole: "active_role",
      activeModel: "active_model",
      authorModel: "author_model",
      reviewerModel: "reviewer_model",
      reviewRound: "review_round",
      failureCount: "failure_count",
      sessionId: "session_id",
      contextTokens: "context_tokens",
      contextLimit: "context_limit",
      contextPercent: "context_percent",
      contextStopped: "context_stopped",
      handoffDigest: "handoff_digest",
      handoffBody: "handoff_body",
      handoffAcked: "handoff_acked",
      lastActivityAt: "last_activity_at",
    };
    const sets = [];
    const values = [];
    for (const [key, col] of Object.entries(allowed)) {
      if (Object.hasOwn(patch, key)) {
        sets.push(`${col} = ?`);
        const val = patch[key];
        values.push(typeof val === "boolean" ? (val ? 1 : 0) : val);
      }
    }
    const ts = nowIso();
    if (!Object.hasOwn(patch, "lastActivityAt")) {
      sets.push("last_activity_at = ?");
      values.push(ts);
    }
    sets.push("updated_at = ?");
    values.push(ts);
    values.push(id);
    db.prepare(`UPDATE lanes SET ${sets.join(", ")} WHERE id = ?`).run(...values);
    return getLane(id);
  }

  function addLaneEvent({ laneId, kind, summary, detail = null }) {
    const id = `evt-${randomUUID().slice(0, 8)}`;
    const ts = nowIso();
    db.prepare(`
      INSERT INTO lane_events (id, lane_id, kind, summary, detail_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, laneId, kind, summary, detail ? JSON.stringify(detail) : null, ts);
    return { id, laneId, kind, summary, detail, createdAt: ts };
  }

  function listLaneEvents(laneId, limit = 50) {
    return db
      .prepare("SELECT * FROM lane_events WHERE lane_id = ? ORDER BY created_at DESC LIMIT ?")
      .all(laneId, limit)
      .reverse()
      .map((row) => ({
        id: row.id,
        laneId: row.lane_id,
        kind: row.kind,
        summary: row.summary,
        detail: row.detail_json ? JSON.parse(row.detail_json) : null,
        createdAt: row.created_at,
      }));
  }

  function listRecentProjectFriction(projectId = null, limit = 8) {
    const kinds = [
      "approval.requested",
      "permission.rejected",
      "turn.failed",
      "lane.escalated",
      "lane.no_changes",
      "lane.interrupted",
      "ship.failed",
    ];
    const placeholders = kinds.map(() => "?").join(", ");
    const sql = projectId
      ? `SELECT e.*, l.project_id, l.issue_number, l.title AS lane_title
         FROM lane_events e
         JOIN lanes l ON l.id = e.lane_id
         WHERE l.project_id = ? AND e.kind IN (${placeholders})
         ORDER BY e.created_at DESC LIMIT ?`
      : `SELECT e.*, l.project_id, l.issue_number, l.title AS lane_title
         FROM lane_events e
         JOIN lanes l ON l.id = e.lane_id
         WHERE e.kind IN (${placeholders})
         ORDER BY e.created_at DESC LIMIT ?`;
    const params = projectId ? [projectId, ...kinds, limit] : [...kinds, limit];
    return db.prepare(sql).all(...params).map((row) => ({
      id: row.id,
      laneId: row.lane_id,
      projectId: row.project_id,
      issueNumber: row.issue_number,
      laneTitle: row.lane_title,
      kind: row.kind,
      summary: row.summary,
      detail: row.detail_json ? JSON.parse(row.detail_json) : null,
      createdAt: row.created_at,
    }));
  }

  function createToolchainEscalation({ projectId, category = "toolchain", title, summary, suggestedFix = null }) {
    const cleanTitle = String(title || "").trim();
    const ts = nowIso();
    const existing = db
      .prepare("SELECT * FROM toolchain_escalations WHERE project_id = ? AND lower(title) = lower(?) AND status = 'open' LIMIT 1")
      .get(projectId, cleanTitle);
    if (existing) {
      db.prepare(`
        UPDATE toolchain_escalations
        SET category = ?, summary = ?, suggested_fix = ?, updated_at = ?
        WHERE id = ?
      `).run(category, summary, suggestedFix, ts, existing.id);
      return mapEscalation(db.prepare("SELECT * FROM toolchain_escalations WHERE id = ?").get(existing.id));
    }
    const id = `esc-${randomUUID().slice(0, 8)}`;
    db.prepare(`
      INSERT INTO toolchain_escalations (id, project_id, category, title, summary, suggested_fix, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?)
    `).run(id, projectId, category, cleanTitle, summary, suggestedFix, ts, ts);
    return mapEscalation(db.prepare("SELECT * FROM toolchain_escalations WHERE id = ?").get(id));
  }

  function listToolchainEscalations({ projectId = null, status = null } = {}) {
    const where = [];
    const params = [];
    if (projectId) {
      where.push("project_id = ?");
      params.push(projectId);
    }
    if (status) {
      where.push("status = ?");
      params.push(status);
    }
    const sql = `SELECT * FROM toolchain_escalations ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY updated_at DESC LIMIT 40`;
    return db.prepare(sql).all(...params).map(mapEscalation);
  }

  function resolveToolchainEscalation(id, { resolution = "Resolved by Hub Coordinator." } = {}) {
    const existing = db.prepare("SELECT * FROM toolchain_escalations WHERE id = ?").get(id);
    if (!existing) return null;
    const ts = nowIso();
    db.prepare(`
      UPDATE toolchain_escalations
      SET status = 'resolved', resolution = ?, updated_at = ?, resolved_at = ?
      WHERE id = ?
    `).run(resolution, ts, ts, id);
    return mapEscalation(db.prepare("SELECT * FROM toolchain_escalations WHERE id = ?").get(id));
  }

  function addCoordinatorMessage({ projectId, role, content, model = null }) {
    const id = `msg-${randomUUID().slice(0, 8)}`;
    const ts = nowIso();
    db.prepare(`
      INSERT INTO coordinator_messages (id, project_id, role, content, model, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, projectId, role, content, model, ts);
    return { id, projectId, role, content, model, createdAt: ts };
  }

  function listCoordinatorMessages(projectId, limit = 60) {
    return db
      .prepare("SELECT * FROM coordinator_messages WHERE project_id = ? ORDER BY rowid DESC LIMIT ?")
      .all(projectId, limit)
      .reverse()
      .map((row) => ({
        id: row.id,
        projectId: row.project_id,
        role: row.role,
        content: row.content,
        model: row.model,
        createdAt: row.created_at,
      }));
  }

  function addHubMessage({ role, content, model = null }) {
    const id = `hmsg-${randomUUID().slice(0, 8)}`;
    const ts = nowIso();
    db.prepare(`
      INSERT INTO hub_messages (id, role, content, model, created_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(id, role, content, model, ts);
    return { id, projectId: "__hub__", role, content, model, createdAt: ts };
  }

  function listHubMessages(limit = 60) {
    return db
      .prepare("SELECT * FROM hub_messages ORDER BY rowid DESC LIMIT ?")
      .all(limit)
      .reverse()
      .map((row) => ({
        id: row.id,
        projectId: "__hub__",
        role: row.role,
        content: row.content,
        model: row.model,
        createdAt: row.created_at,
      }));
  }

  function countRecentTurns(sinceIso) {
    const total = db
      .prepare("SELECT COUNT(*) AS c FROM lane_events WHERE kind IN ('turn.completed', 'turn.failed') AND created_at >= ?")
      .get(sinceIso)?.c ?? 0;
    const failed = db
      .prepare("SELECT COUNT(*) AS c FROM lane_events WHERE kind = 'turn.failed' AND created_at >= ?")
      .get(sinceIso)?.c ?? 0;
    return { total, failed };
  }

  function createApproval({ laneId = null, projectId, kind = "permission", title, prompt, commandPreview = null, payload = null }) {
    const id = `apr-${randomUUID().slice(0, 8)}`;
    const ts = nowIso();
    db.prepare(`
      INSERT INTO approvals (id, lane_id, project_id, kind, title, prompt, command_preview, payload_json, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
    `).run(id, laneId, projectId, kind, title, prompt, commandPreview, payload ? JSON.stringify(payload) : null, ts);
    return getApproval(id);
  }

  function getApproval(id) {
    const row = db.prepare("SELECT * FROM approvals WHERE id = ?").get(id);
    return row ? mapApproval(row) : null;
  }

  function listApprovals({ projectId = null, status = null } = {}) {
    const clauses = [];
    const params = [];
    if (projectId) {
      clauses.push("project_id = ?");
      params.push(projectId);
    }
    if (status) {
      clauses.push("status = ?");
      params.push(status);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    return db.prepare(`SELECT * FROM approvals ${where} ORDER BY created_at DESC`).all(...params).map(mapApproval);
  }

  function resolveApproval(id, { status, decisionNote = null }) {
    if (!["approved", "denied", "answered"].includes(status)) {
      throw new Error(`Invalid approval decision status "${status}".`);
    }
    const ts = nowIso();
    db.prepare(`
      UPDATE approvals SET status = ?, decision_note = ?, resolved_at = ? WHERE id = ? AND status = 'pending'
    `).run(status, decisionNote, ts, id);
    return getApproval(id);
  }

  function recordUsage({
    projectId,
    laneId = null,
    machineId = "local",
    accountProfile = "work-microsoft",
    provider,
    model,
    role,
    tier,
    inputTokens = 0,
    outputTokens = 0,
    cacheReadTokens = 0,
    cacheWriteTokens = 0,
    costUsd = 0,
    recordedAt = nowIso(),
  }) {
    const id = `use-${randomUUID().slice(0, 8)}`;
    db.prepare(`
      INSERT INTO usage_ledger (
        id, project_id, lane_id, machine_id, account_profile, provider, model, role, tier,
        input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, recorded_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id, projectId, laneId, machineId, accountProfile, provider, model, role, tier,
      inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, costUsd, recordedAt,
    );
    return { id, projectId, laneId, machineId, accountProfile, provider, model, role, tier, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, costUsd, recordedAt };
  }

  function listUsageSince(sinceIso) {
    return db
      .prepare("SELECT * FROM usage_ledger WHERE recorded_at >= ? ORDER BY recorded_at ASC")
      .all(sinceIso)
      .map((row) => ({
        id: row.id,
        projectId: row.project_id,
        laneId: row.lane_id,
        machineId: row.machine_id,
        accountProfile: row.account_profile,
        provider: row.provider,
        model: row.model,
        role: row.role,
        tier: row.tier,
        inputTokens: row.input_tokens,
        outputTokens: row.output_tokens,
        cacheReadTokens: row.cache_read_tokens,
        cacheWriteTokens: row.cache_write_tokens,
        costUsd: row.cost_usd,
        recordedAt: row.recorded_at,
      }));
  }

  function upsertMachine({ id = "local", name, role = "primary", accountProfile = "work-microsoft", status = "online", capabilities = {} }) {
    const ts = nowIso();
    const existing = db.prepare("SELECT id FROM machines WHERE id = ?").get(id);
    if (existing) {
      db.prepare(`
        UPDATE machines SET name = ?, role = ?, account_profile = ?, status = ?, capabilities_json = ?, last_seen_at = ?
        WHERE id = ?
      `).run(name, role, accountProfile, status, JSON.stringify(capabilities), ts, id);
    } else {
      db.prepare(`
        INSERT INTO machines (id, name, role, account_profile, status, capabilities_json, last_seen_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(id, name, role, accountProfile, status, JSON.stringify(capabilities), ts);
    }
    return listMachines().find((m) => m.id === id);
  }

  function listMachines() {
    return db.prepare("SELECT * FROM machines ORDER BY id ASC").all().map((row) => ({
      id: row.id,
      name: row.name,
      role: row.role,
      accountProfile: row.account_profile,
      status: row.status,
      capabilities: JSON.parse(row.capabilities_json || "{}"),
      lastSeenAt: row.last_seen_at,
    }));
  }

  // --- Phase 2: Issue Spine (Triage & Lane Claims) ---
  function claimIssue({
    projectId,
    issueNumber,
    laneId = null,
    claimant = "hub",
    issueType = "feature",
    priority = "P2",
    laneTag = null,
  }) {
    const num = Number(issueNumber);
    if (!Number.isSafeInteger(num) || num <= 0) {
      throw new Error("claimIssue requires a positive integer issueNumber.");
    }
    const ts = nowIso();
    const existing = db
      .prepare("SELECT * FROM issue_claims WHERE project_id = ? AND issue_number = ?")
      .get(projectId, num);
    if (existing) {
      db.prepare(`
        UPDATE issue_claims
        SET lane_id = COALESCE(?, lane_id),
            claimant = ?,
            issue_type = ?,
            priority = ?,
            lane_tag = COALESCE(?, lane_tag),
            claimed_at = ?,
            released_at = NULL
        WHERE project_id = ? AND issue_number = ?
      `).run(laneId, claimant, issueType, priority, laneTag, ts, projectId, num);
    } else {
      db.prepare(`
        INSERT INTO issue_claims (project_id, issue_number, lane_id, claimant, issue_type, priority, lane_tag, claimed_at, released_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL)
      `).run(projectId, num, laneId, claimant, issueType, priority, laneTag, ts);
    }
    return mapIssueClaim(
      db.prepare("SELECT * FROM issue_claims WHERE project_id = ? AND issue_number = ?").get(projectId, num),
    );
  }

  function releaseIssueClaim({ projectId = null, issueNumber = null, laneId = null }) {
    const ts = nowIso();
    if (laneId) {
      db.prepare("UPDATE issue_claims SET released_at = ?, lane_id = NULL WHERE lane_id = ? AND released_at IS NULL").run(ts, laneId);
      return { released: true, laneId };
    }
    if (projectId && issueNumber) {
      db.prepare("UPDATE issue_claims SET released_at = ?, lane_id = NULL WHERE project_id = ? AND issue_number = ?").run(
        ts,
        projectId,
        Number(issueNumber),
      );
      return { released: true, projectId, issueNumber: Number(issueNumber) };
    }
    return { released: false };
  }

  function listIssueClaims(projectId = null, { activeOnly = false } = {}) {
    const clauses = [];
    const params = [];
    if (projectId) {
      clauses.push("project_id = ?");
      params.push(projectId);
    }
    if (activeOnly) {
      clauses.push("released_at IS NULL");
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    return db.prepare(`SELECT * FROM issue_claims ${where} ORDER BY claimed_at DESC`).all(...params).map(mapIssueClaim);
  }

  // --- Phase 2: Capability Library Syncs ---
  function recordLibrarySync({ projectId, version, syncedFiles = 0, status = "synced", syncedAt = nowIso() }) {
    const existing = db.prepare("SELECT project_id FROM library_syncs WHERE project_id = ?").get(projectId);
    if (existing) {
      db.prepare("UPDATE library_syncs SET version = ?, synced_files = ?, status = ?, synced_at = ? WHERE project_id = ?").run(
        version,
        syncedFiles,
        status,
        syncedAt,
        projectId,
      );
    } else {
      db.prepare("INSERT INTO library_syncs (project_id, version, synced_files, status, synced_at) VALUES (?, ?, ?, ?, ?)").run(
        projectId,
        version,
        syncedFiles,
        status,
        syncedAt,
      );
    }
    return listLibrarySyncs().find((s) => s.projectId === projectId);
  }

  function listLibrarySyncs() {
    return db.prepare("SELECT * FROM library_syncs ORDER BY project_id ASC").all().map((row) => ({
      projectId: row.project_id,
      version: row.version,
      syncedFiles: row.synced_files,
      status: row.status,
      syncedAt: row.synced_at,
    }));
  }

  // --- Phase 2: Idempotent Status Events & Weekly Drafts ---
  function recordStatusEvent({
    idempotencyKey,
    projectId,
    laneId = null,
    issueNumber = null,
    eventDate = nowIso().slice(0, 10),
    stoplight = "green",
    headline,
    outcome,
    stageLabel = "shipped",
  }) {
    const key = String(idempotencyKey || `evt:${projectId}:${eventDate}:${headline}`).trim();
    const existing = db.prepare("SELECT * FROM status_events WHERE idempotency_key = ?").get(key);
    if (existing) {
      return { event: mapStatusEvent(existing), deduplicated: true };
    }
    const id = `sev-${randomUUID().slice(0, 8)}`;
    const ts = nowIso();
    db.prepare(`
      INSERT INTO status_events (
        id, idempotency_key, project_id, lane_id, issue_number, event_date,
        stoplight, headline, outcome, stage_label, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, key, projectId, laneId, issueNumber, eventDate, stoplight, headline, outcome, stageLabel, ts);
    const created = db.prepare("SELECT * FROM status_events WHERE id = ?").get(id);
    return { event: mapStatusEvent(created), deduplicated: false };
  }

  function listStatusEvents({ startDate = null, endDate = null, projectId = null, limit = 200 } = {}) {
    const clauses = [];
    const params = [];
    if (startDate) {
      clauses.push("event_date >= ?");
      params.push(startDate);
    }
    if (endDate) {
      clauses.push("event_date <= ?");
      params.push(endDate);
    }
    if (projectId) {
      clauses.push("project_id = ?");
      params.push(projectId);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    params.push(limit);
    return db
      .prepare(`SELECT * FROM status_events ${where} ORDER BY event_date DESC, created_at DESC LIMIT ?`)
      .all(...params)
      .map(mapStatusEvent);
  }

  function createWeeklyDraft({
    id = `wk-${randomUUID().slice(0, 8)}`,
    startDate,
    endDate,
    status = "candidates",
    candidates = [],
    selectedIndices = [],
    approvedHighlights = [],
    introLine = null,
    signoffMode = "weekend",
    emailMarkdown = null,
    emailHtml = null,
    monthlyNarratives = [],
  }) {
    const ts = nowIso();
    db.prepare(`
      INSERT INTO weekly_drafts (
        id, start_date, end_date, status, candidates_json, selected_indices_json,
        approved_highlights_json, intro_line, signoff_mode, email_markdown, email_html,
        monthly_narratives_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      startDate,
      endDate,
      status,
      JSON.stringify(candidates),
      JSON.stringify(selectedIndices),
      JSON.stringify(approvedHighlights),
      introLine,
      signoffMode,
      emailMarkdown,
      emailHtml,
      JSON.stringify(monthlyNarratives),
      ts,
      ts,
    );
    return getWeeklyDraft(id);
  }

  function getWeeklyDraft(id) {
    const row = db.prepare("SELECT * FROM weekly_drafts WHERE id = ?").get(id);
    return row ? mapWeeklyDraft(row) : null;
  }

  function updateWeeklyDraft(id, patch) {
    const allowed = {
      status: "status",
      candidates: "candidates_json",
      selectedIndices: "selected_indices_json",
      approvedHighlights: "approved_highlights_json",
      introLine: "intro_line",
      signoffMode: "signoff_mode",
      emailMarkdown: "email_markdown",
      emailHtml: "email_html",
      monthlyNarratives: "monthly_narratives_json",
    };
    const jsonFields = new Set(["candidates", "selectedIndices", "approvedHighlights", "monthlyNarratives"]);
    const sets = [];
    const values = [];
    for (const [key, col] of Object.entries(allowed)) {
      if (Object.hasOwn(patch, key)) {
        sets.push(`${col} = ?`);
        values.push(jsonFields.has(key) ? JSON.stringify(patch[key]) : patch[key]);
      }
    }
    sets.push("updated_at = ?");
    values.push(nowIso());
    values.push(id);
    db.prepare(`UPDATE weekly_drafts SET ${sets.join(", ")} WHERE id = ?`).run(...values);
    return getWeeklyDraft(id);
  }

  function listWeeklyDrafts(limit = 20) {
    return db
      .prepare("SELECT * FROM weekly_drafts ORDER BY created_at DESC LIMIT ?")
      .all(limit)
      .map(mapWeeklyDraft);
  }

  // --- Phase 2: Shared Knowledge Base ---
  function upsertKnowledgeNote({
    id = null,
    scope = "project",
    projectId = null,
    title,
    tags = [],
    content,
    author = "operator",
  }) {
    const normalizedScope = scope === "global" ? "global" : "project";
    const resolvedProjectId = normalizedScope === "global" ? null : projectId;
    if (normalizedScope === "project" && !resolvedProjectId) {
      const err = new Error("Project-scoped knowledge notes require a projectId.");
      err.statusCode = 400;
      throw err;
    }
    const ts = nowIso();
    const noteId = id || `kn-${randomUUID().slice(0, 8)}`;
    const cleanTags = Array.isArray(tags)
      ? tags.map((t) => String(t).trim()).filter(Boolean)
      : String(tags || "")
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean);
    const existing = db.prepare("SELECT id FROM knowledge_notes WHERE id = ?").get(noteId);
    if (existing) {
      db.prepare(`
        UPDATE knowledge_notes
        SET scope = ?, project_id = ?, title = ?, tags_json = ?, content = ?, author = ?, updated_at = ?
        WHERE id = ?
      `).run(normalizedScope, resolvedProjectId, title, JSON.stringify(cleanTags), content, author, ts, noteId);
    } else {
      db.prepare(`
        INSERT INTO knowledge_notes (id, scope, project_id, title, tags_json, content, author, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(noteId, normalizedScope, resolvedProjectId, title, JSON.stringify(cleanTags), content, author, ts, ts);
    }
    return mapKnowledgeNote(db.prepare("SELECT * FROM knowledge_notes WHERE id = ?").get(noteId));
  }

  function listKnowledgeNotes({ scope = null, projectId = null, query = null } = {}) {
    const clauses = [];
    const params = [];
    if (scope === "global") {
      clauses.push("scope = 'global'");
    } else if (scope === "project" && projectId) {
      clauses.push("scope = 'project' AND project_id = ?");
      params.push(projectId);
    } else if (projectId) {
      clauses.push("(scope = 'global' OR project_id = ?)");
      params.push(projectId);
    }
    if (query && String(query).trim()) {
      const q = `%${String(query).trim().toLowerCase()}%`;
      clauses.push("(LOWER(title) LIKE ? OR LOWER(content) LIKE ? OR LOWER(tags_json) LIKE ?)");
      params.push(q, q, q);
    }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    return db
      .prepare(`SELECT * FROM knowledge_notes ${where} ORDER BY updated_at DESC`)
      .all(...params)
      .map(mapKnowledgeNote);
  }

  function deleteKnowledgeNote(id) {
    const res = db.prepare("DELETE FROM knowledge_notes WHERE id = ?").run(id);
    return { id, deleted: res.changes > 0 };
  }

  function close() {
    db.close();
  }

  return {
    upsertProject,
    archiveProject,
    setProjectAutoMerge,
    setProjectWeeklyInclusion,
    updateProjectCoordinatorContext,
    getProject,
    listProjects,
    createLane,
    getLane,
    deleteLane,
    listLanes,
    updateLane,
    addLaneEvent,
    listLaneEvents,
    listRecentProjectFriction,
    createToolchainEscalation,
    listToolchainEscalations,
    resolveToolchainEscalation,
    addCoordinatorMessage,
    listCoordinatorMessages,
    addHubMessage,
    listHubMessages,
    countRecentTurns,
    createApproval,
    getApproval,
    listApprovals,
    resolveApproval,
    recordUsage,
    listUsageSince,
    upsertMachine,
    listMachines,
    claimIssue,
    releaseIssueClaim,
    listIssueClaims,
    recordLibrarySync,
    listLibrarySyncs,
    recordStatusEvent,
    listStatusEvents,
    createWeeklyDraft,
    getWeeklyDraft,
    updateWeeklyDraft,
    listWeeklyDrafts,
    upsertKnowledgeNote,
    listKnowledgeNotes,
    deleteKnowledgeNote,
    close,
  };
}

function mapProject(row) {
  return {
    id: row.id,
    name: row.name,
    shortName: row.short_name || row.name,
    iconSvg: row.icon_svg || null,
    repo: row.repo,
    localPath: row.local_path,
    category: row.category,
    includeInWeekly: Boolean(row.include_in_weekly),
    defaultBranch: row.default_branch,
    accountProfile: row.account_profile,
    archived: Boolean(row.archived),
    autoMerge: Boolean(row.auto_merge),
    coordinatorContextTokens: row.coordinator_context_tokens ?? 0,
    coordinatorContextLimit: row.coordinator_context_limit ?? 983040,
    coordinatorContextPercent: row.coordinator_context_percent ?? 0,
    createdAt: row.created_at,
  };
}

function mapLane(row) {
  return {
    id: row.id,
    projectId: row.project_id,
    issueNumber: row.issue_number,
    title: row.title,
    stage: row.stage,
    status: row.status,
    worktreePath: row.worktree_path,
    branch: row.branch,
    activeRole: row.active_role,
    activeModel: row.active_model,
    authorModel: row.author_model,
    reviewerModel: row.reviewer_model,
    reviewRound: row.review_round,
    failureCount: row.failure_count,
    sessionId: row.session_id,
    contextTokens: row.context_tokens,
    contextLimit: row.context_limit,
    contextPercent: row.context_percent,
    contextStopped: Boolean(row.context_stopped),
    handoffDigest: row.handoff_digest,
    handoffBody: row.handoff_body,
    handoffAcked: Boolean(row.handoff_acked),
    lastActivityAt: row.last_activity_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapApproval(row) {
  return {
    id: row.id,
    laneId: row.lane_id,
    projectId: row.project_id,
    kind: row.kind,
    title: row.title,
    prompt: row.prompt,
    commandPreview: row.command_preview,
    payload: row.payload_json ? JSON.parse(row.payload_json) : null,
    status: row.status,
    decisionNote: row.decision_note,
    createdAt: row.created_at,
    resolvedAt: row.resolved_at,
  };
}

function mapEscalation(row) {
  return {
    id: row.id,
    projectId: row.project_id,
    category: row.category,
    title: row.title,
    summary: row.summary,
    suggestedFix: row.suggested_fix,
    status: row.status,
    resolution: row.resolution,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resolvedAt: row.resolved_at,
  };
}

function mapIssueClaim(row) {
  return {
    projectId: row.project_id,
    issueNumber: row.issue_number,
    laneId: row.lane_id,
    claimant: row.claimant,
    issueType: row.issue_type,
    priority: row.priority,
    laneTag: row.lane_tag,
    claimedAt: row.claimed_at,
    releasedAt: row.released_at,
    active: !row.released_at,
  };
}

function mapStatusEvent(row) {
  return {
    id: row.id,
    idempotencyKey: row.idempotency_key,
    projectId: row.project_id,
    laneId: row.lane_id,
    issueNumber: row.issue_number,
    eventDate: row.event_date,
    stoplight: row.stoplight,
    headline: row.headline,
    outcome: row.outcome,
    stageLabel: row.stage_label,
    createdAt: row.created_at,
  };
}

function mapWeeklyDraft(row) {
  return {
    id: row.id,
    startDate: row.start_date,
    endDate: row.end_date,
    status: row.status,
    candidates: JSON.parse(row.candidates_json || "[]"),
    selectedIndices: JSON.parse(row.selected_indices_json || "[]"),
    approvedHighlights: JSON.parse(row.approved_highlights_json || "[]"),
    introLine: row.intro_line,
    signoffMode: row.signoff_mode,
    emailMarkdown: row.email_markdown,
    emailHtml: row.email_html,
    monthlyNarratives: JSON.parse(row.monthly_narratives_json || "[]"),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapKnowledgeNote(row) {
  return {
    id: row.id,
    scope: row.scope,
    projectId: row.project_id,
    title: row.title,
    tags: JSON.parse(row.tags_json || "[]"),
    content: row.content,
    author: row.author,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
