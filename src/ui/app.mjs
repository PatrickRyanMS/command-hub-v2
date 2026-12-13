const state = {
  csrfToken: "",
  projects: [],
  archivedProjects: [],
  activeProjectId: "__hub__",
  projectIssues: {},
  lanes: [],
  approvals: [],
  coordinatorMessages: [],
  routing: null,
  spend: null,
  spendByCategory: { work: null, personal: null },
  accountScope: "work",
  turns24h: { total: 0, failed: 0 },
  machines: [],
  previews: {},
  streamingReply: "",
  chatPending: false,
  chatActivity: "",
  optimisticUserMsg: null,
  inspectedLaneId: null,
  // Interactive pan & zoom state for the spline canvas
  pan: { x: 24, y: 20, scale: 1 },
  needsFit: true,
};

const PIPELINE_STEPS = ["plan", "build", "verify", "review", "ship"];
const STEP_LABELS = ["Plan", "Build", "Verify", "Review", "Ship"];

function normalizeStageIndex(stage) {
  const map = {
    plan: 0, triage: 0,
    build: 1, coding: 1,
    verify: 2, testing: 2,
    review: 3,
    ship: 4, ready_to_merge: 4, done: 4,
  };
  return map[stage] ?? 1;
}

const MODEL_COLORS = ["#479EF5", "#54B054", "#C084FC", "#F2B84B", "#2EC4B6", "#949494"];
const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const el = $("toast");
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { el.hidden = true; }, 3200);
}

