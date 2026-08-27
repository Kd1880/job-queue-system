/**
 * src/hooks/queries.ts
 * --------------------
 * Every TanStack Query hook in the app — the layer between raw API
 * functions (src/api/jobsApi.ts) and components. Query keys double as
 * cache addresses; useWebSocket.ts invalidates these same key prefixes
 * when a live update arrives, which is the entire real-time story: socket
 * says "something changed," Query refetches the truth from the API.
 */

import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";

import { ApiError } from "../api/client";
import {
  discardDlqJob,
  getDlq,
  getJob,
  getJobs,
  getQueueHistory,
  getStats,
  retryDlqJob,
  submitJob,
} from "../api/jobsApi";
import { POLL_INTERVAL } from "../lib/config";
import { shortId } from "../lib/format";
import { buildContinuousHistory } from "../lib/history";
import type { JobStatus, JobSubmitRequest } from "../types/job";
import { useUserId } from "./useUserId";

/* ============================================================
   QUERIES (reads)
   ============================================================ */

export interface JobFilters {
  status?: JobStatus;
  limit: number;
  offset: number;
}

export function useJobsQuery(filters: JobFilters) {
  const { userId } = useUserId();
  return useQuery({
    queryKey: ["jobs", userId, filters.status ?? "all", filters.limit, filters.offset],
    queryFn: () => getJobs({ userId, ...filters }),
    refetchInterval: POLL_INTERVAL.jobs,
    placeholderData: keepPreviousData,
  });
}

export function useJobQuery(jobId: string | null) {
  return useQuery({
    queryKey: ["job", jobId],
    queryFn: () => getJob(jobId as string),
    enabled: jobId !== null,
    refetchInterval: POLL_INTERVAL.jobDetail,
  });
}

export function useStatsQuery() {
  return useQuery({
    queryKey: ["stats"],
    queryFn: getStats,
    refetchInterval: POLL_INTERVAL.stats,
  });
}

export function useQueueHistoryQuery() {
  return useQuery({
    queryKey: ["queue-history"],
    queryFn: getQueueHistory,
    refetchInterval: POLL_INTERVAL.queueHistory,
    select: buildContinuousHistory,
  });
}

export interface DlqFilters {
  limit: number;
  offset: number;
}

export function useDlqQuery(filters: DlqFilters) {
  return useQuery({
    queryKey: ["dlq", filters.limit, filters.offset],
    queryFn: () => getDlq(filters),
    refetchInterval: POLL_INTERVAL.dlq,
    placeholderData: keepPreviousData,
  });
}

/* ============================================================
   MUTATIONS (writes) — each: call API, toast, invalidate caches
   ============================================================ */

export function useSubmitJobMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: JobSubmitRequest) => submitJob(request),
    onSuccess: (response) => {
      toast.success(`Job queued — ${shortId(response.job_id)}…`);
      queryClient.invalidateQueries({ queryKey: ["jobs"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
    onError: (error: unknown) => {
      if (error instanceof ApiError && error.status === 429) {
        toast.error(`Rate limit hit — retry in ${error.retryAfter ?? 60}s`);
      } else if (error instanceof ApiError) {
        toast.error(error.body?.detail || error.message);
      } else {
        toast.error("Failed to submit job");
      }
    },
  });
}

export function useRetryDlqMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (jobId: string) => retryDlqJob(jobId),
    onSuccess: (response) => {
      toast.success(`Job ${shortId(response.job_id)}… requeued`);
      queryClient.invalidateQueries({ queryKey: ["dlq"] });
      queryClient.invalidateQueries({ queryKey: ["jobs"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
    onError: () => toast.error("Retry failed — check the API logs"),
  });
}

export function useDiscardDlqMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (jobId: string) => discardDlqJob(jobId),
    onSuccess: (response) => {
      toast.success(`Job ${shortId(response.job_id)}… discarded`);
      queryClient.invalidateQueries({ queryKey: ["dlq"] });
      queryClient.invalidateQueries({ queryKey: ["stats"] });
    },
    onError: () => toast.error("Discard failed"),
  });
}
