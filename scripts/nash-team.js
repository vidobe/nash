/*
 * Opportunity team roster & Okta-verified colleague directory.
 *
 * Syncs with the App Builder `publish` action (private DA JSON at
 * `team/memberships.json` + Okta login directory from `activity/summary.json`),
 * and caches locally in localStorage so localhost works immediately even
 * before the App Builder action is redeployed.
 */

import { ensureFreshToken, getUserInfo } from './nash-auth.js';
import { PUBLISH_ENDPOINT } from './da-publish.js';
import { slugify } from './da-doc.js';
import { listAssessments } from './nash-assessments.js';

export const TEAM_ROLES = ['AE', 'SC', 'Specialist', 'Reviewer'];

const CACHE_KEY = 'nash-team-cache-v1';

function loadCache() {
  try {
    const raw = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      return {
        teams: raw.teams && typeof raw.teams === 'object' ? raw.teams : {},
        directory: Array.isArray(raw.directory) ? raw.directory : [],
      };
    }
  } catch {
    // ignore storage errors
  }
  return { teams: {}, directory: [] };
}

let state = loadCache();
let inflight = null;

function saveCache() {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(state));
  } catch {
    // ignore quota errors
  }
}

export function isAdobeEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  return /^[a-z0-9._%+-]+@adobe\.com$/.test(email);
}

export function normalizeRole(value) {
  const clean = String(value || '').trim();
  return TEAM_ROLES.find((r) => r.toLowerCase() === clean.toLowerCase()) || 'AE';
}

export function opportunityTeamKey(item = {}) {
  const raw = item.slug
    || item.publishedSlug
    || item.opportunity
    || item.company
    || item.title
    || item.id
    || '';
  return slugify(String(raw));
}

function mergeDirectory(current, incoming) {
  const map = new Map();
  const add = (entry) => {
    const email = String(entry?.email || '').trim().toLowerCase();
    if (!isAdobeEmail(email)) return;
    const prev = map.get(email);
    const name = String(entry?.name || prev?.name || '').trim();
    const lastSeen = entry?.lastSeen || prev?.lastSeen || null;
    map.set(email, {
      email,
      name,
      lastSeen,
      active: Boolean(entry?.active || prev?.active),
    });
  };
  (current || []).forEach(add);
  (incoming || []).forEach(add);
  return [...map.values()].sort((a, b) => a.email.localeCompare(b.email));
}

function localAssessmentUsers() {
  return listAssessments()
    .map((item) => String(item?.user || '').trim().toLowerCase())
    .filter(isAdobeEmail)
    .map((email) => ({ email, name: '', active: true }));
}

export function getKnownOktaUsers() {
  const me = getUserInfo();
  const seed = [...localAssessmentUsers()];
  if (me?.email && isAdobeEmail(me.email)) {
    seed.push({ email: me.email.toLowerCase(), name: me.name || '', active: true });
  }
  return mergeDirectory(state.directory, seed);
}

