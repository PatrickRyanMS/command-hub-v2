/**
 * Native Weekly Updates & Monthly Narratives engine (subsumes `weekly-update-data`).
 *
 * Enforces:
 * - Personal projects are permanently excluded from work weekly updates.
 * - Work projects respect their 1-click `includeInWeekly` toggle.
 * - Exact 5-candidate -> pick-3 Stoplight Summary -> approve wording -> Outlook-ready copy flow.
 * - Plain-English, outcome-first phrasing with honest stage verbs (never inflates prototypes/plans).
 * - Aligned monthly narratives per project/month for year-end reviews.
 */

const STAGE_VERBS = {
  shipped: "Added",
  prototyped: "Prototyped",
  in_review: "Opened for review",
  designed: "Designed",
  scoped: "Scoped",
};

const WEEKEND_SIGNOFFS = [
  "Hope you all have a restful weekend.",
  "Have a great weekend, everyone.",
  "Wishing you all a relaxing weekend.",
  "Enjoy the weekend, all.",
];

const WEEK_SIGNOFFS = [
  "Have a great week, everyone.",
  "Hope you all have a good week.",
  "Wishing you a great week ahead.",
];

function cleanSentence(text) {
  const trimmed = String(text || "")
    .replace(/\s+/g, " ")
    .replace(/\b[0-9a-f]{7,40}\b/g, "") // strip raw commit SHAs
    .replace(/\s+/g, " ")
    .trim();
  if (!trimmed) return "";
  const capped = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?]$/.test(capped) ? capped : `${capped}.`;
}

function formatCandidateText(event) {
  const base = cleanSentence(event.outcome || event.headline);
  const words = base.split(/\s+/).filter(Boolean);
  if (words.length <= 22) return base;
  return `${words.slice(0, 20).join(" ").replace(/[,;:\-]+$/, "")}.`;
}

export function getEligibleWeeklyProjects(projects) {
  return projects.filter((p) => !p.archived && p.category === "work" && Boolean(p.includeInWeekly));
}

/**
 * Prepares up to 5 distinct Stoplight Summary candidates from eligible work-project status events.
 * Never pads the list if fewer than 5 meaningful events exist.
 */
