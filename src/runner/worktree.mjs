import { execFile } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, statSync, symlinkSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export function linkSharedNodeModules(absRepo, worktreePath) {
  const srcNm = join(absRepo, "node_modules");
  const dstNm = join(worktreePath, "node_modules");
  if (existsSync(srcNm) && !existsSync(dstNm)) {
    try {
      symlinkSync(srcNm, dstNm, "junction");
      return true;
    } catch {
      // Non-fatal if OS/filesystem disallows junctions
    }
  }
  return false;
}

export function isNodeModulesFresh(repoPath) {
  if (!repoPath) return false;
  const absRepo = resolve(repoPath);
  const nmPath = join(absRepo, "node_modules");
  if (!existsSync(nmPath)) return false;
  const lockPath = join(absRepo, "package-lock.json");
  const installedLockPath = join(nmPath, ".package-lock.json");
  if (existsSync(lockPath) && existsSync(installedLockPath)) {
    try {
      const lockMtime = statSync(lockPath).mtimeMs;
      const installedMtime = statSync(installedLockPath).mtimeMs;
      if (lockMtime > installedMtime + 2000) return false;
    } catch {
      // Ignore stat errors and treat present node_modules as usable
    }
  }
  return true;
}

export function diagnoseProjectEnvironment(repoPath) {
  const warnings = [];
  if (!repoPath || !existsSync(repoPath)) return warnings;
  const absRepo = resolve(repoPath);
  const hasPkg = existsSync(join(absRepo, "package.json"));
  const hasLock = existsSync(join(absRepo, "package-lock.json"));
  const hasNm = existsSync(join(absRepo, "node_modules"));
  if (hasPkg && hasLock && !hasNm) {
    warnings.push({
      code: "missing_shared_node_modules",
      summary: `Main repo checkout (${absRepo}) has package-lock.json but no node_modules directory; worker worktrees cannot junction dependencies and will prompt for 'npm ci' in each branch.`,
      remediation: `Run 'npm ci' once in ${absRepo} so all future worker worktrees automatically junction node_modules.`,
    });
  } else if (hasPkg && hasLock && hasNm && !isNodeModulesFresh(absRepo)) {
    warnings.push({
      code: "stale_shared_node_modules",
      summary: `Main repo checkout (${absRepo}) has package-lock.json newer than node_modules/.package-lock.json; worker worktrees may hit missing packages.`,
      remediation: `Run 'npm ci' once in ${absRepo} to refresh shared dependencies for all worktrees.`,
    });
  }
  return warnings;
}

function unlinkSharedNodeModules(worktreePath) {
  const dstNm = join(worktreePath, "node_modules");
  try {
    if (lstatSync(dstNm).isSymbolicLink()) {
      unlinkSync(dstNm);
    }
  } catch {
    // Ignore if absent or not a junction/symlink
  }
}

async function runGit(args, cwd) {
  const { stdout, stderr } = await execFileAsync("git", args, {
    cwd,
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024,
  });
  return { stdout: stdout.trimEnd(), stderr: stderr.trimEnd() };
}

export async function isGitRepo(repoPath) {
  if (!repoPath || !existsSync(repoPath)) return false;
  try {
    const { stdout } = await runGit(["rev-parse", "--is-inside-work-tree"], repoPath);
    return stdout.trim() === "true";
  } catch {
    return false;
  }
}

export async function createLaneWorktree({ repoPath, worktreesRoot, laneId, baseBranch = "main" }) {
  const absRepo = resolve(repoPath);
  if (!(await isGitRepo(absRepo))) {
    throw new Error(`Project path is not a Git repository: ${absRepo}`);
  }
  const safeId = String(laneId).replace(/[^a-zA-Z0-9._-]+/g, "-");
  const absWorktrees = resolve(worktreesRoot);
  mkdirSync(absWorktrees, { recursive: true });
  const worktreePath = join(absWorktrees, safeId);
  const branch = `hub/${safeId}`;

  if (existsSync(worktreePath)) {
    linkSharedNodeModules(absRepo, worktreePath);
    return { worktreePath, branch, reused: true };
  }

  // Resolve base ref (prefer local baseBranch, fall back to HEAD).
  let startPoint = baseBranch;
  try {
    await runGit(["rev-parse", "--verify", baseBranch], absRepo);
  } catch {
    startPoint = "HEAD";
  }

  try {
    await runGit(["worktree", "add", "-b", branch, worktreePath, startPoint], absRepo);
  } catch (err) {
    // If branch already exists, attach worktree to existing branch.
    if (/already exists/i.test(err.stderr || err.message)) {
      await runGit(["worktree", "add", worktreePath, branch], absRepo);
    } else {
      throw err;
    }
  }
  linkSharedNodeModules(absRepo, worktreePath);
  return { worktreePath, branch, reused: false };
}

