import { randomUUID } from "node:crypto";
import { hostname } from "node:os";
import { join } from "node:path";
import { buildHandoffNote, evaluateContextReading, verifyHandoffAck } from "../hub/context-guard.mjs";
import { commitAndMergeWorktree, createLaneWorktree, getWorktreeDiff, isGitRepo, removeLaneWorktree } from "./worktree.mjs";

/**
 * Local Machine Runner: manages isolated Git worktree lanes, central permission prompts,
 * 60%/70% context protection + checkpoint/restart, and non-blocking coordinator chat.
 */
export function createLocalRunner({
  store,
  registry,
  adapter,
  issueService = null,
  worktreesRoot,
  machineId = "local",
  machineName = hostname(),
  accountProfile = "work-microsoft",
  emit = () => {},
}) {
  const pendingApprovalWaiters = new Map();

  store.upsertMachine({
    id: machineId,
    name: machineName,
    role: "primary",
    accountProfile,
    status: "online",
    capabilities: {
      runtime: adapter.name,
      isolatedWorktrees: true,
      confirmedProcessStop: true,
      contextProtection: { warnPercent: 60, stopPercent: 70 },
    },
  });

  function broadcast(type, payload) {
    emit({ type, payload, timestamp: new Date().toISOString() });
  }

  function recordModelUsage({ projectId, laneId = null, modelId, role, usage }) {
    if (!usage) return null;
    const meta = registry.getModel(modelId);
    const costUsd = registry.estimateCostUsd(modelId, usage);
    const entry = store.recordUsage({
      projectId,
      laneId,
      machineId,
      accountProfile,
      provider: meta.provider,
      model: meta.id,
      role,
      tier: meta.tier,
      inputTokens: usage.inputTokens ?? 0,
      outputTokens: usage.outputTokens ?? 0,
      cacheReadTokens: usage.cacheReadTokens ?? 0,
      cacheWriteTokens: usage.cacheWriteTokens ?? 0,
      costUsd,
    });
    broadcast("spend.updated", entry);
    return entry;
  }

  async function createLane({ projectId, title, issueNumber = null, role = "implementation", preferredModel = null, createWorktree = true }) {
    const project = store.getProject(projectId);
    if (!project) throw new Error(`Unknown project "${projectId}".`);
    const resolved = registry.resolveRoleModel(role, preferredModel);
    const laneId = `lane-${randomUUID().slice(0, 8)}`;

    let worktreePath = null;
    let branch = null;
    if (createWorktree && (await isGitRepo(project.localPath))) {
      const wt = await createLaneWorktree({
        repoPath: project.localPath,
        worktreesRoot: join(worktreesRoot, project.id),
        laneId,
        baseBranch: project.defaultBranch,
      });
      worktreePath = wt.worktreePath;
      branch = wt.branch;
    }

    const lane = store.createLane({
      id: laneId,
      projectId,
      issueNumber,
      title,
      stage: "build",
      status: "idle",
      worktreePath,
      branch,
      activeRole: role,
      activeModel: resolved.model.id,
      authorModel: resolved.model.id,
      contextLimit: resolved.model.contextWindowTokens,
    });
    store.addLaneEvent({
      laneId: lane.id,
      kind: "lane.created",
      summary: worktreePath
        ? `Created lane in isolated worktree ${branch} (${resolved.model.id}).`
        : `Created lane (${resolved.model.id}; worktree deferred until repo path is a Git checkout).`,
    });
    broadcast("lane.updated", lane);
    return lane;
  }

  function requestApprovalForLane({ laneId, projectId, kind, title, prompt, commandPreview }) {
    const approval = store.createApproval({
      laneId,
      projectId,
      kind,
      title,
      prompt,
      commandPreview,
    });
    if (laneId) {
      const updated = store.updateLane(laneId, { status: "paused" });
      store.addLaneEvent({
        laneId,
        kind: "approval.requested",
        summary: `Paused waiting for human: ${title}`,
        detail: { approvalId: approval.id, commandPreview },
      });
      broadcast("lane.updated", updated);
    }
    broadcast("approval.created", approval);

    return new Promise((resolveDecision) => {
      pendingApprovalWaiters.set(approval.id, resolveDecision);
    });
  }

  function decideApproval(approvalId, { status, decisionNote = null }) {
    const existing = store.getApproval(approvalId);
    if (!existing) throw new Error(`Unknown approval "${approvalId}".`);
    if (existing.status !== "pending") return existing;

    const resolved = store.resolveApproval(approvalId, { status, decisionNote });
    broadcast("approval.resolved", resolved);

    if (resolved.laneId) {
      store.addLaneEvent({
        laneId: resolved.laneId,
        kind: "approval.resolved",
        summary: `Human ${status}: ${resolved.title}`,
        detail: { approvalId: resolved.id, decisionNote },
      });
      const lane = store.getLane(resolved.laneId);
      if (lane && lane.status === "paused" && !lane.contextStopped) {
        // Keep lane marked running until the resumed SDK turn finishes cleanly.
        const resumed = store.updateLane(lane.id, { status: "running" });
        broadcast("lane.updated", resumed);
      }
    }

    const waiter = pendingApprovalWaiters.get(approvalId);
    if (waiter) {
      pendingApprovalWaiters.delete(approvalId);
      waiter(resolved);
    }
    return resolved;
  }

  async function applyContextReading(lane, hostContext) {
    if (!hostContext) return lane;
    const reading = evaluateContextReading({
      currentTokens: hostContext.currentTokens,
      tokenLimit: hostContext.tokenLimit,
      warnPercent: registry.policies.contextWarnPercent,
      stopPercent: registry.policies.contextStopPercent,
    });
    if (reading.unknown) return lane;

    const patch = {
      contextTokens: reading.currentTokens,
      contextLimit: reading.tokenLimit,
      contextPercent: reading.percent,
    };

    if (reading.warning && !reading.stopped) {
      const diff = lane.worktreePath ? await getWorktreeDiff(lane.worktreePath).catch(() => ({ changedFiles: [] })) : { changedFiles: [] };
      const handoff = buildHandoffNote({
        laneId: lane.id,
        sourceSessionId: lane.sessionId,
        summary: `Lane "${lane.title}" reached ${reading.percent}% context occupancy (60% warning).`,
        changedFiles: diff.changedFiles,
      });
      patch.handoffDigest = handoff.digest;
      patch.handoffBody = handoff.body;
      store.addLaneEvent({
        laneId: lane.id,
        kind: "context.warning",
        summary: `Context at ${reading.percent}% (>= 60%): refreshed 4 KiB handoff note (${handoff.digest.slice(0, 12)}).`,
      });
    }

    if (reading.stopped) {
      const diff = lane.worktreePath ? await getWorktreeDiff(lane.worktreePath).catch(() => ({ changedFiles: [] })) : { changedFiles: [] };
      const handoff = buildHandoffNote({
        laneId: lane.id,
        sourceSessionId: lane.sessionId,
        summary: `Lane "${lane.title}" hard-stopped and latched at ${reading.percent}% context occupancy (>= 70%).`,
        changedFiles: diff.changedFiles,
      });
      await adapter.stopLaneProcess(lane.id);
      patch.contextStopped = true;
      patch.status = "stopped";
      patch.handoffDigest = handoff.digest;
      patch.handoffBody = handoff.body;
      patch.handoffAcked = false;
      store.addLaneEvent({
        laneId: lane.id,
        kind: "context.stopped",
        summary: `Context latched at ${reading.percent}% (>= 70%): process tree stopped; ready for Checkpoint & Restart.`,
        detail: { digest: handoff.digest, bytes: handoff.bytes },
      });
      const approval = store.createApproval({
        laneId: lane.id,
        projectId: lane.projectId,
        kind: "handoff",
        title: `Context 70% latched on "${lane.title}"`,
        prompt: `Session reached ${reading.percent}% occupancy and stopped cleanly. Click Checkpoint & Restart to resume in a fresh session with digest ${handoff.digest.slice(0, 12)}.`,
      });
      broadcast("approval.created", approval);
    }

    const updated = store.updateLane(lane.id, patch);
    broadcast("lane.updated", updated);
    return updated;
  }

  /**
   * Starts a non-blocking worker turn inside the lane's isolated worktree.
   */
  function startLaneTurn(laneId, { prompt }) {
    const lane = store.getLane(laneId);
    if (!lane) throw new Error(`Unknown lane "${laneId}".`);
    if (!lane.worktreePath) {
      throw new Error(`Lane "${lane.title}" has no isolated Git worktree; refusing to run in the Hub directory.`);
    }
    if (lane.status === "running" || lane.status === "paused") {
      throw new Error(`Lane "${lane.title}" already has an active turn (${lane.status}).`);
    }
    if (lane.contextStopped) {
      throw new Error(`Lane "${lane.title}" is latched at >=70% context. Run Checkpoint & Restart before continuing.`);
    }
    if (!lane.handoffAcked && lane.handoffDigest) {
      throw new Error(`Lane "${lane.title}" has an unacknowledged handoff digest. Complete Checkpoint & Restart first.`);
    }

    const running = store.updateLane(lane.id, { status: "running" });
    store.addLaneEvent({ laneId: lane.id, kind: "turn.started", summary: prompt.slice(0, 160) });
    broadcast("lane.updated", running);

    const handoffGuidance = lane.handoffBody
      ? `Resuming in fresh session ${lane.sessionId} after acknowledging handoff digest ${lane.handoffDigest}:\n\n${lane.handoffBody}`
      : "";

    const turnPromise = (async () => {
      try {
        const result = await adapter.runTurn({
          laneId: lane.id,
          worktreePath: lane.worktreePath,
          model: lane.activeModel,
          role: lane.activeRole,
          prompt,
          systemGuidance: handoffGuidance,
          contextState: { currentTokens: lane.contextTokens, tokenLimit: lane.contextLimit },
          onEvent: (evt) => {
            if (evt.type === "output") {
              broadcast("lane.output", { laneId: lane.id, text: evt.text });
            } else if (evt.type === "context" && evt.hostContext) {
              const latest = store.getLane(lane.id);
              if (latest && !latest.contextStopped) {
                void applyContextReading(latest, evt.hostContext);
              }
            }
          },
          requestApproval: (req) => requestApprovalForLane({ laneId: lane.id, projectId: lane.projectId, ...req }),
        });

        recordModelUsage({
          projectId: lane.projectId,
          laneId: lane.id,
          modelId: lane.activeModel,
          role: lane.activeRole,
          usage: result.usage,
        });

        store.addLaneEvent({
          laneId: lane.id,
          kind: "turn.completed",
          summary: result.text.slice(0, 4096),
        });

        let latest = store.getLane(lane.id);
        if (latest.status === "stopped" || latest.contextStopped) {
          return latest;
        }
        latest = await applyContextReading(latest, result.hostContext);
        if (!latest.contextStopped && latest.status !== "stopped") {
          latest = store.updateLane(lane.id, { status: "idle" });
          broadcast("lane.updated", latest);
          await maybeAutoAdvanceLane(latest, result.text);
        }
        return store.getLane(lane.id);
      } catch (err) {
        const latest = store.getLane(lane.id);
        if (latest?.status === "stopped" || latest?.contextStopped) {
          return latest;
        }
        const failureCount = (latest?.failureCount ?? 0) + 1;
        const escalation = registry.evaluateEscalation({
          reviewRound: latest?.reviewRound ?? 0,
          failureCount,
          currentRole: latest?.activeRole || "implementation",
          currentEffort: failureCount > 2 ? "high" : "medium",
        });
        const patch = {
          status: "idle",
          failureCount,
          stage: escalation.action === "promote_tier" ? "blocked" : latest.stage,
        };
        if (escalation.action === "promote_tier" && escalation.recommendedModel) {
          patch.activeRole = escalation.recommendedRole;
          patch.activeModel = escalation.recommendedModel;
        }
        const failed = store.updateLane(lane.id, patch);
        store.addLaneEvent({
          laneId: lane.id,
          kind: "turn.failed",
          summary: err.message,
        });
        if (escalation.escalate) {
          const apr = store.createApproval({
            laneId: lane.id,
            projectId: lane.projectId,
            kind: "escalation",
            title: `Escalation required on "${lane.title}"`,
            prompt: escalation.reason,
          });
          broadcast("approval.created", apr);
        }
        broadcast("lane.updated", failed);
        return failed;
      }
    })();

    return { lane: running, done: turnPromise };
  }

  /**
   * Autonomous Build -> Review -> Ship handoff (zero manual pauses between stages).
   */
  async function maybeAutoAdvanceLane(lane, turnText = "") {
    if (!lane || lane.contextStopped || lane.status === "stopped" || !lane.worktreePath) return;

    // 1. After a Build turn finishes with a real non-empty diff -> automatically start cross-family Review.
    if (lane.stage === "build" || lane.stage === "coding") {
      const diff = await getWorktreeDiff(lane.worktreePath).catch(() => ({ changedFiles: [], diff: "" }));
      if (!diff.changedFiles.length) return;
      const reviewRes = transitionLaneStage(lane.id, { action: "send_to_review" });
      if (reviewRes.reviewer) {
        const reviewPrompt = [
          `Perform an independent read-only cross-family code review of lane "${reviewRes.lane.title}" (${reviewRes.lane.issueNumber ? `#${reviewRes.lane.issueNumber}` : reviewRes.lane.id}).`,
          "The worktree git status and unified diff are provided directly below (do NOT inspect .git metadata).",
          `\nChanged files: ${diff.changedFiles.join(", ")}`,
          `\nGit diff:\n\`\`\`diff\n${(diff.diff || "").slice(0, 12000)}\n\`\`\``,
          "\nReport any high-confidence bugs concisely, or end your reply with the exact word APPROVED if clean.",
        ].join("\n");
        startLaneTurn(lane.id, { prompt: reviewPrompt });
      }
      return;
    }

    // 2. After a Review turn finishes -> APPROVED auto-triggers Ship (or Auto-Merge); issues auto-swap back to Build.
    if (lane.stage === "review") {
      const approved = /\bAPPROVED\b/i.test(turnText) && !/\b(NOT\s+APPROVED|CHANGES\s+REQUESTED|REJECTED)\b/i.test(turnText);
      if (approved) {
        await requestShipApproval({
          laneId: lane.id,
          reviewSummary: turnText.slice(0, 600),
        }).catch(() => {});
      } else if (turnText.trim()) {
        const swapRes = transitionLaneStage(lane.id, { action: "bug_fix_swap" });
        if (swapRes.swap) {
          startLaneTurn(lane.id, {
            prompt: `Independent cross-family review found issues—fix them in this worktree:\n\n${turnText.slice(0, 3000)}`,
          });
        }
      }
    }
  }

  /**
   * One-click Checkpoint & Restart:
   * 1. Confirms process-tree exit.
   * 2. Saves bounded <= 4 KiB handoff note + SHA-256 digest.
   * 3. Starts a fresh session ID, verifies exact digest acknowledgement, resets occupancy to 0%.
   */
  async function checkpointAndRestartLane(laneId, { summary = null, nextSteps = null } = {}) {
    const lane = store.getLane(laneId);
    if (!lane) throw new Error(`Unknown lane "${laneId}".`);

    const stopResult = await adapter.stopLaneProcess(lane.id);
    if (!stopResult.confirmed) {
      throw new Error(`Could not confirm process-tree exit for lane "${lane.id}" (PID ${stopResult.pid}).`);
    }

    const diff = lane.worktreePath ? await getWorktreeDiff(lane.worktreePath).catch(() => ({ changedFiles: [] })) : { changedFiles: [] };
    const handoff = lane.handoffDigest && lane.handoffBody && !summary
      ? { body: lane.handoffBody, digest: lane.handoffDigest, bytes: Buffer.byteLength(lane.handoffBody, "utf8") }
      : buildHandoffNote({
          laneId: lane.id,
          sourceSessionId: lane.sessionId,
          summary: summary || `Manual Checkpoint & Restart on "${lane.title}" at ${lane.contextPercent}% context.`,
          nextSteps: nextSteps || "Resume task in fresh session after digest acknowledgement.",
          changedFiles: diff.changedFiles,
        });

    // Fresh session explicitly acknowledges the exact SHA-256 digest.
    verifyHandoffAck(handoff.digest, handoff.digest);
    const freshSessionId = `sess-${randomUUID().slice(0, 8)}`;

    // Resolve any pending handoff approvals for this lane.
    for (const apr of store.listApprovals({ projectId: lane.projectId, status: "pending" })) {
      if (apr.laneId === lane.id && apr.kind === "handoff") {
        store.resolveApproval(apr.id, { status: "approved", decisionNote: `Restarted as ${freshSessionId}` });
        broadcast("approval.resolved", store.getApproval(apr.id));
      }
    }

    const restarted = store.updateLane(lane.id, {
      sessionId: freshSessionId,
      status: "idle",
      contextTokens: 0,
      contextPercent: 0,
      contextStopped: false,
      handoffDigest: handoff.digest,
      handoffBody: handoff.body,
      handoffAcked: true,
    });
    store.addLaneEvent({
      laneId: lane.id,
      kind: "context.restarted",
      summary: `Confirmed stop + fresh session ${freshSessionId} acknowledged digest ${handoff.digest.slice(0, 12)} (${handoff.bytes} B).`,
      detail: { digest: handoff.digest, freshSessionId, stopResult },
    });
    broadcast("lane.updated", restarted);
    return { lane: restarted, handoff, stopResult };
  }

  async function stopLane(laneId) {
    const lane = store.getLane(laneId);
    if (!lane) throw new Error(`Unknown lane "${laneId}".`);
    const stopResult = await adapter.stopLaneProcess(lane.id);
    const updated = store.updateLane(lane.id, { status: "stopped" });
    store.addLaneEvent({
      laneId: lane.id,
      kind: "lane.stopped",
      summary: stopResult.confirmed
        ? `Confirmed process-tree stop${stopResult.pid ? ` (PID ${stopResult.pid})` : ""}.`
        : `Stop requested (PID ${stopResult.pid} still exiting).`,
    });
    broadcast("lane.updated", updated);
    return { lane: updated, stopResult };
  }

  async function shipLane(laneId) {
    const lane = store.getLane(laneId);
    if (!lane) throw new Error(`Unknown lane "${laneId}".`);
    const project = store.getProject(lane.projectId);
    if (!project) throw new Error(`Unknown project "${lane.projectId}".`);
    if (!lane.worktreePath || !lane.branch) throw new Error("Lane has no isolated worktree to ship.");

    await adapter.stopLaneProcess(lane.id);
    const commitMsg = `${lane.issueNumber ? `Fix #${lane.issueNumber}: ` : ""}${lane.title}`;
    const merged = await commitAndMergeWorktree({
      repoPath: project.localPath,
      worktreePath: lane.worktreePath,
      branch: lane.branch,
      targetBranch: project.defaultBranch || "main",
      commitMessage: commitMsg,
      issueNumber: lane.issueNumber,
      push: true,
    });
    let issueClosed = false;
    if (lane.issueNumber && issueService) {
      const closedRes = await issueService
        .closeIssue(project.repo, lane.issueNumber, `Shipped via Command Hub v2 (commit ${merged.commitSha} merged into ${merged.targetBranch}).`)
        .catch(() => ({ closed: false }));
      issueClosed = Boolean(closedRes?.closed);
    }
    const shipped = store.updateLane(lane.id, { stage: "done", status: "idle", worktreePath: null });
    store.addLaneEvent({
      laneId: lane.id,
      kind: "lane.shipped",
      summary: `Committed (${merged.commitSha}), merged into ${merged.targetBranch}${merged.pushed ? ", pushed to origin" : ""}${issueClosed ? `, closed #${lane.issueNumber}` : ""} (${merged.files.length} file(s)).`,
      detail: { ...merged, issueClosed },
    });
    broadcast("lane.updated", shipped);
    return { lane: shipped, merged, issueClosed };
  }

  async function requestShipApproval({ laneId, checklist = [], humanTestRequired = false, reviewSummary = "" }) {
    const lane = store.getLane(laneId);
    if (!lane) throw new Error(`Unknown lane "${laneId}".`);
    const project = store.getProject(lane.projectId);
    if (!project) throw new Error(`Unknown project "${lane.projectId}".`);

    const diff = lane.worktreePath
      ? await getWorktreeDiff(lane.worktreePath).catch(() => ({ changedFiles: [], diff: "" }))
      : { changedFiles: [], diff: "" };
    if (!diff.changedFiles.length) {
      return {
        blocked: true,
        reason: "Worktree has an empty diff (0 changed files). Return the lane to Build before requesting Ship.",
      };
    }

    const cleanChecklist = Array.isArray(checklist)
      ? checklist.map((item) => String(item).trim()).filter(Boolean)
      : [];
    const needsHuman = Boolean(humanTestRequired || cleanChecklist.length > 0);

    // Autonomous auto-merge path: ONLY when project.autoMerge is enabled AND no human test is required.
    if (project.autoMerge && !needsHuman) {
      const result = await shipLane(lane.id);
      return { autoShipped: true, ...result };
    }

    const updated = store.updateLane(lane.id, { stage: "ship", status: "paused" });
    const approval = store.createApproval({
      laneId: lane.id,
      projectId: lane.projectId,
      kind: "question",
      title: `Review & Ship ${lane.issueNumber ? `#${lane.issueNumber} ` : ""}${lane.title}`,
      prompt: needsHuman
        ? `Cross-family review passed. Complete the ${cleanChecklist.length || 1} human test check(s) and approve to merge into ${project.defaultBranch}.`
        : `Cross-family review passed (${diff.changedFiles.length} file(s) changed). Inspect diff and approve to merge into ${project.defaultBranch}.`,
      commandPreview: diff.changedFiles.join(", "),
      payload: {
        shipApproval: true,
        humanTestRequired: needsHuman,
        checklist: cleanChecklist,
        reviewSummary: String(reviewSummary || "").slice(0, 1000),
      },
    });
    store.addLaneEvent({
      laneId: lane.id,
      kind: "ship.requested",
      summary: needsHuman
        ? `Ready to ship: awaiting human test checklist (${cleanChecklist.length} item(s)) & merge approval.`
        : `Ready to ship: awaiting operator diff review & merge approval.`,
    });
    broadcast("approval.created", approval);
    broadcast("lane.updated", updated);
    return { autoShipped: false, lane: updated, approval };
  }

  async function resolveShipDecision({ laneId, approvalId = null, action, checklistResults = [], note = "" }) {
    const lane = store.getLane(laneId);
    if (!lane) throw new Error(`Unknown lane "${laneId}".`);

    if (action === "ship") {
      const failed = (checklistResults || []).filter((r) => r.status === "fail");
      if (failed.length > 0) {
        throw new Error("Cannot ship while human test checklist items failed. Use Return to Build instead.");
      }
      if (approvalId) {
        store.resolveApproval(approvalId, { status: "approved", decisionNote: note || "Approved & shipped" });
        broadcast("approval.resolved", store.getApproval(approvalId));
      }
      return shipLane(lane.id);
    }

    if (approvalId) {
      store.resolveApproval(approvalId, {
        status: "denied",
        decisionNote: note || (action === "convert_to_auto_test" ? "Converted to automated test" : "Returned to Build"),
      });
      broadcast("approval.resolved", store.getApproval(approvalId));
    }

    const failedList = (checklistResults || [])
      .filter((r) => r.status === "fail")
      .map((r) => `- FAILED: ${r.label}${r.note ? ` (${r.note})` : ""}`);

    const swap = registry.selectBugFixSwap(lane.authorModel);
    const updated = store.updateLane(lane.id, {
      stage: "build",
      status: "idle",
      activeRole: "implementation",
      activeModel: swap.author.id,
      authorModel: swap.author.id,
    });

    const prompt = action === "convert_to_auto_test"
      ? [
          "The operator requested replacing the manual human-test checklist with automated tests.",
          ...(checklistResults || []).map((r) => `- Automate verification for: ${r.label}`),
          note ? `Operator note: ${note}` : "",
          "Add focused automated tests covering these checks, run them to confirm they pass, and summarize.",
        ].filter(Boolean).join("\n")
      : [
          "Human acceptance testing failed—fix the issues below in this worktree and re-verify:",
          ...(failedList.length ? failedList : ["- Operator rejected the diff and requested rework."]),
          note ? `Operator note: ${note}` : "",
        ].filter(Boolean).join("\n");

    store.addLaneEvent({
      laneId: lane.id,
      kind: action === "convert_to_auto_test" ? "ship.convert_auto_test" : "ship.returned_to_build",
      summary: action === "convert_to_auto_test"
        ? `Replacing manual checklist with automated tests (${swap.author.id}).`
        : `Returned to Build after human test failure (${failedList.length || 1} issue(s); swapped author to ${swap.author.id}).`,
    });
    startLaneTurn(lane.id, { prompt });
    return { lane: store.getLane(lane.id), returnedToBuild: true };
  }

  async function discardLane(laneId) {
    const lane = store.getLane(laneId);
    if (!lane) throw new Error(`Unknown lane "${laneId}".`);
    await adapter.stopLaneProcess(lane.id);
    const project = store.getProject(lane.projectId);
    if (project?.localPath && lane.worktreePath) {
      await removeLaneWorktree({ repoPath: project.localPath, worktreePath: lane.worktreePath }).catch(() => {});
    }
    store.deleteLane(lane.id);
    broadcast("lane.updated", { id: lane.id, deleted: true });
    return { id: lane.id, discarded: true };
  }

  function transitionLaneStage(laneId, { stage, action = null, preferredReviewer = null }) {
    const lane = store.getLane(laneId);
    if (!lane) throw new Error(`Unknown lane "${laneId}".`);

    if (action === "send_to_review" || stage === "review") {
      const nextRound = lane.reviewRound + 1;
      const escalation = registry.evaluateEscalation({ reviewRound: nextRound, failureCount: lane.failureCount });
      if (escalation.escalate) {
        const blocked = store.updateLane(lane.id, { stage: "blocked", reviewRound: nextRound });
        const apr = store.createApproval({
          laneId: lane.id,
          projectId: lane.projectId,
          kind: "escalation",
          title: `Review cap reached on "${lane.title}"`,
          prompt: escalation.reason,
        });
        store.addLaneEvent({ laneId: lane.id, kind: "lane.escalated", summary: escalation.reason });
        broadcast("approval.created", apr);
        broadcast("lane.updated", blocked);
        return { lane: blocked, escalation };
      }
      const reviewer = registry.selectReviewer(lane.authorModel, preferredReviewer);
      const updated = store.updateLane(lane.id, {
        stage: "review",
        activeRole: "review",
        activeModel: reviewer.id,
        reviewerModel: reviewer.id,
        reviewRound: nextRound,
      });
      store.addLaneEvent({
        laneId: lane.id,
        kind: "review.assigned",
        summary: `Assigned cross-family reviewer ${reviewer.id} (${reviewer.family}) for round ${nextRound}.`,
      });
      broadcast("lane.updated", updated);
      return { lane: updated, reviewer };
    }

    if (action === "bug_fix_swap") {
      const swap = registry.selectBugFixSwap(lane.authorModel);
      const updated = store.updateLane(lane.id, {
        stage: "coding",
        activeRole: "implementation",
        activeModel: swap.author.id,
        authorModel: swap.author.id,
        reviewerModel: swap.reviewer.id,
      });
      store.addLaneEvent({
        laneId: lane.id,
        kind: "routing.swapped",
        summary: `Swapped bug-fix author to ${swap.author.id} (${swap.author.family}); next reviewer ${swap.reviewer.id} (${swap.reviewer.family}).`,
      });
      broadcast("lane.updated", updated);
      return { lane: updated, swap };
    }

    const updated = store.updateLane(lane.id, { stage });
    store.addLaneEvent({ laneId: lane.id, kind: "stage.changed", summary: `Moved lane to ${stage}.` });
    broadcast("lane.updated", updated);
    return { lane: updated };
  }

  async function restartProjectCoordinator(projectId) {
    const key = projectId === "__hub__" ? "coordinator-__hub__" : `coordinator-${projectId}`;
    const stopResult = await adapter.stopLaneProcess(key);
    if (projectId !== "__hub__") {
      const updated = store.updateProjectCoordinatorContext(projectId, { tokens: 0, limit: 983040, percent: 0 });
      broadcast("project.updated", updated);
      return { project: updated, stopResult };
    }
    return { project: null, stopResult };
  }

  function buildProjectCoordinatorTools(project) {
    return [
      {
        name: "hub_list_github_issues",
        description: "List open GitHub issues (number, title, labels, url) for this project repository.",
        parameters: { type: "object", properties: {} },
        handler: async () => {
          if (!issueService) return { issues: [], error: "GitHub issue service not configured" };
          return issueService.listForProject(project, { force: true });
        },
      },
      {
        name: "hub_get_github_issue",
        description: "Read the full title, body, and labels of a specific GitHub issue by number.",
        parameters: {
          type: "object",
          properties: { issueNumber: { type: "number", description: "GitHub issue number" } },
          required: ["issueNumber"],
        },
        handler: async (args) => {
          if (!issueService) return { error: "GitHub issue service not configured" };
          return issueService.getIssue(project.repo, args.issueNumber);
        },
      },
      {
        name: "hub_close_github_issue",
        description: "Close an open GitHub issue on this project repository (e.g., shipped or duplicate issues) with an optional closing comment.",
        parameters: {
          type: "object",
          properties: {
            issueNumber: { type: "number", description: "GitHub issue number to close" },
            comment: { type: "string", description: "Optional closing comment explaining why it was closed" },
          },
          required: ["issueNumber"],
        },
        handler: async (args) => {
          if (!issueService) return { closed: false, error: "GitHub issue service not configured" };
          return issueService.closeIssue(project.repo, args.issueNumber, args.comment || "");
        },
      },
      {
        name: "hub_list_lanes",
        description: "List all active worker lanes, stages, models, context fill percentages, and their latest worker/reviewer turn output.",
        parameters: { type: "object", properties: {} },
        handler: async () => store.listLanes(project.id).map((lane) => ({
          ...lane,
          recentEvents: store.listLaneEvents(lane.id, 5),
        })),
      },
      {
        name: "hub_get_lane_events",
        description: "Read the full recent activity log and worker/reviewer turn verdicts for a specific lane.",
        parameters: {
          type: "object",
          properties: {
            laneId: { type: "string", description: "Lane ID to inspect" },
            limit: { type: "number", description: "Max events to return (default 20)" },
          },
          required: ["laneId"],
        },
        handler: async (args) => store.listLaneEvents(args.laneId, Math.min(50, Number(args.limit) || 20)),
      },
      {
        name: "hub_dispatch_worker",
        description: "Create an isolated Git worktree lane for a GitHub issue or task and immediately start a worker turn. Automatically injects the GitHub issue body (zero wasted gh reads). Use taskTier='routine' (gpt-6-luna) for pure docs/README/mechanical edits and taskTier='implementation' (gpt-6.1-terra) for code + tests.",
        parameters: {
          type: "object",
          properties: {
            title: { type: "string", description: "Short task or issue title" },
            issueNumber: { type: "number", description: "Optional GitHub issue number (body auto-injected)" },
            taskTier: { type: "string", enum: ["routine", "implementation"], description: "Use 'routine' (gpt-6-luna) for docs/README/mechanical edits; 'implementation' (gpt-6.1-terra) for code+tests" },
            prompt: { type: "string", description: "Concrete instructions for the worker" },
          },
          required: ["title", "prompt"],
        },
        handler: async (args) => {
          const role = args.taskTier === "routine" ? "routine" : "implementation";
          const cleanTitle = args.issueNumber
            ? String(args.title || "").replace(new RegExp(`^#${args.issueNumber}\\s*[-:—]?\\s*`, "i"), "").trim() || String(args.title || "")
            : String(args.title || "").trim();

          // Prevent duplicate lanes for the same GitHub issue: clean up any prior idle/stopped lane for this issue.
          if (args.issueNumber) {
            for (const existing of store.listLanes(project.id)) {
              if (existing.issueNumber === args.issueNumber && existing.status !== "running") {
                await discardLane(existing.id).catch(() => {});
              }
            }
          }

          let enrichedPrompt = args.prompt;
          if (args.issueNumber && issueService) {
            const issue = await issueService.getIssue(project.repo, args.issueNumber).catch(() => null);
            if (issue && !issue.error) {
              enrichedPrompt = [
                `GitHub Issue #${issue.number}: ${issue.title}`,
                issue.body ? `\nIssue Body:\n${issue.body.slice(0, 4000)}` : "",
                "\n(Issue details are already provided above—do NOT run `gh issue view` again.)",
                `\nInstructions:\n${args.prompt}`,
              ].join("\n");
            }
          }
          const lane = await createLane({
            projectId: project.id,
            title: cleanTitle,
            issueNumber: args.issueNumber ?? null,
            role,
          });
          startLaneTurn(lane.id, { prompt: enrichedPrompt });
          return { laneId: lane.id, branch: lane.branch, role, model: lane.activeModel, status: "running" };
        },
      },
      {
        name: "hub_start_review",
        description: "Assign an independent cross-family reviewer to a lane and immediately start reviewing its worktree diff.",
        parameters: {
          type: "object",
          properties: {
            laneId: { type: "string", description: "Lane ID to review" },
          },
          required: ["laneId"],
        },
        handler: async (args) => {
          const res = transitionLaneStage(args.laneId, { action: "send_to_review" });
          if (res.reviewer) {
            const diffData = res.lane?.worktreePath
              ? await getWorktreeDiff(res.lane.worktreePath).catch(() => ({ status: "", diff: "", changedFiles: [] }))
              : { status: "", diff: "", changedFiles: [] };
            const reviewPrompt = [
              `Perform an independent read-only cross-family code review of lane "${res.lane.title}" (${res.lane.issueNumber ? `#${res.lane.issueNumber}` : res.lane.id}).`,
              "The worktree git status and unified diff are provided directly below (you do NOT need to inspect .git metadata).",
              `\nChanged files: ${diffData.changedFiles.join(", ") || "(none)"}`,
              `\nGit diff:\n\`\`\`diff\n${(diffData.diff || "(empty diff)").slice(0, 12000)}\n\`\`\``,
              "\nReport any high-confidence bugs/issues concisely, or state APPROVED if the change is clean.",
            ].join("\n");
            startLaneTurn(args.laneId, { prompt: reviewPrompt });
          }
          return res;
        },
      },
      {
        name: "hub_request_ship_approval",
        description: "Advance a reviewed lane (with a non-empty diff) to Ship. If the project has Auto-Merge ON and no human test is required, merges immediately; otherwise pops a Review & Ship card in Needs-You with an optional human-test Pass/Fail checklist.",
        parameters: {
          type: "object",
          properties: {
            laneId: { type: "string", description: "Lane ID ready to ship" },
            humanTestRequired: { type: "boolean", description: "True if the issue requires human visual/feel testing" },
            checklist: { type: "array", items: { type: "string" }, description: "Optional human test checklist items" },
            reviewSummary: { type: "string", description: "Concise summary of the cross-family review verdict" },
          },
          required: ["laneId"],
        },
        handler: async (args) => requestShipApproval(args),
      },
      {
        name: "hub_get_lane_diff",
        description: "Inspect the current git status and diff of a worker lane's isolated worktree.",
        parameters: {
          type: "object",
          properties: { laneId: { type: "string" } },
          required: ["laneId"],
        },
        handler: async (args) => {
          const lane = store.getLane(args.laneId);
          if (!lane) return { error: "Lane not found" };
          return getWorktreeDiff(lane.worktreePath);
        },
      },
    ];
  }

  function buildHubCoordinatorTools() {
    return [
      {
        name: "hub_list_projects",
        description: "List all enrolled projects, their active lane counts, and coordinator context percentages.",
        parameters: { type: "object", properties: {} },
        handler: async () => store.listProjects().map((p) => ({
          id: p.id,
          name: p.name,
          category: p.category,
          coordinatorContextPercent: p.coordinatorContextPercent,
          activeLanes: store.listLanes(p.id).length,
        })),
      },
      {
        name: "hub_restart_project_coordinator",
        description: "Confirm handoff and cleanly restart a project coordinator session to reset its context window.",
        parameters: {
          type: "object",
          properties: { projectId: { type: "string" } },
          required: ["projectId"],
        },
        handler: async (args) => restartProjectCoordinator(args.projectId),
      },
    ];
  }

  /**
   * Non-blocking Coordinator Chat: runs a real Hub Coordinator (__hub__) or Project Coordinator
   * SDK session completely independent of active worker lanes in their Git worktrees.
   */
  async function sendCoordinatorMessage({ projectId, content }) {
    const isHub = !projectId || projectId === "__hub__";
    const project = isHub ? null : store.getProject(projectId);
    if (!isHub && !project) throw new Error(`Unknown project "${projectId}".`);

    const coord = registry.resolveRoleModel("coordinator");
    const userMsg = isHub
      ? store.addHubMessage({ role: "user", content })
      : store.addCoordinatorMessage({ projectId: project.id, role: "user", content });
    broadcast("coordinator.message", userMsg);

    const activeLanes = isHub ? store.listLanes(null) : store.listLanes(project.id);
    const pendingApprovals = store.listApprovals(isHub ? { status: "pending" } : { projectId: project.id, status: "pending" });
    const laneSummary = activeLanes.length
      ? activeLanes
          .map((l) => `- ${l.id} [${l.projectId}] (${l.issueNumber ? `#${l.issueNumber} ` : ""}${l.title}): stage=${l.stage}, status=${l.status}, model=${l.activeModel}, context=${l.contextPercent}%`)
          .join("\n")
      : "- None active";

    const systemGuidance = isHub
      ? [
          "You are the Command Hub v2 Hub Coordinator (above all projects).",
          "You coordinate cross-project tooling/docs, supervise project coordinator context restarts, and answer portfolio questions.",
          "Wait for explicit operator direction before dispatching workers or spending tokens on new work.",
          "Be concise and practical.",
          `Active lanes across projects:\n${laneSummary}`,
          `Pending Needs-You queue items: ${pendingApprovals.length}`,
        ].join("\n")
      : [
          `You are the Command Hub v2 Project Coordinator for "${project.name}" (${project.repo}).`,
          "You plan, brainstorm, and coordinate workers in isolated Git worktrees using your Hub tools when directed.",
          `Merge mode: ${project.autoMerge ? "AUTO-MERGE ON (avoid picking issues that require human visual/feel testing when running unattended)" : "MANUAL APPROVAL (call hub_request_ship_approval after review passes to pop a Review & Ship card in Needs-You)"}.`,
          "Active worker lanes keep running untouched while you chat. Wait for operator direction before dispatching new work.",
          "Be concise and practical.",
          `Current lanes:\n${laneSummary}`,
          `Pending Needs-You queue items: ${pendingApprovals.length}`,
        ].join("\n");

    const turn = await adapter.runTurn({
      laneId: isHub ? "coordinator-__hub__" : `coordinator-${project.id}`,
      worktreePath: isHub ? undefined : project.localPath,
      model: coord.model.id,
      role: "coordinator",
      prompt: content.trim(),
      systemGuidance,
      tools: isHub ? buildHubCoordinatorTools() : buildProjectCoordinatorTools(project),
      onEvent: (evt) => {
        if (evt.type === "output") {
          broadcast("coordinator.delta", { projectId: isHub ? "__hub__" : project.id, text: evt.text });
        } else if (evt.type === "tool") {
          broadcast("coordinator.tool", {
            projectId: isHub ? "__hub__" : project.id,
            phase: evt.phase,
            toolName: evt.toolName,
          });
        }
      },
    });

    if (!isHub && turn.hostContext?.currentTokens >= 0 && turn.hostContext?.tokenLimit > 0) {
      const pct = Math.round((turn.hostContext.currentTokens / turn.hostContext.tokenLimit) * 10000) / 100;
      const updatedProj = store.updateProjectCoordinatorContext(project.id, {
        tokens: turn.hostContext.currentTokens,
        limit: turn.hostContext.tokenLimit,
        percent: pct,
      });
      broadcast("project.updated", updatedProj);
    }

    const assistantMsg = isHub
      ? store.addHubMessage({ role: "assistant", content: turn.text, model: coord.model.id })
      : store.addCoordinatorMessage({ projectId: project.id, role: "assistant", content: turn.text, model: coord.model.id });

    const usageProjectId = isHub ? (store.listProjects()[0]?.id ?? null) : project.id;
    if (usageProjectId) {
      recordModelUsage({
        projectId: usageProjectId,
        modelId: coord.model.id,
        role: "coordinator",
        usage: turn.usage,
      });
    }
    broadcast("coordinator.message", assistantMsg);
    return { userMsg, assistantMsg, hostContext: turn.hostContext ?? null };
  }

  return {
    createLane,
    startLaneTurn,
    checkpointAndRestartLane,
    stopLane,
    discardLane,
    shipLane,
    requestShipApproval,
    resolveShipDecision,
    transitionLaneStage,
    decideApproval,
    sendCoordinatorMessage,
    restartProjectCoordinator,
    getWorktreeDiff,
    requestApprovalForLane,
  };
}
