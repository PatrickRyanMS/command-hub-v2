function roundUsd(value) {
  return Math.round(value * 10000) / 10000;
}

function summarizeRows(rows) {
  let costUsd = 0;
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;

  const byTier = {
    frontier: { costUsd: 0, tokens: 0 },
    worker: { costUsd: 0, tokens: 0 },
    routine: { costUsd: 0, tokens: 0 },
  };
  const byModel = new Map();
  const byProject = new Map();
  const byAccount = new Map();
  const byMachine = new Map();

  for (const row of rows) {
    const tokens = row.inputTokens + row.outputTokens + row.cacheReadTokens + row.cacheWriteTokens;
    costUsd += row.costUsd;
    inputTokens += row.inputTokens;
    outputTokens += row.outputTokens;
    cacheReadTokens += row.cacheReadTokens;
    cacheWriteTokens += row.cacheWriteTokens;

    const tierBucket = byTier[row.tier] ?? byTier.worker;
    tierBucket.costUsd += row.costUsd;
    tierBucket.tokens += tokens;

    const addBucket = (map, key) => {
      const current = map.get(key) || { key, costUsd: 0, tokens: 0, calls: 0 };
      current.costUsd += row.costUsd;
      current.tokens += tokens;
      current.calls += 1;
      map.set(key, current);
    };

    addBucket(byModel, row.model);
    addBucket(byProject, row.projectId);
    addBucket(byAccount, row.accountProfile);
    addBucket(byMachine, row.machineId);
  }

  const totalTokens = inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens;
  const frontierSharePercent = costUsd > 0 ? Math.round((byTier.frontier.costUsd / costUsd) * 1000) / 10 : 0;

  const toSortedArray = (map) =>
    [...map.values()]
      .map((entry) => ({ ...entry, costUsd: roundUsd(entry.costUsd) }))
      .sort((a, b) => b.costUsd - a.costUsd || b.tokens - a.tokens);

  return {
    costUsd: roundUsd(costUsd),
    totalTokens,
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    calls: rows.length,
    frontierSharePercent,
    byTier: {
      frontier: { costUsd: roundUsd(byTier.frontier.costUsd), tokens: byTier.frontier.tokens },
      worker: { costUsd: roundUsd(byTier.worker.costUsd), tokens: byTier.worker.tokens },
      routine: { costUsd: roundUsd(byTier.routine.costUsd), tokens: byTier.routine.tokens },
    },
    byModel: toSortedArray(byModel),
    byProject: toSortedArray(byProject),
    byAccount: toSortedArray(byAccount),
    byMachine: toSortedArray(byMachine),
  };
}

/**
 * Computes live MTD and rolling 30-day token & dollar spend, plus Work/Personal split and Stream Deck fields.
 */
export function buildSpendSummary(store, budgets = {}, now = new Date(), { category = "all" } = {}) {
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0, 0));
  const rollingStart = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const windowStart = new Date(now.getTime() - 5 * 60 * 60 * 1000); // 5h personal rate-window estimate
  const earliest = monthStart < rollingStart ? monthStart : rollingStart;

  const projectsById = new Map(store.listProjects({ includeArchived: true }).map((p) => [p.id, p]));
  const rawRows = store.listUsageSince(earliest.toISOString());
  const allRows = category === "all"
    ? rawRows
    : rawRows.filter((r) => {
        const proj = projectsById.get(r.projectId);
        const rowCat = proj?.category ?? (r.accountProfile?.startsWith("personal") ? "personal" : "work");
        return rowCat === category;
      });

  const mtdRows = allRows.filter((r) => r.recordedAt >= monthStart.toISOString());
  const last30dRows = allRows.filter((r) => r.recordedAt >= rollingStart.toISOString());
  const windowRows = allRows.filter((r) => r.recordedAt >= windowStart.toISOString());

  const mtd = summarizeRows(mtdRows);
  const last30d = summarizeRows(last30dRows);
  const window5h = summarizeRows(windowRows);

  const monthlyBudgetUsd = budgets.microsoftMonthlyUsd ?? 4000;
  const personalWindowTokenLimit = budgets.personalWindowTokenLimit ?? 500_000;
  const warnPercent = budgets.warnPercent ?? 75;
  const criticalPercent = budgets.criticalPercent ?? 90;
  const mtdBudgetPercent = monthlyBudgetUsd > 0 ? Math.round((mtd.costUsd / monthlyBudgetUsd) * 1000) / 10 : 0;
  const budgetState =
    mtdBudgetPercent >= criticalPercent ? "critical" : mtdBudgetPercent >= warnPercent ? "warning" : "healthy";

  return {
    generatedAt: now.toISOString(),
    category,
    budget: {
      monthlyUsd: monthlyBudgetUsd,
      mtdPercent: mtdBudgetPercent,
      remainingUsd: roundUsd(Math.max(0, monthlyBudgetUsd - mtd.costUsd)),
      state: budgetState,
    },
    personalWindow: {
      usedTokens: window5h.totalTokens,
      limitTokens: personalWindowTokenLimit,
      remainingTokens: Math.max(0, personalWindowTokenLimit - window5h.totalTokens),
      usedPercent: personalWindowTokenLimit > 0
        ? Math.min(100, Math.round((window5h.totalTokens / personalWindowTokenLimit) * 1000) / 10)
        : 0,
    },
    mtd,
    last30d,
    // Compact top-level fields designed for Stream Deck plugins polling GET /api/spend/summary.
    streamDeck: {
      mtdUsd: mtd.costUsd,
      last30dUsd: last30d.costUsd,
      mtdBudgetPercent,
      budgetState,
      frontierSharePercent: mtd.frontierSharePercent,
      mtdTokens: mtd.totalTokens,
      last30dTokens: last30d.totalTokens,
    },
  };
}