export async function getWorktreeDiff(worktreePath) {
  if (!worktreePath || !existsSync(worktreePath)) {
    return { status: "", diff: "", changedFiles: [] };
  }
  const [statusRes, diffRes, cachedRes] = await Promise.all([
    runGit(["status", "--short"], worktreePath),
    runGit(["diff"], worktreePath),
    runGit(["diff", "--cached"], worktreePath),
  ]);
  const changedFiles = statusRes.stdout
    ? statusRes.stdout
        .split(/\r?\n/)
        .filter((line) => line.length > 3)
        .map((line) => line.slice(3).trim())
    : [];
  const combinedDiff = [cachedRes.stdout, diffRes.stdout].filter(Boolean).join("\n");
  return {
    status: statusRes.stdout,
    diff: combinedDiff,
    changedFiles,
  };
}

export async function countUnmergedCommits(repoPath, targetBranch = "main", branch = null) {
  if (!repoPath || !branch || !existsSync(repoPath)) return 0;
  try {
    const { stdout } = await runGit(["rev-list", "--count", `${targetBranch}..${branch}`], resolve(repoPath));
    return Number(stdout.trim()) || 0;
  } catch {
    return 0;
  }
}

export async function removeLaneWorktree({ repoPath, worktreePath }) {
  if (!worktreePath || !existsSync(worktreePath)) return { removed: false };
  unlinkSharedNodeModules(worktreePath);
  await runGit(["worktree", "remove", "--force", worktreePath], resolve(repoPath));
  return { removed: true };
}

/**
 * Commits all changes in a lane worktree, merges the branch into targetBranch,
 * and cleans up the isolated worktree and temporary hub/* branch.
 */
export async function commitAndMergeWorktree({
  repoPath,
  worktreePath,
  branch,
  targetBranch = "main",
  commitMessage,
  issueNumber = null,
  push = true,
}) {
  const absRepo = resolve(repoPath);
  const diff = await getWorktreeDiff(worktreePath);
  const aheadCount = await countUnmergedCommits(absRepo, targetBranch, branch);
  if (!diff.changedFiles.length && aheadCount === 0) {
    throw new Error("Refusing to ship: worktree has no changed files or unmerged commits.");
  }
  const closingTrailer = issueNumber ? `\n\nCloses #${issueNumber}` : "";
  if (diff.changedFiles.length > 0) {
    await runGit(["add", "-A"], worktreePath);
    await runGit(["commit", "-m", `${commitMessage}${closingTrailer}`], worktreePath);
  }
  const { stdout: sha } = await runGit(["rev-parse", "--short", "HEAD"], worktreePath);

  // Merge into targetBranch in the main repository checkout
  await runGit(["checkout", targetBranch], absRepo);
  try {
    await runGit(["merge", "--no-ff", branch, "-m", `Merge ${branch}: ${commitMessage}${closingTrailer}`], absRepo);
  } catch (err) {
    await runGit(["merge", "--abort"], absRepo).catch(() => {});
    throw err;
  }
  await removeLaneWorktree({ repoPath: absRepo, worktreePath }).catch(() => {});
  await runGit(["branch", "-d", branch], absRepo).catch(() => {});

  let pushed = false;
  let pushError = null;
  if (push) {
    try {
      await runGit(["push", "origin", targetBranch], absRepo);
      pushed = true;
    } catch (err) {
      pushError = err.stderr?.trim() || err.message || "git push failed";
    }
  }
  return { merged: true, pushed, pushError, commitSha: sha.trim(), branch, targetBranch, files: diff.changedFiles };
}
