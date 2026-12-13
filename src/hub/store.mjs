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

  function close() {
    db.close();
  }

  return {
    upsertProject,
    archiveProject,
    setProjectAutoMerge,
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