export function formatMemberName(email, explicitName = '') {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (explicitName && String(explicitName).trim()) return String(explicitName).trim();
  const me = getUserInfo();
  if (me?.email && me.email.toLowerCase() === cleanEmail && me.name) return me.name;
  const known = (state.directory || []).find((u) => u.email?.toLowerCase() === cleanEmail);
  if (known?.name) return known.name;
  const local = cleanEmail.split('@')[0] || '';
  if (!local) return cleanEmail;
  return local
    .split(/[._-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function getTeamFor(key, fallbackOwner = '') {
  const slug = slugify(String(key || ''));
  const entry = slug ? state.teams[slug] : null;
  const owner = (entry?.owner || fallbackOwner || '').trim().toLowerCase();
  const members = Array.isArray(entry?.members) ? entry.members : [];
  return { slug, owner, members };
}

export function isSharedWithUser(key, userEmail) {
  const email = String(userEmail || '').trim().toLowerCase();
  if (!email) return false;
  const team = getTeamFor(key);
  if (team.owner && team.owner === email) return false;
  return team.members.some((m) => (m.email || '').toLowerCase() === email);
}

async function postTeam(body) {
  const token = await ensureFreshToken();
  if (!token) return null;
  const res = await fetch(PUBLISH_ENDPOINT, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Team request failed (${res.status})`);
  return res.json();
}

async function fetchFallbackDirectory() {
  const collected = [...localAssessmentUsers()];
  try {
    const act = await postTeam({ activity: 'read' });
    if (act?.ok && act.summary?.users) {
      Object.values(act.summary.users).forEach((u) => {
        if (u?.email && isAdobeEmail(u.email)) {
          collected.push({
            email: String(u.email).toLowerCase(),
            name: String(u.name || '').trim(),
            lastSeen: u.lastSeen || null,
            active: true,
          });
        }
      });
    }
  } catch {
    // Non-admins get 403 on activity:read; fall through to public index.
  }
  try {
    const res = await fetch('/qualifications/query-index.json?limit=200');
    if (res.ok) {
      const json = await res.json();
      (json?.data || []).forEach((row) => {
        const email = String(row?.user || '').trim().toLowerCase();
        if (isAdobeEmail(email)) collected.push({ email, name: '', active: true });
      });
    }
  } catch {
    // Ignore when index isn't reachable.
  }
  return collected;
}

export async function loadTeamState(force = false) {
  if (inflight && !force) return inflight;
  inflight = (async () => {
    let loadedFromTeamEndpoint = false;
    try {
      const data = await postTeam({ team: 'read' });
      if (data && typeof data === 'object' && data.teams) {
        loadedFromTeamEndpoint = true;
        state = {
          teams: { ...state.teams, ...data.teams },
          directory: mergeDirectory(state.directory, data.directory || []),
        };
        saveCache();
        document.dispatchEvent(new CustomEvent('nash:team-changed', { bubbles: true }));
      }
    } catch {
      // Backend not yet updated or offline — fall back below.
    }
    if (!loadedFromTeamEndpoint) {
      const fallbackUsers = await fetchFallbackDirectory();
      if (fallbackUsers.length) {
        state = {
          ...state,
          directory: mergeDirectory(state.directory, fallbackUsers),
        };
        saveCache();
        document.dispatchEvent(new CustomEvent('nash:team-changed', { bubbles: true }));
      }
    }
    inflight = null;
    return state;
  })();
  return inflight;
}

export async function saveTeamFor(key, members, owner = '') {
  const slug = slugify(String(key || ''));
  if (!slug) throw new Error('Missing opportunity identifier.');
  const ownerEmail = String(owner || state.teams[slug]?.owner || '').trim().toLowerCase();
  const seen = new Set();
  const cleanMembers = (Array.isArray(members) ? members : [])
    .map((m) => ({
      email: String(m.email || '').trim().toLowerCase(),
      role: normalizeRole(m.role),
      addedAt: m.addedAt || new Date().toISOString(),
    }))
    .filter((m) => {
      if (!isAdobeEmail(m.email) || m.email === ownerEmail || seen.has(m.email)) return false;
      seen.add(m.email);
      return true;
    });

  state.teams[slug] = {
    owner: ownerEmail,
    members: cleanMembers,
    updatedAt: new Date().toISOString(),
  };
  saveCache();
  document.dispatchEvent(new CustomEvent('nash:team-changed', {
    detail: { slug, team: state.teams[slug] },
    bubbles: true,
  }));

  try {
    const res = await postTeam({
      team: 'update',
      slug,
      owner: ownerEmail,
      members: cleanMembers,
    });
    if (res?.ok && res.team) {
      state.teams[slug] = res.team;
      saveCache();
      return { synced: true, team: res.team };
    }
  } catch {
    // Graceful fallback when running locally before App Builder redeploy.
  }
  return { synced: false, localOnly: true, team: state.teams[slug] };
}
