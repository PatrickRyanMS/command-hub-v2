import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { classifyWorktreePath, createCopilotSdkAdapter, hasShellChainingOrEval, isSafeAutonomousShell } from "../src/runner/copilot-sdk-adapter.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

describe("Autonomous Worktree Shell Policy", () => {
  it("auto-rejects malformed paths while routing clean outside-worktree paths to Needs-You", () => {
    const wt = "C:\\repo\\.local-preview\\worktrees\\hub-world\\lane-123";
    assert.equal(classifyWorktreePath(wt, "src/index.mjs").status, "inside");
    assert.equal(classifyWorktreePath(wt, "C:\\Users\\patricr\\sourceControl\\github\testbed?").status, "malformed");
    assert.equal(classifyWorktreePath(wt, "C:\\Users\\patricr\\AppData\\Roaming\\Elgato\\StreamDeck\\Plugins").status, "outside");
  });

  it("allows safe standalone git, test, build, and inspection commands", () => {
    assert.equal(isSafeAutonomousShell("git status --short"), true);
    assert.equal(isSafeAutonomousShell("node --test tests/card-store.test.mjs"), true);
    assert.equal(isSafeAutonomousShell("node --version"), true);
    assert.equal(isSafeAutonomousShell("Get-Command cargo, rustc -ErrorAction SilentlyContinue"), true);
    assert.equal(isSafeAutonomousShell("npm run build"), true);
    assert.equal(isSafeAutonomousShell("node scripts\\build-web.mjs"), true);
    assert.equal(isSafeAutonomousShell("git check-ignore dist\\index.html"), true);
    assert.equal(isSafeAutonomousShell("gh issue view 147 --json title,body --repo PatrickRyanMS/hub-world"), true);
  });

  it("rejects piped/chained shell commands and inline evals so workers split them cleanly", () => {
    assert.equal(hasShellChainingOrEval("git status --short; Get-ChildItem -Force | Select-Object Name"), true);
    assert.equal(isSafeAutonomousShell("git status --short; Get-ChildItem -Force | Select-Object Name"), false);
    assert.equal(hasShellChainingOrEval("python -c \"import sys; print(sys.version)\""), true);
    assert.equal(isSafeAutonomousShell("node -e \"console.log(1)\""), false);
  });

  it("blocks consequential push, install, network, and destructive commands", () => {
    assert.equal(isSafeAutonomousShell("git push origin main"), false);
    assert.equal(isSafeAutonomousShell("npm install lodash"), false);
    assert.equal(isSafeAutonomousShell("node scripts/../evil.mjs"), false);
    assert.equal(isSafeAutonomousShell("rm -rf src"), false);
    assert.equal(isSafeAutonomousShell("git reset --hard HEAD~1"), false);
    assert.equal(isSafeAutonomousShell("curl https://example.com"), false);
  });

  it("pauses turn inactivity timeout while waiting for human approval in Needs-You", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "chv2-timeout-"));
    try {
      let permissionHandler = null;
      const listeners = new Set();
      const adapter = createCopilotSdkAdapter({
        stateRoot: tmp,
        turnTimeoutMs: 60,
        createClient: () => ({
          async start() {},
          async stop() {},
          async createSession(cfg) {
            permissionHandler = cfg.onPermissionRequest;
            return {
              sessionId: "sess-test-1",
              on(fn) {
                listeners.add(fn);
                return () => listeners.delete(fn);
              },
              async send() {
                const msgId = "m-1";
                setTimeout(async () => {
                  for (const fn of listeners) fn({ type: "user.message", data: { messageId: msgId } });
                  await permissionHandler({ kind: "shell", fullCommandText: "npm ci" });
                  for (const fn of listeners) fn({ type: "assistant.message", data: { originatingMessageId: msgId, content: "Installed and passed." } });
                  for (const fn of listeners) fn({ type: "session.idle", data: {} });
                }, 5);
                return msgId;
              },
              async disconnect() {},
            };
          },
        }),
      });
      const res = await adapter.runTurn({
        laneId: "lane-pause-test",
        worktreePath: tmp,
        model: "gpt-6.1-terra",
        role: "implementation",
        prompt: "Run tests",
        requestApproval: async () => {
          // Wait 2x longer than turnTimeoutMs while paused for human approval
          await new Promise((r) => setTimeout(r, 140));
          return { status: "approved" };
        },
      });
      assert.equal(res.text, "Installed and passed.");
      await adapter.closeAll();
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("Keyed DOM Reconciliation & Animation Contracts", () => {
  const appSource = readFileSync(resolve("src/ui/app.mjs"), "utf8");
  const cssSource = readFileSync(resolve("src/ui/styles.css"), "utf8");

  it("preserves existing SVG lane nodes via keyed data-lane-key reconciliation instead of nuking innerHTML", () => {
    assert.match(appSource, /svg\.dataset\.viewKey !== viewKey/);
    assert.match(appSource, /lanesLayer\.querySelector\(`\[data-lane-key=/);
    assert.match(appSource, /g\.style\.transform = `translateY\(\$\{row\.y\}px\)`/);
    assert.match(cssSource, /\.lane-row-group\s*\{[^}]*transition:\s*transform\s+320ms/);
  });

  it("preserves existing Action Dock cards via keyed data-dock-card reconciliation", () => {
    assert.match(appSource, /track\.querySelector\(`\[data-dock-card=/);
    assert.match(cssSource, /\.action-dock\.dock-empty\s*\{[^}]*max-height:\s*0/);
  });

  it("uses userSpaceOnUse on Hub-to-Project spline gradients so horizontal 1-project splines render", () => {
    assert.match(appSource, /gradientUnits="userSpaceOnUse"/);
  });

  it("choreographs symmetric 6-beat lane hydration and dehydration with non-scaling ring stroke", () => {
    assert.match(appSource, /function hydrateLaneRow\(/);
    assert.match(appSource, /function dehydrateLaneRow\(/);
    assert.match(cssSource, /vector-effect:\s*non-scaling-stroke/);
    assert.match(cssSource, /\.lane-row-group\.hydrating-init \.lane-ring-geometry\s*\{[^}]*scale\(0\.01\)/);
    assert.match(cssSource, /\.lane-row-group\.hydrating-init \.lane-card-shell\s*\{[^}]*scaleX\(0\)/);
    assert.match(cssSource, /\.lane-row-group\.dehydrating \.lane-card-content\s*\{[^}]*opacity:\s*0/);
    assert.match(cssSource, /\.lane-row-group\.dehydrating \.lane-card-shell\s*\{[^}]*scaleX\(0\)/);
    assert.match(cssSource, /\.lane-row-group\.dehydrating \.lane-ring-geometry\s*\{[^}]*scale\(0\.01\)/);
    assert.match(cssSource, /\.spline-hydrating\s*\{/);
    assert.match(cssSource, /\.spline-retracting\s*\{/);
  });

  it("cross-fades 4-stage pipeline colors in place without restarting card pulse or worker pulse animations", () => {
    assert.match(appSource, /stepColors:\s*\["#4F8FF7",\s*"#FFB703",\s*"#B07CFF",\s*"#76D947"\]/);
    assert.match(appSource, /const cardPulseKey = !isNew && !isHydrating && isRunning && !pendingApr \? String\(agentX\) : ""/);
    assert.match(appSource, /const phaseWaveKey = `\$\{phaseLabel\}:\$\{isRunning && !pendingApr\}`/);
    assert.match(appSource, /contentGroup\.dataset\.stepCount !== stepCountKey/);
    assert.match(cssSource, /\.lane-ring-arc\s*\{[^}]*transition:\s*stroke\s+420ms/);
    assert.match(cssSource, /#layer-splines path\s*\{[^}]*transition:\s*stroke\s+420ms/);
    assert.match(cssSource, /\.agent-card-pulse\s*\{[^}]*transition:\s*stroke\s+420ms/);
    assert.match(cssSource, /\.worker-pulse\s*\{[^}]*transition:\s*fill\s+420ms/);
  });
});
