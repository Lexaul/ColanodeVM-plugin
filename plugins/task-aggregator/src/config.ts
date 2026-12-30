export interface TaskPluginConfig {
  port: number;
  maxPages: number;
  fetchConcurrency: number;
  requestTimeoutMs: number;
}

const parsePositiveInt = (
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number
): number => {
  if (!raw || raw.trim().length === 0) {
    return fallback;
  }
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw new Error(
      `Invalid numeric configuration value "${raw}" (expected ${min}..${max}).`
    );
  }
  return parsed;
};

export const loadConfig = (
  env: Record<string, string | undefined> = process.env
): TaskPluginConfig => ({
  port: parsePositiveInt(env.PORT, 8091, 1, 65535),
  maxPages: parsePositiveInt(env.TASKS_MAX_PAGES, 100, 1, 500),
  fetchConcurrency: parsePositiveInt(env.TASKS_FETCH_CONCURRENCY, 6, 1, 20),
  requestTimeoutMs: parsePositiveInt(
    env.TASKS_REQUEST_TIMEOUT_MS,
    25000,
    1000,
    120000
  ),
});
