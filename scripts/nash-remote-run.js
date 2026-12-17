/*
 * Client for Nash's Adobe App Builder background assessment runner
 * (`assess-start` + `assess-status` in tools/da-publish-app/).
 *
 * Lets assessments run server-side (up to 300s) so users can navigate away or
 * close the browser tab without losing an in-flight run.
 */

import { ensureFreshToken } from './nash-auth.js';
import { PUBLISH_ENDPOINT, isPublishConfigured } from './da-publish.js';

const BASE_ENDPOINT = PUBLISH_ENDPOINT.replace(/\/publish\/?$/, '');
export const ASSESS_START_ENDPOINT = `${BASE_ENDPOINT}/assess-start`;
export const ASSESS_STATUS_ENDPOINT = `${BASE_ENDPOINT}/assess-status`;

// Stay safely under Adobe I/O Runtime's 1 MB web-action request limit.
export const MAX_REMOTE_PAYLOAD_BYTES = 600_000;
const CHUNK_CHAR_SIZE = 550_000;

export function isRemoteRunnerConfigured() {
  return isPublishConfigured() && ASSESS_START_ENDPOINT.startsWith('http');
}

function generateJobId() {
  const rand = Math.random().toString(36).slice(2, 10);
  return `job-${Date.now().toString(36)}-${rand}`;
}

async function postStart(bodyObj, token, fetchImpl) {
  const res = await fetchImpl(ASSESS_START_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(bodyObj),
  });
  if (res.status === 404 || res.status === 405 || res.status === 413) {
    return { ok: false, fallback: true, reason: `http_${res.status}` };
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      fallback: res.status >= 500,
      reason: data.error || `http_${res.status}`,
    };
  }
  return { ok: true, data };
}

/**
 * Starts a background assessment job on App Builder.
 * Payloads over MAX_REMOTE_PAYLOAD_BYTES are automatically chunked across
 * sequential `assess-start` calls so large RFPs/PDFs never hit Runtime's 1 MB cap.
 */
export async function startRemoteAssessment(
  payload,
  { fetchImpl = fetch, tokenProvider = ensureFreshToken } = {},
) {
  if (!isRemoteRunnerConfigured()) {
    return { ok: false, fallback: true, reason: 'not_configured' };
  }
  const token = await tokenProvider({ minValidityMs: 30 * 60 * 1000 });
  if (!token) {
    return { ok: false, fallback: false, reason: 'unauthenticated' };
  }
  const serialized = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(serialized).length;
  try {
    if (bytes <= MAX_REMOTE_PAYLOAD_BYTES) {
      const res = await postStart(payload, token, fetchImpl);
      if (!res.ok) return res;
      if (!res.data.jobId) return { ok: false, fallback: true, reason: 'missing_job_id' };
      return {
        ok: true,
        jobId: res.data.jobId,
        activationId: res.data.activationId || null,
        startedAt: res.data.startedAt || Date.now(),
      };
    }

    const jobId = payload.jobId || generateJobId();
    const totalChunks = Math.ceil(serialized.length / CHUNK_CHAR_SIZE);
    let lastData = null;
    for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
      const chunk = serialized.slice(
        chunkIndex * CHUNK_CHAR_SIZE,
        (chunkIndex + 1) * CHUNK_CHAR_SIZE,
      );
      const isLast = chunkIndex === totalChunks - 1;
      // eslint-disable-next-line no-await-in-loop
      const res = await postStart({
        jobId,
        chunkIndex,
        totalChunks,
        chunk,
        ...(isLast ? { assessmentMeta: payload.assessmentMeta || {} } : {}),
      }, token, fetchImpl);
      if (!res.ok) return res;
      lastData = res.data;
    }
    if (!lastData?.jobId) return { ok: false, fallback: true, reason: 'missing_job_id' };
    return {
      ok: true,
      jobId: lastData.jobId,
      activationId: lastData.activationId || null,
      startedAt: lastData.startedAt || Date.now(),
    };
  } catch (error) {
    return { ok: false, fallback: true, reason: error.message || 'network_error' };
  }
}

/** Polls the current state of a background assessment job. */
export async function pollRemoteAssessment(
  jobId,
  { fetchImpl = fetch, tokenProvider = ensureFreshToken } = {},
) {
  const token = await tokenProvider();
  if (!token) throw new Error('Sign in to Nash to check assessment progress.');
  const res = await fetchImpl(ASSESS_STATUS_ENDPOINT, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ jobId }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Status check failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

/** Best-effort cleanup of a finished job document in DA after the browser persists it. */
export async function cleanupRemoteAssessment(
  jobId,
  { fetchImpl = fetch, tokenProvider = ensureFreshToken } = {},
) {
  if (!jobId || !isRemoteRunnerConfigured()) return;
  try {
    const token = await tokenProvider();
    if (!token) return;
    await fetchImpl(ASSESS_STATUS_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ jobId, delete: true }),
    });
  } catch {
    // non-fatal cleanup
  }
}

const REMOTE_VALID_PHASES = new Set(['preparing', 'assessment', 'requirements', 'review', 'use-cases']);

/**
 * Polls a remote background job until completion, terminal error, or cancellation.
 * Unlike transient network/5xx errors (retried up to 4 consecutive polls), a job
 * reporting `status: 'error'` is immediately terminal and never swallowed.
 */
export async function waitForRemoteAssessment(jobId, {
  poll = pollRemoteAssessment,
  cleanup = cleanupRemoteAssessment,
  onProgress = () => {},
  onRetry = () => {},
  onCheckpoint = () => {},
  isCancelled = () => false,
  intervalMs = 3000,
  wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }),
} = {}) {
  let consecutiveErrors = 0;
  for (;;) {
    if (isCancelled()) return null;
    let job;
    try {
      // eslint-disable-next-line no-await-in-loop
      job = await poll(jobId);
      consecutiveErrors = 0;
    } catch (error) {
      if (error.status === 401 || error.status === 403 || error.status === 404) throw error;
      consecutiveErrors += 1;
      if (consecutiveErrors >= 4) throw error;
      // eslint-disable-next-line no-await-in-loop
      await wait(intervalMs);
      // eslint-disable-next-line no-continue
      continue;
    }
    if (isCancelled()) return null;
    if (job.checkpoint) onCheckpoint(job.checkpoint);
    if (job.status === 'done' && job.result?.view) {
      cleanup(jobId);
      return job.result;
    }
    if (job.status === 'error') {
      throw new Error(
        job.error || 'The background assessment did not complete. No report was replaced.',
      );
    }
    const phase = REMOTE_VALID_PHASES.has(job.phase) ? job.phase : 'preparing';
    onProgress({
      phase,
      ...(Number.isInteger(job.reviewed) ? { reviewed: job.reviewed } : {}),
      ...(Number.isInteger(job.total) ? { total: job.total } : {}),
    });
    if (job.retry) onRetry(job.retry);
    // eslint-disable-next-line no-await-in-loop
    await wait(intervalMs);
  }
}
