export interface ExporterPluginConfig {
  port: number;
  maxPages: number;
  maxZipBytes: number;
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
): ExporterPluginConfig => ({
  port: parsePositiveInt(env.PORT, 8092, 1, 65535),
  maxPages: parsePositiveInt(env.EXPORT_MAX_PAGES, 200, 1, 1000),
  maxZipBytes: parsePositiveInt(
    env.EXPORT_MAX_ZIP_BYTES,
    16 * 1024 * 1024,
    256 * 1024,
    19 * 1024 * 1024
  ),
  fetchConcurrency: parsePositiveInt(env.EXPORT_FETCH_CONCURRENCY, 5, 1, 16),
  requestTimeoutMs: parsePositiveInt(
    env.EXPORT_REQUEST_TIMEOUT_MS,
    45000,
    1000,
    180000
  ),
});
