/*
 * Nash per-user sidebar & opportunity state — Adobe App Builder web action.
 *
 * Stores each signed-in user's opportunity folders, renames, removals, hidden
 * items, sort preferences, and lightweight unpublished drafts in private DA
 * Source JSON (`user-state/{userHash}.json`) so all browsers stay in sync.
 */

const crypto = require('crypto');
const {
  reply, serviceToken, validateUser, readDaJson, writeDaJson,
} = require('../_shared/da');

const MAX_ITEMS = 200;
const MAX_ASSESSMENTS = 50;
const MAX_PAYLOAD_BYTES = 750_000;

function userStatePath(email) {
  const hash = crypto
    .createHash('sha256')
    .update(String(email || '').trim().toLowerCase())
    .digest('hex')
    .slice(0, 24);
  return `user-state/${hash}.json`;
}

function cleanStringArray(val, max = MAX_ITEMS) {
  if (!Array.isArray(val)) return [];
  const seen = new Set();
  const out = [];
  for (const item of val) {
    const s = String(item || '').trim();
    if (!s || seen.has(s)) continue;
    seen.add(s);
    out.push(s.slice(0, 200));
    if (out.length >= max) break;
  }
  return out;
}

function cleanRenameMap(val) {
  if (!val || typeof val !== 'object' || Array.isArray(val)) return {};
  const out = {};
  const entries = Object.entries(val).slice(0, MAX_ITEMS);
  for (const [k, v] of entries) {
    const key = String(k || '').trim().toLowerCase().slice(0, 200);
    const target = String(v || '').trim().slice(0, 200);
    if (key && target && key !== target.toLowerCase()) out[key] = target;
  }
  return out;
}

function cleanAssessments(val) {
  if (!Array.isArray(val)) return [];
  const out = [];
  for (const item of val.slice(0, MAX_ASSESSMENTS)) {
    if (!item || typeof item !== 'object' || !item.id) continue;
    const copy = { ...item };
    delete copy.generationCheckpoint;
    delete copy.experimentalGenerationCheckpoint;
    if (Array.isArray(copy.files)) {
      copy.files = copy.files.map((f) => (f && typeof f === 'object'
        ? { name: f.name || '', size: f.size || 0, type: f.type || '' }
        : f));
    }
    out.push(copy);
  }
  return out;
}

function sanitizeState(raw, user) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const sort = src.sort === 'alpha' ? 'alpha' : 'date';
  const sortDir = src.sortDir === 'asc' || src.sortDir === 'desc'
    ? src.sortDir
    : (sort === 'alpha' ? 'asc' : 'desc');

  const state = {
    version: 1,
    owner: user.toLowerCase(),
    updatedAt: Number(src.updatedAt) || Date.now(),
    opportunities: cleanStringArray(src.opportunities),
    renamedOpportunities: cleanRenameMap(src.renamedOpportunities),
    removedOpportunities: cleanStringArray(src.removedOpportunities).map((s) => s.toLowerCase()),
    hidden: cleanStringArray(src.hidden),
    bookmarks: cleanStringArray(src.bookmarks),
    deletedAssessmentIds: cleanStringArray(src.deletedAssessmentIds),
    sort,
    sortDir,
    assessments: cleanAssessments(src.assessments),
  };

  if (Buffer.byteLength(JSON.stringify(state), 'utf8') > MAX_PAYLOAD_BYTES) {
    state.assessments = state.assessments.map((a) => ({
      id: a.id,
      company: a.company,
      opportunity: a.opportunity,
      dr: a.dr,
      assessmentName: a.assessmentName,
      fileName: a.fileName,
      status: a.status,
      solutions: a.solutions,
      user: a.user,
      publishedSlug: a.publishedSlug,
      publishedUrl: a.publishedUrl,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
    }));
  }

  return state;
}

async function main(params) {
  const headers = params.__ow_headers || {};
  const method = (params.__ow_method || 'get').toLowerCase();

  if (method === 'options') return { statusCode: 204 };
  if (method !== 'get' && method !== 'post' && method !== 'put') {
    return reply(405, { error: 'Method not allowed' });
  }

  try {
    const user = await validateUser(headers.authorization, params);
    if (!user) return reply(401, { error: 'Unauthorized — sign in to Nash first.' });

    const token = await serviceToken(params);
    const path = userStatePath(user);

    if (method === 'get') {
      const existing = await readDaJson(params, token, path);
      return reply(200, {
        ok: true,
        state: existing || null,
        updatedAt: existing?.updatedAt || 0,
      });
    }

    const incoming = params.state && typeof params.state === 'object' ? params.state : params;
    const state = sanitizeState(incoming, user);
    await writeDaJson(params, token, path, state);
    return reply(200, { ok: true, state, updatedAt: state.updatedAt });
  } catch (e) {
    return reply(500, { error: e.message || 'Could not sync user state.' });
  }
}

exports.main = main;
