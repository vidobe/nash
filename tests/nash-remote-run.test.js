import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_REMOTE_PAYLOAD_BYTES,
  pollRemoteAssessment,
  startRemoteAssessment,
  waitForRemoteAssessment,
} from '../scripts/nash-remote-run.js';
import { generationStatus } from '../blocks/nash-session/nash-session-generation.js';

test('startRemoteAssessment returns jobId on 202 acceptance', async () => {
  const result = await startRemoteAssessment(
    { messages: [{ role: 'user', content: 'hi' }] },
    {
      tokenProvider: async () => 'okta-token',
      fetchImpl: async () => ({
        ok: true,
        status: 202,
        json: async () => ({
          ok: true, jobId: 'job-abc', activationId: 'act-1', startedAt: 1000,
        }),
      }),
    },
  );
  assert.equal(result.ok, true);
  assert.equal(result.jobId, 'job-abc');
  assert.equal(result.activationId, 'act-1');
  assert.equal(result.startedAt, 1000);
});

test('startRemoteAssessment chunks payloads exceeding MAX_REMOTE_PAYLOAD_BYTES', async () => {
  const sent = [];
  const result = await startRemoteAssessment(
    { messages: [{ role: 'user', content: 'x'.repeat(MAX_REMOTE_PAYLOAD_BYTES + 100) }] },
    {
      tokenProvider: async () => 'okta-token',
      fetchImpl: async (_url, opts) => {
        const body = JSON.parse(opts.body);
        sent.push(body);
        const isLast = body.chunkIndex === body.totalChunks - 1;
        return {
          ok: true,
          status: isLast ? 202 : 200,
          json: async () => ({
            ok: true,
            jobId: body.jobId,
            activationId: isLast ? 'act-chunked' : null,
            startedAt: 2000,
          }),
        };
      },
    },
  );
  assert.equal(result.ok, true);
  assert.equal(result.activationId, 'act-chunked');
  assert.equal(sent.length, 2);
  assert.equal(sent[0].chunkIndex, 0);
  assert.equal(sent[1].chunkIndex, 1);
  assert.equal(sent[0].jobId, sent[1].jobId);
});

test('startRemoteAssessment falls back when action is not yet deployed (404)', async () => {
  const result = await startRemoteAssessment(
    { messages: [{ role: 'user', content: 'hi' }] },
    {
      tokenProvider: async () => 'okta-token',
      fetchImpl: async () => ({ ok: false, status: 404, json: async () => ({}) }),
    },
  );
  assert.equal(result.ok, false);
  assert.equal(result.fallback, true);
  assert.equal(result.reason, 'http_404');
});

test('pollRemoteAssessment returns status payload and throws on HTTP error', async () => {
  const ok = await pollRemoteAssessment('job-abc', {
    tokenProvider: async () => 'okta-token',
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      json: async () => ({ jobId: 'job-abc', status: 'running', phase: 'assessment' }),
    }),
  });
  assert.equal(ok.status, 'running');
  assert.equal(ok.phase, 'assessment');

  await assert.rejects(
    () => pollRemoteAssessment('job-missing', {
      tokenProvider: async () => 'okta-token',
      fetchImpl: async () => ({
        ok: false,
        status: 404,
        json: async () => ({ error: 'Background job not found.' }),
      }),
    }),
    (err) => err.status === 404 && /not found/i.test(err.message),
  );
});

test('generationStatus tells users they can navigate away when running in background', () => {
  const bg = generationStatus({
    phase: 'assessment',
    startedAt: 1000,
    lastActivityAt: 2000,
    now: 2500,
    background: true,
  });
  assert.match(bg.note, /background/i);
  assert.match(bg.note, /navigate away|close this tab/i);

  const local = generationStatus({
    phase: 'assessment',
    startedAt: 1000,
    lastActivityAt: 2000,
    now: 2500,
    background: false,
  });
  assert.match(local.note, /Keep this page open/i);
});

test('waitForRemoteAssessment treats status error as immediately terminal', async () => {
  let polls = 0;
  const checkpoints = [];
  await assert.rejects(
    () => waitForRemoteAssessment('job-err', {
      poll: async () => {
        polls += 1;
        return {
          jobId: 'job-err',
          status: 'error',
          error: 'Background assessment timed out before finishing.',
          checkpoint: { stage: 'requirements', completed: 40 },
        };
      },
      onCheckpoint: (cp) => checkpoints.push(cp),
      wait: async () => {},
    }),
    /timed out before finishing/i,
  );
  assert.equal(polls, 1);
  assert.deepEqual(checkpoints, [{ stage: 'requirements', completed: 40 }]);
});

test('waitForRemoteAssessment forwards reviewed/total counts and checkpoints until done', async () => {
  const updates = [];
  const checkpoints = [];
  let cleaned = '';
  const responses = [
    {
      jobId: 'job-ok',
      status: 'running',
      phase: 'requirements',
      reviewed: 42,
      total: 166,
      checkpoint: { stage: 'assessment' },
    },
    {
      jobId: 'job-ok',
      status: 'done',
      result: { view: { score: 82 } },
    },
  ];
  const result = await waitForRemoteAssessment('job-ok', {
    poll: async () => responses.shift(),
    cleanup: (id) => { cleaned = id; },
    onProgress: (info) => updates.push(info),
    onCheckpoint: (cp) => checkpoints.push(cp),
    wait: async () => {},
  });
  assert.deepEqual(result, { view: { score: 82 } });
  assert.deepEqual(updates, [{ phase: 'requirements', reviewed: 42, total: 166 }]);
  assert.deepEqual(checkpoints, [{ stage: 'assessment' }]);
  assert.equal(cleaned, 'job-ok');
});
