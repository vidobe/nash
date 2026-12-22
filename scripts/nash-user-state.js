/*
 * Cross-browser sync for Nash per-user sidebar state (opportunities, renames,
 * removals, hidden items, bookmarks, sort preference, and unpublished local
 * assessments). Backed by App Builder `user-state` -> private DA Source JSON.
 *
 * localStorage remains the instant local cache so the sidebar renders with
 * zero flicker; remote state merges on sign-in / load and pushes on mutation.
 */

import { ensureFreshToken, getUserInfo } from './nash-auth.js';
import { PUBLISH_ENDPOINT, isPublishConfigured } from './da-publish.js';

const BASE_ENDPOINT = PUBLISH_ENDPOINT.replace(/\/publish\/?$/, '');
export const USER_STATE_ENDPOINT = `${BASE_ENDPOINT}/user-state`;

const KEYS = {
  opportunities: 'nash-sidebar-opportunities',
  removed: 'nash-sidebar-removed-opportunities',
  renamed: 'nash-sidebar-renamed-opportunities',
  sort: 'nash-sidebar-sort',
  sortDir: 'nash-sidebar-sort-dir',
  hidden: 'nash-hidden',
  bookmarks: 'nash-bookmarks',
  assessments: 'nash-assessments',
  deletedIds: 'nash-deleted-assessment-ids',
  updatedAt: 'nash-user-state-updated-at',
};

let pushTimer = null;
let syncInFlight = null;

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota errors
  }
}

function currentUserEmail() {
  return (getUserInfo()?.email || '').trim().toLowerCase();
}

export function isUserStateConfigured() {
  return isPublishConfigured() && USER_STATE_ENDPOINT.startsWith('http');
}

export function recordDeletedAssessmentId(id) {
  const clean = String(id || '').trim();
  if (!clean) return;
  const list = readJson(KEYS.deletedIds, []);
  if (!list.includes(clean)) {
    writeJson(KEYS.deletedIds, [clean, ...list].slice(0, 200));
  }
}

function stripAssessmentForSync(a) {
  if (!a || typeof a !== 'object') return null;
  const copy = { ...a };
  delete copy.generationCheckpoint;
  delete copy.experimentalGenerationCheckpoint;
  if (Array.isArray(copy.files)) {
    copy.files = copy.files.map((f) => (f && typeof f === 'object'
      ? { name: f.name || '', size: f.size || 0, type: f.type || '' }
      : f));
  }
  return copy;
}

export function collectLocalUserState() {
  const email = currentUserEmail();
  const sort = localStorage.getItem(KEYS.sort) || 'date';
  const sortDir = localStorage.getItem(KEYS.sortDir) || (sort === 'alpha' ? 'asc' : 'desc');
  const assessments = readJson(KEYS.assessments, [])
    .filter((a) => a && a.id && (!email || !a.user || a.user.toLowerCase() === email))
    .map(stripAssessmentForSync)
    .filter(Boolean);

  return {
    version: 1,
    updatedAt: Number(localStorage.getItem(KEYS.updatedAt) || 0),
    opportunities: readJson(KEYS.opportunities, []),
    renamedOpportunities: readJson(KEYS.renamed, {}),
    removedOpportunities: readJson(KEYS.removed, []),
    hidden: readJson(KEYS.hidden, []),
    bookmarks: readJson(KEYS.bookmarks, []),
    deletedAssessmentIds: readJson(KEYS.deletedIds, []),
    sort,
    sortDir,
    assessments,
  };
}

function hasAnyData(state) {
  return Boolean(
    state.opportunities.length
    || Object.keys(state.renamedOpportunities).length
    || state.removedOpportunities.length
    || state.hidden.length
    || state.bookmarks.length
    || state.assessments.length
    || state.deletedAssessmentIds.length,
  );
}

function mergeStringLists(primary, secondary, caseInsensitive = false) {
  const seen = new Set();
  const out = [];
  [...primary, ...secondary].forEach((item) => {
    const s = String(item || '').trim();
    if (!s) return;
    const key = caseInsensitive ? s.toLowerCase() : s;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(s);
  });
  return out;
}

function mergeAssessments(localList, remoteList, deletedIds) {
  const deleted = new Set(deletedIds);
  const byId = new Map();
  [...remoteList, ...localList].forEach((item) => {
    if (!item || !item.id || deleted.has(item.id)) return;
    const existing = byId.get(item.id);
    if (!existing || (Number(item.updatedAt || 0) >= Number(existing.updatedAt || 0))) {
      byId.set(item.id, item);
    }
  });
  const ts = (item) => Number(item.updatedAt || item.createdAt || 0);
  return [...byId.values()]
    .sort((a, b) => ts(b) - ts(a))
    .slice(0, 100);
}

