/**
 * src/api/client.ts
 * -----------------
 * The ONE axios instance in the app. baseURL is "" (relative) so every
 * request goes to /jobs, /admin/... on OUR OWN origin — the Vite dev
 * proxy (vite.config.ts) or nginx (nginx.conf, production) forwards them
 * to the FastAPI container. Never call http://localhost:8000 directly:
 * that would be a cross-origin request the API has no CORS headers for.
 */

import axios, { AxiosError } from "axios";

import type { ApiErrorBody } from "../types/job";

export const api = axios.create({
  baseURL: "",
  timeout: 10_000,
});

/** Normalized shape every caller can rely on, regardless of endpoint. */
export class ApiError extends Error {
  readonly status: number | undefined;
  readonly body: ApiErrorBody | undefined;

  constructor(message: string, status: number | undefined, body: ApiErrorBody | undefined) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }

  get retryAfter(): number | undefined {
    return this.body?.retry_after;
  }
}

api.interceptors.response.use(
  (response) => response,
  (error: AxiosError<ApiErrorBody>) => {
    const body = error.response?.data;
    const message = body?.error ?? error.message ?? "Request failed";
    return Promise.reject(new ApiError(message, error.response?.status, body));
  }
);
