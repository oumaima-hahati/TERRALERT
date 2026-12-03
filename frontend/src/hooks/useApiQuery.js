import { useEffect, useRef, useState } from 'react';
import { request } from '../services/api';

const loading = { status: 'loading' };
const idle = { status: 'idle' };
const identity = (value) => value;

export function useApiQuery(path, { query, read = identity, revision = 0, enabled = true, pollMs = 0, cacheMs = 0 } = {}) {
  const serializedQuery = JSON.stringify(query ?? {});
  const key = JSON.stringify([path, serializedQuery, revision]);
  const [result, setResult] = useState(loading);
  const cache = useRef(null);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let timer;
    async function load() {
      try {
        const data = read(await request(path, {
          query: JSON.parse(serializedQuery),
          signal: controller.signal,
        }));
        if (!controller.signal.aborted) {
          const items = data?.features ?? data?.data;
          const status = Array.isArray(items) && items.length === 0 ? 'empty' : 'ready';
          const next = { key, read, status, data };
          if (cacheMs && status === 'ready') {
            cache.current ??= new Map();
            cache.current.delete(key);
            cache.current.set(key, { result: next, expires: Date.now() + cacheMs });
            if (cache.current.size > 12) cache.current.delete(cache.current.keys().next().value);
          }
          setResult(next);
        }
      } catch (error) {
        if (!controller.signal.aborted) setResult({ key, read, status: 'error', error });
      } finally {
        if (pollMs && !controller.signal.aborted) timer = window.setTimeout(load, pollMs);
      }
    }
    const hit = cache.current?.get(key);
    if (cacheMs && hit?.result.read === read && hit.expires > Date.now()) {
      if (pollMs) timer = window.setTimeout(load, Math.min(pollMs, hit.expires - Date.now()));
    } else {
      load();
    }
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [path, key, read, serializedQuery, enabled, pollMs, cacheMs]);

  if (!enabled) return idle;
  if (result.key === key && result.read === read) return result;
  const hit = cache.current?.get(key);
  return cacheMs && hit?.result.read === read && hit.expires > Date.now() ? hit.result : loading;
}
