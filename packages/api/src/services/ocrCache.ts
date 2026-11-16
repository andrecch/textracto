import { createHash } from "crypto";

const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 50;

interface CacheEntry {
  text: string;
  expiresAt: number;
}

const cache = new Map<string, CacheEntry>();

export function getCachedOcr(model: string, imageBase64: string): string | null {
  const key = buildKey(model, imageBase64);
  const entry = cache.get(key);
  if (!entry) return null;

  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }

  entry.expiresAt = Date.now() + CACHE_TTL_MS;
  return entry.text;
}

export function setCachedOcr(model: string, imageBase64: string, text: string): void {
  const key = buildKey(model, imageBase64);
  cache.set(key, {
    text,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });

  if (cache.size > MAX_CACHE_ENTRIES) {
    const firstKey = cache.keys().next().value;
    if (firstKey !== undefined) cache.delete(firstKey);
  }
}

function buildKey(model: string, imageBase64: string): string {
  return createHash("sha256")
    .update(model)
    .update("\0")
    .update(imageBase64)
    .digest("hex");
}

export function clearOcrCache(): void {
  cache.clear();
}