async function api(path, { method = "GET", body = null } = {}) {
  const headers = { Accept: "application/json" };
  if (method !== "GET") {
    headers["Content-Type"] = "application/json";
    headers["X-CH-CSRF"] = state.csrfToken;
  }
  const res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function escapeHtml(text) {
  return String(text ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function fmtTokens(n) {
  const v = Number(n) || 0;
  if (v >= 1_000_000) return `${(v / 1_000_000).toFixed(2)}M`;
  if (v >= 1_000) return `${Math.round(v / 1_000)}k`;
  return String(v);
}

function projectState(project) {
  const projLanes = state.lanes.filter((l) => l.projectId === project.id);
  const pending = state.approvals.filter((a) => a.status === "pending" && a.projectId === project.id);
  if (pending.length > 0) return { kind: "needs_you", color: "#2EC4B6", dashed: true };
  if (projLanes.some((l) => l.stage === "blocked" || l.contextStopped)) return { kind: "blocked", color: "#F47067", dashed: false };
  if (projLanes.some((l) => l.status === "running" || l.status === "paused")) return { kind: "working", color: "#54B054", dashed: false };
  return { kind: "idle", color: "#444444", dashed: true, dotted: true };
}

function contextColor(pct) {
  if (pct >= 70) return "#F47067";
  if (pct >= 60) return "#F2B84B";
  return "#54B054";
}

function renderOrbitBadge(cx, cy, r, kind) {
  // Cleanly orbits OUTSIDE the ring (r + 13px) so it NEVER overlaps the ring or context arc!
  const angle = -Math.PI / 4; // top-right outside perimeter
  const bx = cx + Math.cos(angle) * (r + 13);
  const by = cy + Math.sin(angle) * (r + 13);
  if (kind === "needs_you") {
    return `<g aria-label="Needs You"><circle cx="${bx}" cy="${by}" r="9" fill="#0D2F30" stroke="#2EC4B6" stroke-width="1.6"/><text x="${bx}" y="${by + 3.5}" text-anchor="middle" fill="#70ECE0" font-size="11" font-weight="700">!</text></g>`;
  }
  if (kind === "working") {
    return `<g aria-label="Working"><polygon points="${bx},${by - 8} ${bx + 8},${by} ${bx},${by + 8} ${bx - 8},${by}" fill="#102B14" stroke="#54B054" stroke-width="1.6"/></g>`;
  }
  if (kind === "blocked") {
    return `<g aria-label="Blocked"><polygon points="${bx - 4},${by - 8} ${bx + 4},${by - 8} ${bx + 8},${by - 4} ${bx + 8},${by + 4} ${bx + 4},${by + 8} ${bx - 4},${by + 8} ${bx - 8},${by + 4} ${bx - 8},${by - 4}" fill="#3A1416" stroke="#F47067" stroke-width="1.6"/></g>`;
  }
  return `<g aria-label="Idle"><polygon points="${bx},${by - 6} ${bx + 6},${by + 5} ${bx - 6},${by + 5}" fill="#222222" stroke="#666666" stroke-width="1.4"/></g>`;
}

function renderProjectIcon(project, cx, cy) {
  // Render full-color project icons as sandboxed SVG data-URI images (zero script/XSS surface, never recolored by state).
  if (project.iconSvg && !/<script|on[a-z]+\s*=/i.test(project.iconSvg)) {
    const uri = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(project.iconSvg)}`;
    return `<image x="${cx - 16}" y="${cy - 16}" width="32" height="32" href="${uri}"/>`;
  }
  const palette = ["#2563EB", "#7C3AED", "#0D9488", "#D97706", "#DB2777"];
  const color = palette[Math.abs(project.id.split("").reduce((a, c) => a + c.charCodeAt(0), 0)) % palette.length];
  const abbr = (project.shortName || project.name).slice(0, 3).toUpperCase();
  return `<rect x="${cx - 14}" y="${cy - 14}" width="28" height="28" rx="6" fill="${color}"/><text x="${cx}" y="${cy + 4}" text-anchor="middle" fill="#FFFFFF" font-size="10" font-weight="700">${escapeHtml(abbr)}</text>`;
}

function renderBreadcrumbAndToolbar() {
  const isProject = state.activeProjectId !== "__hub__";
  const project = isProject ? state.projects.find((p) => p.id === state.activeProjectId) : null;

  $("breadcrumb-nav").innerHTML = project
    ? `<button type="button" class="crumb-link" data-nav-hub="1">‹ All projects</button><span>/</span><span class="crumb-current">${escapeHtml(project.name)}</span>`
    : `<span class="crumb-current">All projects</span>`;

  const toolbar = $("project-toolbar");
  const switcherWrap = $("project-switcher-wrap");
  const legend = $("pipeline-legend");
  if (!project) {
    toolbar.hidden = true;
    switcherWrap.hidden = true;
    legend.hidden = true;
    $("project-switcher-menu").hidden = true;
    return;
  }
  legend.hidden = false;

  const pLanes = state.lanes.filter((l) => l.projectId === project.id);
  const working = pLanes.filter((l) => l.status === "running").length;
  const blocked = pLanes.filter((l) => l.stage === "blocked" || l.contextStopped).length;
  const needsYou = state.approvals.filter((a) => a.status === "pending" && a.projectId === project.id).length;
  const preview = state.previews?.[project.id];

  toolbar.hidden = false;
  toolbar.innerHTML = `
    <div class="project-toolbar-left">
      <span class="project-toolbar-name">${escapeHtml(project.name)}</span>
      <span class="tag tag-ok">◆ ${working} working</span>
      <span class="tag ${blocked ? "tag-danger" : "tag-subtle"}">⬢ ${blocked} blocked</span>
      <span class="tag ${needsYou ? "tag-teal" : "tag-subtle"}">! ${needsYou} needs you</span>
      <span class="muted-label mono">${escapeHtml(project.repo)}</span>
    </div>
    <div class="project-toolbar-right">
      ${preview?.running
        ? `<a class="btn btn-primary btn-xs" href="${escapeHtml(preview.url)}" target="_blank" rel="noopener">Open Local Preview ↗</a>
           <button type="button" class="btn btn-danger btn-xs" data-proj-ctrl="stop-preview" data-project-id="${escapeHtml(project.id)}">Stop Server</button>`
        : `<button type="button" class="btn btn-subtle btn-xs" data-proj-ctrl="start-preview" data-project-id="${escapeHtml(project.id)}">Start Local Server</button>`
      }
      <button type="button" class="btn ${project.autoMerge ? "btn-primary" : "btn-subtle"} btn-xs" data-proj-ctrl="toggle-auto-merge" data-project-id="${escapeHtml(project.id)}" title="Auto-merge reviewed non-empty diffs that do not require human testing">Ship: ${project.autoMerge ? "Auto" : "Manual"}</button>
      <button type="button" class="btn btn-subtle btn-xs" data-proj-ctrl="sync-issues" data-project-id="${escapeHtml(project.id)}">Sync Issues</button>
      <button type="button" class="btn btn-subtle btn-xs" data-proj-ctrl="restart-coord" data-project-id="${escapeHtml(project.id)}">Restart Coord</button>
      <button type="button" class="btn btn-danger btn-xs" data-proj-ctrl="close-project" data-project-id="${escapeHtml(project.id)}">Close</button>
    </div>
  `;

  // Lower-left circular quick-project switcher FAB
  switcherWrap.hidden = false;
  $("project-switcher-menu").innerHTML = [
    `<button type="button" class="switcher-item" data-switch-to="__hub__"><span>‹ All projects (Hub)</span><span class="tag tag-subtle">HUB</span></button>`,
    ...state.projects.map((p) => {
      const st = projectState(p);
      return `<button type="button" class="switcher-item ${p.id === project.id ? "active" : ""}" data-switch-to="${escapeHtml(p.id)}"><span>${escapeHtml(p.name)}</span><span class="dot" style="background:${st.color}"></span></button>`;
    }),
  ].join("");
}

function renderSegmentedIssueRing(cx, cy, stage, stepIdx, blocked, needsYou = false) {
  // 5-segment delivery step ring (Plan -> Build -> Verify -> Review -> Ship)
  // Rounded caps + 14-deg gap (~3.1px clear negative space between facing caps) + #5A5A5A unstarted segments.
  const r = 31;
  const total = PIPELINE_STEPS.length;
  const gapDeg = 14;
  const segDeg = 360 / total - gapDeg;
  const arcs = [];
  for (let i = 0; i < total; i += 1) {
    const startDeg = -90 + i * (360 / total) + gapDeg / 2;
    const endDeg = startDeg + segDeg;
    const rad = (d) => (d * Math.PI) / 180;
    const x1 = cx + r * Math.cos(rad(startDeg));
    const y1 = cy + r * Math.sin(rad(startDeg));
    const x2 = cx + r * Math.cos(rad(endDeg));
    const y2 = cy + r * Math.sin(rad(endDeg));
    const isCurrent = i === stepIdx;
    const color = blocked && isCurrent
      ? "#F47067"
      : needsYou && isCurrent
        ? "#2EC4B6"
        : i < stepIdx
          ? "#54B054"
          : isCurrent
            ? "#479EF5"
            : "#5A5A5A";
    arcs.push(`<path d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="none" stroke="${color}" stroke-width="4.5" stroke-linecap="round"/>`);
  }
  const label = blocked ? "BLK" : `${Math.min(total, Math.max(1, stepIdx + 1))}/${total}`;
  return `
    <circle cx="${cx}" cy="${cy}" r="25" fill="#1A1A1A"/>
    ${arcs.join("")}
    <text x="${cx}" y="${cy + 4}" text-anchor="middle" fill="${blocked ? "#FF9F99" : needsYou ? "#70ECE0" : "#F3F3F3"}" font-size="11.5" font-weight="700">${label}</text>
  `;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const splineCurrentY = new Map();

function animateSplinePath(pathEl, laneId, coordX, coordY, issueX, targetY) {
  const fromY = splineCurrentY.has(laneId) ? splineCurrentY.get(laneId) : targetY;
  const setD = (y) => {
    pathEl.setAttribute("d", `M ${coordX + 42} ${coordY} C ${coordX + 125} ${coordY}, ${issueX - 110} ${y.toFixed(1)}, ${issueX - 32} ${y.toFixed(1)}`);
  };
  if (Math.abs(fromY - targetY) < 0.5) {
    splineCurrentY.set(laneId, targetY);
    setD(targetY);
    return;
  }
  const start = performance.now();
  const duration = 320;
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const curY = fromY + (targetY - fromY) * easeOut(t);
    splineCurrentY.set(laneId, curY);
    setD(curY);
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function fmtRelativeAge(iso) {
  const sec = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000));
  if (sec < 60) return { text: `${sec}s ago`, stale: false };
  const min = Math.floor(sec / 60);
  if (min < 15) return { text: `${min}m ago`, stale: false };
  if (min < 60) return { text: `Stale ${min}m`, stale: true };
  return { text: `Stale ${Math.floor(min / 60)}h`, stale: true };
}

function dehydrateLaneRow(laneEl, splineEl) {
  if (!laneEl || laneEl.dataset.dehydrating === "1") return;
  laneEl.dataset.dehydrating = "1";
  const laneId = laneEl.dataset.laneKey;
  splineCurrentY.delete(laneId);

  // Beat 2: prepare inner Issue -> Agent spline for right-to-left retraction
  const innerSpline = laneEl.querySelector(".lane-agent-spline");
  if (innerSpline && typeof innerSpline.getTotalLength === "function") {
    const len = innerSpline.getTotalLength();
    innerSpline.classList.remove("spline-flowing");
    innerSpline.style.strokeDasharray = `${len.toFixed(1)}`;
    innerSpline.style.strokeDashoffset = "0";
    innerSpline.getBoundingClientRect();
    innerSpline.style.strokeDashoffset = `${len.toFixed(1)}`;
    innerSpline.style.opacity = "0";
  }

  // Beat 1 & 3: trigger CSS right-to-left card collapse -> ring scale(0) & text fade
  laneEl.classList.add("dehydrating");

  // Beat 4: retract Coordinator -> Issue Bezier spline smoothly back into the Coordinator
  if (splineEl && typeof splineEl.getTotalLength === "function") {
    const len = splineEl.getTotalLength();
    splineEl.classList.remove("spline-flowing");
    splineEl.classList.add("spline-retracting");
    splineEl.style.strokeDasharray = `${len.toFixed(1)}`;
    splineEl.style.strokeDashoffset = "0";
    splineEl.getBoundingClientRect();
    splineEl.style.strokeDashoffset = `${len.toFixed(1)}`;
    splineEl.style.opacity = "0";
  }

  setTimeout(() => {
    laneEl.remove();
    splineEl?.remove();
  }, 690);
}

function renderProjectTopology(project) {
  const svg = $("topology-svg");
  const viewKey = `proj:${project.id}`;
  const pLanes = state.lanes.filter((l) => l.projectId === project.id);
  const coordX = 96;
  const issueX = 330;
  const agentX = 560;
  const pState = projectState(project);
  const pct = Math.min(100, Math.max(0, Number(project.coordinatorContextPercent) || 0));
  const rArc = 34;
  const circ = 2 * Math.PI * rArc;
  const arcLen = (pct / 100) * circ;

  // Anchor Project Coordinator at fixed Y = 260 so adding/removing lanes NEVER jumps the Coordinator!
  const coordY = 260;
  const rowGap = 124;
  const laneRows = pLanes.map((lane, i) => ({
    lane,
    y: coordY + (i - (pLanes.length - 1) / 2) * rowGap,
    stepIdx: normalizeStageIndex(lane.stage),
  }));

  // Initialize persistent SVG layers once per project view (preserves DOM nodes for 60fps CSS transitions!)
  if (svg.dataset.viewKey !== viewKey) {
    svg.dataset.viewKey = viewKey;
    svg.innerHTML = `<g id="graph-transform" transform="translate(${state.pan.x}, ${state.pan.y}) scale(${state.pan.scale})">
      <g id="layer-splines"></g>
      <g id="layer-coord"></g>
      <g id="layer-lanes"></g>
      <text id="layer-empty-hint" x="${issueX}" y="${coordY + 4}" fill="#8F8F8F" font-size="13"></text>
    </g>`;
  }

  const splinesLayer = document.getElementById("layer-splines");
  const coordLayer = document.getElementById("layer-coord");
  const lanesLayer = document.getElementById("layer-lanes");
  const emptyHint = document.getElementById("layer-empty-hint");

  // Update anchored Coordinator ring in place
  coordLayer.innerHTML = `
    <circle cx="${coordX}" cy="${coordY}" r="42" fill="#1E1E1E" stroke="${pState.color}" stroke-width="2.5"/>
    ${pct > 0 ? `<circle cx="${coordX}" cy="${coordY}" r="${rArc}" fill="none" stroke="${contextColor(pct)}" stroke-width="4" stroke-dasharray="${arcLen.toFixed(1)} ${circ.toFixed(1)}" stroke-linecap="round" transform="rotate(-90 ${coordX} ${coordY})"/>` : ""}
    ${renderProjectIcon(project, coordX, coordY)}
    ${renderOrbitBadge(coordX, coordY, 42, pState.kind)}
    <text x="${coordX}" y="${coordY + 62}" text-anchor="middle" fill="#F3F3F3" font-size="12" font-weight="700">${escapeHtml(project.shortName || project.name)}</text>
    <text x="${coordX}" y="${coordY + 78}" text-anchor="middle" fill="#949494" font-size="11">Coordinator</text>
  `;

  emptyHint.textContent = laneRows.length
    ? ""
    : `No active issue lanes — direct the ${project.name} Coordinator on the right to plan and dispatch work.`;

  const activeIds = new Set(laneRows.map((r) => r.lane.id));

  // Choreographed 4-beat dehydration for shipped/discarded lanes & splines
  for (const el of [...lanesLayer.querySelectorAll("[data-lane-key]")]) {
    if (!activeIds.has(el.dataset.laneKey)) {
      const sp = splinesLayer.querySelector(`path[data-spline-key="${CSS.escape(el.dataset.laneKey)}"]`);
      dehydrateLaneRow(el, sp);
    }
  }
  for (const el of [...splinesLayer.querySelectorAll("[data-spline-key]")]) {
    if (!activeIds.has(el.dataset.splineKey) && !el.classList.contains("spline-retracting")) {
      el.remove();
    }
  }

  // Keyed reconciliation: reuse existing <g data-lane-key> nodes and animate BOTH rows and splines in lockstep!
  for (const row of laneRows) {
    const l = row.lane;
    const pendingApr = state.approvals.find((a) => a.status === "pending" && a.laneId === l.id);
    const blocked = l.stage === "blocked" || l.contextStopped;
    const color = pendingApr ? "#2EC4B6" : blocked ? "#F47067" : l.stage === "review" ? "#479EF5" : "#54B054";

    // Update or create curved Coordinator -> Issue spline and interpolate smoothly in lockstep with row.y
    let pathEl = splinesLayer.querySelector(`path[data-spline-key="${CSS.escape(l.id)}"]`);
    if (!pathEl) {
      pathEl = document.createElementNS(SVG_NS, "path");
      pathEl.dataset.splineKey = l.id;
      pathEl.setAttribute("fill", "none");
      pathEl.setAttribute("stroke-width", "2.8");
      splinesLayer.appendChild(pathEl);
    }
    const isRunning = l.status === "running";
    pathEl.setAttribute("stroke", color);
    pathEl.classList.toggle("spline-flowing", isRunning && !pendingApr);
    if (pendingApr) pathEl.setAttribute("stroke-dasharray", "7 5");
    else if (!isRunning) pathEl.removeAttribute("stroke-dasharray");
    animateSplinePath(pathEl, l.id, coordX, coordY, issueX, row.y);

    // Update or create lane row group (includes the straight Issue -> Agent connector so it moves in 100% lockstep!)
    let g = lanesLayer.querySelector(`[data-lane-key="${CSS.escape(l.id)}"]`);
    const isNew = !g;
    if (isNew) {
      g = document.createElementNS(SVG_NS, "g");
      g.setAttribute("class", "svg-node lane-row-group entering");
      g.dataset.laneKey = l.id;
      g.dataset.laneInspect = l.id;
      g.style.cursor = "pointer";
      g.style.transform = `translateY(${row.y}px)`;
      lanesLayer.appendChild(g);
      requestAnimationFrame(() => g.classList.remove("entering"));
    } else {
      g.style.transform = `translateY(${row.y}px)`;
    }

    const cleanTitle = l.issueNumber
      ? l.title.replace(new RegExp(`^#${l.issueNumber}\\s*[-:—]?\\s*`, "i"), "").trim() || l.title
      : l.title;
    const shortTitle = cleanTitle.length > 26 ? `${cleanTitle.slice(0, 25)}…` : cleanTitle;
    const lPct = Math.min(100, Math.max(0, Number(l.contextPercent) || 0));
    const lr = 14;
    const lCirc = 2 * Math.PI * lr;
    const lArc = (lPct / 100) * lCirc;
    const roleLabel = l.activeRole === "review" ? "Review Agent" : l.activeRole === "audit" ? "Audit Agent" : "Code Agent";
    const dashAttr = pendingApr ? 'stroke-dasharray="7 5"' : "";
    const flowClass = isRunning && !pendingApr ? 'class="spline-flowing"' : "";
    const age = fmtRelativeAge(l.lastActivityAt);
    const hasCompleted = (l.events || []).some((ev) => ev.kind === "turn.completed");
    const statusLine = isRunning
      ? `Running · ${age.text.replace(" ago", "")}`
      : pendingApr
        ? "Waiting for your approval"
        : blocked
          ? "Blocked · needs attention"
          : age.stale
            ? `${age.text} · ${l.branch || "worktree"}`
            : hasCompleted
              ? `✓ Done ${age.text} · ${l.branch || "worktree"}`
              : `Idle · ${l.branch || "worktree"}`;
    const statusColor = isRunning ? "#8CE08C" : pendingApr ? "#70ECE0" : blocked ? "#FF9F99" : age.stale ? "#FCE181" : hasCompleted ? "#8CE08C" : "#949494";

    g.innerHTML = `
      <path class="lane-agent-spline ${isRunning && !pendingApr ? "spline-flowing" : ""}" d="M ${issueX + 32} 0 L ${agentX} 0" fill="none" stroke="${color}" stroke-width="2.4" ${dashAttr}/>
      <g class="lane-issue-ring-wrap" data-issue-ring="${escapeHtml(l.id)}">
        ${renderSegmentedIssueRing(issueX, 0, l.stage, row.stepIdx, blocked, Boolean(pendingApr))}
      </g>
      <text class="lane-issue-text" x="${issueX}" y="48" text-anchor="middle" fill="#F3F3F3" font-size="11.5" font-weight="700">${l.issueNumber ? `#${l.issueNumber} ` : ""}${escapeHtml(shortTitle)}</text>
      <text class="lane-issue-text" x="${issueX}" y="63" text-anchor="middle" fill="#949494" font-size="10.5">${escapeHtml(STEP_LABELS[row.stepIdx])}</text>
      <g class="lane-agent-card">
        <rect x="${agentX}" y="-28" width="410" height="56" rx="8" fill="#1E1E1E" stroke="${pendingApr ? "#2EC4B6" : blocked ? "#F47067" : isRunning ? "#54B054" : age.stale ? "#F2B84B" : "#2D2D2D"}" stroke-width="${isRunning ? 1.8 : 1.4}"/>
        ${lPct > 0 ? `<circle cx="${agentX + 28}" cy="0" r="${lr}" fill="none" stroke="${contextColor(lPct)}" stroke-width="3" stroke-dasharray="${lArc.toFixed(1)} ${lCirc.toFixed(1)}" stroke-linecap="round" transform="rotate(-90 ${agentX + 28} 0)"/>` : ""}
        <text x="${agentX + 28}" y="3.5" text-anchor="middle" fill="#F3F3F3" font-size="9" font-weight="700">${lPct.toFixed(0)}%</text>
        ${isRunning ? `<circle class="worker-pulse" cx="${agentX + 58}" cy="-9" r="3.5" fill="#54B054"/>` : ""}
        <text x="${agentX + (isRunning ? 67 : 54)}" y="-5" fill="#F3F3F3" font-size="12" font-weight="700">${escapeHtml(roleLabel)} · ${escapeHtml(l.activeModel)}</text>
        <text x="${agentX + 54}" y="13" fill="${statusColor}" font-size="11">${escapeHtml(statusLine)}</text>
        ${pendingApr && pendingApr.kind !== "handoff"
          ? `<g data-quick-approve="${escapeHtml(pendingApr.id)}"><rect x="${agentX + 328}" y="-13" width="70" height="26" rx="4" fill="#0D2F30" stroke="#2EC4B6"/><text x="${agentX + 363}" y="4" text-anchor="middle" fill="#70ECE0" font-size="11" font-weight="600">Approve</text></g>`
          : blocked || pendingApr?.kind === "handoff"
            ? `<g data-quick-restart="${escapeHtml(l.id)}"><rect x="${agentX + 328}" y="-13" width="70" height="26" rx="4" fill="#3A1416" stroke="#F47067"/><text x="${agentX + 363}" y="4" text-anchor="middle" fill="#FF9F99" font-size="11" font-weight="600">Restart</text></g>`
            : `<rect x="${agentX + 340}" y="-12" width="56" height="24" rx="4" fill="#242424" stroke="#3A3A3A"/><text x="${agentX + 368}" y="4" text-anchor="middle" fill="#C4C4C4" font-size="11" font-weight="600">Diff</text>`
        }
      </g>
    `;
  }
}

function renderTopology() {
  if (state.activeProjectId !== "__hub__") {
    const project = state.projects.find((p) => p.id === state.activeProjectId);
    if (project) return renderProjectTopology(project);
  }
  const svg = $("topology-svg");
  svg.dataset.viewKey = "hub";
  const projects = state.projects;
  const hubX = 86;
  const projX = 330;
  const laneX = 560;
  const rowGap = 138;

  // Compute vertical layout for each project based on its in-flight lanes
  let cursorY = 76;
  const projNodes = projects.map((project) => {
    const pLanes = state.lanes.filter((l) => l.projectId === project.id);
    const blockH = Math.max(1, pLanes.length) * 68;
    const cy = cursorY + Math.max(40, blockH / 2);
    const laneNodes = pLanes.map((lane, i) => ({
      lane,
      y: cy - ((pLanes.length - 1) * 64) / 2 + i * 64,
    }));
    cursorY = Math.max(cursorY + rowGap, cy + blockH / 2 + 46);
    return { project, cy, state: projectState(project), laneNodes };
  });

  const hubY = projNodes.length ? (projNodes[0].cy + projNodes[projNodes.length - 1].cy) / 2 : 220;
  const parts = [];

  // Gradients for Hub -> Project splines (userSpaceOnUse so perfectly horizontal 1-project splines always render!)
  parts.push(`<defs>
    <linearGradient id="sp-teal" gradientUnits="userSpaceOnUse" x1="${hubX + 44}" y1="0" x2="${projX - 34}" y2="0"><stop offset="0%" stop-color="#479EF5"/><stop offset="100%" stop-color="#2EC4B6"/></linearGradient>
    <linearGradient id="sp-ok" gradientUnits="userSpaceOnUse" x1="${hubX + 44}" y1="0" x2="${projX - 34}" y2="0"><stop offset="0%" stop-color="#479EF5"/><stop offset="100%" stop-color="#54B054"/></linearGradient>
    <linearGradient id="sp-red" gradientUnits="userSpaceOnUse" x1="${hubX + 44}" y1="0" x2="${projX - 34}" y2="0"><stop offset="0%" stop-color="#479EF5"/><stop offset="100%" stop-color="#F47067"/></linearGradient>
  </defs>`);

  parts.push(`<g id="graph-transform" transform="translate(${state.pan.x}, ${state.pan.y}) scale(${state.pan.scale})">`);

  // 1. Unbroken splines: Hub -> Project Rings -> Worker Pills
  for (const node of projNodes) {
    const stroke = node.state.kind === "needs_you" ? "url(#sp-teal)" : node.state.kind === "blocked" ? "url(#sp-red)" : node.state.kind === "working" ? "url(#sp-ok)" : "#3D3D3D";
    const dash = node.state.dotted ? 'stroke-dasharray="3 5"' : node.state.dashed ? 'stroke-dasharray="8 6"' : "";
    const width = node.state.kind === "idle" ? 2 : 3;
    parts.push(`<path d="M ${hubX + 44} ${hubY} C ${hubX + 125} ${hubY}, ${projX - 115} ${node.cy}, ${projX - 34} ${node.cy}" fill="none" stroke="${stroke}" stroke-width="${width}" ${dash}/>`);

    for (const ln of node.laneNodes) {
      const hasPending = state.approvals.some((a) => a.status === "pending" && a.laneId === ln.lane.id);
      const lColor = hasPending ? "#2EC4B6" : ln.lane.contextStopped || ln.lane.stage === "blocked" ? "#F47067" : ln.lane.stage === "review" ? "#479EF5" : "#54B054";
      const lDash = hasPending ? 'stroke-dasharray="7 5"' : "";
      // Directly out of right edge of Project Ring (projX + 34) — ZERO dead space!
      parts.push(`<path d="M ${projX + 34} ${node.cy} C ${projX + 120} ${node.cy}, ${laneX - 95} ${ln.y}, ${laneX} ${ln.y}" fill="none" stroke="${lColor}" stroke-width="2.5" ${lDash}/>`);
    }
  }

  // 2. Central-Left HUB COORDINATOR Node (trackless context arc)
  const hubSelected = state.activeProjectId === "__hub__";
  parts.push(`
    <g class="svg-node" data-node-hub="1" style="cursor:pointer">
      <circle cx="${hubX}" cy="${hubY}" r="44" fill="#1E1E1E" stroke="${hubSelected ? "#77B7F7" : "#2D2D2D"}" stroke-width="${hubSelected ? 2.5 : 2}"/>
      <path d="M${hubX - 12} ${hubY - 12} h10 v10 h-10 z M${hubX + 2} ${hubY - 12} h10 v10 h-10 z M${hubX - 12} ${hubY + 2} h10 v10 h-10 z M${hubX + 2} ${hubY + 2} h10 v10 h-10 z" fill="#77B7F7"/>
      <text x="${hubX}" y="${hubY + 62}" text-anchor="middle" fill="#F3F3F3" font-size="12" font-weight="700">Hub Coordinator</text>
    </g>
  `);

  // 3. Project Rings (trackless context arc + full-color icon + cleanly orbiting status icon + generous label below)
  for (const node of projNodes) {
    const p = node.project;
    const selected = state.activeProjectId === p.id;
    const pct = Math.min(100, Math.max(0, Number(p.coordinatorContextPercent) || 0));
    const rArc = 28;
    const circ = 2 * Math.PI * rArc;
    const arcLen = (pct / 100) * circ;
    const shortLabel = (p.shortName || p.name).length > 18 ? `${(p.shortName || p.name).slice(0, 17)}…` : (p.shortName || p.name);

    parts.push(`
      <g class="svg-node" data-project-node="${escapeHtml(p.id)}" data-cx="${projX}" data-cy="${node.cy}" style="cursor:pointer">
        <circle cx="${projX}" cy="${node.cy}" r="34" fill="#1E1E1E" stroke="${selected ? "#77B7F7" : node.state.color}" stroke-width="${selected ? 2.5 : 2}"/>
        ${pct > 0 ? `<circle cx="${projX}" cy="${node.cy}" r="${rArc}" fill="none" stroke="${contextColor(pct)}" stroke-width="3.5" stroke-dasharray="${arcLen.toFixed(1)} ${circ.toFixed(1)}" stroke-linecap="round" transform="rotate(-90 ${projX} ${node.cy})"/>` : ""}
        ${renderProjectIcon(p, projX, node.cy)}
        ${renderOrbitBadge(projX, node.cy, 34, node.state.kind)}
        <text x="${projX}" y="${node.cy + 52}" text-anchor="middle" fill="#F3F3F3" font-size="12" font-weight="700">${escapeHtml(shortLabel)}</text>
      </g>
    `);

    // 4. In-Flight Worker Pills (trackless context arc + 1-click Approve/Restart + click to inspect diff)
    for (const ln of node.laneNodes) {
      const l = ln.lane;
      const pendingApr = state.approvals.find((a) => a.status === "pending" && a.laneId === l.id);
      const border = pendingApr ? "#2EC4B6" : l.contextStopped || l.stage === "blocked" ? "#F47067" : "#2D2D2D";
      const lPct = Math.min(100, Math.max(0, Number(l.contextPercent) || 0));
      const lr = 13;
      const lCirc = 2 * Math.PI * lr;
      const lArc = (lPct / 100) * lCirc;
      const titleShort = l.title.length > 34 ? `${l.title.slice(0, 33)}…` : l.title;

      parts.push(`
        <g class="svg-node" data-lane-inspect="${escapeHtml(l.id)}" style="cursor:pointer">
          <rect x="${laneX}" y="${ln.y - 25}" width="400" height="50" rx="8" fill="#1E1E1E" stroke="${border}" stroke-width="1.3"/>
          ${lPct > 0 ? `<circle cx="${laneX + 26}" cy="${ln.y}" r="${lr}" fill="none" stroke="${contextColor(lPct)}" stroke-width="3" stroke-dasharray="${lArc.toFixed(1)} ${lCirc.toFixed(1)}" stroke-linecap="round" transform="rotate(-90 ${laneX + 26} ${ln.y})"/>` : ""}
          <text x="${laneX + 26}" y="${ln.y + 3.5}" text-anchor="middle" fill="#F3F3F3" font-size="9" font-weight="700">${lPct.toFixed(0)}%</text>
          <text x="${laneX + 50}" y="${ln.y - 4}" fill="#F3F3F3" font-size="12" font-weight="600">${l.issueNumber ? `#${l.issueNumber} ` : ""}${escapeHtml(titleShort)}</text>
          <text x="${laneX + 50}" y="${ln.y + 13}" fill="#949494" font-size="11">${escapeHtml(l.activeModel)} · ${escapeHtml(l.stage.replaceAll("_", " "))} · ${escapeHtml(l.status)}</text>
          ${pendingApr && pendingApr.kind !== "handoff"
            ? `<g data-quick-approve="${escapeHtml(pendingApr.id)}"><rect x="${laneX + 318}" y="${ln.y - 13}" width="70" height="26" rx="4" fill="#0D2F30" stroke="#2EC4B6"/><text x="${laneX + 353}" y="${ln.y + 4}" text-anchor="middle" fill="#70ECE0" font-size="11" font-weight="600">Approve</text></g>`
            : l.contextStopped || pendingApr?.kind === "handoff"
              ? `<g data-quick-restart="${escapeHtml(l.id)}"><rect x="${laneX + 318}" y="${ln.y - 13}" width="70" height="26" rx="4" fill="#3A1416" stroke="#F47067"/><text x="${laneX + 353}" y="${ln.y + 4}" text-anchor="middle" fill="#FF9F99" font-size="11" font-weight="600">Restart</text></g>`
              : ""
          }
        </g>
      `);
    }
  }

  parts.push("</g>");
  svg.innerHTML = parts.join("");
}

// Top-Layer Interactive Hover Popover (anchored cleanly to the Project Ring — zero cursor jitter!)
let popoverHideTimer = null;
let activePopoverProjectId = null;
function showProjectPopover(projectId, nodeEl) {
  clearTimeout(popoverHideTimer);
  const pop = $("project-popover");
  if (activePopoverProjectId === projectId && !pop.hidden) return;
  const project = state.projects.find((p) => p.id === projectId);
  if (!project) return;
  activePopoverProjectId = projectId;

  const projLanes = state.lanes.filter((l) => l.projectId === project.id);
  const projSpend = state.spend?.mtd?.byProject?.find((x) => x.key === project.id);
  const openIssues = state.projectIssues[project.id]?.issues?.length ?? 0;
  const machine = state.machines[0]?.name || "Local Machine";

  pop.innerHTML = `
    <div class="popover-head">
      <span class="popover-title">${escapeHtml(project.name)}</span>
      <span class="tag tag-subtle">${escapeHtml(project.category)}</span>
    </div>
    <div class="popover-stats">
      <div>Machine: <strong>${escapeHtml(machine)}</strong> (${escapeHtml(project.accountProfile)})</div>
      <div>Coordinator context: <strong>${Number(project.coordinatorContextPercent || 0).toFixed(1)}%</strong></div>
      <div>Activity: <strong>${projLanes.length}</strong> active lane(s) · <strong>${openIssues}</strong> open GitHub issues</div>
      <div>Project MTD spend: <strong>${fmtTokens(projSpend?.tokens || 0)} tok</strong> ($${(projSpend?.costUsd || 0).toFixed(4)})</div>
    </div>
    <div class="popover-actions">
      <button type="button" class="btn btn-primary btn-xs" data-pop-action="open-project" data-project-id="${escapeHtml(project.id)}">Open Project →</button>
      <button type="button" class="btn btn-subtle btn-xs" data-pop-action="restart-coord" data-project-id="${escapeHtml(project.id)}">Restart Coord</button>
      <button type="button" class="btn btn-danger btn-xs" data-pop-action="close-project" data-project-id="${escapeHtml(project.id)}">Close</button>
    </div>
  `;

  const vpRect = $("canvas-viewport").getBoundingClientRect();
  const nodeRect = nodeEl.getBoundingClientRect();
  const left = Math.min(Math.max(12, nodeRect.right - vpRect.left + 12), vpRect.width - 280);
  const top = Math.min(Math.max(12, nodeRect.top - vpRect.top - 8), vpRect.height - 180);
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
  pop.hidden = false;
}

function hideProjectPopover() {
  clearTimeout(popoverHideTimer);
  $("project-popover").hidden = true;
  activePopoverProjectId = null;
}

function scheduleHidePopover() {
  clearTimeout(popoverHideTimer);
  popoverHideTimer = setTimeout(hideProjectPopover, 220);
}

function showIssueStepPopover(laneId, nodeEl) {
  clearTimeout(popoverHideTimer);
  const pop = $("project-popover");
  if (activePopoverProjectId === `lane:${laneId}` && !pop.hidden) return;
  const lane = state.lanes.find((l) => l.id === laneId);
  if (!lane) return;
  activePopoverProjectId = `lane:${laneId}`;

  const idx = normalizeStageIndex(lane.stage);
  const blocked = lane.stage === "blocked" || lane.contextStopped;
  const rows = STEP_LABELS.map((label, i) => {
    const mark = blocked && i === idx ? "⬢" : i < idx ? "✓" : i === idx ? "●" : "○";
    const color = blocked && i === idx ? "var(--danger-fg)" : i < idx ? "var(--ok-fg)" : i === idx ? "var(--brand-fg)" : "var(--fg-muted)";
    return `<div style="color:${color}">${mark} ${i + 1}/5 ${label}${i === idx ? " (current)" : ""}</div>`;
  }).join("");

  pop.innerHTML = `
    <div class="popover-head">
      <span class="popover-title">${lane.issueNumber ? `#${lane.issueNumber} ` : ""}${escapeHtml(lane.title.slice(0, 32))}</span>
    </div>
    <div class="popover-stats">${rows}</div>
  `;
  const vpRect = $("canvas-viewport").getBoundingClientRect();
  const nodeRect = nodeEl.getBoundingClientRect();
  const left = Math.min(Math.max(12, nodeRect.right - vpRect.left + 12), vpRect.width - 280);
  const top = Math.min(Math.max(12, nodeRect.top - vpRect.top - 8), vpRect.height - 200);
  pop.style.left = `${Math.round(left)}px`;
  pop.style.top = `${Math.round(top)}px`;
  pop.hidden = false;
}

// 2B Collapsible FIFO Action Queue Dock (keyed DOM reconciliation — preserves existing cards so animations actually play!)
function renderActionDock() {
  const pending = state.approvals
    .filter((a) => a.status === "pending")
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));

  $("dock-count").textContent = String(pending.length);
  $("mobile-queue-badge").textContent = String(pending.length);
  $("action-dock").classList.toggle("dock-empty", pending.length === 0);

  const track = $("dock-track");
  const pendingIds = new Set(pending.map((p) => p.id));

  // Dehydrate resolved cards smoothly instead of snapping them away
  for (const el of [...track.querySelectorAll("[data-dock-card]")]) {
    if (!pendingIds.has(el.dataset.dockCard)) {
      if (!el.classList.contains("leaving")) {
        el.classList.add("leaving");
        setTimeout(() => el.remove(), 260);
      }
    }
  }

  // Hydrate ONLY newly arrived cards (existing cards stay untouched in the DOM!)
  for (const item of pending) {
    if (track.querySelector(`[data-dock-card="${CSS.escape(item.id)}"]`)) continue;
    const card = document.createElement("article");
    card.className = "dock-card";
    card.dataset.dockCard = item.id;
    card.innerHTML = `
      <div class="dock-card-kind">${escapeHtml(item.kind)} · ${escapeHtml(item.projectId)}</div>
      <div class="dock-card-body" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>
      ${item.commandPreview ? `<div class="dock-card-cmd" title="${escapeHtml(item.commandPreview)}">${escapeHtml(item.commandPreview)}</div>` : ""}
      <div class="dock-card-actions">
        ${item.payload?.shipApproval
          ? `<button type="button" class="btn btn-primary btn-xs" data-dock-action="review-ship" data-approval-id="${escapeHtml(item.id)}" data-lane-id="${escapeHtml(item.laneId)}">Review &amp; Ship</button>`
          : item.kind === "handoff" && item.laneId
            ? `<button type="button" class="btn btn-primary btn-xs" data-dock-action="restart" data-approval-id="${escapeHtml(item.id)}" data-lane-id="${escapeHtml(item.laneId)}">Checkpoint &amp; Restart</button>`
            : `<button type="button" class="btn btn-primary btn-xs" data-dock-action="approve" data-approval-id="${escapeHtml(item.id)}">Approve</button>
               <button type="button" class="btn btn-danger btn-xs" data-dock-action="deny" data-approval-id="${escapeHtml(item.id)}">Deny</button>`
        }
      </div>
    `;
    track.appendChild(card);
  }
}

function renderTelemetry() {
  const scopeSpend = state.spendByCategory?.[state.accountScope] || state.spend;
  if (!scopeSpend) return;

  $("spend-mtd-value").textContent = `$${(state.spend?.mtd?.costUsd || 0).toFixed(2)}`;
  $("spend-tok-value").textContent = `${fmtTokens(state.spend?.mtd?.totalTokens || 0)} tok`;

  const onlineMachines = state.machines.filter((m) => m.status === "online").length;
  $("stat-turns").textContent = `${state.turns24h.total} turns · ${state.turns24h.failed} fail`;
  $("stat-fleet").textContent = `${state.lanes.length} active lanes · ${onlineMachines}/${Math.max(1, state.machines.length)} machines online`;

  if (state.accountScope === "personal") {
    const pw = scopeSpend.personalWindow || { remainingTokens: 500000, limitTokens: 500000, usedPercent: 0 };
    $("stat-spend-main").textContent = `${fmtTokens(pw.remainingTokens)} left (5h window)`;
    $("stat-spend-sub").textContent = `${fmtTokens(scopeSpend.mtd.totalTokens)} tok MTD · ${pw.usedPercent}% window used`;
  } else {
    $("stat-spend-main").textContent = `${fmtTokens(scopeSpend.mtd.totalTokens)} tok MTD`;
    $("stat-spend-sub").textContent = `Est. $${scopeSpend.mtd.costUsd.toFixed(2)} MTD · $${scopeSpend.last30d.costUsd.toFixed(2)} 30d`;
  }

  const byModel = scopeSpend.mtd.byModel || [];
  const totalTok = byModel.reduce((s, m) => s + m.tokens, 0);
  if (!totalTok) {
    $("model-bar").innerHTML = "";
    $("model-legend").textContent = `No observed ${state.accountScope} turns yet`;
    return;
  }

  $("model-bar").innerHTML = byModel
    .map((m, i) => `<div class="model-seg" style="width:${((m.tokens / totalTok) * 100).toFixed(1)}%;background:${MODEL_COLORS[i % MODEL_COLORS.length]}" title="${escapeHtml(m.key)}: ${fmtTokens(m.tokens)} tokens"></div>`)
    .join("");
  $("model-legend").innerHTML = byModel
    .slice(0, 4)
    .map((m, i) => `<span><span style="color:${MODEL_COLORS[i % MODEL_COLORS.length]}">■</span> ${escapeHtml(m.key)} ${Math.round((m.tokens / totalTok) * 100)}% (${fmtTokens(m.tokens)})</span>`)
    .join("");
}

function renderGitHubDiff(diffText) {
  if (!diffText || !diffText.trim()) {
    return `<div style="padding:12px" class="muted-label">(No uncommitted file changes in this worktree)</div>`;
  }
  const lines = diffText.replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  let currentFile = null;
  let oldLn = 0;
  let newLn = 0;

  const flushFile = () => {
    if (!currentFile) return;
    blocks.push(`
      <div class="gh-diff-file">
        <span>${escapeHtml(currentFile.name)}</span>
        <span class="gh-diff-stats">
          <span class="gh-stat-add">+${currentFile.adds}</span>
          <span class="gh-stat-del">-${currentFile.dels}</span>
        </span>
      </div>
      ${currentFile.rows.join("")}
    `);
  };

  for (const line of lines) {
    if (line.startsWith("diff --git ")) {
      flushFile();
      const match = line.match(/b\/(.+)$/);
      currentFile = { name: match ? match[1] : line, adds: 0, dels: 0, rows: [] };
      continue;
    }
    if (line.startsWith("index ") || line.startsWith("--- ") || line.startsWith("+++ ")) {
      continue;
    }
    if (!currentFile) {
      currentFile = { name: "worktree changes", adds: 0, dels: 0, rows: [] };
    }
    if (line.startsWith("@@")) {
      const m = line.match(/@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
      if (m) {
        oldLn = Number(m[1]);
        newLn = Number(m[2]);
      }
      currentFile.rows.push(`<div class="gh-diff-hunk">${escapeHtml(line)}</div>`);
      continue;
    }
    if (line.startsWith("+")) {
      currentFile.adds += 1;
      currentFile.rows.push(`<div class="gh-diff-line add"><span class="gh-ln"></span><span class="gh-ln">${newLn++}</span><span class="gh-sign">+</span><span class="gh-code">${escapeHtml(line.slice(1))}</span></div>`);
    } else if (line.startsWith("-")) {
      currentFile.dels += 1;
      currentFile.rows.push(`<div class="gh-diff-line del"><span class="gh-ln">${oldLn++}</span><span class="gh-ln"></span><span class="gh-sign">-</span><span class="gh-code">${escapeHtml(line.slice(1))}</span></div>`);
    } else {
      const text = line.startsWith(" ") ? line.slice(1) : line;
      currentFile.rows.push(`<div class="gh-diff-line ctx"><span class="gh-ln">${oldLn ? oldLn++ : ""}</span><span class="gh-ln">${newLn ? newLn++ : ""}</span><span class="gh-sign"></span><span class="gh-code">${escapeHtml(text)}</span></div>`);
    }
  }
  flushFile();
  return blocks.join("");
}

function renderSafeMarkdown(text) {
  return escapeHtml(text)
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
}

function renderChat() {
  const isHub = state.activeProjectId === "__hub__";
  const project = isHub ? null : state.projects.find((p) => p.id === state.activeProjectId);
  const coordModel = state.routing?.roles?.coordinator?.models?.[0] || "gemini-4-neon";
  $("coord-identity").innerHTML = project
    ? `<span class="coord-title">${escapeHtml(project.name)} Coordinator</span><span class="muted-label">Project view · ${escapeHtml(project.repo)}</span>`
    : `<span class="coord-title">Hub Coordinator</span><span class="muted-label">All projects · cross-project tools &amp; supervision</span>`;
  $("coord-model-badge").textContent = coordModel;
  $("chat-input").placeholder = project
    ? `Direct ${project.name} Coordinator... (Shift+Enter for new line)`
    : "Direct Hub Coordinator... (Shift+Enter for new line)";

  const scopedLanes = project ? state.lanes.filter((l) => l.projectId === project.id) : state.lanes;
  const running = scopedLanes.filter((l) => l.status === "running").length;
  $("chat-nonblocking-hint").textContent = running > 0 ? `${running} worker(s) running untouched` : "Workers run independently";

  const container = $("chat-messages");
  const msgs = [...state.coordinatorMessages];
  if (state.optimisticUserMsg && !msgs.some((m) => m.role === "user" && m.content === state.optimisticUserMsg)) {
    msgs.push({ role: "user", content: state.optimisticUserMsg });
  }
  const htmlParts = msgs.map(
    (m) => `<div class="chat-msg ${escapeHtml(m.role)}"><div class="chat-msg-meta">${escapeHtml(m.role === "user" ? "You" : m.model || "Coordinator")}</div><div class="chat-msg-body">${renderSafeMarkdown(m.content)}</div></div>`,
  );
  if (state.streamingReply) {
    htmlParts.push(`<div class="chat-msg assistant"><div class="chat-msg-meta">${escapeHtml(coordModel)} · responding</div><div class="chat-msg-body">${renderSafeMarkdown(state.streamingReply)}</div></div>`);
  } else if (state.chatPending) {
    htmlParts.push(`<div class="chat-msg assistant"><div class="chat-msg-meta">${escapeHtml(coordModel)}</div><div class="chat-thinking"><span class="pulse-dot"></span><span>${escapeHtml(state.chatActivity || "Thinking…")}</span></div></div>`);
  }
  container.innerHTML = htmlParts.join("");
  container.scrollTop = container.scrollHeight;
}

function renderSpendModal() {
  if (!state.spend || !state.routing) return;
  const s = state.spend;
  const projRows = s.mtd.byProject.length
    ? s.mtd.byProject.map((p) => `<tr><td class="mono">${escapeHtml(p.key)}</td><td>${p.calls}</td><td>${p.tokens.toLocaleString()}</td><td>$${p.costUsd.toFixed(4)}</td></tr>`).join("")
    : `<tr><td colspan="4" class="muted-label">No observed project spend yet.</td></tr>`;
  const roleRows = Object.entries(state.routing.roles)
    .map(([, r]) => `<tr><td><strong>${escapeHtml(r.label)}</strong></td><td class="mono">${r.models.map(escapeHtml).join(", ")}</td></tr>`)
    .join("");

  $("spend-modal-body").innerHTML = `
    <div class="spend-grid">
      <div class="metric-card"><div class="metric-label">Work MTD</div><div class="metric-value">$${(state.spendByCategory.work?.mtd.costUsd || 0).toFixed(4)}</div></div>
      <div class="metric-card"><div class="metric-label">Personal MTD</div><div class="metric-value">${fmtTokens(state.spendByCategory.personal?.mtd.totalTokens || 0)} tok</div></div>
      <div class="metric-card"><div class="metric-label">30-Day Total</div><div class="metric-value">$${s.last30d.costUsd.toFixed(4)}</div></div>
      <div class="metric-card"><div class="metric-label">Frontier Share</div><div class="metric-value">${s.mtd.frontierSharePercent}%</div></div>
    </div>
    <div class="muted-label mono">Stream Deck JSON: ${escapeHtml(location.origin)}/api/spend/summary</div>
    <table class="data-table">
      <thead><tr><th>Project (MTD Running Total)</th><th>Turns</th><th>Tokens</th><th>Est. Cost</th></tr></thead>
      <tbody>${projRows}</tbody>
    </table>
    <table class="data-table">
      <thead><tr><th>Role Tier</th><th>Config-Driven Models</th></tr></thead>
      <tbody>${roleRows}</tbody>
    </table>
  `;
}

function syncCanvasGrid() {
  const vp = $("canvas-viewport");
  if (!vp) return;
  const spacing = Math.max(8, 24 * state.pan.scale);
  vp.style.backgroundSize = `${spacing.toFixed(1)}px ${spacing.toFixed(1)}px`;
  vp.style.backgroundPosition = `${Math.round(state.pan.x)}px ${Math.round(state.pan.y)}px`;
}

function fitGraphToViewport() {
  const g = document.getElementById("graph-transform");
  const vp = $("canvas-viewport");
  if (!g || !vp) return;
  const vpRect = vp.getBoundingClientRect();
  if (!vpRect.width || !vpRect.height) return;
  let bbox;
  try {
    bbox = g.getBBox();
  } catch {
    return;
  }
  if (!bbox.width || !bbox.height) return;
  const padX = 56;
  const padTop = 44;
  const padBottom = 96; // keep clear of bottom legend & zoom controls
  const availW = Math.max(200, vpRect.width - padX * 2);
  const availH = Math.max(180, vpRect.height - padTop - padBottom);
  const scale = Math.min(1.05, Math.max(0.55, Math.min(availW / bbox.width, availH / bbox.height)));
  const cx = bbox.x + bbox.width / 2;
  const cy = bbox.y + bbox.height / 2;
  state.pan.scale = Math.round(scale * 100) / 100;
  state.pan.x = Math.round(vpRect.width / 2 - cx * state.pan.scale);
  state.pan.y = Math.round(padTop + availH / 2 - cy * state.pan.scale);
  g.setAttribute("transform", `translate(${state.pan.x}, ${state.pan.y}) scale(${state.pan.scale})`);
  syncCanvasGrid();
  state.needsFit = false;
}

let lastRenderedLaneCount = -1;
function renderAll() {
  renderBreadcrumbAndToolbar();
  renderTopology();
  const visibleCount = state.activeProjectId === "__hub__"
    ? state.lanes.length
    : state.lanes.filter((l) => l.projectId === state.activeProjectId).length;
  if (state.needsFit || visibleCount !== lastRenderedLaneCount) {
    lastRenderedLaneCount = visibleCount;
    fitGraphToViewport();
  }
  renderActionDock();
  renderTelemetry();
  renderChat();
}

async function refreshBootstrap(projectId = state.activeProjectId) {
  if (projectId !== state.activeProjectId) {
    hideProjectPopover();
    state.needsFit = true;
  }
  const data = await api(`/api/bootstrap?projectId=${encodeURIComponent(projectId || "__hub__")}`);
  Object.assign(state, data);
  renderAll();
}

function connectSse() {
  const es = new EventSource("/api/events");
  let hadConnect = false;
  es.addEventListener("connected", () => {
    $("connection-pill").classList.add("live");
    $("connection-label").textContent = "Live";
    if (hadConnect) refreshBootstrap().catch(() => {});
    hadConnect = true;
  });
  es.onerror = () => {
    $("connection-pill").classList.remove("live");
    $("connection-label").textContent = "Reconnecting";
  };
  es.addEventListener("coordinator.delta", (e) => {
    const evt = JSON.parse(e.data);
    if (evt.payload?.projectId === state.activeProjectId) {
      state.streamingReply += evt.payload.text || "";
      renderChat();
    }
  });
  es.addEventListener("coordinator.tool", (e) => {
    const evt = JSON.parse(e.data);
    if (evt.payload?.projectId === state.activeProjectId) {
      state.chatActivity = evt.payload.phase === "start" ? `Checking ${evt.payload.toolName}…` : "Synthesizing reply…";
      renderChat();
    }
  });
  es.addEventListener("coordinator.message", (e) => {
    const evt = JSON.parse(e.data);
    if (evt.payload?.role === "assistant") {
      state.streamingReply = "";
      state.chatPending = false;
      state.chatActivity = "";
      state.optimisticUserMsg = null;
    }
    refreshBootstrap().catch(() => {});
  });
  for (const evt of ["lane.updated", "approval.created", "approval.resolved", "spend.updated", "project.updated"]) {
    es.addEventListener(evt, () => refreshBootstrap().catch(() => {}));
  }
}

// Interactive Pan & Zoom on the Spline Canvas
let dragStart = null;
const viewport = $("canvas-viewport");
viewport.addEventListener("pointerdown", (e) => {
  if (
    e.target.closest(".svg-node") ||
    e.target.closest(".project-popover") ||
    e.target.closest(".canvas-controls") ||
    e.target.closest(".project-switcher-wrap")
  ) return;
  hideProjectPopover();
  $("project-switcher-menu").hidden = true;
  dragStart = { x: e.clientX - state.pan.x, y: e.clientY - state.pan.y };
  viewport.classList.add("dragging");
  viewport.setPointerCapture(e.pointerId);
});
function applyGraphTransform() {
  const g = document.getElementById("graph-transform");
  if (g) g.setAttribute("transform", `translate(${state.pan.x}, ${state.pan.y}) scale(${state.pan.scale})`);
  syncCanvasGrid();
}

viewport.addEventListener("pointermove", (e) => {
  if (!dragStart) return;
  state.pan.x = e.clientX - dragStart.x;
  state.pan.y = e.clientY - dragStart.y;
  applyGraphTransform();
});
viewport.addEventListener("pointerup", () => { dragStart = null; viewport.classList.remove("dragging"); });
viewport.addEventListener("wheel", (e) => {
  e.preventDefault();
  const factor = e.deltaY < 0 ? 1.08 : 0.92;
  state.pan.scale = Math.min(2, Math.max(0.5, state.pan.scale * factor));
  applyGraphTransform();
}, { passive: false });

$("btn-zoom-in").addEventListener("click", () => { state.pan.scale = Math.min(2, state.pan.scale + 0.15); applyGraphTransform(); });
$("btn-zoom-out").addEventListener("click", () => { state.pan.scale = Math.max(0.5, state.pan.scale - 0.15); applyGraphTransform(); });
$("btn-zoom-fit").addEventListener("click", () => fitGraphToViewport());

// Hover Popover interactions (anchored cleanly to Project Ring or Issue Step Ring, strictly above all SVG elements)
$("topology-svg").addEventListener("mouseover", (e) => {
  const projNode = e.target.closest("[data-project-node]");
  if (projNode) return showProjectPopover(projNode.dataset.projectNode, projNode);
  const issueRing = e.target.closest("[data-issue-ring]");
  if (issueRing) return showIssueStepPopover(issueRing.dataset.issueRing, issueRing);
});
$("topology-svg").addEventListener("mouseout", (e) => {
  if (e.target.closest("[data-project-node]") || e.target.closest("[data-issue-ring]")) scheduleHidePopover();
});
$("project-popover").addEventListener("mouseenter", () => clearTimeout(popoverHideTimer));
$("project-popover").addEventListener("mouseleave", scheduleHidePopover);

// SVG Node Clicks (Hub, Project, Worker Diff, Quick Approve/Restart)
$("topology-svg").addEventListener("click", async (e) => {
  const quickApprove = e.target.closest("[data-quick-approve]");
  if (quickApprove) {
    e.stopPropagation();
    const aprId = quickApprove.dataset.quickApprove;
    const apr = state.approvals.find((a) => a.id === aprId);
    if (apr?.payload?.shipApproval) {
      return openShipModal(apr.id, apr.laneId);
    }
    await api(`/api/approvals/${encodeURIComponent(aprId)}/decide`, { method: "POST", body: { status: "approved" } });
    showToast("Approved.");
    return refreshBootstrap();
  }
  const quickRestart = e.target.closest("[data-quick-restart]");
  if (quickRestart) {
    e.stopPropagation();
    await api(`/api/lanes/${encodeURIComponent(quickRestart.dataset.quickRestart)}/checkpoint-restart`, { method: "POST", body: {} });
    showToast("Checkpoint & Restart complete.");
    return refreshBootstrap();
  }
  if (e.target.closest("[data-node-hub]")) {
    hideProjectPopover();
    return refreshBootstrap("__hub__");
  }
  const projNode = e.target.closest("[data-project-node]");
  if (projNode) {
    hideProjectPopover();
    state.pan = { x: 24, y: 20, scale: 1 };
    return refreshBootstrap(projNode.dataset.projectNode);
  }
  const laneNode = e.target.closest("[data-lane-inspect]");
  if (laneNode) {
    hideProjectPopover();
    const id = laneNode.dataset.laneInspect;
    state.inspectedLaneId = id;
    const lane = state.lanes.find((l) => l.id === id);
    const data = await api(`/api/lanes/${encodeURIComponent(id)}/diff`);
    $("diff-modal-title").textContent = lane ? `${lane.issueNumber ? `#${lane.issueNumber} ` : ""}${lane.title}` : "Worker Evidence & Diff";
    $("diff-meta").textContent = `${lane?.activeModel || ""} · ${data.branch || "no branch"} · ${data.changedFiles?.length || 0} file(s) changed`;
    const events = lane?.events || [];
    $("diff-activity").textContent = events.length
      ? events.map((ev) => `[${new Date(ev.createdAt).toLocaleTimeString()}] ${ev.summary}`).join("\n")
      : "No worker turns recorded yet.";
    $("diff-content").className = "gh-diff";
    $("diff-content").innerHTML = renderGitHubDiff(data.diff || data.status || "");
    $("modal-diff").showModal();
  }
});

// Popover button actions
$("project-popover").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-pop-action]");
  if (!btn) return;
  const pid = btn.dataset.projectId;
  $("project-popover").hidden = true;
  if (btn.dataset.popAction === "open-project") {
    state.pan = { x: 24, y: 20, scale: 1 };
    await refreshBootstrap(pid);
  } else if (btn.dataset.popAction === "restart-coord") {
    await api(`/api/projects/${encodeURIComponent(pid)}/restart-coordinator`, { method: "POST", body: {} });
    showToast("Coordinator session restarted cleanly.");
    await refreshBootstrap();
  } else if (btn.dataset.popAction === "close-project") {
    await api(`/api/projects/${encodeURIComponent(pid)}/archive`, { method: "POST", body: { archived: true } });
    showToast("Project closed from Hub (reopen anytime via + Project).");
    await refreshBootstrap("__hub__");
  }
});

// Breadcrumb, Project Toolbar controls, and Lower-Left Quick-Project Switcher FAB
$("breadcrumb-nav").addEventListener("click", (e) => {
  if (e.target.closest("[data-nav-hub]")) {
    state.pan = { x: 24, y: 20, scale: 1 };
    refreshBootstrap("__hub__");
  }
});
$("btn-project-switcher").addEventListener("click", () => {
  $("project-switcher-menu").hidden = !$("project-switcher-menu").hidden;
});
$("project-switcher-menu").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-switch-to]");
  if (!btn) return;
  $("project-switcher-menu").hidden = true;
  state.pan = { x: 24, y: 20, scale: 1 };
  refreshBootstrap(btn.dataset.switchTo);
});
$("project-toolbar").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-proj-ctrl]");
  if (!btn) return;
  const pid = btn.dataset.projectId;
  const ctrl = btn.dataset.projCtrl;
  try {
    if (ctrl === "start-preview") {
      const res = await api(`/api/projects/${encodeURIComponent(pid)}/preview/start`, { method: "POST", body: {} });
      showToast(`Local preview running at ${res.url}`);
    } else if (ctrl === "stop-preview") {
      await api(`/api/projects/${encodeURIComponent(pid)}/preview/stop`, { method: "POST", body: {} });
      showToast("Local preview server stopped.");
    } else if (ctrl === "toggle-auto-merge") {
      const proj = state.projects.find((p) => p.id === pid);
      const next = !proj?.autoMerge;
      await api(`/api/projects/${encodeURIComponent(pid)}/auto-merge`, { method: "POST", body: { enabled: next } });
      showToast(next ? "Auto-Merge ON (human-test issues still require your sign-off)." : "Ship mode set to Manual Approval.");
    } else if (ctrl === "sync-issues") {
      await api(`/api/projects/${encodeURIComponent(pid)}/sync-issues`, { method: "POST", body: {} });
      showToast("Synced GitHub issues.");
    } else if (ctrl === "restart-coord") {
      await api(`/api/projects/${encodeURIComponent(pid)}/restart-coordinator`, { method: "POST", body: {} });
      showToast("Project coordinator restarted.");
    } else if (ctrl === "close-project") {
      await api(`/api/projects/${encodeURIComponent(pid)}/archive`, { method: "POST", body: { archived: true } });
      showToast("Project closed.");
      return refreshBootstrap("__hub__");
    }
    await refreshBootstrap(pid);
  } catch (err) {
    showToast(err.message);
  }
});

let activeShipContext = null;
async function openShipModal(approvalId, laneId) {
  const apr = state.approvals.find((a) => a.id === approvalId);
  const diff = await api(`/api/lanes/${encodeURIComponent(laneId)}/diff`);
  const checklist = (apr?.payload?.checklist || []).map((label) => ({ label, status: "pending" }));
  activeShipContext = { approvalId, laneId, checklist };

  const cleanShipTitle = (apr?.title || "Review & Ship").replace(/(#\d+)\s+\1\b/g, "$1");
  $("ship-modal-title").textContent = cleanShipTitle;
  $("ship-review-summary").textContent = apr?.payload?.reviewSummary || apr?.prompt || "";
  $("ship-diff-content").className = "gh-diff";
  $("ship-diff-content").innerHTML = renderGitHubDiff(diff.diff || diff.status || "");
  $("ship-note").value = "";

  const wrap = $("ship-checklist-wrap");
  const autoTestBtn = $("btn-ship-auto-test");
  const updateShipBtnState = () => {
    const allPassed = activeShipContext.checklist.every((c) => c.status === "pass");
    $("btn-ship-approve").disabled = activeShipContext.checklist.length > 0 && !allPassed;
  };

  if (checklist.length) {
    wrap.hidden = false;
    autoTestBtn.hidden = false;
    $("ship-checklist").innerHTML = checklist
      .map((item, i) => `
        <div class="checklist-row" data-chk-idx="${i}">
          <span>${escapeHtml(item.label)}</span>
          <div class="checklist-btns">
            <button type="button" class="chk-btn pass" data-chk-set="pass" data-chk-idx="${i}">Pass</button>
            <button type="button" class="chk-btn fail" data-chk-set="fail" data-chk-idx="${i}">Fail</button>
          </div>
        </div>
      `)
      .join("");
  } else {
    wrap.hidden = true;
    autoTestBtn.hidden = true;
    $("ship-checklist").innerHTML = "";
  }
  updateShipBtnState();
  $("modal-ship").showModal();
}

$("ship-checklist").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-chk-set]");
  if (!btn || !activeShipContext) return;
  const idx = Number(btn.dataset.chkIdx);
  const val = btn.dataset.chkSet;
  activeShipContext.checklist[idx].status = val;
  const row = btn.closest(".checklist-row");
  row.querySelectorAll(".chk-btn").forEach((b) => b.classList.toggle("active", b === btn));
  const allPassed = activeShipContext.checklist.every((c) => c.status === "pass");
  $("btn-ship-approve").disabled = activeShipContext.checklist.length > 0 && !allPassed;
});

async function submitShipDecision(action) {
  if (!activeShipContext) return;
  const { approvalId, laneId, checklist } = activeShipContext;
  try {
    await api(`/api/lanes/${encodeURIComponent(laneId)}/ship-decision`, {
      method: "POST",
      body: { approvalId, action, checklistResults: checklist, note: $("ship-note").value.trim() },
    });
    $("modal-ship").close();
    showToast(action === "ship" ? "Committed & merged into main!" : action === "convert_to_auto_test" ? "Dispatched worker to automate tests." : "Returned to Build with feedback.");
    await refreshBootstrap();
  } catch (err) {
    showToast(err.message);
  }
}
$("btn-ship-approve").addEventListener("click", () => submitShipDecision("ship"));
$("btn-ship-rework").addEventListener("click", () => submitShipDecision("return_to_build"));
$("btn-ship-auto-test").addEventListener("click", () => submitShipDecision("convert_to_auto_test"));

// Animated FIFO Action Dock clicks (smooth collapse + slide-left!)
$("dock-track").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-dock-action]");
  if (!btn) return;
  const action = btn.dataset.dockAction;
  const approvalId = btn.dataset.approvalId;
  const laneId = btn.dataset.laneId;
  if (action === "review-ship") {
    return openShipModal(approvalId, laneId);
  }
  const card = btn.closest(".dock-card");
  if (card) card.classList.add("leaving");
  try {
    if (action === "restart" && laneId) {
      await api(`/api/lanes/${encodeURIComponent(laneId)}/checkpoint-restart`, { method: "POST", body: {} });
    } else {
      await api(`/api/approvals/${encodeURIComponent(approvalId)}/decide`, {
        method: "POST",
        body: { status: action === "approve" ? "approved" : "denied" },
      });
    }
    setTimeout(() => refreshBootstrap().catch(() => {}), 260);
  } catch (err) {
    if (card) card.classList.remove("leaving");
    showToast(err.message);
  }
});

$("btn-toggle-dock").addEventListener("click", () => {
  const collapsed = $("action-dock").classList.toggle("collapsed");
  $("btn-toggle-dock").textContent = collapsed ? "Expand ▴" : "Collapse ▾";
});

// Work | Personal account switch on bottom stats bar
document.querySelectorAll("[data-acct-scope]").forEach((tab) => {
  tab.addEventListener("click", () => {
    state.accountScope = tab.dataset.acctScope;
    document.querySelectorAll("[data-acct-scope]").forEach((t) => {
      const on = t === tab;
      t.classList.toggle("active", on);
      t.setAttribute("aria-selected", String(on));
    });
    renderTelemetry();
  });
});

// Coordinator Chat bindings (Shift+Enter newline, Enter send; strictly bound to active view!)
$("chat-input").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    $("chat-form").requestSubmit();
  }
});
document.querySelectorAll("[data-quick-prompt]").forEach((btn) => {
  btn.addEventListener("click", () => {
    $("chat-input").value = btn.dataset.quickPrompt;
    $("chat-form").requestSubmit();
  });
});
$("chat-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const content = $("chat-input").value.trim();
  if (!content || state.chatPending) return;
  $("chat-input").value = "";
  state.chatPending = true;
  state.chatActivity = "Thinking…";
  state.optimisticUserMsg = content;
  state.streamingReply = "";
  $("chat-send-btn").disabled = true;
  $("chat-send-btn").textContent = "Working…";
  document.querySelectorAll("[data-quick-prompt]").forEach((b) => { b.disabled = true; });
  renderChat();
  try {
    await api("/api/coordinator/chat", { method: "POST", body: { projectId: state.activeProjectId, content } });
    await refreshBootstrap();
  } catch (err) {
    showToast(err.message);
  } finally {
    state.chatPending = false;
    state.chatActivity = "";
    state.optimisticUserMsg = null;
    state.streamingReply = "";
    $("chat-send-btn").disabled = false;
    $("chat-send-btn").textContent = "Send";
    document.querySelectorAll("[data-quick-prompt]").forEach((b) => { b.disabled = false; });
    renderChat();
  }
});

// Read-only Evidence Inspector emergency actions (Stop / Discard only — routing stays with the Coordinator)
$("btn-diff-stop").addEventListener("click", async () => {
  if (!state.inspectedLaneId) return;
  await api(`/api/lanes/${encodeURIComponent(state.inspectedLaneId)}/stop`, { method: "POST", body: {} });
  $("modal-diff").close();
  showToast("Stopped worker session.");
  await refreshBootstrap();
});
$("btn-diff-discard").addEventListener("click", async () => {
  if (!state.inspectedLaneId) return;
  await api(`/api/lanes/${encodeURIComponent(state.inspectedLaneId)}/discard`, { method: "POST", body: {} });
  $("modal-diff").close();
  showToast("Discarded lane and cleaned up worktree.");
  await refreshBootstrap();
});

// Enroll / Re-open Project modal
function openProjectModal() {
  const box = $("archived-projects-box");
  if (state.archivedProjects.length) {
    box.hidden = false;
    box.innerHTML = `<span class="muted-label">Re-open closed project:</span>` + state.archivedProjects
      .map((p) => `<button type="button" class="btn btn-subtle btn-xs" data-reopen-project="${escapeHtml(p.id)}">${escapeHtml(p.name)}</button>`)
      .join("");
  } else {
    box.hidden = true;
  }
  $("modal-project").showModal();
}
$("btn-add-project").addEventListener("click", openProjectModal);
$("archived-projects-box").addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-reopen-project]");
  if (!btn) return;
  await api(`/api/projects/${encodeURIComponent(btn.dataset.reopenProject)}/archive`, { method: "POST", body: { archived: false } });
  $("modal-project").close();
  showToast("Project re-opened.");
  await refreshBootstrap();
});
$("form-project").addEventListener("submit", async (e) => {
  e.preventDefault();
  try {
    await api("/api/projects", {
      method: "POST",
      body: {
        name: $("input-proj-name").value.trim(),
        shortName: $("input-proj-short").value.trim() || $("input-proj-name").value.trim(),
        category: $("input-proj-cat").value,
        repo: $("input-proj-repo").value.trim(),
        localPath: $("input-proj-path").value.trim(),
      },
    });
    $("modal-project").close();
    showToast("Project enrolled.");
    await refreshBootstrap();
  } catch (err) {
    showToast(err.message);
  }
});

// Topbar, Palette, Mobile tabs & Shortcuts
$("btn-spend").addEventListener("click", () => { renderSpendModal(); $("modal-spend").showModal(); });
$("btn-shortcuts").addEventListener("click", () => $("modal-shortcuts").showModal());
$("btn-theme").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
  document.documentElement.dataset.theme = next;
  localStorage.setItem("ch-theme", next);
});
document.querySelectorAll("[data-close-modal]").forEach((b) => b.addEventListener("click", () => b.closest("dialog")?.close()));
document.querySelectorAll("[data-mobile-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll("[data-mobile-tab]").forEach((b) => b.classList.toggle("active", b === btn));
    $("main-workbench").dataset.mobileTab = btn.dataset.mobileTab;
  });
});

function openPalette() {
  const items = [
    { label: "Switch to Hub Coordinator", run: () => refreshBootstrap("__hub__") },
    ...state.projects.map((p) => ({ label: `Open ${p.name} Coordinator`, run: () => refreshBootstrap(p.id) })),
    { label: "Enroll or Re-open Project", hint: "P", run: openProjectModal },
    { label: "Spend & Per-Project Totals", hint: "S", run: () => { renderSpendModal(); $("modal-spend").showModal(); } },
    { label: "Fit Spline Graph", hint: "F", run: () => { state.pan = { x: 24, y: 20, scale: 1 }; renderTopology(); } },
  ];
  const renderList = (q = "") => {
    const f = items.filter((i) => !q || i.label.toLowerCase().includes(q.toLowerCase()));
    $("palette-list").innerHTML = f.map((i, idx) => `<li><button type="button" class="palette-item" data-pidx="${idx}"><span>${escapeHtml(i.label)}</span>${i.hint ? `<kbd class="kbd">${i.hint}</kbd>` : ""}</button></li>`).join("");
    $("palette-list").querySelectorAll(".palette-item").forEach((b, idx) => b.addEventListener("click", () => { $("modal-palette").close(); f[idx].run(); }));
  };
  $("palette-search").value = "";
  $("palette-search").oninput = (e) => renderList(e.target.value);
  renderList("");
  $("modal-palette").showModal();
  $("palette-search").focus();
}
$("btn-palette").addEventListener("click", openPalette);

document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openPalette(); return; }
  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
  if (e.key === "?") { e.preventDefault(); $("modal-shortcuts").showModal(); }
  else if (e.key.toLowerCase() === "p") { e.preventDefault(); openProjectModal(); }
  else if (e.key.toLowerCase() === "s") { e.preventDefault(); renderSpendModal(); $("modal-spend").showModal(); }
  else if (e.key.toLowerCase() === "c") { e.preventDefault(); $("chat-input").focus(); }
  else if (e.key.toLowerCase() === "f") { e.preventDefault(); fitGraphToViewport(); }
});

// 1-second lightweight ticker so "Running · 14s" updates live while workers are active
setInterval(() => {
  if (state.lanes.some((l) => l.status === "running")) {
    renderTopology();
  }
}, 1000);

// Boot (supports ?project=<id> deep link into Project View)
document.documentElement.dataset.theme = localStorage.getItem("ch-theme") || "dark";
const params = new URLSearchParams(location.search);
const isSnapshot = params.get("snapshot") === "1";
const initialScope = params.get("project") || "__hub__";
refreshBootstrap(initialScope)
  .then(() => {
    if (isSnapshot) {
      $("connection-pill").classList.add("live");
      $("connection-label").textContent = "Live";
    } else {
      connectSse();
    }
  })
  .catch((err) => showToast(err.message));
