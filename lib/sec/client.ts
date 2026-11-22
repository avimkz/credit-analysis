/**
 * SEC EDGAR HTTP client.
 *
 * Two constraints drive this file:
 *  1. SEC requires a descriptive User-Agent with contact info on every request.
 *     Browsers cannot set that header, which is why all SEC access is server-side.
 *  2. SEC asks for no more than 10 requests/second. We hold well under it.
 *
 * companyfacts payloads run from ~100KB to ~25MB, so responses are cached on
 * disk as well as in memory.
 */
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, stat } from "node:fs/promises";
import path from "node:path";

const CACHE_DIR = path.join(process.cwd(), ".cache", "sec");

/** SEC's published ceiling is 10/s; 6/s leaves headroom for retries. */
const MAX_REQUESTS_PER_SECOND = 6;
const MIN_INTERVAL_MS = 1000 / MAX_REQUESTS_PER_SECOND;

const DEFAULT_TTL_MS = 12 * 60 * 60 * 1000; // 12h — filings change at most daily

function userAgent(): string {
  const ua = process.env.SEC_USER_AGENT?.trim();
  if (ua) return ua;
  // SEC blocks generic agents. Fail loudly rather than silently getting 403s.
  throw new Error(
    "SEC_USER_AGENT is not set. SEC requires a descriptive User-Agent with " +
      'contact info, e.g. SEC_USER_AGENT="CreditAnalysisTool/0.1 (you@example.com)". ' +
      "Copy .env.local.example to .env.local and fill it in.",
  );
}

/* ---------------------------------------------------------------- throttle */

let queueTail: Promise<void> = Promise.resolve();
let lastRequestAt = 0;

/** Serializes requests so that consecutive calls are >= MIN_INTERVAL_MS apart. */
function scheduleSlot(): Promise<void> {
  const slot = queueTail.then(async () => {
    const wait = lastRequestAt + MIN_INTERVAL_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastRequestAt = Date.now();
  });
  queueTail = slot.catch(() => undefined);
  return slot;
}

/* ------------------------------------------------------------------- cache */

const memory = new Map<string, { at: number; value: unknown }>();

function cacheKey(url: string): string {
  return createHash("sha1").update(url).digest("hex");
}

async function readDiskCache(key: string, ttlMs: number): Promise<unknown | null> {
  const file = path.join(CACHE_DIR, `${key}.json`);
  try {
    const info = await stat(file);
    if (Date.now() - info.mtimeMs > ttlMs) return null;
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return null;
  }
}

async function writeDiskCache(key: string, value: unknown): Promise<void> {
  try {
    await mkdir(CACHE_DIR, { recursive: true });
    await writeFile(path.join(CACHE_DIR, `${key}.json`), JSON.stringify(value));
  } catch {
    // A cache write failure must never fail the request.
  }
}

/* ------------------------------------------------------------------ fetch */

export class SecNotFoundError extends Error {}

export interface FetchOptions {
  ttlMs?: number;
  /** Treat a 404 as a null result instead of throwing. */
  optional?: boolean;
}

/**
 * GET a SEC JSON endpoint, through the throttle and both cache layers.
 * Retries twice on 429/5xx with backoff.
 */
export async function secFetchJson<T>(
  url: string,
  { ttlMs = DEFAULT_TTL_MS, optional = false }: FetchOptions = {},
): Promise<T | null> {
  const key = cacheKey(url);

  const hot = memory.get(key);
  if (hot && Date.now() - hot.at < ttlMs) return hot.value as T;

  const cold = await readDiskCache(key, ttlMs);
  if (cold !== null) {
    memory.set(key, { at: Date.now(), value: cold });
    return cold as T;
  }

  let lastError: unknown = null;

  for (let attempt = 0; attempt < 3; attempt++) {
    await scheduleSlot();
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": userAgent(),
          "Accept-Encoding": "gzip, deflate",
          Accept: "application/json",
        },
        cache: "no-store",
      });

      if (res.status === 404) {
        if (optional) return null;
        throw new SecNotFoundError(`SEC returned 404 for ${url}`);
      }
      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`SEC returned ${res.status} for ${url}`);
        await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
        continue;
      }
      if (!res.ok) {
        throw new Error(`SEC returned ${res.status} ${res.statusText} for ${url}`);
      }

      const json = (await res.json()) as T;
      memory.set(key, { at: Date.now(), value: json });
      void writeDiskCache(key, json);
      return json;
    } catch (err) {
      if (err instanceof SecNotFoundError) throw err;
      lastError = err;
      await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
    }
  }

  throw lastError instanceof Error
    ? lastError
    : new Error(`SEC request failed for ${url}`);
}

/** SEC CIK paths are zero-padded to 10 digits. */
export function padCik(cik: string | number): string {
  return String(typeof cik === "number" ? cik : cik.replace(/\D/g, "")).padStart(10, "0");
}
