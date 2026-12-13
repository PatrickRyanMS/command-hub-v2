import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isSafeAutonomousShell } from "../src/runner/copilot-sdk-adapter.mjs";

describe("Autonomous Worktree Shell Policy", () => {
  it("allows safe read-only git, test, and PowerShell inspection pipes", () => {
    assert.equal(isSafeAutonomousShell("git status --short"), true);
    assert.equal(isSafeAutonomousShell("git status --short; Get-ChildItem -Force | Select-Object Name,Mode"), true);
    assert.equal(isSafeAutonomousShell("node --test tests/card-store.test.mjs"), true);
    assert.equal(isSafeAutonomousShell("gh issue view 147 --json title,body --repo PatrickRyanMS/hub-world"), true);
  });

  it("blocks consequential push, install, network, and destructive commands", () => {
    assert.equal(isSafeAutonomousShell("git push origin main"), false);
    assert.equal(isSafeAutonomousShell("npm install lodash"), false);
    assert.equal(isSafeAutonomousShell("rm -rf src"), false);
    assert.equal(isSafeAutonomousShell("git reset --hard HEAD~1"), false);
    assert.equal(isSafeAutonomousShell("curl https://example.com"), false);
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

  it("choreographs 4-beat lane dehydration (card collapse -> inner spline -> ring scale(0) -> outer spline retract)", () => {
    assert.match(appSource, /function dehydrateLaneRow\(/);
    assert.match(cssSource, /\.lane-row-group\.dehydrating \.lane-agent-card\s*\{[^}]*scaleX\(0\)/);
    assert.match(cssSource, /\.lane-row-group\.dehydrating \.lane-issue-ring-wrap\s*\{[^}]*scale\(0\)/);
    assert.match(cssSource, /\.spline-retracting\s*\{/);
  });
});