function mergeStates(local, remote) {
  const remoteNewer = Number(remote.updatedAt || 0) >= Number(local.updatedAt || 0);
  const primary = remoteNewer ? remote : local;
  const secondary = remoteNewer ? local : remote;

  const deletedAssessmentIds = mergeStringLists(
    primary.deletedAssessmentIds || [],
    secondary.deletedAssessmentIds || [],
  ).slice(0, 200);

  const removedSet = new Set(
    (primary.removedOpportunities || []).map((s) => String(s).toLowerCase()),
  );
  const opportunities = mergeStringLists(
    primary.opportunities || [],
    secondary.opportunities || [],
    true,
  ).filter((name) => !removedSet.has(name.toLowerCase()));

  const renamedOpportunities = {
    ...(secondary.renamedOpportunities || {}),
    ...(primary.renamedOpportunities || {}),
  };

  const assessments = mergeAssessments(
    local.assessments || [],
    remote.assessments || [],
    deletedAssessmentIds,
  );

  const defaultDir = primary.sort === 'alpha' ? 'asc' : 'desc';
  const sortDir = primary.sortDir === 'asc' || primary.sortDir === 'desc'
    ? primary.sortDir
    : defaultDir;

  return {
    version: 1,
    updatedAt: Math.max(Number(local.updatedAt || 0), Number(remote.updatedAt || 0)) || Date.now(),
    opportunities,
    renamedOpportunities,
    removedOpportunities: [...removedSet],
    hidden: primary.hidden || [],
    bookmarks: mergeStringLists(primary.bookmarks || [], secondary.bookmarks || []),
    deletedAssessmentIds,
    sort: primary.sort === 'alpha' ? 'alpha' : 'date',
    sortDir,
    assessments,
  };
}

function applyStateToLocal(state) {
  const email = currentUserEmail();
  const otherUsersAssessments = readJson(KEYS.assessments, [])
    .filter((a) => a && a.user && email && a.user.toLowerCase() !== email);

  writeJson(KEYS.opportunities, state.opportunities || []);
  writeJson(KEYS.renamed, state.renamedOpportunities || {});
  writeJson(KEYS.removed, state.removedOpportunities || []);
  writeJson(KEYS.hidden, state.hidden || []);
  writeJson(KEYS.bookmarks, state.bookmarks || []);
  writeJson(KEYS.deletedIds, state.deletedAssessmentIds || []);
  const combined = [...(state.assessments || []), ...otherUsersAssessments].slice(0, 100);
  writeJson(KEYS.assessments, combined);
  try {
    localStorage.setItem(KEYS.sort, state.sort || 'date');
    localStorage.setItem(KEYS.sortDir, state.sortDir || (state.sort === 'alpha' ? 'asc' : 'desc'));
    localStorage.setItem(KEYS.updatedAt, String(state.updatedAt || Date.now()));
  } catch {
    // ignore
  }
}

async function pushUserStateNow(stateOverride = null) {
  if (!isUserStateConfigured()) return false;
  const token = await ensureFreshToken().catch(() => null);
  if (!token) return false;
  const state = stateOverride || collectLocalUserState();
  if (!state.updatedAt) state.updatedAt = Date.now();
  try {
    const res = await fetch(USER_STATE_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ state }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Mark local state as mutated and debounce-push it to App Builder / DA.
 */
export function scheduleUserStatePush(delayMs = 500) {
  try {
    localStorage.setItem(KEYS.updatedAt, String(Date.now()));
  } catch {
    // ignore
  }
  if (!isUserStateConfigured()) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    pushUserStateNow();
  }, delayMs);
}

/**
 * Fetch remote user-state, merge with localStorage, apply locally, and push
 * back if local had newer changes or remote was empty.
 */
export async function syncUserState() {
  if (!isUserStateConfigured()) return false;
  if (syncInFlight) return syncInFlight;

  syncInFlight = (async () => {
    const token = await ensureFreshToken().catch(() => null);
    if (!token) return false;

    const res = await fetch(USER_STATE_ENDPOINT, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
    }).catch(() => null);
    if (!res || !res.ok) return false;

    const data = await res.json().catch(() => null);
    const remote = data?.state || null;
    const local = collectLocalUserState();

    if (!remote) {
      if (hasAnyData(local)) {
        const seeded = { ...local, updatedAt: local.updatedAt || Date.now() };
        try {
          localStorage.setItem(KEYS.updatedAt, String(seeded.updatedAt));
        } catch {
          // ignore
        }
        await pushUserStateNow(seeded);
      }
      return false;
    }

    const before = JSON.stringify(local);
    const merged = mergeStates(local, remote);
    const changed = JSON.stringify(merged) !== before;
    applyStateToLocal(merged);

    if (Number(local.updatedAt || 0) > Number(remote.updatedAt || 0)
      || (merged.assessments.length !== (remote.assessments || []).length)
      || (merged.opportunities.length !== (remote.opportunities || []).length)) {
      await pushUserStateNow(merged);
    }

    if (changed) {
      document.dispatchEvent(new CustomEvent('nash:user-state-synced', { bubbles: true }));
    }
    return changed;
  })().finally(() => {
    syncInFlight = null;
  });

  return syncInFlight;
}
