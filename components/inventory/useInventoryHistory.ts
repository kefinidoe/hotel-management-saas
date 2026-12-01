"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiErrorMessage, requestJson } from "@/lib/client-api";

/** A failed or superseded history request must not look like an empty list. */
export function useInventoryHistory<T>(url: string, valid: (item: unknown) => item is T) {
  const [rows, setRows] = useState<T[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const state = useRef<{ generation: number; controller: AbortController | null }>({ generation: 0, controller: null });
  const load = useCallback(async () => {
    state.current.controller?.abort();
    const controller = new AbortController();
    const generation = ++state.current.generation;
    state.current.controller = controller;
    setRows(null); setError(null); setLoading(true);
    try {
      const response = await requestJson<unknown>(url, { signal: controller.signal, cache: "no-store" });
      if (!Array.isArray(response) || !response.every(valid)) throw new Error("The history response was invalid. Please try again.");
      if (generation === state.current.generation) setRows(response);
    } catch (failure) {
      if (generation === state.current.generation && !controller.signal.aborted) setError(apiErrorMessage(failure, "Could not load history."));
    } finally {
      if (generation === state.current.generation) setLoading(false);
    }
  }, [url, valid]);
  useEffect(() => {
    const requests = state.current;
    void load();
    return () => { requests.generation++; requests.controller?.abort(); };
  }, [load]);
  return { rows, error, loading, load };
}
