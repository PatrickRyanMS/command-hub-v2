import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const CACHE_TTL_MS = 30_000;

const VALID_ISSUE_TYPES = new Set(["bug", "feature", "epic"]);
const VALID_PRIORITIES = new Set(["P0", "P1", "P2", "P3"]);

export function normalizeIssueTriage({ type = "feature", priority = null, lane = null } = {}) {
  const normalizedType = String(type || "feature").trim().toLowerCase();
  if (!VALID_ISSUE_TYPES.has(normalizedType)) {
    const err = new Error(`Invalid issue type "${type}". Expected bug, feature, or epic.`);
    err.statusCode = 400;
    throw err;
  }
  const defaultPriority = normalizedType === "bug" ? "P1" : "P2";
  const normalizedPriority = String(priority || defaultPriority).trim().toUpperCase();
  if (!VALID_PRIORITIES.has(normalizedPriority)) {
    const err = new Error(`Invalid priority "${priority}". Expected P0, P1, P2, or P3.`);
    err.statusCode = 400;
    throw err;
  }
  // Architecture invariant: bugs are P0/P1-only.
  if (normalizedType === "bug" && !["P0", "P1"].includes(normalizedPriority)) {
    const err = new Error(`Bugs must be priority P0 or P1 (received "${normalizedPriority}").`);
    err.statusCode = 400;
    throw err;
  }
  const normalizedLane = lane ? String(lane).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "-") : null;
  const labels = [`type:${normalizedType}`, `priority:${normalizedPriority}`];
  if (normalizedLane) labels.push(`lane:${normalizedLane}`);
  return { type: normalizedType, priority: normalizedPriority, lane: normalizedLane, labels };
}

/**
 * Fetches, creates, triages, and closes GitHub issues for enrolled repositories using `gh`.
 */
