import { useEffect, useState } from 'react';
import { request } from '../services/api';

const loading = { status: 'loading' };
const idle = { status: 'idle' };
const identity = (value) => value;

export function useApiQuery(path, { query, read = identity, revision = 0, enabled = true, pollMs = 0 } = {}) {
  const serializedQuery = JSON.stringify(query ?? {});
  const key = JSON.stringify([path, serializedQuery, revision]);
  const [result, setResult] = useState(loading);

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
          setResult({ key, read, status, data });
        }
      } catch (error) {
        if (!controller.signal.aborted) setResult({ key, read, status: 'error', error });
      } finally {
        if (pollMs && !controller.signal.aborted) timer = window.setTimeout(load, pollMs);
      }
    }
    load();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [path, key, read, serializedQuery, enabled, pollMs]);

  if (!enabled) return idle;
  return result.key === key && result.read === read ? result : loading;
}
