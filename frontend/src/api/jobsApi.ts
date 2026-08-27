/**
 * src/api/jobsApi.ts
 * ------------------
 * The only file that talks HTTP. Every component reaches the backend
 * through the React Query hooks in src/hooks/queries.ts, which call these
 * functions — one function per endpoint, one place to update if a route
 * ever changes shape.
 */

import { api } from "./client";
import type {
  AdminStats,
  DlqActionResponse,
  DlqListResponse,
  JobDetail,
  JobListResponse,
  JobStatus,
  JobSubmitRequest,
  JobSubmitResponse,
  QueueHistoryPoint,
} from "../types/job";

export interface GetJobsParams {
  userId: string;
  status?: JobStatus;
  limit: number;
  offset: number;
}

export interface GetDlqParams {
  limit: number;
  offset: number;
}

export async function submitJob(request: JobSubmitRequest): Promise<JobSubmitResponse> {
  const { data } = await api.post<JobSubmitResponse>("/jobs", request);
  return data;
}

export async function getJob(jobId: string): Promise<JobDetail> {
  const { data } = await api.get<JobDetail>(`/jobs/${jobId}`);
  return data;
}

export async function getJobs(params: GetJobsParams): Promise<JobListResponse> {
  const { data } = await api.get<JobListResponse>("/jobs", {
    params: {
      user_id: params.userId,
      status: params.status,
      limit: params.limit,
      offset: params.offset,
    },
  });
  return data;
}

export async function getStats(): Promise<AdminStats> {
  const { data } = await api.get<AdminStats>("/admin/stats");
  return data;
}

export async function getQueueHistory(): Promise<QueueHistoryPoint[]> {
  const { data } = await api.get<{ points: QueueHistoryPoint[] }>("/admin/queue-history");
  return data.points;
}

export async function getDlq(params: GetDlqParams): Promise<DlqListResponse> {
  const { data } = await api.get<DlqListResponse>("/admin/dlq", {
    params: { limit: params.limit, offset: params.offset },
  });
  return data;
}

export async function retryDlqJob(jobId: string): Promise<DlqActionResponse> {
  const { data } = await api.post<DlqActionResponse>(`/admin/dlq/${jobId}/retry`);
  return data;
}

export async function discardDlqJob(jobId: string): Promise<DlqActionResponse> {
  const { data } = await api.delete<DlqActionResponse>(`/admin/dlq/${jobId}`);
  return data;
}

/**
 * WebSocket URL built from the page's own origin — same "no hardcoded
 * host" rule as the axios baseURL. wss:// on https pages (browsers block
 * mixed ws:// content on secure pages), ws:// otherwise.
 */
export function getWebSocketUrl(userId: string): string {
  const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${window.location.host}/ws/${encodeURIComponent(userId)}`;
}
