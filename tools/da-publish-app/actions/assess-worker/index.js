/*
 * Nash background assessment worker — non-web async Adobe App Builder action.
 *
 * Reads the prepared input from DA (`jobs/{jobId}-input.json`), runs Nash's
 * canonical `generateAssessment` workflow against FluffyJaws using the caller's
 * Okta token, updates `jobs/{jobId}.json` as phases advance, and persists the
 * final result (or error) to DA for the browser to pick up anytime.
 */

const {
  serviceToken, sanitizeJobId, readDaJson, writeDaJson, deleteDaPath,
} = require('../_shared/da');
const { streamQualification } = require('../../../../scripts/fluffyjaws.js');
const { generateAssessment } = require('../../../../scripts/nash-assessment-workflow.js');
const { buildQualPrompt } = require('../../../../scripts/nash-assessment-prompts.js');

async function readDaText(params, token, path) {
  const res = await fetch(`https://admin.da.live/source/${params.ORG}/${params.REPO}/${path}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`DA chunk read failed (${res.status})`);
  return res.text();
}

async function loadInput(params, token, jobId) {
  const totalChunks = Number(params.totalChunks || 0);
  if (totalChunks > 0) {
    const parts = [];
    for (let i = 0; i < totalChunks; i += 1) {
      // eslint-disable-next-line no-await-in-loop
      parts.push(await readDaText(params, token, `jobs/${jobId}-chunk-${i}.txt`));
    }
    return JSON.parse(parts.join(''));
  }
  return readDaJson(params, token, `jobs/${jobId}-input.json`);
}

async function cleanupInput(params, token, jobId) {
  const totalChunks = Number(params.totalChunks || 0);
  if (totalChunks > 0) {
    await Promise.all(Array.from({ length: totalChunks }, (_, i) => (
      deleteDaPath(params, token, `jobs/${jobId}-chunk-${i}.txt`).catch(() => {})
    )));
  } else {
    await deleteDaPath(params, token, `jobs/${jobId}-input.json`).catch(() => {});
  }
}

function buildMessagesFromInput(input) {
  if (Array.isArray(input.messages) && input.messages.length) {
    return { messages: input.messages, sourceContext: String(input.sourceContext || '') };
  }
  const p = input.promptInput || {};
  const prompt = buildQualPrompt({
    company: p.company || '',
    fileName: p.fileName || '',
    solutionNames: p.solutionNames || 'Adobe Experience Manager',
    skills: input.skills || '',
    maxSearches: p.maxSearches || 6,
    docText: p.docText || '',
    interview: p.interview || '',
    requirements: input.requirements || [],
    deferRequirements: (input.requirements || []).length > 0,
    trustBaseline: input.trustBaseline?.evidence || [],
  });
  const finalPrompt = p.insights
    ? `${prompt}\n\n=== ANALYST DISCUSSION & NEW INSIGHTS TO INCORPORATE ===\nRegenerate the complete canonical assessment. Reassess the ratings and conclusions using these insights, grounded in the rubric and the evidence.\n\n${p.insights}`
    : prompt;
  const attachments = Array.isArray(p.attachments) ? p.attachments : [];
  const userContent = attachments.length
    ? [{ type: 'input_text', text: finalPrompt }, ...attachments]
    : finalPrompt;
  const sourceContext = `${p.docText || ''}\n\n${p.interview || ''}\n\n${p.insights || ''}`;
  return { messages: [{ role: 'user', content: userContent }], sourceContext };
}

async function main(params) {
  const jobId = sanitizeJobId(params.jobId);
  if (!jobId) return { ok: false, error: 'Missing jobId' };

  const token = await serviceToken(params);
  const statusPath = `jobs/${jobId}.json`;

  const input = await loadInput(params, token, jobId);
  if (!input) {
    return { ok: false, error: `Input document not found for ${jobId}` };
  }

  const startedAt = params.startedAt || input.createdAt || Date.now();
  const owner = params.owner || input.owner || 'unknown';
  const assessmentMeta = input.assessmentMeta || {};
  const { messages, sourceContext } = buildMessagesFromInput(input);
  let lastWriteAt = 0;
  let lastPhase = 'preparing';
  let lastReviewed = 0;
  let lastTotal = 0;
  let latestCheckpoint = input.checkpoint || null;
  let writeChain = Promise.resolve();
  let finished = false;

  const persistStatus = (patch, { force = false } = {}) => {
    if (finished) return writeChain;
    const now = Date.now();
    const phaseChanged = patch.phase && patch.phase !== lastPhase;
    const progressChanged = (Number.isInteger(patch.reviewed) && patch.reviewed !== lastReviewed)
      || (Number.isInteger(patch.total) && patch.total !== lastTotal);
    if (!force && !phaseChanged && !progressChanged && now - lastWriteAt < 2500) return writeChain;
    lastWriteAt = now;
    if (patch.phase) lastPhase = patch.phase;
    if (Number.isInteger(patch.reviewed)) lastReviewed = patch.reviewed;
    if (Number.isInteger(patch.total)) lastTotal = patch.total;
    const doc = {
      jobId,
      owner,
      startedAt,
      updatedAt: now,
      assessmentMeta,
      phase: lastPhase,
      reviewed: lastReviewed,
      total: lastTotal,
      ...(latestCheckpoint ? { checkpoint: latestCheckpoint } : {}),
      ...patch,
    };
    writeChain = writeChain
      .then(() => (finished ? undefined : writeDaJson(params, token, statusPath, doc)))
      .catch(() => {});
    return writeChain;
  };

  // Keep updatedAt fresh during long reasoning/search stages so assess-status
  // never falsely marks a healthy multi-minute run as stale.
  const heartbeatTimer = setInterval(() => {
    persistStatus({ status: 'running', phase: lastPhase }, { force: true });
  }, 45000);
  const stopHeartbeat = () => {
    finished = true;
    clearInterval(heartbeatTimer);
  };

  try {
    const result = await generateAssessment({
      stream: (opts) => streamQualification({ ...opts, token: params.oktaToken }),
      messages,
      requirements: input.requirements || [],
      skills: input.skills || '',
      trustBaseline: input.trustBaseline || { evidence: [], items: [] },
      sourceContext,
      solutionSlugs: input.solutionSlugs || ['aem'],
      checkpoint: input.checkpoint || undefined,
      onCheckpoint: (checkpoint) => {
        latestCheckpoint = checkpoint;
        persistStatus({ status: 'running', phase: lastPhase, checkpoint }, { force: true });
      },
      webSearch: input.webSearch !== false,
      reasoningEffort: input.reasoningEffort || 'medium',
      deepUseCases: input.deepUseCases !== false,
      onProgress: (info) => {
        const phase = typeof info === 'string' ? info : (info?.phase || lastPhase || 'assessment');
        const reviewed = typeof info === 'object' && Number.isInteger(info?.reviewed)
          ? info.reviewed : lastReviewed;
        const total = typeof info === 'object' && Number.isInteger(info?.total)
          ? info.total : lastTotal;
        const label = typeof info === 'string' ? '' : (info?.label || '');
        const detail = typeof info === 'string' ? '' : (info?.detail || '');
        persistStatus({
          status: 'running', phase, reviewed, total, label, detail,
        });
      },
      onHeartbeat: () => {
        persistStatus({ status: 'running', phase: lastPhase });
      },
      onRetry: (retry) => {
        persistStatus({
          status: 'running',
          phase: lastPhase,
          retry,
        }, { force: true });
      },
    });

    stopHeartbeat();
    await writeChain;
    await writeDaJson(params, token, statusPath, {
      jobId,
      owner,
      status: 'done',
      startedAt,
      updatedAt: Date.now(),
      finishedAt: Date.now(),
      assessmentMeta,
      result: {
        view: result.view,
        generation: result.generation || null,
        model: result.model || null,
        responseId: result.responseId || null,
      },
    });
    await cleanupInput(params, token, jobId);
    return { ok: true, jobId, status: 'done' };
  } catch (error) {
    stopHeartbeat();
    await writeChain;
    const message = error.message === 'content_filter'
      ? 'FluffyJaws blocked the output. No report was replaced. Try again with a concise paraphrase of the source material.'
      : (error.message || 'The assessment did not complete. No report was replaced.');
    await writeDaJson(params, token, statusPath, {
      jobId,
      owner,
      status: 'error',
      startedAt,
      updatedAt: Date.now(),
      finishedAt: Date.now(),
      assessmentMeta,
      phase: lastPhase,
      reviewed: lastReviewed,
      total: lastTotal,
      ...(latestCheckpoint ? { checkpoint: latestCheckpoint } : {}),
      error: message,
    }).catch(() => {});
    await cleanupInput(params, token, jobId);
    return { ok: false, jobId, status: 'error', error: message };
  } finally {
    stopHeartbeat();
  }
}

exports.main = main;