export function createGitHubIssueService({
  fetcher = null,
  creator = null,
  triager = null,
  commenter = null,
  closer = null,
  ttlMs = CACHE_TTL_MS,
} = {}) {
  const cache = new Map();

  async function fetchRepoIssues(repo) {
    if (!repo || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
      return { repo, issues: [], error: "Invalid repository slug", fetchedAt: new Date().toISOString() };
    }
    if (typeof fetcher === "function") {
      return fetcher(repo);
    }
    try {
      const { stdout } = await execFileAsync(
        "gh",
        [
          "issue",
          "list",
          "--repo",
          repo,
          "--state",
          "open",
          "--limit",
          "25",
          "--json",
          "number,title,state,labels,updatedAt,url",
        ],
        { windowsHide: true, timeout: 10_000, maxBuffer: 2 * 1024 * 1024 },
      );
      const parsed = JSON.parse(stdout || "[]");
      const issues = Array.isArray(parsed)
        ? parsed.map((item) => ({
            number: item.number,
            title: item.title,
            state: item.state,
            labels: Array.isArray(item.labels) ? item.labels.map((l) => l.name) : [],
            updatedAt: item.updatedAt,
            url: item.url,
          }))
        : [];
      return { repo, issues, error: null, fetchedAt: new Date().toISOString() };
    } catch (err) {
      return {
        repo,
        issues: [],
        error: err.stderr?.trim() || err.message || "Unable to fetch GitHub issues",
        fetchedAt: new Date().toISOString(),
      };
    }
  }

  async function listForProject(project, { force = false } = {}) {
    const cached = cache.get(project.id);
    if (!force && cached && Date.now() - cached.ts < ttlMs) {
      return cached.value;
    }
    const value = await fetchRepoIssues(project.repo);
    cache.set(project.id, { ts: Date.now(), value });
    return value;
  }

  async function listForProjects(projects, { force = false } = {}) {
    const entries = await Promise.all(
      projects.map(async (project) => [project.id, await listForProject(project, { force })]),
    );
    return Object.fromEntries(entries);
  }

  async function getIssue(repo, issueNumber) {
    if (!repo || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
      return { error: "Invalid repository slug" };
    }
    const num = Number(issueNumber);
    if (!Number.isSafeInteger(num) || num <= 0) {
      return { error: "Invalid issue number" };
    }
    try {
      const { stdout } = await execFileAsync(
        "gh",
        ["issue", "view", String(num), "--repo", repo, "--json", "number,title,body,state,labels,url"],
        { windowsHide: true, timeout: 10_000, maxBuffer: 2 * 1024 * 1024 },
      );
      const item = JSON.parse(stdout || "{}");
      return {
        number: item.number,
        title: item.title,
        body: item.body || "",
        state: item.state,
        labels: Array.isArray(item.labels) ? item.labels.map((l) => l.name) : [],
        url: item.url,
      };
    } catch (err) {
      return { error: err.stderr?.trim() || err.message || "Unable to fetch issue details" };
    }
  }

  async function createIssue(repo, { title, body = "", type = "feature", priority = null, lane = null, labels = [] } = {}) {
    if (!repo || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
      const err = new Error("Invalid repository slug");
      err.statusCode = 400;
      throw err;
    }
    const cleanTitle = String(title || "").trim();
    if (!cleanTitle) {
      const err = new Error("Issue title is required.");
      err.statusCode = 400;
      throw err;
    }
    const triage = normalizeIssueTriage({ type, priority, lane });
    const allLabels = [...new Set([...triage.labels, ...(Array.isArray(labels) ? labels : [])])];
    const header = `<!-- command-hub-triage: type=${triage.type} priority=${triage.priority}${triage.lane ? ` lane=${triage.lane}` : ""} -->`;
    const fullBody = [header, String(body || "").trim()].filter(Boolean).join("\n\n");

    if (typeof creator === "function") {
      const created = await creator(repo, { title: cleanTitle, body: fullBody, ...triage, labels: allLabels });
      cache.clear();
      return { ...created, type: triage.type, priority: triage.priority, lane: triage.lane };
    }

    const runCreate = async (withLabels) => {
      const args = ["issue", "create", "--repo", repo, "--title", cleanTitle, "--body", fullBody];
      if (withLabels) {
        for (const label of allLabels) {
          args.push("--label", label);
        }
      }
      const { stdout } = await execFileAsync("gh", args, { windowsHide: true, timeout: 15_000 });
      const url = String(stdout || "").trim().split(/\r?\n/).pop() || "";
      const numMatch = url.match(/\/issues\/(\d+)$/);
      return {
        number: numMatch ? Number(numMatch[1]) : null,
        title: cleanTitle,
        body: fullBody,
        state: "OPEN",
        url,
        labels: withLabels ? allLabels : [],
        type: triage.type,
        priority: triage.priority,
        lane: triage.lane,
      };
    };

    try {
      const res = await runCreate(true);
      cache.clear();
      return res;
    } catch (err) {
      // If the repo doesn't have the custom triage labels defined yet, retry without --label so filing never blocks.
      if (/not found|label/i.test(String(err.stderr || err.message))) {
        const res = await runCreate(false);
        cache.clear();
        return res;
      }
      throw new Error(err.stderr?.trim() || err.message || "Unable to create GitHub issue");
    }
  }

  async function triageIssue(repo, issueNumber, { type = "feature", priority = null, lane = null, comment = "" } = {}) {
    if (!repo || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
      const err = new Error("Invalid repository slug");
      err.statusCode = 400;
      throw err;
    }
    const num = Number(issueNumber);
    if (!Number.isSafeInteger(num) || num <= 0) {
      const err = new Error("Invalid issue number");
      err.statusCode = 400;
      throw err;
    }
    const triage = normalizeIssueTriage({ type, priority, lane });
    if (typeof triager === "function") {
      const res = await triager(repo, num, { ...triage, comment });
      cache.clear();
      return { number: num, repo, ...triage, ...res };
    }
    try {
      const args = ["issue", "edit", String(num), "--repo", repo];
      for (const label of triage.labels) {
        args.push("--add-label", label);
      }
      await execFileAsync("gh", args, { windowsHide: true, timeout: 15_000 }).catch(() => {});
      if (comment && String(comment).trim()) {
        await execFileAsync(
          "gh",
          ["issue", "comment", String(num), "--repo", repo, "--body", String(comment).trim().slice(0, 1000)],
          { windowsHide: true, timeout: 15_000 },
        ).catch(() => {});
      }
      cache.clear();
      return { number: num, repo, ...triage, triaged: true };
    } catch (err) {
      return { number: num, repo, ...triage, triaged: false, error: err.stderr?.trim() || err.message };
    }
  }

  async function closeIssue(repo, issueNumber, comment = "") {
    if (!repo || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
      return { closed: false, error: "Invalid repository slug" };
    }
    const num = Number(issueNumber);
    if (!Number.isSafeInteger(num) || num <= 0) {
      return { closed: false, error: "Invalid issue number" };
    }
    if (typeof closer === "function") {
      const res = await closer(repo, num, comment);
      cache.clear();
      return { closed: true, number: num, repo, ...res };
    }
    try {
      const args = ["issue", "close", String(num), "--repo", repo];
      if (comment && String(comment).trim()) {
        args.push("--comment", String(comment).trim().slice(0, 1000));
      }
      await execFileAsync("gh", args, { windowsHide: true, timeout: 15_000 });
      cache.clear();
      return { closed: true, number: num, repo };
    } catch (err) {
      return { closed: false, error: err.stderr?.trim() || err.message || "Unable to close issue" };
    }
  }

  async function commentIssue(repo, issueNumber, comment) {
    if (!repo || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
      return { commented: false, error: "Invalid repository slug" };
    }
    const num = Number(issueNumber);
    if (!Number.isSafeInteger(num) || num <= 0) {
      return { commented: false, error: "Invalid issue number" };
    }
    const body = String(comment || "").trim();
    if (!body) {
      return { commented: false, error: "Comment body is required" };
    }
    if (typeof commenter === "function") {
      const res = await commenter(repo, num, body);
      cache.clear();
      return { commented: true, number: num, repo, ...res };
    }
    try {
      await execFileAsync(
        "gh",
        ["issue", "comment", String(num), "--repo", repo, "--body", body.slice(0, 4000)],
        { windowsHide: true, timeout: 15_000 },
      );
      cache.clear();
      return { commented: true, number: num, repo };
    } catch (err) {
      return { commented: false, error: err.stderr?.trim() || err.message || "Unable to comment on issue" };
    }
  }

  return { listForProject, listForProjects, getIssue, createIssue, triageIssue, commentIssue, closeIssue };
}