export function prepareWeeklyDraft(store, { startDate, endDate, signoffMode = "weekend", introLine = null } = {}) {
  const today = new Date().toISOString().slice(0, 10);
  const resolvedEnd = endDate || today;
  const resolvedStart =
    startDate || new Date(Date.parse(`${resolvedEnd}T00:00:00Z`) - 6 * 86400 * 1000).toISOString().slice(0, 10);

  const allProjects = store.listProjects({ includeArchived: false });
  const eligible = getEligibleWeeklyProjects(allProjects);
  const eligibleById = new Map(eligible.map((p) => [p.id, p]));

  const events = store
    .listStatusEvents({ startDate: resolvedStart, endDate: resolvedEnd, limit: 250 })
    .filter((evt) => eligibleById.has(evt.projectId));

  // Rank shipped milestones first, then prototyped/in_review, then designed/scoped; deduplicate by headline.
  const stageRank = { shipped: 0, prototyped: 1, in_review: 2, designed: 3, scoped: 4 };
  const ranked = [...events].sort((a, b) => {
    const ra = stageRank[a.stageLabel] ?? 5;
    const rb = stageRank[b.stageLabel] ?? 5;
    if (ra !== rb) return ra - rb;
    return b.eventDate.localeCompare(a.eventDate);
  });

  const seen = new Set();
  const candidates = [];
  for (const evt of ranked) {
    const proj = eligibleById.get(evt.projectId);
    const dedupKey = `${proj.id}:${evt.headline.toLowerCase().trim()}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    candidates.push({
      index: candidates.length + 1,
      eventId: evt.id,
      projectId: proj.id,
      projectLabel: proj.name,
      stageLabel: evt.stageLabel,
      text: formatCandidateText(evt),
      eventDate: evt.eventDate,
    });
    if (candidates.length >= 5) break;
  }

  return store.createWeeklyDraft({
    startDate: resolvedStart,
    endDate: resolvedEnd,
    status: "candidates",
    candidates,
    selectedIndices: [],
    approvedHighlights: [],
    introLine: introLine || "A productive week moving tool development and workflows forward.",
    signoffMode: signoffMode === "week" ? "week" : "weekend",
  });
}

/**
 * Selects up to 3 candidates (keeping their original 1-based numbers) and applies wording edits.
 */
export function selectWeeklyCandidates(store, draftId, { selectedIndices = [], wordingEdits = {}, introLine = null, signoffMode = null } = {}) {
  const draft = store.getWeeklyDraft(draftId);
  if (!draft) {
    const err = new Error(`Weekly draft "${draftId}" not found.`);
    err.statusCode = 404;
    throw err;
  }

  const uniqueIndices = [...new Set(selectedIndices.map((n) => Number(n)).filter((n) => Number.isInteger(n)))];
  if (uniqueIndices.length === 0) {
    const err = new Error("Select at least 1 Stoplight candidate (up to 3).");
    err.statusCode = 400;
    throw err;
  }
  if (uniqueIndices.length > 3) {
    const err = new Error("Stoplight Summary supports at most 3 selected highlights.");
    err.statusCode = 400;
    throw err;
  }

  const byIndex = new Map(draft.candidates.map((c) => [c.index, c]));
  const approvedHighlights = uniqueIndices.map((idx) => {
    const found = byIndex.get(idx);
    if (!found) {
      const err = new Error(`Candidate #${idx} does not exist in draft "${draftId}".`);
      err.statusCode = 400;
      throw err;
    }
    const editedText = wordingEdits[String(idx)] ?? wordingEdits[idx];
    return {
      index: found.index,
      projectId: found.projectId,
      projectLabel: found.projectLabel,
      stageLabel: found.stageLabel,
      text: cleanSentence(editedText != null && String(editedText).trim() ? editedText : found.text),
    };
  });

  return store.updateWeeklyDraft(draftId, {
    status: "wording_review",
    selectedIndices: uniqueIndices,
    approvedHighlights,
    ...(introLine ? { introLine: cleanSentence(introLine) } : {}),
    ...(signoffMode ? { signoffMode: signoffMode === "week" ? "week" : "weekend" } : {}),
  });
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Approves wording and generates:
 * 1) Canonical Markdown matching `weeklyUpdate-20260919-to-20261002.md`
 * 2) Outlook-pasteable clean HTML (`text/html` clipboard payload)
 * 3) Aligned per-project Monthly Narratives preserving the fuller year-end record
 */
