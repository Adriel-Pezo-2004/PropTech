"use client";

import { useCallback, useEffect, useState } from "react";

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Something went wrong.";
}

export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store", ...init });
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    throw new Error("Could not reach the server. Check your connection and try again.");
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const hasMessage = typeof body === "object" && body !== null && "error" in body && typeof body.error === "string";
    throw new Error(hasMessage ? String(body.error) : `The request failed (HTTP ${response.status}).`);
  }
  return body as T;
}

export function postJson<T>(url: string, body?: unknown): Promise<T> {
  return fetchJson<T>(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

interface ApiState<T> {
  key: string | null;
  data: T | null;
  error: string | null;
}

/** GETs a URL and keeps the previous data while the next one loads. Pass null to skip. */
export function useApi<T>(url: string | null) {
  const [version, setVersion] = useState(0);
  const [state, setState] = useState<ApiState<T>>({ key: null, data: null, error: null });
  const key = url === null ? null : `${url}#${version}`;

  useEffect(() => {
    if (url === null) return;
    const controller = new AbortController();
    fetchJson<T>(url, { signal: controller.signal }).then(
      (data) => {
        if (!controller.signal.aborted) setState({ key, data, error: null });
      },
      (error: unknown) => {
        if (!controller.signal.aborted) setState((prev) => ({ key, data: prev.data, error: errorMessage(error) }));
      },
    );
    return () => controller.abort();
  }, [url, key]);

  const reload = useCallback(() => setVersion((current) => current + 1), []);
  const isSettled = state.key === key;
  return { data: state.data, error: isSettled ? state.error : null, isLoading: !isSettled, reload };
}
