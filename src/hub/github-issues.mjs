import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const CACHE_TTL_MS = 30_000;

/**
 * Fetches live open GitHub issues for enrolled repositories using `gh issue list`.
 */
export function createGitHubIssueService({ fetcher = null, ttlMs = CACHE_TTL_MS } = {}) {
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

  async function closeIssue(repo, issueNumber, comment = "") {
    if (!repo || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
      return { closed: false, error: "Invalid repository slug" };
    }
    const num = Number(issueNumber);
    if (!Number.isSafeInteger(num) || num <= 0) {
      return { closed: false, error: "Invalid issue number" };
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

  return { listForProject, listForProjects, getIssue, closeIssue };
}
