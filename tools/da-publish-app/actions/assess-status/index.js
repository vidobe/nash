/*
 * Nash background assessment status — Adobe App Builder web action.
 *
 * Returns the current progress or final result of a background assessment job
 * stored in DA (`jobs/{jobId}.json`). Enforces owner/admin access via Okta.
 */

const {
  reply, serviceToken, validateUser, sanitizeJobId, readDaJson, deleteDaPath,
} = require('../_shared/da');

// Runtime async action timeout is 300s; mark a silent job stale after 6 minutes.
const STALE_RUNNING_MS = 360000;

async function main(params) {
  const headers = params.__ow_headers || {};
  const method = (params.__ow_method || 'post').toLowerCase();

  if (method === 'options') return { statusCode: 204 };
  if (method !== 'post' && method !== 'get') return reply(405, { error: 'Method not allowed' });

  try {
    const user = await validateUser(headers.authorization, params);
    if (!user) return reply(401, { error: 'Unauthorized — sign in to Nash first.' });

    const jobId = sanitizeJobId(params.jobId);
    if (!jobId) return reply(400, { error: 'Missing or invalid jobId.' });

    const token = await serviceToken(params);
    const statusPath = `jobs/${jobId}.json`;
    const job = await readDaJson(params, token, statusPath);
    if (!job) return reply(404, { error: 'Background job not found.' });

    const adminEmail = (params.ADMIN_EMAIL || 'vgabriel@adobe.com').toLowerCase();
    const owner = String(job.owner || '').toLowerCase();
    if (owner && owner !== user.toLowerCase() && user.toLowerCase() !== adminEmail) {
      return reply(403, { error: 'You can only view your own background assessments.' });
    }

    if (params.delete === true) {
      await deleteDaPath(params, token, statusPath).catch(() => {});
      return reply(200, { ok: true, deleted: jobId });
    }

    if (job.status === 'running' && job.updatedAt && (Date.now() - job.updatedAt > STALE_RUNNING_MS)) {
      return reply(200, {
        ...job,
        status: 'error',
        error: 'Background assessment timed out before finishing. Try again.',
      });
    }

    return reply(200, job);
  } catch (e) {
    return reply(500, { error: e.message || 'Could not read background job status.' });
  }
}

exports.main = main;
