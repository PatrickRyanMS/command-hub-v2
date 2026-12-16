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

const WORK_PIPELINES = {
  code: {
    steps: ["build", "verify", "review", "ship"],
    labels: ["Build", "Verify", "Review", "Ship"],
    stepColors: ["#4F8FF7", "#FFB703", "#B07CFF", "#76D947"],
    activeColor: "#4F8FF7",
  },
  research: {
    steps: ["scan", "read", "report"],
    labels: ["Scan", "Read", "Report"],
    stepColors: ["#A78BFA", "#A78BFA", "#C4B5FD"],
    activeColor: "#A78BFA",
  },
  triage: {
    steps: ["inspect", "classify", "sync"],
    labels: ["Inspect", "Classify", "Sync"],
    stepColors: ["#F2B84B", "#F2B84B", "#FCE181"],
    activeColor: "#F2B84B",
  },
};

function getStepColor(pipeline, stepIdx) {
  return pipeline?.stepColors?.[stepIdx] || pipeline?.activeColor || "#54B054";
}

function getLanePipeline(lane) {
  if (lane?.activeRole === "research") return WORK_PIPELINES.research;
  if (lane?.activeRole === "triage") return WORK_PIPELINES.triage;
  return WORK_PIPELINES.code;
}

function normalizeStageIndex(stage, lane = null) {
  if (lane?.activeRole === "research") {
    const rMap = { scan: 0, plan: 0, read: 1, build: 1, report: 2, done: 2 };
    return rMap[stage] ?? 0;
  }
  if (lane?.activeRole === "triage") {
    const tMap = { inspect: 0, plan: 0, classify: 1, build: 1, sync: 2, done: 2 };
    return tMap[stage] ?? 0;
  }
  const map = {
    plan: 0, triage: 0,
    build: 0, coding: 0,
    verify: 1, testing: 1,
    review: 2,
    ship: 3, ready_to_merge: 3, done: 3,
  };
  return map[stage] ?? 0;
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

const FLUENT_STATUS_ICONS = {
  working: {
    label: "Working",
    bg: "#54B054",
    fg: "#071709",
    scale: 0.60,
    dx: 0.5, // optical centering for right-pointing triangle
    path: "M17.22 8.68a1.5 1.5 0 0 1 0 2.63l-10 5.5A1.5 1.5 0 0 1 5 15.5v-11A1.5 1.5 0 0 1 7.22 3.2z",
  },
  needs_you: {
    label: "Needs You",
    bg: "#2EC4B6",
    fg: "#051918",
    scale: 0.62,
    dx: 0,
    path: "M2.47 12.25a5.16 5.16 0 0 1 9.42-4.2l1.22 2.75 1.67 1.62c.38.37.27 1-.22 1.22l-9.73 4.33a.75.75 0 0 1-1.05-.65L3.68 15zm6.36 5.09a1.49 1.49 0 0 0 2.68-1.2zm3.26-12.61a.5.5 0 0 1 .69-.14 6.2 6.2 0 0 1 2.91 4.91.5.5 0 1 1-1 0q0-.2-.02-.39a5.2 5.2 0 0 0-2.45-3.69.5.5 0 0 1-.13-.7m.49-2.49a.5.5 0 0 1 .68-.16c2.46 1.5 4.58 3.8 4.74 7.9a.5.5 0 0 1-1 .04c-.14-3.68-2-5.7-4.26-7.09a.5.5 0 0 1-.16-.69",
  },
  blocked: {
    label: "Blocked",
    bg: "#F47067",
    fg: "#1E0607",
    scale: 0.64,
    dx: 0,
    path: "M10 2a3 3 0 0 0-3 3c0 2.23.79 5.2 1.22 6.69.24.79.97 1.31 1.78 1.31s1.54-.52 1.78-1.31C12.2 10.2 13 7.25 13 5a3 3 0 0 0-3-3m0 12a2 2 0 1 0 0 4 2 2 0 0 0 0-4",
  },
  idle: {
    label: "Idle",
    bg: "#383838",
    fg: "#F3F3F3",
    scale: 0.50,
    dx: 0,
    path: "M5 2a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h2a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2zm8 0a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h2a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2z",
  },
};

function renderOrbitBadge(cx, cy, r, kind) {
  // Fluent 2 Persona presence badge pinned onto the pointy-top hexagon's upper-right vertex (-30 deg),
  // with per-icon optical scale & centering so all 4 states match visually.
  const angle = -Math.PI / 6;
  const bx = cx + Math.cos(angle) * r;
  const by = cy + Math.sin(angle) * r;
  const spec = FLUENT_STATUS_ICONS[kind] || FLUENT_STATUS_ICONS.idle;
  const s = spec.scale || 0.55;
  const offset = -(10 * s);
  return `<g aria-label="${spec.label}" transform="translate(${bx.toFixed(1)}, ${by.toFixed(1)})">
    <circle cx="0" cy="0" r="13.2" fill="${spec.bg}" stroke="#141414" stroke-width="2.4"/>
    <g transform="translate(${(offset + (spec.dx || 0)).toFixed(2)}, ${offset.toFixed(2)}) scale(${s})"><path d="${spec.path}" fill="${spec.fg}"/></g>
  </g>`;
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
  const activeOrPaused = pLanes.filter((l) => l.status === "running" || l.status === "paused").length;
  const resumable = pLanes.filter((l) => l.worktreePath && !l.contextStopped && (l.status === "stopped" || l.status === "idle")).length;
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
      ${activeOrPaused > 0 ? `<button type="button" class="btn btn-danger btn-xs" data-proj-ctrl="stop-all-lanes" data-project-id="${escapeHtml(project.id)}" title="Emergency stop all running/paused agents (worktrees preserved)">Stop All (${activeOrPaused})</button>` : ""}
      ${resumable > 0 ? `<button type="button" class="btn btn-primary btn-xs" data-proj-ctrl="resume-all-lanes" data-project-id="${escapeHtml(project.id)}" title="Resume all stopped/idle agents without invoking the Coordinator">Resume All (${resumable})</button>` : ""}
      <button type="button" class="btn btn-primary btn-xs" data-proj-ctrl="file-issue" data-project-id="${escapeHtml(project.id)}" title="File a bug, feature, or epic (I)">+ File Issue</button>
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

function hexPoints(cx, cy, r) {
  // Pointy-top hexagon (standing on its point: vertices at -90, -30, 30, 90, 150, 210 deg)
  const pts = [];
  for (let i = 0; i < 6; i += 1) {
    const a = ((-90 + i * 60) * Math.PI) / 180;
    pts.push(`${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(" ");
}

function getRingArcColor(pipeline, idx, stage, stepIdx, blocked, needsYou = false) {
  const isDone = stage === "done";
  const isCurrent = !isDone && idx === stepIdx;
  const isCompleted = isDone || idx < stepIdx;
  return blocked && isCurrent
    ? "#F47067"
    : needsYou && isCurrent
      ? "#2EC4B6"
      : isCurrent || isCompleted
        ? getStepColor(pipeline, idx)
        : "#5A5A5A";
}

function renderSegmentedIssueRing(cx, cy, stage, stepIdx, blocked, needsYou = false, pipeline = WORK_PIPELINES.code) {
  // Work-type-aware segmented step ring (4 segments for Code, 3 segments for Researcher/Triage)
  // Rounded caps + 18-deg gap + #5A5A5A unstarted segments.
  const r = 31;
  const total = pipeline.steps.length;
  const gapDeg = 18;
  const segDeg = 360 / total - gapDeg;
  const baseDeg = -90 - 180 / total;
  const arcs = [];
  for (let i = 0; i < total; i += 1) {
    const startDeg = baseDeg + i * (360 / total) + gapDeg / 2;
    const endDeg = startDeg + segDeg;
    const rad = (d) => (d * Math.PI) / 180;
    const x1 = cx + r * Math.cos(rad(startDeg));
    const y1 = cy + r * Math.sin(rad(startDeg));
    const x2 = cx + r * Math.cos(rad(endDeg));
    const y2 = cy + r * Math.sin(rad(endDeg));
    const color = getRingArcColor(pipeline, i, stage, stepIdx, blocked, needsYou);
    arcs.push(`<path class="lane-ring-arc" data-step-idx="${i}" d="M ${x1.toFixed(1)} ${y1.toFixed(1)} A ${r} ${r} 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)}" fill="none" style="stroke:${color}" stroke-width="4.2" stroke-linecap="round"/>`);
  }
  const label = blocked ? "BLK" : `${Math.min(total, Math.max(1, stepIdx + 1))}/${total}`;
  const labelFill = blocked ? "#FF9F99" : needsYou ? "#70ECE0" : "#F3F3F3";
  return `
    <g class="lane-ring-geometry">
      <circle cx="${cx}" cy="${cy}" r="25" fill="#1A1A1A"/>
      ${arcs.join("")}
    </g>
    <text class="lane-ring-label" x="${cx}" y="${cy + 4}" text-anchor="middle" style="fill:${labelFill}" font-size="11.5" font-weight="700">${label}</text>
  `;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const splineCurrentY = new Map();
const dehydratingSlots = new Map(); // laneId -> { projectId, index } held open during 980ms exit animation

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

function hydrateLaneRow(laneEl, splineEl, shouldFlow, delayMs = 0) {
  if (!laneEl || laneEl.dataset.hydrating === "1") return;
  laneEl.dataset.hydrating = "1";
  laneEl.classList.add("hydrating-init");

  // Lock splineEl from t=0 so SSE ticks never re-add .spline-flowing during the delay or draw.
  const innerSpline = laneEl.querySelector(".lane-agent-spline");
  if (splineEl) {
    splineEl.dataset.hydrating = "1";
    splineEl.setAttribute("pathLength", "100");
    splineEl.classList.remove("spline-flowing", "spline-hydrating");
    splineEl.style.strokeDasharray = "100";
    splineEl.style.strokeDashoffset = "100";
  }
  if (innerSpline) {
    innerSpline.setAttribute("pathLength", "100");
    innerSpline.classList.remove("spline-flowing");
    innerSpline.style.strokeDasharray = "100";
    innerSpline.style.strokeDashoffset = "100";
  }

  let outerAnim = null;
  let innerAnim = null;
  const launchReveal = () => {
    if (laneEl.dataset.dehydrating === "1") return;
    requestAnimationFrame(() => {
      if (laneEl.dataset.dehydrating === "1") return;
      // Deterministic Web Animations API draw: exact 200ms outer spline, exact 160ms inner spline at +450ms
      if (splineEl && typeof splineEl.animate === "function") {
        outerAnim = splineEl.animate(
          [{ strokeDashoffset: 100 }, { strokeDashoffset: 0 }],
          { duration: 200, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" },
        );
      } else if (splineEl) {
        splineEl.style.strokeDashoffset = "0";
      }
      laneEl.classList.remove("hydrating-init");
      if (innerSpline && typeof innerSpline.animate === "function") {
        innerAnim = innerSpline.animate(
          [{ strokeDashoffset: 100 }, { strokeDashoffset: 0 }],
          { duration: 160, delay: 450, easing: "cubic-bezier(0.22, 1, 0.36, 1)", fill: "forwards" },
        );
      } else if (innerSpline) {
        innerSpline.style.strokeDashoffset = "0";
      }
    });
  };
  if (delayMs > 0) {
    setTimeout(launchReveal, delayMs);
  } else {
    launchReveal();
  }

  setTimeout(() => {
    delete laneEl.dataset.hydrating;
    if (splineEl) delete splineEl.dataset.hydrating;
    outerAnim?.cancel();
    innerAnim?.cancel();
    if (laneEl.dataset.dehydrating === "1") return;
    if (splineEl) {
      splineEl.classList.remove("spline-hydrating");
      splineEl.removeAttribute("pathLength");
      splineEl.style.strokeDasharray = "";
      splineEl.style.strokeDashoffset = "";
      if (shouldFlow) splineEl.classList.add("spline-flowing");
    }
    if (innerSpline) {
      innerSpline.removeAttribute("pathLength");
      innerSpline.style.strokeDasharray = "";
      innerSpline.style.strokeDashoffset = "";
      if (shouldFlow) innerSpline.classList.add("spline-flowing");
    }
    // Sync latest live agent state (%, status, card pulse) right after hydration finishes
    renderTopology();
  }, 940 + delayMs);
}

function dehydrateLaneRow(laneEl, splineEl) {
  if (!laneEl || laneEl.dataset.dehydrating === "1") return;
  laneEl.dataset.dehydrating = "1";
  const laneId = laneEl.dataset.laneKey;
  splineCurrentY.delete(laneId);

  // Beat 3: prepare inner Ring -> Agent spline for right-to-left retraction (normalized pathLength=100)
  const innerSpline = laneEl.querySelector(".lane-agent-spline");
  if (innerSpline) {
    innerSpline.setAttribute("pathLength", "100");
    innerSpline.classList.remove("spline-flowing");
    innerSpline.style.strokeDasharray = "100";
    innerSpline.style.strokeDashoffset = "0";
  }

  // Beat 6: prepare outer Coordinator -> Ring Bezier spline for smooth retraction
  if (splineEl) {
    splineEl.setAttribute("pathLength", "100");
    splineEl.classList.remove("spline-flowing", "spline-hydrating");
    splineEl.classList.add("spline-retracting");
    splineEl.style.strokeDasharray = "100";
    splineEl.style.strokeDashoffset = "0";
  }

  requestAnimationFrame(() => {
    laneEl.classList.add("dehydrating");
    if (innerSpline) {
      innerSpline.style.strokeDashoffset = "100";
      innerSpline.style.opacity = "0";
    }
    if (splineEl) {
      splineEl.style.strokeDashoffset = "100";
      splineEl.style.opacity = "0";
    }
  });

  setTimeout(() => {
    laneEl.remove();
    splineEl?.remove();
    if (dehydratingSlots.delete(laneId)) {
      renderTopology();
      fitGraphToViewport({ animate: true });
    }
  }, 980);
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

  // Reserve Y-slots ONLY for lanes whose DOM element is actively dehydrating in lanesLayer
  // so neighboring lanes never overlap an exiting lane AND gaps always close cleanly at 980ms!
  const prevSlots = (renderProjectTopology._lastOrderByProject?.get(project.id)) || [];
  const activeIdSet = new Set(pLanes.map((l) => l.id));
  const lanesLayerNow = document.getElementById("layer-lanes");
  for (let idx = 0; idx < prevSlots.length; idx += 1) {
    const prevId = prevSlots[idx];
    const domStillPresent = Boolean(lanesLayerNow?.querySelector(`[data-lane-key="${CSS.escape(prevId)}"]`));
    if (!activeIdSet.has(prevId) && domStillPresent && !dehydratingSlots.has(prevId)) {
      dehydratingSlots.set(prevId, { projectId: project.id, index: idx });
    }
  }
  // Prune any slot whose DOM element has already finished exiting
  for (const [id, meta] of [...dehydratingSlots.entries()]) {
    if (meta.projectId === project.id && !lanesLayerNow?.querySelector(`[data-lane-key="${CSS.escape(id)}"]`)) {
      dehydratingSlots.delete(id);
    }
  }
  const slotList = pLanes.map((lane) => ({ type: "active", id: lane.id, lane }));
  const projectDehydrating = [...dehydratingSlots.entries()]
    .filter(([, meta]) => meta.projectId === project.id)
    .sort((a, b) => a[1].index - b[1].index);
  for (const [id, meta] of projectDehydrating) {
    const insertAt = Math.min(slotList.length, Math.max(0, meta.index));
    slotList.splice(insertAt, 0, { type: "dehydrating", id });
  }
  if (!renderProjectTopology._lastOrderByProject) renderProjectTopology._lastOrderByProject = new Map();
  renderProjectTopology._lastOrderByProject.set(project.id, pLanes.map((l) => l.id));

  // Anchor Project Coordinator at fixed Y = 260 so adding/removing lanes NEVER jumps the Coordinator!
  const coordY = 260;
  const rowGap = 124;
  const laneRows = [];
  for (let i = 0; i < slotList.length; i += 1) {
    const slot = slotList[i];
    if (slot.type !== "active") continue;
    laneRows.push({
      lane: slot.lane,
      y: coordY + (i - (slotList.length - 1) / 2) * rowGap,
      pipeline: getLanePipeline(slot.lane),
      stepIdx: normalizeStageIndex(slot.lane.stage, slot.lane),
    });
  }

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

  // Show pulsing sonar rings ONLY when the Coordinator itself is actively thinking/synthesizing
  // (hide while a synchronous delegated Researcher or Triage Agent currently holds the baton).
  const hasRunningDelegatedChild = pLanes.some(
    (l) => (l.activeRole === "research" || l.activeRole === "triage") && l.status === "running",
  );
  const coordActivelyWorking = state.chatPending && !hasRunningDelegatedChild;
  const coordPulseColor = "#479EF5";
  let pulseLayer = coordLayer.querySelector(".coord-pulse-layer");
  let coreLayer = coordLayer.querySelector(".coord-core-layer");
  if (!pulseLayer || !coreLayer) {
    coordLayer.innerHTML = `<g class="coord-pulse-layer"></g><g class="coord-core-layer"></g>`;
    pulseLayer = coordLayer.querySelector(".coord-pulse-layer");
    coreLayer = coordLayer.querySelector(".coord-core-layer");
  }
  const wantPulseKey = coordActivelyWorking ? coordPulseColor : "";
  if (pulseLayer.dataset.pulseKey !== wantPulseKey) {
    pulseLayer.dataset.pulseKey = wantPulseKey;
    pulseLayer.innerHTML = coordActivelyWorking
      ? `<polygon class="coord-pulse-ring" points="${hexPoints(coordX, coordY, 46)}" stroke="${coordPulseColor}" stroke-linejoin="round"/>
         <polygon class="coord-pulse-ring coord-pulse-ring-2" points="${hexPoints(coordX, coordY, 46)}" stroke="${coordPulseColor}" stroke-linejoin="round"/>`
      : "";
  }
  coreLayer.innerHTML = `
    <polygon points="${hexPoints(coordX, coordY, 46)}" fill="#1E1E1E" stroke="${coordActivelyWorking ? coordPulseColor : pState.color}" stroke-width="2.5" stroke-linejoin="round"/>
    ${pct > 0 ? `<circle cx="${coordX}" cy="${coordY}" r="30" fill="none" stroke="${contextColor(pct)}" stroke-width="3.5" stroke-dasharray="${((pct / 100) * 2 * Math.PI * 30).toFixed(1)} ${(2 * Math.PI * 30).toFixed(1)}" stroke-linecap="round" transform="rotate(-90 ${coordX} ${coordY})"/>` : ""}
    ${renderProjectIcon(project, coordX, coordY)}
    ${renderOrbitBadge(coordX, coordY, 46, state.chatPending && pState.kind === "idle" ? "working" : pState.kind)}
    <text x="${coordX}" y="${coordY + 64}" text-anchor="middle" fill="#F3F3F3" font-size="12" font-weight="700">${escapeHtml(project.shortName || project.name)}</text>
    <text x="${coordX}" y="${coordY + 80}" text-anchor="middle" fill="${coordActivelyWorking ? "#77B7F7" : "#949494"}" font-size="11">${coordActivelyWorking ? "Working…" : hasRunningDelegatedChild && state.chatPending ? "Waiting on agent…" : "Project Coordinator"}</text>
  `;

  const emptyHintEl = $("canvas-empty-hint");
  if (emptyHintEl) {
    clearTimeout(renderProjectTopology._emptyTimer);
    if (laneRows.length > 0) {
      emptyHintEl.classList.remove("visible");
    } else {
      const msg = `No active issue lanes — direct the ${project.name} Coordinator on the right to plan and dispatch work.`;
      const hasDehydrating = Boolean(lanesLayer.querySelector('[data-dehydrating="1"]'));
      if (hasDehydrating) {
        emptyHintEl.classList.remove("visible");
        renderProjectTopology._emptyTimer = setTimeout(() => {
          if (state.activeProjectId === project.id && state.lanes.filter((l) => l.projectId === project.id).length === 0) {
            emptyHintEl.textContent = msg;
            emptyHintEl.classList.add("visible");
          }
        }, 980);
      } else {
        emptyHintEl.textContent = msg;
        emptyHintEl.classList.add("visible");
      }
    }
  }
  if (emptyHint) emptyHint.textContent = "";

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
  let newLaneIndex = 0;
  for (const row of laneRows) {
    const l = row.lane;
    const isResearch = l.activeRole === "research";
    const isTriage = l.activeRole === "triage";
    const isLogOnly = isResearch || isTriage;
    const pendingApr = state.approvals.find((a) => a.status === "pending" && a.laneId === l.id);
    const blocked = l.stage === "blocked" || l.contextStopped;
    const stepColor = getStepColor(row.pipeline, row.stepIdx);
    const color = pendingApr ? "#2EC4B6" : blocked ? "#F47067" : stepColor;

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
    pathEl.style.stroke = color;
    if (pathEl.dataset.hydrating !== "1" && !pathEl.classList.contains("spline-hydrating")) {
      if (pendingApr) {
        if (pathEl.getAttribute("stroke-dasharray") !== "7 5") pathEl.setAttribute("stroke-dasharray", "7 5");
      } else if (pathEl.hasAttribute("stroke-dasharray")) {
        pathEl.removeAttribute("stroke-dasharray");
      }
      pathEl.classList.toggle("spline-flowing", isRunning && !pendingApr);
    }
    animateSplinePath(pathEl, l.id, coordX, coordY, issueX, row.y);

    // Update or create lane row group (includes the straight Issue -> Agent connector so it moves in 100% lockstep!)
    let g = lanesLayer.querySelector(`[data-lane-key="${CSS.escape(l.id)}"]`);
    const isNew = !g;
    if (isNew) {
      g = document.createElementNS(SVG_NS, "g");
      g.setAttribute("class", "svg-node lane-row-group");
      g.dataset.laneKey = l.id;
      g.dataset.laneInspect = l.id;
      g.style.cursor = "pointer";
      g.style.transform = `translateY(${row.y}px)`;
      lanesLayer.appendChild(g);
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
    const roleLabel = isTriage
      ? "Triage Agent"
      : isResearch
        ? "Researcher"
        : l.activeRole === "routine"
          ? "Docs / Routine"
          : l.activeRole === "review"
            ? "Review Agent"
            : l.activeRole === "audit"
              ? "Audit Agent"
              : "Code Agent";
    const dashAttr = pendingApr ? 'stroke-dasharray="7 5"' : "";
    const flowClass = isRunning && !pendingApr ? 'class="spline-flowing"' : "";
    const age = fmtRelativeAge(l.lastActivityAt);
    const events = l.events || [];
    const lastEvt = events.length ? events[events.length - 1] : null;
    const isFailed = !isRunning && lastEvt && (lastEvt.kind === "turn.failed" || lastEvt.kind === "lane.interrupted");
    const isNoChanges = !isRunning && lastEvt && lastEvt.kind === "lane.no_changes";
    const hasCompleted = events.some((ev) => ev.kind === "turn.completed" || ev.kind === "research.completed" || ev.kind === "triage.completed");
    const liveActivity = state.laneActivity?.[l.id];
    const failSnippet = isFailed ? String(lastEvt.summary || "Turn failed").replace(/\s+/g, " ").slice(0, 38) : "";
    const statusLine = isRunning
      ? `${isTriage ? "Triaging" : isResearch ? "Researching" : "Running"} · ${age.text.replace(" ago", "")}${liveActivity ? ` — ${liveActivity}` : ""}`
      : pendingApr
        ? "Waiting for your approval"
        : blocked
          ? "Blocked · needs attention"
          : isFailed
            ? `⚠ ${lastEvt.kind === "lane.interrupted" ? "Interrupted (restart)" : failSnippet}`
            : isNoChanges
              ? "⚠ No file changes · click Diff"
              : age.stale
                ? `${age.text} · ${l.branch || "worktree"}`
                : hasCompleted
                  ? `✓ Done ${age.text} · ${l.branch || "worktree"}`
                  : `Idle · ${l.branch || "worktree"}`;
    const statusColor = isRunning
      ? color
      : pendingApr ? "#70ECE0" : blocked || isFailed ? "#FF9F99" : isNoChanges || age.stale ? "#FCE181" : hasCompleted ? "#8CE08C" : "#949494";

    // Keep inner .lane-agent-spline, .lane-card-pulse-layer, AND .lane-phase-wave persistent so CSS animations NEVER reset on %/timer refreshes!
    let innerSpline = g.querySelector(".lane-agent-spline");
    let cardPulseLayer = g.querySelector(".lane-card-pulse-layer");
    let contentGroup = g.querySelector(".lane-row-content");
    let phaseWaveEl = g.querySelector(".lane-phase-wave");
    if (!innerSpline || !cardPulseLayer || !contentGroup || !phaseWaveEl) {
      g.innerHTML = "";
      innerSpline = document.createElementNS(SVG_NS, "path");
      innerSpline.setAttribute("class", "lane-agent-spline");
      innerSpline.setAttribute("fill", "none");
      innerSpline.setAttribute("stroke-width", "2.4");
      cardPulseLayer = document.createElementNS(SVG_NS, "g");
      cardPulseLayer.setAttribute("class", "lane-card-pulse-layer");
      contentGroup = document.createElementNS(SVG_NS, "g");
      contentGroup.setAttribute("class", "lane-row-content");
      phaseWaveEl = document.createElementNS(SVG_NS, "text");
      phaseWaveEl.setAttribute("class", "lane-issue-text lane-phase-wave");
      phaseWaveEl.setAttribute("x", String(issueX));
      phaseWaveEl.setAttribute("y", "63");
      phaseWaveEl.setAttribute("text-anchor", "middle");
      phaseWaveEl.setAttribute("font-size", "10.5");
      phaseWaveEl.setAttribute("font-weight", "600");
      g.appendChild(innerSpline);
      g.appendChild(cardPulseLayer);
      g.appendChild(contentGroup);
      g.appendChild(phaseWaveEl);
    }
    const isHydrating = g.dataset.hydrating === "1";
    const innerD = `M ${issueX + 32} 0 L ${agentX} 0`;
    if (innerSpline.getAttribute("d") !== innerD) innerSpline.setAttribute("d", innerD);
    innerSpline.style.stroke = color;
    if (!isHydrating) {
      if (pendingApr) {
        if (innerSpline.getAttribute("stroke-dasharray") !== "7 5") innerSpline.setAttribute("stroke-dasharray", "7 5");
      } else if (innerSpline.hasAttribute("stroke-dasharray")) {
        innerSpline.removeAttribute("stroke-dasharray");
      }
      innerSpline.classList.toggle("spline-flowing", isRunning && !pendingApr);
    }

    // Hold card pulse until hydration finishes; key ONLY on active/geometry (never color) so color fades smoothly without restarting ripples!
    const cardPulseKey = !isNew && !isHydrating && isRunning && !pendingApr ? String(agentX) : "";
    if (cardPulseLayer.dataset.pulseKey !== cardPulseKey) {
      cardPulseLayer.dataset.pulseKey = cardPulseKey;
      cardPulseLayer.innerHTML = cardPulseKey
        ? `<rect class="agent-card-pulse" x="${agentX}" y="-28" width="410" height="56" rx="8" style="stroke:${color}"/>
           <rect class="agent-card-pulse agent-card-pulse-2" x="${agentX}" y="-28" width="410" height="56" rx="8" style="stroke:${color}"/>`
        : "";
    } else if (cardPulseKey) {
      for (const rect of cardPulseLayer.querySelectorAll(".agent-card-pulse")) {
        rect.style.stroke = color;
      }
    }

    const phaseLabel = row.pipeline.labels[row.stepIdx] || "";
    const phaseColor = pendingApr
      ? "#70ECE0"
      : blocked
        ? "#FF9F99"
        : isRunning
          ? color
          : "#949494";
    const phaseWaveKey = `${phaseLabel}:${isRunning && !pendingApr}`;
    phaseWaveEl.style.fill = phaseColor;
    if (phaseWaveEl.dataset.waveKey !== phaseWaveKey) {
      phaseWaveEl.dataset.waveKey = phaseWaveKey;
      if (isRunning && !pendingApr && phaseLabel) {
        phaseWaveEl.innerHTML = [...phaseLabel]
          .map(
            (ch, idx) =>
              `<tspan class="phase-char" style="animation-delay:${(idx * 0.12).toFixed(2)}s">${escapeHtml(ch)}</tspan>`,
          )
          .join("");
      } else {
        phaseWaveEl.textContent = phaseLabel;
      }
    }

    // Keep lane-row-content DOM nodes persistent after initial build so color transitions cross-fade smoothly and worker-pulse never restarts!
    if (!isHydrating) {
      const stepCountKey = String(row.pipeline.steps.length);
      const cardStroke = pendingApr ? "#2EC4B6" : blocked || isFailed ? "#F47067" : isRunning ? color : age.stale ? "#F2B84B" : "#2D2D2D";
      const issueTitleText = `${l.issueNumber ? `#${l.issueNumber} ` : ""}${shortTitle}`;
      const roleTitleText = `${roleLabel} · ${l.activeModel}`;
      const actionKey = pendingApr && pendingApr.kind !== "handoff"
        ? `approve:${pendingApr.id}`
        : blocked || pendingApr?.kind === "handoff"
          ? `restart:${l.id}`
          : `view:${isLogOnly ? "log" : "diff"}`;
      const actionMarkup = pendingApr && pendingApr.kind !== "handoff"
        ? `<g data-quick-approve="${escapeHtml(pendingApr.id)}"><rect x="${agentX + 328}" y="-13" width="70" height="26" rx="4" fill="#0D2F30" stroke="#2EC4B6"/><text x="${agentX + 363}" y="4" text-anchor="middle" fill="#70ECE0" font-size="11" font-weight="600">Approve</text></g>`
        : blocked || pendingApr?.kind === "handoff"
          ? `<g data-quick-restart="${escapeHtml(l.id)}"><rect x="${agentX + 328}" y="-13" width="70" height="26" rx="4" fill="#3A1416" stroke="#F47067"/><text x="${agentX + 363}" y="4" text-anchor="middle" fill="#FF9F99" font-size="11" font-weight="600">Restart</text></g>`
          : `<rect x="${agentX + 340}" y="-12" width="56" height="24" rx="4" fill="#242424" stroke="#3A3A3A"/><text x="${agentX + 368}" y="4" text-anchor="middle" fill="#C4C4C4" font-size="11" font-weight="600">${isLogOnly ? "Log" : "Diff"}</text>`;

      if (contentGroup.dataset.stepCount !== stepCountKey || !contentGroup.firstChild) {
        contentGroup.dataset.stepCount = stepCountKey;
        contentGroup.innerHTML = `
          <g class="lane-issue-ring-wrap" data-issue-ring="${escapeHtml(l.id)}">
            ${renderSegmentedIssueRing(issueX, 0, l.stage, row.stepIdx, blocked, Boolean(pendingApr), row.pipeline)}
          </g>
          <text class="lane-issue-text lane-issue-title" x="${issueX}" y="48" text-anchor="middle" fill="#F3F3F3" font-size="11.5" font-weight="700">${escapeHtml(issueTitleText)}</text>
          <g class="lane-agent-card">
            <rect class="lane-card-shell" x="${agentX}" y="-28" width="410" height="56" rx="8" fill="#1E1E1E" style="stroke:${cardStroke}" stroke-width="${isRunning ? 1.8 : 1.4}"/>
            <g class="lane-card-content">
              <circle class="lane-ctx-arc" cx="${agentX + 28}" cy="0" r="${lr}" fill="none" stroke="${contextColor(lPct)}" stroke-width="3" stroke-dasharray="${lArc.toFixed(1)} ${lCirc.toFixed(1)}" stroke-linecap="round" transform="rotate(-90 ${agentX + 28} 0)" style="opacity:${lPct > 0 ? 1 : 0}"/>
              <text class="lane-ctx-pct" x="${agentX + 28}" y="3.5" text-anchor="middle" fill="#F3F3F3" font-size="9" font-weight="700">${lPct.toFixed(0)}%</text>
              <circle class="worker-pulse" cx="${agentX + 58}" cy="-9" r="3.5" style="fill:${color};display:${isRunning ? "" : "none"}"/>
              <text class="lane-role-title" x="${agentX + (isRunning ? 67 : 54)}" y="-5" fill="#F3F3F3" font-size="12" font-weight="700">${escapeHtml(roleTitleText)}</text>
              <text class="lane-status-text" x="${agentX + 54}" y="13" style="fill:${statusColor}" font-size="11">${escapeHtml(statusLine)}</text>
              <g class="lane-action-slot" data-action-key="${escapeHtml(actionKey)}">${actionMarkup}</g>
            </g>
          </g>
        `;
      } else {
        for (const arc of contentGroup.querySelectorAll(".lane-ring-arc")) {
          const idx = Number(arc.dataset.stepIdx);
          arc.style.stroke = getRingArcColor(row.pipeline, idx, l.stage, row.stepIdx, blocked, Boolean(pendingApr));
        }
        const ringLabel = contentGroup.querySelector(".lane-ring-label");
        if (ringLabel) {
          const totalSteps = row.pipeline.steps.length;
          ringLabel.textContent = blocked ? "BLK" : `${Math.min(totalSteps, Math.max(1, row.stepIdx + 1))}/${totalSteps}`;
          ringLabel.style.fill = blocked ? "#FF9F99" : pendingApr ? "#70ECE0" : "#F3F3F3";
        }
        const titleEl = contentGroup.querySelector(".lane-issue-title");
        if (titleEl && titleEl.textContent !== issueTitleText) titleEl.textContent = issueTitleText;

        const shell = contentGroup.querySelector(".lane-card-shell");
        if (shell) {
          shell.style.stroke = cardStroke;
          shell.setAttribute("stroke-width", isRunning ? "1.8" : "1.4");
        }
        const ctxArc = contentGroup.querySelector(".lane-ctx-arc");
        if (ctxArc) {
          ctxArc.setAttribute("stroke", contextColor(lPct));
          ctxArc.setAttribute("stroke-dasharray", `${lArc.toFixed(1)} ${lCirc.toFixed(1)}`);
          ctxArc.style.opacity = lPct > 0 ? "1" : "0";
        }
        const ctxPct = contentGroup.querySelector(".lane-ctx-pct");
        if (ctxPct) ctxPct.textContent = `${lPct.toFixed(0)}%`;

        const pulseDot = contentGroup.querySelector(".worker-pulse");
        if (pulseDot) {
          pulseDot.style.fill = color;
          pulseDot.style.display = isRunning ? "" : "none";
        }
        const roleEl = contentGroup.querySelector(".lane-role-title");
        if (roleEl) {
          roleEl.setAttribute("x", String(agentX + (isRunning ? 67 : 54)));
          if (roleEl.textContent !== roleTitleText) roleEl.textContent = roleTitleText;
        }
        const statusEl = contentGroup.querySelector(".lane-status-text");
        if (statusEl) {
          statusEl.style.fill = statusColor;
          if (statusEl.textContent !== statusLine) statusEl.textContent = statusLine;
        }
        const actionSlot = contentGroup.querySelector(".lane-action-slot");
        if (actionSlot && actionSlot.dataset.actionKey !== actionKey) {
          actionSlot.dataset.actionKey = actionKey;
          actionSlot.innerHTML = actionMarkup;
        }
      }
    }

    if (isNew) {
      const staggerDelay = (state.pendingHydrateDelayMs || 0) + newLaneIndex * 130;
      newLaneIndex += 1;
      hydrateLaneRow(g, pathEl, isRunning && !pendingApr, staggerDelay);
    }
  }
}

function renderTopology() {
  if (state.activeProjectId !== "__hub__") {
    const project = state.projects.find((p) => p.id === state.activeProjectId);
    if (project) return renderProjectTopology(project);
  }
  const emptyHintEl = $("canvas-empty-hint");
  if (emptyHintEl) emptyHintEl.classList.remove("visible");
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
      const isRunning = ln.lane.status === "running" && !hasPending;
      const lnPipe = getLanePipeline(ln.lane);
      const lnStepColor = getStepColor(lnPipe, normalizeStageIndex(ln.lane.stage, ln.lane));
      const lColor = hasPending ? "#2EC4B6" : ln.lane.contextStopped || ln.lane.stage === "blocked" ? "#F47067" : lnStepColor;
      const lDash = hasPending ? 'stroke-dasharray="7 5"' : "";
      const lClass = isRunning ? 'class="spline-flowing"' : "";
      // Directly out of right edge of Project Ring (projX + 34) — ZERO dead space!
      parts.push(`<path ${lClass} d="M ${projX + 34} ${node.cy} C ${projX + 120} ${node.cy}, ${laneX - 95} ${ln.y}, ${laneX} ${ln.y}" fill="none" stroke="${lColor}" stroke-width="2.5" ${lDash}/>`);
    }
  }

  // 2. Central-Left HUB COORDINATOR Node (Double-walled Pointy-Top Hexagon — Portfolio Control Tower)
  const hubSelected = state.activeProjectId === "__hub__";
  const hubPulseRings = hubSelected && state.chatPending
    ? `<polygon class="coord-pulse-ring" points="${hexPoints(hubX, hubY, 50)}" stroke="#479EF5" stroke-linejoin="round"/>
       <polygon class="coord-pulse-ring coord-pulse-ring-2" points="${hexPoints(hubX, hubY, 50)}" stroke="#479EF5" stroke-linejoin="round"/>`
    : "";
  parts.push(`
    <g class="svg-node" data-node-hub="1" style="cursor:pointer">
      ${hubPulseRings}
      <polygon points="${hexPoints(hubX, hubY, 50)}" fill="none" stroke="${hubSelected ? "rgba(119,183,247,0.45)" : "rgba(119,183,247,0.18)"}" stroke-width="1.5" stroke-linejoin="round"/>
      <polygon points="${hexPoints(hubX, hubY, 43)}" fill="#1E1E1E" stroke="${hubSelected ? "#77B7F7" : "#2D2D2D"}" stroke-width="${hubSelected ? 2.5 : 2}" stroke-linejoin="round"/>
      <path d="M${hubX - 11} ${hubY - 11} h9 v9 h-9 z M${hubX + 2} ${hubY - 11} h9 v9 h-9 z M${hubX - 11} ${hubY + 2} h9 v9 h-9 z M${hubX + 2} ${hubY + 2} h9 v9 h-9 z" fill="#77B7F7"/>
      <text x="${hubX}" y="${hubY + 66}" text-anchor="middle" fill="#F3F3F3" font-size="12" font-weight="700">${hubSelected && state.chatPending ? "Working…" : "Hub Coordinator"}</text>
    </g>
  `);

  // 3. Project Orchestrator Nodes (Single Pointy-Top Hexagon + full-color icon + orbiting status badge)
  for (const node of projNodes) {
    const p = node.project;
    const selected = state.activeProjectId === p.id;
    const pct = Math.min(100, Math.max(0, Number(p.coordinatorContextPercent) || 0));
    const rArc = 24;
    const circ = 2 * Math.PI * rArc;
    const arcLen = (pct / 100) * circ;
    const shortLabel = (p.shortName || p.name).length > 18 ? `${(p.shortName || p.name).slice(0, 17)}…` : (p.shortName || p.name);

    const hasRunningLane = node.laneNodes.some((ln) => ln.lane.status === "running");
    parts.push(`
      <g class="svg-node" data-project-node="${escapeHtml(p.id)}" data-cx="${projX}" data-cy="${node.cy}" style="cursor:pointer">
        ${hasRunningLane ? `<polygon class="hub-proj-pulse" points="${hexPoints(projX, node.cy, 38)}" stroke="${node.state.color}" stroke-linejoin="round"/>` : ""}
        <polygon points="${hexPoints(projX, node.cy, 38)}" fill="#1E1E1E" stroke="${selected ? "#77B7F7" : node.state.color}" stroke-width="${selected ? 2.5 : 2}" stroke-linejoin="round"/>
        ${pct > 0 ? `<circle cx="${projX}" cy="${node.cy}" r="${rArc}" fill="none" stroke="${contextColor(pct)}" stroke-width="3" stroke-dasharray="${arcLen.toFixed(1)} ${circ.toFixed(1)}" stroke-linecap="round" transform="rotate(-90 ${projX} ${node.cy})"/>` : ""}
        ${renderProjectIcon(p, projX, node.cy)}
        ${renderOrbitBadge(projX, node.cy, 38, node.state.kind)}
        <text x="${projX}" y="${node.cy + 55}" text-anchor="middle" fill="#F3F3F3" font-size="12" font-weight="700">${escapeHtml(shortLabel)}</text>
      </g>
    `);

    // 4. In-Flight Worker Pills (trackless context arc + 1-click Approve/Restart + click to inspect diff)
    for (const ln of node.laneNodes) {
      const l = ln.lane;
      const pendingApr = state.approvals.find((a) => a.status === "pending" && a.laneId === l.id);
      const isRunning = l.status === "running" && !pendingApr;
      const stepColor = getStepColor(getLanePipeline(l), normalizeStageIndex(l.stage, l));
      const border = pendingApr ? "#2EC4B6" : l.contextStopped || l.stage === "blocked" ? "#F47067" : isRunning ? stepColor : "#2D2D2D";
      const lPct = Math.min(100, Math.max(0, Number(l.contextPercent) || 0));
      const lr = 13;
      const lCirc = 2 * Math.PI * lr;
      const lArc = (lPct / 100) * lCirc;
      const titleShort = l.title.length > 34 ? `${l.title.slice(0, 33)}…` : l.title;

      parts.push(`
        <g class="svg-node" data-lane-inspect="${escapeHtml(l.id)}" style="cursor:pointer">
          <rect x="${laneX}" y="${ln.y - 25}" width="400" height="50" rx="8" fill="#1E1E1E" stroke="${border}" stroke-width="${isRunning ? 1.6 : 1.3}"/>
          ${lPct > 0 ? `<circle cx="${laneX + 26}" cy="${ln.y}" r="${lr}" fill="none" stroke="${contextColor(lPct)}" stroke-width="3" stroke-dasharray="${lArc.toFixed(1)} ${lCirc.toFixed(1)}" stroke-linecap="round" transform="rotate(-90 ${laneX + 26} ${ln.y})"/>` : ""}
          <text x="${laneX + 26}" y="${ln.y + 3.5}" text-anchor="middle" fill="#F3F3F3" font-size="9" font-weight="700">${lPct.toFixed(0)}%</text>
          ${isRunning ? `<circle class="worker-pulse" cx="${laneX + 54}" cy="${ln.y - 8}" r="3.2" fill="${stepColor}"/>` : ""}
          <text x="${laneX + (isRunning ? 63 : 50)}" y="${ln.y - 4}" fill="#F3F3F3" font-size="12" font-weight="600">${l.issueNumber ? `#${l.issueNumber} ` : ""}${escapeHtml(titleShort)}</text>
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

  const pipeline = getLanePipeline(lane);
  const idx = normalizeStageIndex(lane.stage, lane);
  const blocked = lane.stage === "blocked" || lane.contextStopped;
  const total = pipeline.labels.length;
  const rows = pipeline.labels.map((label, i) => {
    const mark = blocked && i === idx ? "⬢" : i < idx ? "✓" : i === idx ? "●" : "○";
    const stepColor = getStepColor(pipeline, i);
    const color = blocked && i === idx ? "var(--danger-fg)" : i < idx ? stepColor : i === idx ? stepColor : "var(--fg-muted)";
    const style = i === idx ? `color:${color};font-weight:700` : `color:${color}`;
    return `<div style="${style}">${mark} ${i + 1}/${total} ${label}${i === idx ? " (current)" : ""}</div>`;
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

function extractDockUrlHost(previewText) {
  if (!previewText) return null;
  const m = String(previewText).match(/https?:\/\/[^\s"'<>]+/i);
  if (!m) return null;
  try {
    const u = new URL(m[0]);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

function formatDockPreview(raw) {
  if (!raw) return "";
  const str = String(raw).trim();
  if (str.startsWith("{")) {
    try {
      const obj = JSON.parse(str);
      if (obj.url) return `URL: ${obj.url}`;
      if (obj.fullCommandText) return obj.fullCommandText;
      if (obj.command) return obj.command;
      if (obj.path) return `${obj.kind || "path"}: ${obj.path}`;
      if (obj.fileName) return `${obj.kind || "file"}: ${obj.fileName}`;
      if (obj.intention) return obj.intention;
    } catch {
      // Fallback: extract "url":"..." even if JSON was truncated at 240 chars
      const urlMatch = str.match(/"url"\s*:\s*"([^"]+)/);
      if (urlMatch) return `URL: ${urlMatch[1]}`;
      const intMatch = str.match(/"intention"\s*:\s*"([^"]+)/);
      if (intMatch) return intMatch[1];
    }
  }
  return str;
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

  // Dehydrate resolved cards smoothly instead of snapping them away (and ALWAYS remove .leaving cards!)
  for (const el of [...track.querySelectorAll("[data-dock-card]")]) {
    if (!pendingIds.has(el.dataset.dockCard)) {
      if (el.dataset.removing !== "1") {
        el.dataset.removing = "1";
        el.classList.add("leaving");
        setTimeout(() => el.remove(), 250);
      }
    }
  }

  // Hydrate ONLY newly arrived cards (existing cards stay untouched in the DOM!)
  for (const item of pending) {
    if (track.querySelector(`[data-dock-card="${CSS.escape(item.id)}"]`)) continue;
    const lane = item.laneId ? state.lanes.find((l) => l.id === item.laneId) : null;
    const laneLabel = lane
      ? `${lane.issueNumber ? `#${lane.issueNumber} ` : ""}${lane.title}`
      : item.projectId;
    const cleanCmd = formatDockPreview(item.commandPreview) || (item.kind === "escalation" ? String(item.prompt || "Reached automatic safety cap — inspect findings or ask the Coordinator to escalate.") : "");
    const urlHost = item.kind === "permission" && !item.payload?.shipApproval ? extractDockUrlHost(cleanCmd) : null;
    const card = document.createElement("article");
    card.className = "dock-card";
    card.dataset.dockCard = item.id;
    card.innerHTML = `
      <div class="dock-card-kind" title="${escapeHtml(laneLabel)}">${escapeHtml(item.kind)} · ${escapeHtml(laneLabel)}</div>
      <div class="dock-card-body" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>
      ${cleanCmd ? `<div class="dock-card-cmd" title="${escapeHtml(cleanCmd)}">${escapeHtml(cleanCmd)}</div>` : ""}
      <div class="dock-card-actions">
        ${item.payload?.shipApproval
          ? `<button type="button" class="btn btn-primary btn-xs" data-dock-action="review-ship" data-approval-id="${escapeHtml(item.id)}" data-lane-id="${escapeHtml(item.laneId)}">Review &amp; Ship</button>`
          : item.kind === "handoff" && item.laneId
            ? `<button type="button" class="btn btn-primary btn-xs" data-dock-action="restart" data-approval-id="${escapeHtml(item.id)}" data-lane-id="${escapeHtml(item.laneId)}">Checkpoint &amp; Restart</button>`
            : item.kind === "escalation"
              ? `<button type="button" class="btn btn-primary btn-xs" data-dock-action="inspect-lane" data-approval-id="${escapeHtml(item.id)}" data-lane-id="${escapeHtml(item.laneId || "")}">Inspect Findings</button>
                 <button type="button" class="btn btn-subtle btn-xs" data-dock-action="ask-coord-escalation" data-approval-id="${escapeHtml(item.id)}" data-lane-id="${escapeHtml(item.laneId || "")}" data-project-id="${escapeHtml(item.projectId || "")}" data-lane-label="${escapeHtml(laneLabel)}">Ask Coordinator</button>
                 <button type="button" class="btn btn-ghost btn-xs" data-dock-action="deny" data-approval-id="${escapeHtml(item.id)}">Dismiss</button>`
              : `<button type="button" class="btn btn-primary btn-xs" data-dock-action="approve" data-approval-id="${escapeHtml(item.id)}">Approve</button>
                 ${urlHost ? `<button type="button" class="btn btn-subtle btn-xs" data-dock-action="approve-host" data-approval-id="${escapeHtml(item.id)}" data-url-host="${escapeHtml(urlHost)}" title="Approve all requests to ${escapeHtml(urlHost)}">Approve ${escapeHtml(urlHost)}</button>` : ""}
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
  const scope = project ? "project" : "hub";
  $("canvas-viewport").dataset.viewScope = scope;
  document.querySelector(".chat-pane")?.setAttribute("data-view-scope", scope);
  $("coord-identity").innerHTML = project
    ? `<div class="coord-identity-row">${project.iconSvg ? `<span class="coord-icon-mini">${project.iconSvg}</span>` : ""}<div><div style="display:flex;align-items:center;gap:6px"><span class="coord-title">${escapeHtml(project.name)} Coordinator</span><span class="tag tag-ok">PROJECT</span></div><span class="muted-label">${escapeHtml(project.repo)}</span></div></div>`
    : `<div class="coord-identity-row"><div><div style="display:flex;align-items:center;gap:6px"><span class="coord-title">Hub Coordinator</span><span class="tag tag-brand">HUB</span></div><span class="muted-label">All projects · portfolio supervision</span></div></div>`;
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
    (m, idx) =>
      `<div class="chat-msg ${escapeHtml(m.role)}" data-msg-idx="${idx}" title="Right-click to copy full message"><div class="chat-msg-meta"><span>${escapeHtml(m.role === "user" ? "You" : m.model || "Coordinator")}</span><button type="button" class="chat-copy-btn" data-copy-msg="${idx}" aria-label="Copy message">Copy</button></div><div class="chat-msg-body">${renderSafeMarkdown(m.content)}</div></div>`,
  );
  if (state.streamingReply) {
    htmlParts.push(`<div class="chat-msg assistant" data-msg-streaming="1"><div class="chat-msg-meta"><span>${escapeHtml(coordModel)} · responding</span></div><div class="chat-msg-body">${renderSafeMarkdown(state.streamingReply)}</div></div>`);
  }
  state._renderedMsgs = msgs;
  const nextHtml = htmlParts.join("");
  if (container.dataset.chatHash !== nextHtml) {
    const prevScrollTop = container.scrollTop;
    const wasAtBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 48;
    container.dataset.chatHash = nextHtml;
    container.innerHTML = nextHtml;
    if (wasAtBottom || state.forceChatScrollBottom) {
      container.scrollTop = container.scrollHeight;
      state.forceChatScrollBottom = false;
    } else {
      container.scrollTop = prevScrollTop;
    }
  }
  renderChatWorkingBar();
}

function renderChatWorkingBar() {
  const bar = $("chat-working-bar");
  if (!bar) return;
  if (!state.chatPending) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  const elapsedSec = state.chatStartedAt ? Math.max(0, Math.floor((Date.now() - state.chatStartedAt) / 1000)) : 0;
  const activity = state.chatActivity || "Working…";
  $("chat-working-text").textContent = `Working · ${elapsedSec}s — ${activity}`;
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

function syncCanvasGrid({ positionOnly = false } = {}) {
  const vp = $("canvas-viewport");
  if (!vp) return;
  if (!positionOnly) {
    const base = vp.dataset.viewScope === "hub" ? 40 : 24;
    const spacing = Math.max(8, base * state.pan.scale);
    const sizeStr = `${spacing.toFixed(2)}px ${spacing.toFixed(2)}px`;
    if (vp.style.backgroundSize !== sizeStr) {
      vp.style.backgroundSize = sizeStr;
    }
  }
  vp.style.backgroundPosition = `${state.pan.x.toFixed(2)}px ${state.pan.y.toFixed(2)}px`;
}

let fitAnimRaf = null;
function cancelFitAnim() {
  if (fitAnimRaf) {
    cancelAnimationFrame(fitAnimRaf);
    fitAnimRaf = null;
  }
}

function fitGraphToViewport({ animate = true } = {}) {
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
  const targetScale = Math.round(Math.min(1.05, Math.max(0.25, Math.min(availW / bbox.width, availH / bbox.height))) * 100) / 100;
  const cx = bbox.x + bbox.width / 2;
  const cy = bbox.y + bbox.height / 2;
  const targetX = Math.round(vpRect.width / 2 - cx * targetScale);
  const targetY = Math.round(padTop + availH / 2 - cy * targetScale);

  cancelFitAnim();
  const dx = Math.abs(targetX - state.pan.x);
  const dy = Math.abs(targetY - state.pan.y);
  const ds = Math.abs(targetScale - state.pan.scale);
  state.needsFit = false;

  if (!animate || (dx < 1 && dy < 1 && ds < 0.005)) {
    state.pan.scale = targetScale;
    state.pan.x = targetX;
    state.pan.y = targetY;
    g.setAttribute("transform", `translate(${state.pan.x}, ${state.pan.y}) scale(${state.pan.scale})`);
    syncCanvasGrid();
    return;
  }

  const fromX = state.pan.x;
  const fromY = state.pan.y;
  const fromS = state.pan.scale;
  const scaleChanged = Math.abs(targetScale - fromS) > 0.005;
  const start = performance.now();
  const duration = 480;
  const easeOut = (t) => 1 - Math.pow(1 - t, 4);
  const step = (now) => {
    const t = Math.min(1, (now - start) / duration);
    const e = easeOut(t);
    state.pan.x = fromX + (targetX - fromX) * e;
    state.pan.y = fromY + (targetY - fromY) * e;
    state.pan.scale = fromS + (targetScale - fromS) * e;
    const curG = document.getElementById("graph-transform");
    if (curG) {
      curG.setAttribute(
        "transform",
        `translate(${state.pan.x.toFixed(2)}, ${state.pan.y.toFixed(2)}) scale(${state.pan.scale.toFixed(4)})`,
      );
    }
    syncCanvasGrid({ positionOnly: !scaleChanged });
    if (t < 1) {
      fitAnimRaf = requestAnimationFrame(step);
    } else {
      fitAnimRaf = null;
      state.pan.x = targetX;
      state.pan.y = targetY;
      state.pan.scale = targetScale;
      if (curG) curG.setAttribute("transform", `translate(${targetX}, ${targetY}) scale(${targetScale})`);
      syncCanvasGrid();
    }
  };
  fitAnimRaf = requestAnimationFrame(step);
}

let lastRenderedLaneCount = -1;
let recenterTimer = null;
let fitDebounceTimer = null;
function renderAll() {
  renderBreadcrumbAndToolbar();
  const visibleCount = state.activeProjectId === "__hub__"
    ? state.lanes.length
    : state.lanes.filter((l) => l.projectId === state.activeProjectId).length;
  const isInitialFit = state.needsFit;
  const expandingFromEmpty = !isInitialFit && lastRenderedLaneCount === 0 && visibleCount > 0;
  const addingMoreLanes = !isInitialFit && lastRenderedLaneCount > 0 && visibleCount > lastRenderedLaneCount;
  const shrinkingLanes = !isInitialFit && lastRenderedLaneCount > 0 && visibleCount < lastRenderedLaneCount;

  // Wait for the Coordinator/camera glide to settle before hydrating new lanes (cascading +130ms each).
  state.pendingHydrateDelayMs = expandingFromEmpty ? 360 : addingMoreLanes ? 200 : 0;
  renderTopology();
  state.pendingHydrateDelayMs = 0;

  if (isInitialFit) {
    clearTimeout(recenterTimer);
    clearTimeout(fitDebounceTimer);
    lastRenderedLaneCount = visibleCount;
    fitGraphToViewport({ animate: false });
  } else if (shrinkingLanes) {
    clearTimeout(recenterTimer);
    clearTimeout(fitDebounceTimer);
    lastRenderedLaneCount = visibleCount;
    // Wait for the dehydrating lane to finish exiting (980ms) before gliding the camera/orchestrator to refit.
    recenterTimer = setTimeout(() => {
      recenterTimer = null;
      fitGraphToViewport({ animate: true });
    }, 980);
  } else if (visibleCount !== lastRenderedLaneCount) {
    clearTimeout(recenterTimer);
    clearTimeout(fitDebounceTimer);
    lastRenderedLaneCount = visibleCount;
    // Debounce rapid multi-lane bursts (e.g. 6 parallel dispatches) into ONE smooth camera glide.
    fitDebounceTimer = setTimeout(() => {
      fitDebounceTimer = null;
      fitGraphToViewport({ animate: true });
    }, 160);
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
  es.addEventListener("lane.activity", (e) => {
    const evt = JSON.parse(e.data);
    if (evt.payload?.laneId) {
      if (!state.laneActivity) state.laneActivity = {};
      state.laneActivity[evt.payload.laneId] = evt.payload.text || "";
      renderTopology();
    }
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
  cancelFitAnim();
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
  cancelFitAnim();
  const factor = e.deltaY < 0 ? 1.08 : 0.92;
  state.pan.scale = Math.min(2, Math.max(0.25, state.pan.scale * factor));
  applyGraphTransform();
}, { passive: false });

$("btn-zoom-in").addEventListener("click", () => { state.pan.scale = Math.min(2, state.pan.scale + 0.15); applyGraphTransform(); });
$("btn-zoom-out").addEventListener("click", () => { state.pan.scale = Math.max(0.25, state.pan.scale - 0.15); applyGraphTransform(); });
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
    } else if (ctrl === "stop-all-lanes") {
      const res = await api(`/api/projects/${encodeURIComponent(pid)}/lanes/stop-all`, { method: "POST", body: {} });
      showToast(`Stopped ${res.count} active agent(s). Worktrees preserved.`);
    } else if (ctrl === "resume-all-lanes") {
      const res = await api(`/api/projects/${encodeURIComponent(pid)}/lanes/resume-all`, { method: "POST", body: {} });
      showToast(`Resumed ${res.count} agent(s) directly (0 coordinator tokens).`);
    } else if (ctrl === "file-issue") {
      openFileIssueModal(pid);
      return;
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
  if (action === "inspect-lane" && laneId) {
    state.inspectedLaneId = laneId;
    const lane = state.lanes.find((l) => l.id === laneId);
    const data = await api(`/api/lanes/${encodeURIComponent(laneId)}/diff`);
    $("diff-modal-title").textContent = lane ? `${lane.issueNumber ? `#${lane.issueNumber} ` : ""}${lane.title}` : "Worker Evidence & Diff";
    $("diff-meta").textContent = `${lane?.activeModel || ""} · ${data.branch || "no branch"} · ${data.changedFiles?.length || 0} file(s) changed`;
    const events = lane?.events || [];
    $("diff-activity").textContent = events.length
      ? events.map((ev) => `[${new Date(ev.createdAt).toLocaleTimeString()}] ${ev.summary}`).join("\n")
      : "No worker turns recorded yet.";
    $("diff-content").className = "gh-diff";
    $("diff-content").innerHTML = renderGitHubDiff(data.diff || data.status || "");
    $("modal-diff").showModal();
    return;
  }
  if (action === "ask-coord-escalation") {
    const label = btn.dataset.laneLabel || laneId;
    const targetProjectId = btn.dataset.projectId || null;
    await api(`/api/approvals/${encodeURIComponent(approvalId)}/decide`, {
      method: "POST",
      body: { status: "answered", decisionNote: "Escalated to Coordinator for diagnosis" },
    }).catch(() => {});
    if (targetProjectId && state.activeProjectId !== targetProjectId) {
      await refreshBootstrap(targetProjectId);
    }
    $("chat-input").value = `Lane ${laneId} (${label}) hit the automatic review/escalation cap. Inspect its recent review findings and diff, explain what's blocking it, and recommend whether to escalate to a stronger model, fix, or ship.`;
    $("chat-form").requestSubmit();
    return;
  }
  const card = btn.closest(".dock-card");
  if (card) {
    card.dataset.removing = "1";
    card.classList.add("leaving");
  }
  try {
    if (action === "restart" && laneId) {
      await api(`/api/lanes/${encodeURIComponent(laneId)}/checkpoint-restart`, { method: "POST", body: {} });
    } else if (action === "approve-host") {
      const host = btn.dataset.urlHost;
      await api(`/api/approvals/${encodeURIComponent(approvalId)}/decide`, {
        method: "POST",
        body: { status: "approved", allowUrlHost: host },
      });
      // Also resolve any other currently pending cards for the same host immediately in UI/server
      const sameHost = state.approvals.filter(
        (a) => a.status === "pending" && a.id !== approvalId && a.kind === "permission" && extractDockUrlHost(formatDockPreview(a.commandPreview)) === host,
      );
      if (sameHost.length) {
        await Promise.all(
          sameHost.map((a) =>
            api(`/api/approvals/${encodeURIComponent(a.id)}/decide`, {
              method: "POST",
              body: { status: "approved", decisionNote: `Approved base URL ${host}` },
            }).catch(() => {}),
          ),
        );
      }
      showToast(`Approved ${host} (${sameHost.length + 1} queued request(s) + future pages).`);
    } else {
      await api(`/api/approvals/${encodeURIComponent(approvalId)}/decide`, {
        method: "POST",
        body: { status: action === "approve" ? "approved" : "denied" },
      });
    }
    setTimeout(() => {
      card?.remove();
      refreshBootstrap().catch(() => {});
    }, 250);
  } catch (err) {
    if (card) {
      delete card.dataset.removing;
      card.classList.remove("leaving");
    }
    showToast(err.message);
  }
});

function stepActionDock(dir) {
  const track = $("dock-track");
  const firstCard = track?.querySelector(".dock-card:not(.leaving)");
  if (!track || !firstCard) return;
  const stride = Math.round(firstCard.getBoundingClientRect().width + 10);
  const currentIndex = Math.round(track.scrollLeft / stride);
  const nextIndex = Math.max(0, currentIndex + dir);
  track.scrollTo({ left: nextIndex * stride, behavior: "smooth" });
}

$("btn-dock-prev").addEventListener("click", () => stepActionDock(-1));
$("btn-dock-next").addEventListener("click", () => stepActionDock(1));
$("action-dock").addEventListener("keydown", (e) => {
  if (e.key === "ArrowLeft") { e.preventDefault(); stepActionDock(-1); }
  else if (e.key === "ArrowRight") { e.preventDefault(); stepActionDock(1); }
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

// Right-click or click hover Copy button on any chat bubble to copy the full raw response
async function copyChatMessageText(text) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    showToast("Copied full message to clipboard.");
  } catch {
    showToast("Clipboard copy failed — try selecting text manually.");
  }
}
$("chat-messages").addEventListener("click", (e) => {
  const btn = e.target.closest("[data-copy-msg]");
  if (!btn) return;
  const msg = state._renderedMsgs?.[Number(btn.dataset.copyMsg)];
  if (msg?.content) copyChatMessageText(msg.content);
});
$("chat-messages").addEventListener("contextmenu", (e) => {
  // Preserve native browser context menu if user has highlighted a partial text selection
  if (window.getSelection?.()?.toString().trim()) return;
  const bubble = e.target.closest(".chat-msg");
  if (!bubble) return;
  const text = bubble.dataset.msgStreaming === "1"
    ? state.streamingReply
    : state._renderedMsgs?.[Number(bubble.dataset.msgIdx)]?.content;
  if (!text) return;
  e.preventDefault();
  copyChatMessageText(text);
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
  state.chatStartedAt = Date.now();
  state.forceChatScrollBottom = true;
  state.chatActivity = "Thinking…";
  state.optimisticUserMsg = content;
  state.streamingReply = "";
  $("chat-send-btn").disabled = true;
  $("chat-send-btn").textContent = "Working…";
  document.querySelectorAll("[data-quick-prompt]").forEach((b) => { b.disabled = true; });
  renderChat();
  renderTopology();
  try {
    await api("/api/coordinator/chat", { method: "POST", body: { projectId: state.activeProjectId, content } });
    await refreshBootstrap();
  } catch (err) {
    showToast(err.message);
  } finally {
    state.chatPending = false;
    state.chatStartedAt = null;
    state.chatActivity = "";
    state.optimisticUserMsg = null;
    state.streamingReply = "";
    $("chat-send-btn").disabled = false;
    $("chat-send-btn").textContent = "Send";
    document.querySelectorAll("[data-quick-prompt]").forEach((b) => { b.disabled = false; });
    renderChat();
    renderTopology();
  }
});

// Evidence Inspector direct worker lifecycle controls (Resume / Stop / Discard — zero Coordinator tokens)
$("btn-diff-resume").addEventListener("click", async () => {
  if (!state.inspectedLaneId) return;
  try {
    await api(`/api/lanes/${encodeURIComponent(state.inspectedLaneId)}/resume`, {
      method: "POST",
      body: {},
    });
    $("modal-diff").close();
    showToast("Resumed worker with full issue context.");
    await refreshBootstrap();
  } catch (err) {
    showToast(err.message);
  }
});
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

// --- Phase 2 UI: Manual Issue Filing, Weekly Updates (5->3 Stoplight), Capability Library & Knowledge Base ---
function syncIssuePriorityOptions() {
  const isBug = $("issue-type").value === "bug";
  const sel = $("issue-priority");
  for (const opt of sel.options) {
    opt.disabled = isBug && !["P0", "P1"].includes(opt.value);
  }
  if (isBug && !["P0", "P1"].includes(sel.value)) {
    sel.value = "P1";
  }
}
$("issue-type").addEventListener("change", syncIssuePriorityOptions);

function openFileIssueModal(defaultProjectId = null) {
  const sel = $("issue-project-id");
  sel.innerHTML = state.projects
    .map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} (${escapeHtml(p.repo)})</option>`)
    .join("");
  const target = defaultProjectId || (state.activeProjectId !== "__hub__" ? state.activeProjectId : state.projects[0]?.id);
  if (target) sel.value = target;
  $("issue-title").value = "";
  $("issue-lane").value = "";
  $("issue-body").value = "";
  $("issue-start-worker").checked = false;
  syncIssuePriorityOptions();
  $("modal-file-issue").showModal();
  $("issue-title").focus();
}

$("form-file-issue").addEventListener("submit", async (e) => {
  e.preventDefault();
  const pid = $("issue-project-id").value;
  if (!pid) return;
  try {
    const res = await api(`/api/projects/${encodeURIComponent(pid)}/issues`, {
      method: "POST",
      body: {
        title: $("issue-title").value.trim(),
        type: $("issue-type").value,
        priority: $("issue-priority").value,
        lane: $("issue-lane").value.trim() || null,
        body: $("issue-body").value.trim(),
        startWorker: $("issue-start-worker").checked,
      },
    });
    $("modal-file-issue").close();
    showToast(`Filed #${res.issue?.number || "new"} (${res.issue?.type}, ${res.issue?.priority})${res.lane ? " & started worker" : ""}.`);
    await refreshBootstrap();
  } catch (err) {
    showToast(err.message);
  }
});

let weeklyState = { overview: null, activeDraftId: null };
async function renderWeeklyModal() {
  const overview = await api("/api/weekly/overview");
  weeklyState.overview = overview;
  const draft =
    (weeklyState.activeDraftId && overview.drafts.find((d) => d.id === weeklyState.activeDraftId)) ||
    overview.drafts[0] ||
    null;
  weeklyState.activeDraftId = draft?.id || null;

  const projectRows = overview.projects
    .map((p) => `
      <div class="p2-row">
        <div>
          <strong>${escapeHtml(p.name)}</strong>
          <span class="tag ${p.lockedExcluded ? "tag-subtle" : "tag-brand"}">${escapeHtml(p.category)}</span>
        </div>
        ${p.lockedExcluded
          ? `<span class="tag tag-subtle" title="Personal projects are permanently excluded from work updates">Locked: Excluded</span>`
          : `<button type="button" class="btn ${p.includeInWeekly ? "btn-primary" : "btn-subtle"} btn-xs" data-wk-toggle="${escapeHtml(p.id)}" data-wk-next="${!p.includeInWeekly}">${p.includeInWeekly ? "Included in Weekly" : "Excluded"}</button>`
        }
      </div>
    `)
    .join("");

  let draftHtml = `<div class="muted-label">No weekly draft yet. Click "Prepare 5 Candidates" to build a Stoplight Summary from included work projects.</div>`;
  if (draft) {
    const selectedSet = new Set(draft.selectedIndices || []);
    const highlightMap = new Map((draft.approvedHighlights || []).map((h) => [h.index, h.text]));
    const candRows = draft.candidates.length
      ? draft.candidates
          .map((c) => `
            <div class="candidate-row">
              <div class="candidate-head">
                <input type="checkbox" data-wk-cand="${c.index}" ${selectedSet.has(c.index) ? "checked" : ""}>
                <strong>#${c.index} · ${escapeHtml(c.projectLabel)}</strong>
                <span class="tag tag-subtle">${escapeHtml(c.stageLabel)}</span>
                <span class="muted-label">${escapeHtml(c.eventDate)}</span>
              </div>
              <input type="text" class="ide-input" data-wk-edit="${c.index}" value="${escapeHtml(highlightMap.get(c.index) || c.text)}">
            </div>
          `)
          .join("")
      : `<div class="muted-label">No status events in ${escapeHtml(draft.startDate)} to ${escapeHtml(draft.endDate)} for included work projects.</div>`;

    const emailSection = draft.emailMarkdown
      ? `
        <div class="p2-section">
          <div class="modal-header">
            <span class="telemetry-label">APPROVED OUTLOOK-READY EMAIL (${escapeHtml(draft.startDate)} → ${escapeHtml(draft.endDate)})</span>
            <button type="button" class="btn btn-primary btn-xs" data-wk-copy-outlook="${escapeHtml(draft.id)}">Copy for Outlook</button>
          </div>
          <pre class="code-block" style="max-height:220px">${escapeHtml(draft.emailMarkdown)}</pre>
        </div>
        ${(draft.monthlyNarratives || []).length ? `
          <div class="p2-section">
            <span class="telemetry-label">ALIGNED MONTHLY NARRATIVES (YEAR-END ARCHIVE)</span>
            ${draft.monthlyNarratives.map((n) => `<pre class="code-block" style="max-height:140px">${escapeHtml(n.markdown)}</pre>`).join("")}
          </div>
        ` : ""}
      `
      : "";

    draftHtml = `
      <div class="p2-section">
        <div class="modal-header">
          <span class="telemetry-label">STOPLIGHT CANDIDATES (${escapeHtml(draft.startDate)} → ${escapeHtml(draft.endDate)} · ${escapeHtml(draft.status)})</span>
          <div style="display:flex;gap:6px">
            <button type="button" class="btn btn-subtle btn-xs" data-wk-select="${escapeHtml(draft.id)}">Save Pick-3 Wording</button>
            <button type="button" class="btn btn-primary btn-xs" data-wk-approve="${escapeHtml(draft.id)}" ${draft.approvedHighlights?.length ? "" : "disabled"}>Approve &amp; Compose Email</button>
          </div>
        </div>
        <div class="muted-label">Pick up to 3 candidates, refine plain-English wording, then approve to generate Outlook HTML + monthly narratives.</div>
        ${candRows}
      </div>
      ${emailSection}
    `;
  }

  const workProjects = overview.projects.filter((p) => !p.lockedExcluded);
  $("weekly-modal-body").innerHTML = `
    <div class="p2-section">
      <div class="modal-header">
        <span class="telemetry-label">PROJECT WEEKLY INCLUSION (PERSONAL PERMANENTLY EXCLUDED)</span>
        <button type="button" class="btn btn-primary btn-xs" data-wk-prepare="1">Prepare 5 Candidates</button>
      </div>
      ${projectRows || `<div class="muted-label">No enrolled projects.</div>`}
    </div>
    <div class="p2-section">
      <span class="telemetry-label">LOG MANUAL / OFF-CADENCE STATUS EVENT</span>
      <div class="form-row-2">
        <select id="wk-evt-project" class="ide-select">${workProjects.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)}</option>`).join("")}</select>
        <select id="wk-evt-stage" class="ide-select">
          <option value="shipped">Shipped</option>
          <option value="prototyped">Prototyped</option>
          <option value="in_review">In Review</option>
          <option value="designed">Designed</option>
          <option value="scoped">Scoped</option>
        </select>
      </div>
      <div style="display:flex;gap:8px">
        <input id="wk-evt-outcome" class="ide-input" type="text" placeholder="Plain-English outcome (what became possible or decided)" style="flex:1">
        <button type="button" class="btn btn-subtle btn-xs" data-wk-add-event="1">Log Event</button>
      </div>
    </div>
    ${draftHtml}
  `;
}

async function openWeeklyModal() {
  try {
    await renderWeeklyModal();
    $("modal-weekly").showModal();
  } catch (err) {
    showToast(err.message);
  }
}

$("weekly-modal-body").addEventListener("click", async (e) => {
  const toggleBtn = e.target.closest("[data-wk-toggle]");
  if (toggleBtn) {
    try {
      await api(`/api/projects/${encodeURIComponent(toggleBtn.dataset.wkToggle)}/weekly-inclusion`, {
        method: "POST",
        body: { includeInWeekly: toggleBtn.dataset.wkNext === "true" },
      });
      await renderWeeklyModal();
      await refreshBootstrap();
    } catch (err) {
      showToast(err.message);
    }
    return;
  }
  if (e.target.closest("[data-wk-add-event]")) {
    const pid = $("wk-evt-project")?.value;
    const outcome = $("wk-evt-outcome")?.value.trim();
    if (!pid || !outcome) return showToast("Choose a work project and enter a plain-English outcome.");
    try {
      await api("/api/weekly/events", {
        method: "POST",
        body: { projectId: pid, headline: outcome, outcome, stageLabel: $("wk-evt-stage")?.value || "shipped" },
      });
      showToast("Status event logged.");
      await renderWeeklyModal();
    } catch (err) {
      showToast(err.message);
    }
    return;
  }
  if (e.target.closest("[data-wk-prepare]")) {
    try {
      const draft = await api("/api/weekly/drafts/prepare", { method: "POST", body: {} });
      weeklyState.activeDraftId = draft.id;
      showToast(`Prepared ${draft.candidates.length} Stoplight candidate(s).`);
      await renderWeeklyModal();
    } catch (err) {
      showToast(err.message);
    }
    return;
  }
  const selectBtn = e.target.closest("[data-wk-select]");
  if (selectBtn) {
    const draftId = selectBtn.dataset.wkSelect;
    const selectedIndices = [...$("weekly-modal-body").querySelectorAll("[data-wk-cand]:checked")].map((el) => Number(el.dataset.wkCand));
    const wordingEdits = {};
    for (const el of $("weekly-modal-body").querySelectorAll("[data-wk-edit]")) {
      wordingEdits[el.dataset.wkEdit] = el.value.trim();
    }
    try {
      await api(`/api/weekly/drafts/${encodeURIComponent(draftId)}/select`, {
        method: "POST",
        body: { selectedIndices, wordingEdits },
      });
      showToast("Saved pick-3 wording. Review and click Approve & Compose Email.");
      await renderWeeklyModal();
    } catch (err) {
      showToast(err.message);
    }
    return;
  }
  const approveBtn = e.target.closest("[data-wk-approve]");
  if (approveBtn) {
    try {
      await api(`/api/weekly/drafts/${encodeURIComponent(approveBtn.dataset.wkApprove)}/approve`, { method: "POST", body: {} });
      showToast("Weekly email & monthly narratives composed.");
      await renderWeeklyModal();
    } catch (err) {
      showToast(err.message);
    }
    return;
  }
  const copyBtn = e.target.closest("[data-wk-copy-outlook]");
  if (copyBtn) {
    const draft = weeklyState.overview?.drafts.find((d) => d.id === copyBtn.dataset.wkCopyOutlook);
    if (!draft?.emailMarkdown) return;
    try {
      if (navigator.clipboard?.write && typeof ClipboardItem !== "undefined" && draft.emailHtml) {
        await navigator.clipboard.write([
          new ClipboardItem({
            "text/html": new Blob([draft.emailHtml], { type: "text/html" }),
            "text/plain": new Blob([draft.emailMarkdown], { type: "text/plain" }),
          }),
        ]);
      } else {
        await navigator.clipboard.writeText(draft.emailMarkdown);
      }
      showToast("Copied Outlook-formatted weekly email to clipboard.");
    } catch {
      showToast("Clipboard permission denied — select and copy the preview text.");
    }
  }
});

let activeLibraryTab = "library";
async function renderLibraryModal() {
  document.querySelectorAll("[data-lib-tab]").forEach((t) => {
    const on = t.dataset.libTab === activeLibraryTab;
    t.classList.toggle("active", on);
    t.setAttribute("aria-selected", String(on));
  });

  if (activeLibraryTab === "library") {
    const data = await api("/api/library/manifest");
    const catSummary = Object.entries(data.byCategory || {})
      .map(([k, v]) => `<span class="tag tag-subtle">${escapeHtml(k)}: ${v}</span>`)
      .join(" ");
    const rows = (data.projects || [])
      .map((p) => {
        const badgeCls = p.status === "up_to_date" ? "tag-ok" : p.status === "drift" ? "tag-warn" : "tag-subtle";
        const label = p.status === "up_to_date" ? "Up to date" : p.status === "drift" ? `Drift (${p.driftedFiles.length})` : p.status.replace("_", " ");
        return `
          <div class="p2-row">
            <div>
              <strong>${escapeHtml(p.projectName)}</strong>
              <span class="tag ${badgeCls}">${escapeHtml(label)}</span>
              ${p.installedVersion ? `<span class="muted-label mono">v:${escapeHtml(p.installedVersion)}</span>` : ""}
            </div>
            <button type="button" class="btn btn-subtle btn-xs" data-lib-sync="${escapeHtml(p.projectId)}">Sync</button>
          </div>
        `;
      })
      .join("");
    $("library-modal-body").innerHTML = `
      <div class="p2-section">
        <div class="modal-header">
          <div>
            <span class="telemetry-label">CANONICAL HUB CAPABILITY LIBRARY</span>
            <div style="margin-top:4px;display:flex;gap:6px;flex-wrap:wrap;align-items:center">
              <span class="tag tag-brand mono">v:${escapeHtml(data.version)}</span>
              <span class="muted-label">${data.assetCount} canonical files</span>
              ${catSummary}
            </div>
          </div>
          <button type="button" class="btn btn-primary btn-xs" data-lib-sync="__all__">Sync All Projects</button>
        </div>
      </div>
      <div class="p2-section">
        <span class="telemetry-label">CONNECTED PROJECTS</span>
        ${rows || `<div class="muted-label">No enrolled projects.</div>`}
      </div>
    `;
  } else {
    const query = $("kb-search")?.value?.trim() || "";
    const data = await api(`/api/knowledge${query ? `?q=${encodeURIComponent(query)}` : ""}`);
    const noteCards = (data.notes || [])
      .map((n) => `
        <div class="note-card">
          <div class="note-card-head">
            <div>
              <strong>${escapeHtml(n.title)}</strong>
              <span class="tag ${n.scope === "global" ? "tag-brand" : "tag-subtle"}">${escapeHtml(n.scope === "global" ? "Global" : n.projectId)}</span>
              ${(n.tags || []).map((t) => `<span class="tag tag-subtle">${escapeHtml(t)}</span>`).join(" ")}
            </div>
            <button type="button" class="btn btn-danger btn-xs" data-kb-del="${escapeHtml(n.id)}">Delete</button>
          </div>
          <div class="chat-msg-body">${escapeHtml(n.content)}</div>
        </div>
      `)
      .join("");

    $("library-modal-body").innerHTML = `
      <div class="p2-section">
        <span class="telemetry-label">ADD SHARED KNOWLEDGE NOTE</span>
        <div class="form-row-2">
          <select id="kb-scope" class="ide-select">
            <option value="global">Global (all projects)</option>
            ${state.projects.map((p) => `<option value="project:${escapeHtml(p.id)}">Project: ${escapeHtml(p.name)}</option>`).join("")}
          </select>
          <input id="kb-tags" class="ide-input" type="text" placeholder="Tags (comma-separated)">
        </div>
        <input id="kb-title" class="ide-input" type="text" placeholder="Note title (convention, architecture decision, gotcha)">
        <textarea id="kb-content" class="chat-textarea" rows="2" placeholder="Concise durable knowledge for operators and coordinators..."></textarea>
        <div style="display:flex;justify-content:flex-end">
          <button type="button" class="btn btn-primary btn-xs" data-kb-save="1">Save Note</button>
        </div>
      </div>
      <div class="p2-section">
        <div class="modal-header">
          <span class="telemetry-label">KNOWLEDGE NOTES (${(data.notes || []).length})</span>
          <input id="kb-search" class="ide-input" type="search" value="${escapeHtml(query)}" placeholder="Filter notes..." style="max-width:220px">
        </div>
        ${noteCards || `<div class="muted-label">No knowledge notes yet.</div>`}
      </div>
    `;
    $("kb-search")?.addEventListener("change", () => renderLibraryModal());
  }
}

async function openLibraryModal(tab = "library") {
  activeLibraryTab = tab;
  try {
    await renderLibraryModal();
    $("modal-library").showModal();
  } catch (err) {
    showToast(err.message);
  }
}

document.querySelectorAll("[data-lib-tab]").forEach((btn) => {
  btn.addEventListener("click", () => {
    activeLibraryTab = btn.dataset.libTab;
    renderLibraryModal().catch((err) => showToast(err.message));
  });
});

$("library-modal-body").addEventListener("click", async (e) => {
  const syncBtn = e.target.closest("[data-lib-sync]");
  if (syncBtn) {
    const pid = syncBtn.dataset.libSync === "__all__" ? null : syncBtn.dataset.libSync;
    try {
      const res = await api("/api/library/sync", { method: "POST", body: { projectId: pid } });
      const okCount = (res.results || []).filter((r) => r.ok).length;
      showToast(`Synced Capability Library to ${okCount} project(s).`);
      await renderLibraryModal();
    } catch (err) {
      showToast(err.message);
    }
    return;
  }
  if (e.target.closest("[data-kb-save]")) {
    const scopeRaw = $("kb-scope")?.value || "global";
    const isGlobal = scopeRaw === "global";
    const projectId = isGlobal ? null : scopeRaw.replace(/^project:/, "");
    const title = $("kb-title")?.value.trim();
    const content = $("kb-content")?.value.trim();
    if (!title || !content) return showToast("Title and content are required.");
    try {
      await api("/api/knowledge", {
        method: "POST",
        body: { scope: isGlobal ? "global" : "project", projectId, title, content, tags: $("kb-tags")?.value || "" },
      });
      showToast("Knowledge note saved.");
      await renderLibraryModal();
    } catch (err) {
      showToast(err.message);
    }
    return;
  }
  const delBtn = e.target.closest("[data-kb-del]");
  if (delBtn) {
    try {
      await api(`/api/knowledge/${encodeURIComponent(delBtn.dataset.kbDel)}`, { method: "DELETE" });
      showToast("Knowledge note deleted.");
      await renderLibraryModal();
    } catch (err) {
      showToast(err.message);
    }
  }
});

// Topbar, Palette, Mobile tabs & Shortcuts
$("btn-weekly").addEventListener("click", openWeeklyModal);
$("btn-library").addEventListener("click", () => openLibraryModal("library"));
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
    { label: "File Bug, Feature, or Epic", hint: "I", run: () => openFileIssueModal() },
    { label: "Weekly Updates & Monthly Narratives", hint: "W", run: openWeeklyModal },
    { label: "Capability Library Sync", hint: "L", run: () => openLibraryModal("library") },
    { label: "Shared Knowledge Base", run: () => openLibraryModal("knowledge") },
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
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
  if (e.key === "?") { e.preventDefault(); $("modal-shortcuts").showModal(); }
  else if (e.key.toLowerCase() === "p") { e.preventDefault(); openProjectModal(); }
  else if (e.key.toLowerCase() === "i") { e.preventDefault(); openFileIssueModal(); }
  else if (e.key.toLowerCase() === "w") { e.preventDefault(); openWeeklyModal(); }
  else if (e.key.toLowerCase() === "l") { e.preventDefault(); openLibraryModal("library"); }
  else if (e.key.toLowerCase() === "s") { e.preventDefault(); renderSpendModal(); $("modal-spend").showModal(); }
  else if (e.key.toLowerCase() === "c") { e.preventDefault(); $("chat-input").focus(); }
  else if (e.key.toLowerCase() === "f") { e.preventDefault(); fitGraphToViewport(); }
});

// 1-second lightweight ticker so "Running · 14s" (Project View) and Coordinator "Working · 8s" update live
setInterval(() => {
  if (state.activeProjectId !== "__hub__" && state.lanes.some((l) => l.status === "running")) {
    renderTopology();
  }
  if (state.chatPending) {
    renderChatWorkingBar();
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