export function approveAndComposeWeeklyEmail(store, draftId, { introLine = null, signoffMode = null } = {}) {
  const draft = store.getWeeklyDraft(draftId);
  if (!draft) {
    const err = new Error(`Weekly draft "${draftId}" not found.`);
    err.statusCode = 404;
    throw err;
  }
  if (!draft.approvedHighlights || draft.approvedHighlights.length === 0) {
    const err = new Error("Select and review up to 3 Stoplight highlights before approving.");
    err.statusCode = 400;
    throw err;
  }

  const allProjects = store.listProjects({ includeArchived: false });
  const eligible = getEligibleWeeklyProjects(allProjects);
  const eligibleById = new Map(eligible.map((p) => [p.id, p]));

  const events = store
    .listStatusEvents({ startDate: draft.startDate, endDate: draft.endDate, limit: 250 })
    .filter((evt) => eligibleById.has(evt.projectId));

  // Group events by specific project (never combine distinct repos under an umbrella).
  const byProject = new Map();
  for (const evt of events) {
    const proj = eligibleById.get(evt.projectId);
    if (!byProject.has(proj.id)) {
      byProject.set(proj.id, { project: proj, events: [] });
    }
    byProject.get(proj.id).events.push(evt);
  }

  const finalIntro = cleanSentence(introLine || draft.introLine || "A productive week moving tool development forward.");
  const finalSignoffMode = signoffMode || draft.signoffMode || "weekend";
  const signoffPool = finalSignoffMode === "week" ? WEEK_SIGNOFFS : WEEKEND_SIGNOFFS;
  const signoffLine = signoffPool[Math.abs(draft.endDate.charCodeAt(draft.endDate.length - 1)) % signoffPool.length];

  // Build canonical Markdown matching weeklyUpdate-20260919-to-20261002.md
  const mdLines = [
    "Hey all,",
    "",
    finalIntro,
    "",
    "**Stoplight Summary**",
    "",
    ...draft.approvedHighlights.map((h) => `- **${h.projectLabel}:** ${h.text}`),
    "",
  ];

  const htmlParts = [
    `<div style="font-family:'Segoe UI',Calibri,Arial,sans-serif;font-size:11pt;line-height:1.45;color:#1F1F1F;">`,
    `<p>Hey all,</p>`,
    `<p>${escapeHtml(finalIntro)}</p>`,
    `<p><strong>Stoplight Summary</strong></p>`,
    `<ul>`,
    ...draft.approvedHighlights.map(
      (h) => `<li><strong>${escapeHtml(h.projectLabel)}:</strong> ${escapeHtml(h.text)}</li>`,
    ),
    `</ul>`,
  ];

  for (const { project, events: projEvents } of byProject.values()) {
    // 1 to 3 short single-sentence bullets per project
    const bullets = [];
    const seen = new Set();
    for (const evt of projEvents) {
      const sentence = cleanSentence(evt.outcome || evt.headline);
      if (!sentence || seen.has(sentence.toLowerCase())) continue;
      seen.add(sentence.toLowerCase());
      bullets.push(sentence);
      if (bullets.length >= 3) break;
    }
    if (!bullets.length) continue;

    mdLines.push(`**${project.name}**`, "");
    for (const b of bullets) mdLines.push(`- ${b}`);
    mdLines.push("");

    htmlParts.push(`<p><strong>${escapeHtml(project.name)}</strong></p>`, `<ul>`);
    for (const b of bullets) htmlParts.push(`<li>${escapeHtml(b)}</li>`);
    htmlParts.push(`</ul>`);
  }

  mdLines.push(
    signoffLine,
    "",
    "Take care.",
    "p.",
    "",
    "Patrick Ryan",
    "Principal Technical Artist",
    "Microsoft  |  Babylon.js",
  );

  htmlParts.push(
    `<p>${escapeHtml(signoffLine)}</p>`,
    `<p>Take care.<br>p.</p>`,
    `<p style="color:#555555;">Patrick Ryan<br>Principal Technical Artist<br>Microsoft&nbsp;&nbsp;|&nbsp;&nbsp;Babylon.js</p>`,
    `</div>`,
  );

  // Build aligned per-project/month Monthly Narratives (fuller year-end review archive)
  const monthlyMap = new Map();
  for (const evt of events) {
    const proj = eligibleById.get(evt.projectId);
    const month = evt.eventDate.slice(0, 7); // YYYY-MM
    const key = `${proj.id}::${month}`;
    if (!monthlyMap.has(key)) {
      monthlyMap.set(key, { projectId: proj.id, projectName: proj.name, month, entries: [] });
    }
    monthlyMap.get(key).entries.push({
      date: evt.eventDate,
      stageLabel: evt.stageLabel,
      verb: STAGE_VERBS[evt.stageLabel] || "Progressed",
      headline: cleanSentence(evt.headline),
      outcome: cleanSentence(evt.outcome),
      issueNumber: evt.issueNumber,
    });
  }

  const monthlyNarratives = [...monthlyMap.values()].map((item) => {
    const lines = [
      `# ${item.projectName} — ${item.month}`,
      "",
      ...item.entries.map(
        (e) =>
          `- **${e.date}** (${e.stageLabel}${e.issueNumber ? `, #${e.issueNumber}` : ""}): ${e.outcome || e.headline}`,
      ),
    ];
    return {
      projectId: item.projectId,
      projectName: item.projectName,
      month: item.month,
      entryCount: item.entries.length,
      markdown: lines.join("\n"),
    };
  });

  return store.updateWeeklyDraft(draftId, {
    status: "approved",
    introLine: finalIntro,
    signoffMode: finalSignoffMode,
    emailMarkdown: mdLines.join("\n"),
    emailHtml: htmlParts.join("\n"),
    monthlyNarratives,
  });
}
