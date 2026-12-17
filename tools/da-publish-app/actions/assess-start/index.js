/*
 * Nash background assessment starter — Adobe App Builder web action.
 *
 * Validates the caller's Okta token, persists the assessment input and initial
 * job state in DA (private `jobs/` folder, never published), fires the async
 * `assess-worker` action (`blocking=false`), and returns 202 immediately so
 * the user can close the tab or navigate away.
 */

const crypto = require('node:crypto');
const {
  reply, serviceToken, validateUser, sanitizeJobId, writeDaJson,
} = require('../_shared/da');

async function writeDaText(params, token, path, text) {
  const fileName = path.split('/').pop() || 'chunk.txt';
  const fd = new FormData();
  fd.append('data', new Blob([text], { type: 'text/plain' }), fileName);
  const res = await fetch(`https://admin.da.live/source/${params.ORG}/${params.REPO}/${path}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  });
  if (!res.ok) throw new Error(`DA chunk write failed (${res.status}): ${await res.text()}`);
}

async function invokeWorkerAsync(payload) {
  const apiHost = process.env.__OW_API_HOST;
  const namespace = process.env.__OW_NAMESPACE;
  const apiKey = process.env.__OW_API_KEY;
  if (!apiHost || !namespace || !apiKey) {
    throw new Error('OpenWhisk runtime environment variables are unavailable.');
  }
  const base = apiHost.startsWith('http') ? apiHost : `https://${apiHost}`;
  const url = `${base}/api/v1/namespaces/${encodeURIComponent(namespace)}/actions/nash-da-publish/assess-worker?blocking=false`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(apiKey).toString('base64')}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Async worker invocation failed (${res.status})${detail ? `: ${detail}` : ''}`);
  }
  return res.json();
}

async function main(params) {
  const headers = params.__ow_headers || {};
  const method = (params.__ow_method || 'post').toLowerCase();

  if (method === 'options') return { statusCode: 204 };
  if (method !== 'post') return reply(405, { error: 'Method not allowed' });

  try {
    const auth = headers.authorization;
    const user = await validateUser(auth, params);
    if (!user) return reply(401, { error: 'Unauthorized — sign in to Nash first.' });

    const oktaToken = auth.slice(7).trim();
    const jobId = sanitizeJobId(params.jobId)
      || `job-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
    const now = Date.now();
    const token = await serviceToken(params);

    // Chunked upload mode for large RFPs/PDFs that exceed Runtime's 1 MB request limit.
    if (Number.isInteger(params.chunkIndex) && Number.isInteger(params.totalChunks) && params.totalChunks > 0) {
      if (typeof params.chunk !== 'string') {
        return reply(400, { error: 'Missing chunk payload.' });
      }
      await writeDaText(params, token, `jobs/${jobId}-chunk-${params.chunkIndex}.txt`, params.chunk);
      if (params.chunkIndex < params.totalChunks - 1) {
        return reply(200, {
          ok: true,
          jobId,
          chunkIndex: params.chunkIndex,
          totalChunks: params.totalChunks,
          status: 'uploading',
        });
      }
      const initialStatus = {
        jobId,
        owner: user,
        status: 'running',
        phase: 'preparing',
        label: 'Starting background assessment',
        detail: 'Running on Adobe App Builder — you can close this tab.',
        startedAt: now,
        updatedAt: now,
        assessmentMeta: params.assessmentMeta || {},
      };
      await writeDaJson(params, token, `jobs/${jobId}.json`, initialStatus);
      const inv = await invokeWorkerAsync({
        jobId, owner: user, oktaToken, totalChunks: params.totalChunks, startedAt: now,
      });
      return reply(202, {
        ok: true,
        jobId,
        activationId: inv.activationId || null,
        status: 'running',
        startedAt: now,
      });
    }

    if (!params.promptInput && (!Array.isArray(params.messages) || !params.messages.length)) {
      return reply(400, { error: 'Missing assessment input payload.' });
    }

    const inputDoc = {
      jobId,
      owner: user,
      createdAt: now,
      assessmentMeta: params.assessmentMeta || {},
      promptInput: params.promptInput || null,
      messages: Array.isArray(params.messages) ? params.messages : null,
      requirements: Array.isArray(params.requirements) ? params.requirements : [],
      skills: String(params.skills || ''),
      trustBaseline: params.trustBaseline || { evidence: [], items: [] },
      sourceContext: String(params.sourceContext || ''),
      solutionSlugs: Array.isArray(params.solutionSlugs) ? params.solutionSlugs : ['aem'],
      checkpoint: params.checkpoint || null,
      webSearch: params.webSearch !== false,
      reasoningEffort: params.reasoningEffort || 'medium',
      deepUseCases: params.deepUseCases !== false,
    };

    const initialStatus = {
      jobId,
      owner: user,
      status: 'running',
      phase: 'preparing',
      label: 'Starting background assessment',
      detail: 'Running on Adobe App Builder — you can close this tab.',
      startedAt: now,
      updatedAt: now,
      assessmentMeta: params.assessmentMeta || {},
    };

    await writeDaJson(params, token, `jobs/${jobId}-input.json`, inputDoc);
    await writeDaJson(params, token, `jobs/${jobId}.json`, initialStatus);

    const inv = await invokeWorkerAsync({ jobId, owner: user, oktaToken });
    return reply(202, {
      ok: true,
      jobId,
      activationId: inv.activationId || null,
      status: 'running',
      startedAt: now,
    });
  } catch (e) {
    return reply(500, { error: e.message || 'Could not start background assessment.' });
  }
}

exports.main = main;
