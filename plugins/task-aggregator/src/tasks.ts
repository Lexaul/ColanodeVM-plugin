import type {
  ColanodePluginClient,
  PluginPageDetail,
  PluginPageSummary,
  PluginSpaceSummary,
} from './colanode-client.js';

export interface ParsedTaskLine {
  checked: boolean;
  text: string;
  lineIndex: number;
}

export interface AggregatedTask {
  id: string;
  text: string;
  checked: boolean;
  pageId: string;
  pageTitle: string;
  spaceId: string;
  spaceName: string;
  updatedAt: string | null;
  lineIndex: number;
}

export interface SpaceTaskSummary {
  id: string;
  name: string;
  openCount: number;
  completedCount: number;
  totalCount: number;
}

export interface TaskAggregationResult {
  scope: 'workspace' | 'page';
  scannedPages: number;
  pagesWithTasks: number;
  stats: {
    total: number;
    open: number;
    completed: number;
  };
  spaces: SpaceTaskSummary[];
  tasks: AggregatedTask[];
  scannedAt: string;
}

const TASK_LINE_REGEX = /^\s*(?:[-*+]\s*)?\[([ xX])\]\s+(.+?)\s*$/;

export const extractTasksFromText = (text: string): ParsedTaskLine[] => {
  if (!text || text.trim().length === 0) {
    return [];
  }

  const lines = text.split(/\r?\n/);
  const result: ParsedTaskLine[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const match = TASK_LINE_REGEX.exec(lines[i] ?? '');
    if (!match) {
      continue;
    }
    const marker = match[1];
    const body = (match[2] ?? '').trim();
    if (body.length === 0) {
      continue;
    }
    result.push({
      checked: marker.toLowerCase() === 'x',
      text: body,
      lineIndex: i,
    });
  }

  return result;
};

const runWithConcurrency = async <T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> => {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const workerCount = Math.max(1, Math.min(concurrency, items.length));

  const runners = Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const idx = nextIndex;
      nextIndex += 1;
      results[idx] = await worker(items[idx]!);
    }
  });

  await Promise.all(runners);
  return results;
};

const toEpoch = (iso: string | null | undefined): number => {
  if (!iso) {
    return 0;
  }
  const ts = Date.parse(iso);
  return Number.isFinite(ts) ? ts : 0;
};

export const aggregateWorkspaceTasks = async (input: {
  client: ColanodePluginClient;
  scope: 'workspace' | 'page';
  pageId?: string;
  spaceId?: string;
  maxPages: number;
  fetchConcurrency: number;
  signal?: AbortSignal;
}): Promise<TaskAggregationResult> => {
  const {
    client,
    scope,
    pageId,
    spaceId,
    maxPages,
    fetchConcurrency,
    signal,
  } = input;

  const spaceMap = new Map<string, SpaceTaskSummary>();
  const ensureSpace = (id: string, name?: string): SpaceTaskSummary => {
    const existing = spaceMap.get(id);
    if (existing) {
      if (name && name.trim().length > 0 && existing.name === 'Untitled Space') {
        existing.name = name.trim();
      }
      return existing;
    }
    const created: SpaceTaskSummary = {
      id,
      name: name && name.trim().length > 0 ? name.trim() : 'Untitled Space',
      openCount: 0,
      completedCount: 0,
      totalCount: 0,
    };
    spaceMap.set(id, created);
    return created;
  };

  let details: PluginPageDetail[] = [];

  if (scope === 'page' && pageId) {
    const detail = await client.getPage(pageId, signal);
    if (detail) {
      ensureSpace(detail.spaceId, detail.spaceName);
      details = [detail];
    }
  } else {
    const [spaces, summaries] = await Promise.all([
      client.listAccessibleSpaces(signal).catch(() => [] as PluginSpaceSummary[]),
      client.listAccessiblePages({ maxPages, signal }),
    ]);

    for (const sp of spaces) {
      ensureSpace(sp.id, sp.name);
    }
    for (const p of summaries) {
      ensureSpace(p.spaceId, p.spaceName);
    }

    const filteredSummaries: PluginPageSummary[] = spaceId
      ? summaries.filter((p) => p.spaceId === spaceId)
      : summaries;

    const fetched = await runWithConcurrency(
      filteredSummaries,
      fetchConcurrency,
      async (summary) => {
        try {
          return await client.getPage(summary.id, signal);
        } catch {
          return null;
        }
      }
    );

    details = fetched.filter((d): d is PluginPageDetail => d !== null);
  }

  const tasks: AggregatedTask[] = [];
  let pagesWithTasks = 0;

  for (const page of details) {
    const extracted = extractTasksFromText(page.text);
    if (extracted.length === 0) {
      continue;
    }
    pagesWithTasks += 1;
    const sp = ensureSpace(page.spaceId, page.spaceName);
    const pageTitle = page.title.trim() || 'Untitled';
    const updatedAt = page.updatedAt ?? page.createdAt ?? null;

    for (const item of extracted) {
      if (item.checked) {
        sp.completedCount += 1;
      } else {
        sp.openCount += 1;
      }
      sp.totalCount += 1;

      tasks.push({
        id: `${page.id}:${item.lineIndex}`,
        text: item.text,
        checked: item.checked,
        pageId: page.id,
        pageTitle,
        spaceId: page.spaceId,
        spaceName: sp.name,
        updatedAt,
        lineIndex: item.lineIndex,
      });
    }
  }

  tasks.sort((a, b) => {
    if (a.checked !== b.checked) {
      return a.checked ? 1 : -1;
    }
    const timeDiff = toEpoch(b.updatedAt) - toEpoch(a.updatedAt);
    if (timeDiff !== 0) {
      return timeDiff;
    }
    if (a.pageId !== b.pageId) {
      return a.pageTitle.localeCompare(b.pageTitle);
    }
    return a.lineIndex - b.lineIndex;
  });

  const open = tasks.filter((t) => !t.checked).length;
  const completed = tasks.length - open;

  return {
    scope: scope === 'page' && pageId ? 'page' : 'workspace',
    scannedPages: details.length,
    pagesWithTasks,
    stats: {
      total: tasks.length,
      open,
      completed,
    },
    spaces: Array.from(spaceMap.values()),
    tasks,
    scannedAt: new Date().toISOString(),
  };
};
