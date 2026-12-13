import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildHandoffNote,
  evaluateContextReading,
  MAX_HANDOFF_BYTES,
  verifyHandoffAck,
} from "../src/hub/context-guard.mjs";
import { createHubStore } from "../src/hub/store.mjs";
import { buildSpendSummary } from "../src/hub/spend.mjs";

describe("Context Protection & Handoff Guard", () => {
  it("classifies <60% healthy, 60% warning, and 70% latched stop", () => {
    const ok = evaluateContextReading({ currentTokens: 100_000, tokenLimit: 256_000 });
    assert.equal(ok.status, "healthy");
    assert.equal(ok.warning, false);
    assert.equal(ok.stopped, false);

    const warn = evaluateContextReading({ currentTokens: 155_000, tokenLimit: 256_000 });
    assert.equal(warn.status, "warning");
    assert.equal(warn.warning, true);
    assert.equal(warn.stopped, false);

    const stop = evaluateContextReading({ currentTokens: 180_000, tokenLimit: 256_000 });
    assert.equal(stop.status, "stopped");
    assert.equal(stop.stopped, true);
  });

  it("bounds handoff notes to 4 KiB and enforces exact SHA-256 digest acknowledgement", () => {
    const huge = "x".repeat(10_000);
    const handoff = buildHandoffNote({ laneId: "lane-1", sourceSessionId: "sess-a", summary: huge });
    assert.ok(handoff.bytes <= MAX_HANDOFF_BYTES);
    assert.match(handoff.digest, /^[a-f0-9]{64}$/);
    assert.equal(verifyHandoffAck(handoff.digest, handoff.digest), true);
    assert.throws(() => verifyHandoffAck(handoff.digest, "0".repeat(64)), /digest mismatch/i);
  });
});

describe("Spend Tracker & Project Weekly Policy", () => {
  it("permanently excludes personal projects from weekly updates", () => {
    const store = createHubStore(":memory:");
    const personal = store.upsertProject({
      id: "personal-toy",
      name: "Personal Toy",
      repo: "PatrickRyanMS/personal-toy",
      localPath: "C:\\temp\\personal-toy",
      category: "personal",
      includeInWeekly: true,
    });
    assert.equal(personal.includeInWeekly, false);
    store.close();
  });

  it("computes MTD, rolling 30d, frontier-vs-worker split, and Stream Deck summary", () => {
    const store = createHubStore(":memory:");
    store.upsertProject({
      id: "hub-world",
      name: "hub-world",
      repo: "PatrickRyanMS/hub-world",
      localPath: "C:\\temp\\hub-world",
    });

    const now = new Date("2026-12-12T12:00:00.000Z");
    store.recordUsage({
      projectId: "hub-world",
      provider: "google",
      model: "gemini-4-neon",
      role: "coordinator",
      tier: "frontier",
      inputTokens: 100_000,
      outputTokens: 10_000,
      costUsd: 0.49,
      recordedAt: "2026-12-10T10:00:00.000Z",
    });
    store.recordUsage({
      projectId: "hub-world",
      provider: "openai",
      model: "gpt-6.1-terra",
      role: "implementation",
      tier: "worker",
      inputTokens: 200_000,
      outputTokens: 25_000,
      costUsd: 0.6,
      recordedAt: "2026-11-25T10:00:00.000Z", // in last 30d, prior month
    });

    const summary = buildSpendSummary(store, { microsoftMonthlyUsd: 4000 }, now);
    assert.equal(summary.mtd.costUsd, 0.49);
    assert.equal(summary.last30d.costUsd, 1.09);
    assert.equal(summary.streamDeck.mtdUsd, 0.49);
    assert.equal(summary.streamDeck.last30dUsd, 1.09);
    assert.equal(summary.mtd.frontierSharePercent, 100);
    store.close();
  });
});
