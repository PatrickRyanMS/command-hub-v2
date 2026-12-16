import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { classifyWorktreePath, hasShellChainingOrEval, isSafeAutonomousShell } from "../src/runner/copilot-sdk-adapter.mjs";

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
});
