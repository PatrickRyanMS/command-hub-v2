import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULT_CONFIG_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "config",
  "model-routing.json",
);

export function loadModelRoutingConfig(configPath = DEFAULT_CONFIG_PATH) {
  const raw = JSON.parse(readFileSync(configPath, "utf8"));
  return createModelRegistry(raw);
}

export function createModelRegistry(config) {
  if (!config || typeof config !== "object" || !config.models || !config.roles) {
    throw new Error("Invalid model-routing configuration: missing models or roles.");
  }

  const retired = new Set(Array.isArray(config.retiredModels) ? config.retiredModels : []);
  const policies = {
    requireCrossFamilyReview: true,
    swapFamiliesOnBugFix: true,
    maxReviewRounds: 3,
    escalateAfterFailures: 2,
    contextWarnPercent: 60,
    contextStopPercent: 70,
    maxHandoffBytes: 4096,
    ...(config.policies || {}),
  };

  function assertNotRetired(modelId) {
    if (retired.has(modelId)) {
      throw new Error(`Model "${modelId}" is retired and cannot be used. Update config/model-routing.json to choose an active model.`);
    }
  }

  function getModel(modelId) {
    assertNotRetired(modelId);
    const meta = config.models[modelId];
    if (!meta) {
      throw new Error(`Unknown model "${modelId}". Add it to config/model-routing.json before routing to it.`);
    }
    return { id: modelId, ...meta };
  }

  function getRole(roleName) {
    const role = config.roles[roleName];
    if (!role || !Array.isArray(role.models) || role.models.length === 0) {
      throw new Error(`Unknown or empty role "${roleName}" in model-routing.json.`);
    }
    return role;
  }

  function resolveRoleModel(roleName, preferredModelId = null) {
    const role = getRole(roleName);
    const chosenId = preferredModelId ?? role.models[0];
    assertNotRetired(chosenId);
    if (!role.models.includes(chosenId)) {
      throw new Error(
        `Model "${chosenId}" is not approved for role "${roleName}" (approved: ${role.models.join(", ")}).`,
      );
    }
    const model = getModel(chosenId);
    const toolProfile = config.toolProfiles?.[role.toolProfile] ?? null;
    return { role: roleName, label: role.label, toolProfileName: role.toolProfile, toolProfile, model };
  }

  function selectReviewer(authorModelId, preferredReviewerId = null) {
    const author = getModel(authorModelId);
    const reviewRole = getRole("review");
    if (preferredReviewerId) {
      const reviewer = resolveRoleModel("review", preferredReviewerId).model;
      if (policies.requireCrossFamilyReview && reviewer.family === author.family) {
        throw new Error(
          `Cross-family review required: author "${author.id}" (${author.family}) cannot be reviewed by "${reviewer.id}" (${reviewer.family}).`,
        );
      }
      return reviewer;
    }
    for (const candidateId of reviewRole.models) {
      if (retired.has(candidateId)) continue;
      const candidate = getModel(candidateId);
      if (!policies.requireCrossFamilyReview || candidate.family !== author.family) {
        return candidate;
      }
    }
    throw new Error(`No cross-family reviewer available for author "${author.id}" (${author.family}).`);
  }

  function selectBugFixSwap(previousAuthorId) {
    const prev = getModel(previousAuthorId);
    const implRole = getRole("implementation");
    let nextAuthor = null;
    for (const candidateId of implRole.models) {
      if (retired.has(candidateId)) continue;
      const candidate = getModel(candidateId);
      if (!policies.swapFamiliesOnBugFix || candidate.family !== prev.family) {
        nextAuthor = candidate;
        break;
      }
    }
    if (!nextAuthor) {
      throw new Error(`No alternate-family implementation model available to swap from "${prev.id}" (${prev.family}).`);
    }
    const nextReviewer = selectReviewer(nextAuthor.id);
    return { author: nextAuthor, reviewer: nextReviewer };
  }

  const TIER_PROMOTION = {
    routine: "implementation",
    clarity: "implementation",
    implementation: "audit",
    review: "audit",
    audit: "audit",
  };

  function evaluateEscalation({ reviewRound = 0, failureCount = 0, currentRole = "implementation", currentEffort = "medium" } = {}) {
    if (failureCount >= policies.escalateAfterFailures) {
      // Step 1 on 2nd consecutive failure: raise effort medium -> high before paying for a higher model tier.
      if (currentEffort !== (policies.elevatedEffort || "high") && failureCount === policies.escalateAfterFailures) {
        const current = resolveRoleModel(currentRole);
        return {
          escalate: true,
          action: "raise_effort",
          recommendedEffort: policies.elevatedEffort || "high",
          recommendedRole: currentRole,
          recommendedModel: current.model.id,
          reason: `Reached ${failureCount} consecutive failures on ${current.model.id} (${currentEffort}). Step 1: raising reasoning effort to ${policies.elevatedEffort || "high"} before promoting model tier.`,
        };
      }
      // Step 2 if still failing after high effort: promote to next model tier and flag the operator early.
      const nextRole = TIER_PROMOTION[currentRole] || "audit";
      const promoted = resolveRoleModel(nextRole);
      return {
        escalate: true,
        action: "promote_tier",
        recommendedEffort: policies.elevatedEffort || "high",
        recommendedRole: nextRole,
        recommendedModel: promoted.model.id,
        reason: `Still failing after ${failureCount} attempts at high effort. Step 2: promoting ${currentRole} -> ${nextRole} (${promoted.model.id}) and flagging operator early.`,
      };
    }
    if (reviewRound >= policies.maxReviewRounds) {
      const audit = resolveRoleModel("audit");
      return {
        escalate: true,
        action: "review_cap",
        recommendedEffort: policies.elevatedEffort || "high",
        recommendedRole: "audit",
        recommendedModel: audit.model.id,
        reason: `Reached ${reviewRound} review rounds (cap ${policies.maxReviewRounds}). Escalate to human / ${audit.model.id}.`,
      };
    }
    return { escalate: false, action: null, reason: null, recommendedRole: null, recommendedModel: null, recommendedEffort: currentEffort };
  }

  function estimateCostUsd(modelId, { inputTokens = 0, outputTokens = 0, cacheReadTokens = 0, cacheWriteTokens = 0 } = {}) {
    const meta = config.models[modelId];
    if (!meta?.pricingPerMillion) return 0;
    const p = meta.pricingPerMillion;
    const usd =
      (Math.max(0, inputTokens) / 1_000_000) * (p.input ?? 0) +
      (Math.max(0, outputTokens) / 1_000_000) * (p.output ?? 0) +
      (Math.max(0, cacheReadTokens) / 1_000_000) * (p.cacheRead ?? 0) +
      (Math.max(0, cacheWriteTokens) / 1_000_000) * (p.cacheWrite ?? 0);
    return Math.round(usd * 1_000_000) / 1_000_000;
  }

  function snapshot() {
    return {
      version: config.version ?? 1,
      budgets: config.budgets ?? {},
      policies,
      retiredModels: [...retired],
      toolProfiles: config.toolProfiles ?? {},
      models: config.models,
      roles: config.roles,
    };
  }

  return {
    policies,
    budgets: config.budgets ?? {},
    getModel,
    getRole,
    resolveRoleModel,
    selectReviewer,
    selectBugFixSwap,
    evaluateEscalation,
    estimateCostUsd,
    snapshot,
  };
}
