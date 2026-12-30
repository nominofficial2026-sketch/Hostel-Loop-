"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { cachedGet } from "./offline";

/**
 * Loads a read-API view. Falls back to the encrypted device cache when offline and says so
 * (`stale`), so workers can still see previously loaded work without mistaking it for live data.
 * Polling requests are marked as background so they never extend the inactivity window.
 */
export function useData<T>(path: string | null, opts: { pollMs?: number } = {}) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(!!path);
  const [stale, setStale] = useState(false);
  const [at, setAt] = useState<string>("");
  const current = useRef(path);
  useEffect(() => {
    current.current = path;
  }, [path]);

  const load = useCallback(
    async (background = false) => {
      if (!path) return;
      if (!background) setLoading(true);
      try {
        const res = await cachedGet<T>(path, { background });
        if (current.current !== path) return;
        setData(res.data);
        setStale(res.stale);
        setAt(res.at);
        setError(null);
      } catch (e) {
        if (current.current !== path) return;
        setError(e as Error);
      } finally {
        if (current.current === path) setLoading(false);
      }
    },
    [path],
  );

  useEffect(() => {
    setData(null);
    void load(false);
  }, [load]);

  useEffect(() => {
    if (!opts.pollMs || !path) return;
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void load(true);
    }, opts.pollMs);
    return () => clearInterval(id);
  }, [opts.pollMs, path, load]);

  return { data, error, loading, stale, at, reload: () => load(false), setData };
}
