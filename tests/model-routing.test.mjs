import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { loadModelRoutingConfig } from "../src/hub/model-routing.mjs";

describe("Model Routing Registry (config-driven)", () => {
  const registry = loadModelRoutingConfig();

  it("resolves default models for each role from config/model-routing.json", () => {
    assert.equal(registry.resolveRoleModel("coordinator").model.id, "gemini-4-neon");
    assert.equal(registry.resolveRoleModel("implementation").model.id, "gpt-6.1-terra");
    assert.equal(registry.resolveRoleModel("review").model.id, "mai-code-2-flash");
    assert.equal(registry.resolveRoleModel("routine").model.id, "gpt-6-luna");
    assert.equal(registry.resolveRoleModel("audit").model.id, "gemini-4-carbon");
  });

  it("enforces cross-family review and rejects same-family reviewers", () => {
    const reviewerForGpt = registry.selectReviewer("gpt-6.1-terra");
    assert.notEqual(reviewerForGpt.family, "gpt");

    const reviewerForMai = registry.selectReviewer("mai-code-2");
    assert.notEqual(reviewerForMai.family, "mai");

    assert.throws(
      () => registry.selectReviewer("gpt-6.1-terra", "gpt-6.1-terra"),
      /Cross-family review required/,
    );
  });

  it("swaps families on confirmed bug fixes and picks a cross-family reviewer", () => {
    const swap = registry.selectBugFixSwap("gpt-6.1-terra");
    assert.notEqual(swap.author.family, "gpt");
    assert.notEqual(swap.reviewer.family, swap.author.family);
  });

  it("enforces 3-round review cap and 2-failure escalation ladder (raise effort first, then promote tier)", () => {
    assert.equal(registry.evaluateEscalation({ reviewRound: 2, failureCount: 1 }).escalate, false);
    const reviewCap = registry.evaluateEscalation({ reviewRound: 3, failureCount: 0 });
    assert.equal(reviewCap.escalate, true);
    assert.equal(reviewCap.recommendedRole, "audit");

    // 2nd failure at medium effort -> Step 1: raise effort to high on same model
    const step1 = registry.evaluateEscalation({ failureCount: 2, currentRole: "routine", currentEffort: "medium" });
    assert.equal(step1.escalate, true);
    assert.equal(step1.action, "raise_effort");
    assert.equal(step1.recommendedEffort, "high");
    assert.equal(step1.recommendedModel, "gpt-6-luna");

    // 3rd failure after high effort -> Step 2: promote routine -> implementation (gpt-6.1-terra)
    const step2 = registry.evaluateEscalation({ failureCount: 3, currentRole: "routine", currentEffort: "high" });
    assert.equal(step2.escalate, true);
    assert.equal(step2.action, "promote_tier");
    assert.equal(step2.recommendedRole, "implementation");
    assert.equal(step2.recommendedModel, "gpt-6.1-terra");

    // Implementation still failing at high effort -> promote to audit (gemini-4-carbon)
    const step3 = registry.evaluateEscalation({ failureCount: 3, currentRole: "implementation", currentEffort: "high" });
    assert.equal(step3.action, "promote_tier");
    assert.equal(step3.recommendedModel, "gemini-4-carbon");
  });

  it("blocks retired models", () => {
    for (const retired of ["gpt-5.6-terra", "gemini-4-argon", "gemini-3.8-flash"]) {
      assert.throws(() => registry.getModel(retired), /retired/i);
    }
  });
});
