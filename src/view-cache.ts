interface CacheEntry<T> {
  value: T;
  storedAt: number;
}

const DEFAULT_TTL_MS = 5 * 60 * 1000;
const store = new Map<string, CacheEntry<unknown>>();
let forceEnableInTest = false;

function isTestRuntime(): boolean {
  if (forceEnableInTest) return false;
  const g = globalThis as unknown as { process?: { env?: Record<string, string | undefined> } };
  return Boolean(g.process?.env?.VITEST || g.process?.env?.NODE_ENV === "test");
}

export function getViewCache<T>(key: string, maxAgeMs = DEFAULT_TTL_MS): T | null {
  if (isTestRuntime()) return null;
  const entry = store.get(key);
  if (!entry) return null;
  if (Date.now() - entry.storedAt > maxAgeMs) {
    store.delete(key);
    return null;
  }
  return entry.value as T;
}

export function setViewCache<T>(key: string, value: T): void {
  if (isTestRuntime()) return;
  store.set(key, { value, storedAt: Date.now() });
}

export function invalidateViewCache(key?: string): void {
  if (key === undefined) {
    store.clear();
    return;
  }
  store.delete(key);
}

export function __setViewCacheTestEnabled(enabled: boolean): void {
  forceEnableInTest = enabled;
  store.clear();
}
