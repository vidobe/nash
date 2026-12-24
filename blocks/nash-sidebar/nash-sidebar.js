/* eslint-disable no-use-before-define */

import {
  listAssessments, deleteAssessment, isHidden, hideFromList, reassignOpportunity,
} from '../../scripts/nash-assessments.js';
import { getUserInfo, logout } from '../../scripts/nash-auth.js';
import { assessmentTitle, slugify } from '../../scripts/da-doc.js';
import { unpublishAssessment } from '../../scripts/da-publish.js';
import { canDelete, canEdit } from '../../scripts/nash-perms.js';
import { submitFeedback } from '../../scripts/da-feedback.js';
import { logActivity } from '../../scripts/nash-activity.js';
import { copyText } from '../../scripts/nash-share.js';
import {
  getTeamFor, isSharedWithUser, loadTeamState, opportunityTeamKey,
} from '../../scripts/nash-team.js';
import { scheduleUserStatePush, syncUserState } from '../../scripts/nash-user-state.js';
import { openTeamModal } from '../nash-session/nash-session-team.js';

const NAV = [
  {
    label: '',
    items: [
      {
        view: 'overview', text: 'Overview', badge: 'count', icon: 'grid', href: '/',
      },
    ],
  },
];

const MOCK_RECENT = [
  { title: 'Ministry of Defence — NL', path: '#' },
  { title: 'Sannetestcompany', path: '#' },
  { title: 'Nash Detail View', path: '#' },
];

const USER_MENU = [
  { text: 'Release Notes', icon: 'file', href: '/release-notes' },
  { text: 'About Nash', icon: 'info', href: '/about-nash' },
  { text: 'Solution Skills', icon: 'layers', href: '/solutions/' },
];

const SORT_KEY = 'nash-sidebar-sort';
const SORT_DIR_KEY = 'nash-sidebar-sort-dir';
const OPPORTUNITIES_KEY = 'nash-opportunities';
const REMOVED_OPPORTUNITIES_KEY = 'nash-removed-opportunities';
const RENAMED_OPPORTUNITIES_KEY = 'nash-renamed-opportunities';
const EXPANDED_OPPORTUNITIES_KEY = 'nash-sidebar-expanded-opportunities';
const defaultDir = (sort) => (sort === 'alpha' ? 'asc' : 'desc');

const ICONS = {
  search: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="4" y="2" width="5" height="2"/><rect x="2" y="4" width="2" height="5"/><rect x="9" y="4" width="2" height="5"/><rect x="4" y="9" width="5" height="2"/><rect x="10" y="10" width="2" height="2"/><rect x="12" y="12" width="2" height="2"/></svg>',
  sort: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="2" y="3" width="12" height="2"/><rect x="4" y="7" width="8" height="2"/><rect x="6" y="11" width="4" height="2"/></svg>',
  grid: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="2" y="2" width="5" height="5"/><rect x="9" y="2" width="5" height="5"/><rect x="2" y="9" width="5" height="5"/><rect x="9" y="9" width="5" height="5"/></svg>',
  plus: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="7" y="2" width="2" height="12"/><rect x="2" y="7" width="12" height="2"/></svg>',
  activity: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="1" y="8" width="3" height="2"/><rect x="4" y="5" width="2" height="3"/><rect x="6" y="3" width="2" height="10"/><rect x="8" y="9" width="2" height="3"/><rect x="10" y="7" width="5" height="2"/></svg>',
  globe: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="4" y="2" width="8" height="2"/><rect x="2" y="4" width="2" height="8"/><rect x="12" y="4" width="2" height="8"/><rect x="4" y="12" width="8" height="2"/><rect x="4" y="7" width="8" height="2"/><rect x="7" y="4" width="2" height="8"/></svg>',
  file: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="3" y="2" width="7" height="2"/><rect x="3" y="4" width="2" height="10"/><rect x="11" y="6" width="2" height="8"/><rect x="9" y="4" width="2" height="2"/><rect x="3" y="12" width="10" height="2"/></svg>',
  layers: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="4" y="2" width="8" height="2"/><rect x="2" y="4" width="12" height="2"/><rect x="2" y="8" width="12" height="2"/><rect x="2" y="12" width="12" height="2"/></svg>',
  signal: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="7" y="7" width="2" height="2"/><rect x="4" y="4" width="2" height="8"/><rect x="10" y="4" width="2" height="8"/></svg>',
  info: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="4" y="2" width="8" height="2"/><rect x="2" y="4" width="2" height="8"/><rect x="12" y="4" width="2" height="8"/><rect x="4" y="12" width="8" height="2"/><rect x="7" y="5" width="2" height="2"/><rect x="7" y="8" width="2" height="3"/></svg>',
  book: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="2" y="3" width="5" height="10"/><rect x="9" y="3" width="5" height="10"/><rect x="7" y="4" width="2" height="9"/></svg>',
  message: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="2" y="2" width="12" height="2"/><rect x="2" y="4" width="2" height="7"/><rect x="12" y="4" width="2" height="7"/><rect x="2" y="10" width="5" height="2"/><rect x="7" y="12" width="2" height="2"/><rect x="9" y="10" width="5" height="2"/></svg>',
  clock: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="4" y="2" width="8" height="2"/><rect x="2" y="4" width="2" height="8"/><rect x="12" y="4" width="2" height="8"/><rect x="4" y="12" width="8" height="2"/><rect x="7" y="5" width="2" height="4"/><rect x="9" y="8" width="2" height="2"/></svg>',
  panel: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="2" y="2" width="12" height="2"/><rect x="2" y="4" width="2" height="10"/><rect x="6" y="4" width="2" height="10"/><rect x="12" y="4" width="2" height="10"/><rect x="2" y="12" width="12" height="2"/></svg>',
  logout: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="2" y="2" width="6" height="2"/><rect x="2" y="4" width="2" height="8"/><rect x="2" y="12" width="6" height="2"/><rect x="6" y="7" width="8" height="2"/><rect x="11" y="5" width="2" height="2"/><rect x="11" y="9" width="2" height="2"/></svg>',
  moon: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="6" y="2" width="4" height="2"/><rect x="4" y="4" width="2" height="8"/><rect x="6" y="12" width="6" height="2"/><rect x="10" y="10" width="4" height="2"/><rect x="8" y="4" width="2" height="4"/><rect x="10" y="8" width="2" height="2"/></svg>',
  arrowDown: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="7" y="2" width="2" height="10"/><rect x="5" y="9" width="2" height="2"/><rect x="9" y="9" width="2" height="2"/><rect x="7" y="11" width="2" height="2"/></svg>',
  arrowUp: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="7" y="4" width="2" height="10"/><rect x="5" y="5" width="2" height="2"/><rect x="9" y="5" width="2" height="2"/><rect x="7" y="3" width="2" height="2"/></svg>',
  folderClosed: '<svg class="nash-sidebar-opportunity-folder-closed" viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="2" y="3" width="5" height="1"/><rect x="1" y="4" width="1" height="9"/><rect x="7" y="4" width="1" height="1"/><rect x="8" y="5" width="6" height="1"/><rect x="14" y="6" width="1" height="7"/><rect x="2" y="13" width="12" height="1"/></svg>',
  folderOpen: '<svg class="nash-sidebar-opportunity-folder-open" viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="2" y="3" width="5" height="1"/><rect x="1" y="4" width="1" height="9"/><rect x="7" y="4" width="1" height="1"/><rect x="8" y="5" width="5" height="1"/><rect x="13" y="6" width="1" height="1"/><rect x="3" y="7" width="12" height="1"/><rect x="2" y="8" width="1" height="5"/><rect x="14" y="8" width="1" height="5"/><rect x="2" y="13" width="12" height="1"/></svg>',
  edit: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.3 2.7a1.5 1.5 0 0 1 2.1 2.1L5.6 12.6 2.5 13.5l.9-3.1 7.9-7.7Z"/></svg>',
  trash: '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="5" y="2" width="6" height="2"/><rect x="2" y="4" width="12" height="2"/><rect x="4" y="6" width="2" height="8"/><rect x="10" y="6" width="2" height="8"/><rect x="7" y="6" width="2" height="6"/><rect x="4" y="12" width="8" height="2"/></svg>',
};

function cleanTitle(t) {
  return (t || '').replace(/\s*\|.*$/, '').trim();
}

function esc(s) {
  return (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function qualificationSlug(value) {
  const path = String(value || '').split(/[?#]/)[0].replace(/\/$/, '');
  if (!path.includes('/qualifications/')) return '';
  return path.split('/').pop() || '';
}

function statusClass(s) {
  const t = (s || '').toLowerCase();
  if (t === 'done' || t === 'complete') return 'status-done';
  if (t === 'generating' || t === 'running') return 'status-running';
  if (t === 'error' || t === 'failed') return 'status-error';
  return '';
}

/* Assessments — locally-created (in-progress) merged with published qualifications. */
function buildAssessItems(reports) {
  const currentUser = (getUserInfo()?.email || '').toLowerCase();
  const removedOpportunities = storedRemovedOpportunities();
  const renamedOpportunities = storedRenamedOpportunities();
  const localPublishedSlugs = new Set();
  const localLegacySlugs = new Set();

  const local = listAssessments()
    .filter((a) => {
      if (a.user && a.user.toLowerCase() !== currentUser) return false;
      return true;
    })
    .map((a) => {
      if (a.publishedSlug) localPublishedSlugs.add(a.publishedSlug);
      else localLegacySlugs.add(slugify(a.dr || a.opportunity || a.company));
      const opportunity = resolveOpportunityName(
        a.opportunity || a.company || '',
        removedOpportunities,
        renamedOpportunities,
      );
      return {
        name: assessmentTitle(a),
        opportunity,
        href: `/indextest?a=${encodeURIComponent(a.id)}`,
        key: `/indextest?a=${encodeURIComponent(a.id)}`,
        status: a.status,
        date: a.updatedAt || a.createdAt || 0,
        solutions: Array.isArray(a.solutions)
          ? a.solutions.map((solution) => solution.name || solution.slug || solution).join(', ')
          : (a.solutions || ''),
        isLocal: true,
        id: a.id,
        slug: a.publishedSlug || qualificationSlug(a.publishedUrl),
        user: a.user || currentUser,
      };
    });

  const pub = [...reports]
    .filter((r) => cleanTitle(r.title))
    .filter((r) => !currentUser || (r.user || '').toLowerCase() === currentUser)
    .filter((r) => {
      const slug = (r.path || '').split('/').pop();
      return !localPublishedSlugs.has(slug) && !localLegacySlugs.has(slug);
    })
    .map((r) => {
      const opportunity = resolveOpportunityName(
        r.opportunity || cleanTitle(r.title),
        removedOpportunities,
        renamedOpportunities,
      );
      const slug = (r.path || '').split('/').pop();
      return {
        name: assessmentTitle({
          assessmentName: r.assessmentname || r.requestname,
          company: cleanTitle(r.title),
          solutionNames: r.solutionnames || '',
        }),
        opportunity,
        href: r.path || '#',
        key: r.path || '#',
        status: r.status,
        date: Number(r.lastModified || 0),
        solutions: r.solutions || '',
        isLocal: false,
        id: r.path || slug,
        slug,
        user: r.user || '',
      };
    });

  // Items the user removed from the sidebar (keyed by href) stay hidden here but
  // are NOT deleted — they remain available in the Overview.
  return [...local, ...pub].filter((it) => !isHidden(it.href));
}

function buildSharedItems(reports) {
  const currentUser = (getUserInfo()?.email || '').toLowerCase();
  if (!currentUser) return [];
  const seen = new Set();
  const shared = [];

  [...reports].forEach((r) => {
    if (!cleanTitle(r.title)) return;
    if ((r.user || '').toLowerCase() === currentUser) return;
    const slug = (r.path || '').split('/').pop();
    const opportunity = r.opportunity || cleanTitle(r.title);
    const key = opportunityTeamKey({ slug, opportunity, title: cleanTitle(r.title) });
    if (!isSharedWithUser(key, currentUser)) return;
    const href = r.path || '#';
    if (seen.has(href)) return;
    seen.add(href);
    const team = getTeamFor(key, r.user || '');
    const member = team.members.find((m) => (m.email || '').toLowerCase() === currentUser);
    shared.push({
      name: assessmentTitle({
        assessmentName: r.assessmentname || r.requestname,
        company: cleanTitle(r.title),
        solutionNames: r.solutionnames || '',
      }),
      opportunity,
      href,
      key: href,
      status: r.status,
      date: Number(r.lastModified || 0),
      id: href || slug,
      slug,
      user: r.user || '',
      role: member?.role || '',
    });
  });

  return shared.sort((a, b) => b.date - a.date);
}

function storedOpportunities() {
  try {
    const value = JSON.parse(localStorage.getItem(OPPORTUNITIES_KEY) || '[]');
    return Array.isArray(value) ? value.filter(Boolean) : [];
  } catch {
    return [];
  }
}

function storedRemovedOpportunities() {
  try {
    const value = JSON.parse(localStorage.getItem(REMOVED_OPPORTUNITIES_KEY) || '[]');
    return new Set(Array.isArray(value) ? value : []);
  } catch {
    return new Set();
  }
}

function storedRenamedOpportunities() {
  try {
    const value = JSON.parse(localStorage.getItem(RENAMED_OPPORTUNITIES_KEY) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

function resolveOpportunityName(raw, removedOpportunities, renamedOpportunities) {
  let current = String(raw || '').trim();
  const seen = new Set();
  while (current) {
    const key = current.toLowerCase();
    if (seen.has(key)) break;
    seen.add(key);
    const mapped = renamedOpportunities[key];
    if (!mapped || mapped.toLowerCase() === key) break;
    current = mapped;
  }
  if (!current || removedOpportunities.has(current.toLowerCase())) return 'Unassigned';
  return current;
}

function saveOpportunity(name) {
  const names = storedOpportunities();
  if (!names.some((item) => item.toLowerCase() === name.toLowerCase())) {
    names.unshift(name);
    localStorage.setItem(OPPORTUNITIES_KEY, JSON.stringify(names));
  }
  const removed = storedRemovedOpportunities();
  removed.delete(name.toLowerCase());
  localStorage.setItem(REMOVED_OPPORTUNITIES_KEY, JSON.stringify([...removed]));
  scheduleUserStatePush();
}

function renameOpportunity(oldName, newName) {
  const from = String(oldName || '').trim();
  const to = String(newName || '').trim();
  if (!from || !to || from === to) return;
  const oldKey = from.toLowerCase();
  const newKey = to.toLowerCase();

  const nextNames = [];
  let replaced = false;
  storedOpportunities().forEach((item) => {
    const k = item.toLowerCase();
    if (k === oldKey) {
      if (!nextNames.some((n) => n.toLowerCase() === newKey)) nextNames.push(to);
      replaced = true;
    } else if (k !== newKey) {
      nextNames.push(item);
    }
  });
  if (!replaced && !nextNames.some((n) => n.toLowerCase() === newKey)) nextNames.unshift(to);
  localStorage.setItem(OPPORTUNITIES_KEY, JSON.stringify(nextNames));

  const renamed = storedRenamedOpportunities();
  Object.keys(renamed).forEach((k) => {
    if (String(renamed[k] || '').toLowerCase() === oldKey) renamed[k] = to;
  });
  if (oldKey !== newKey) renamed[oldKey] = to;
  delete renamed[newKey];
  localStorage.setItem(RENAMED_OPPORTUNITIES_KEY, JSON.stringify(renamed));

  const removed = storedRemovedOpportunities();
  removed.delete(newKey);
  localStorage.setItem(REMOVED_OPPORTUNITIES_KEY, JSON.stringify([...removed]));

  const expanded = storedExpandedOpportunities();
  if (expanded.has(oldKey)) {
    expanded.delete(oldKey);
    expanded.add(newKey);
    localStorage.setItem(EXPANDED_OPPORTUNITIES_KEY, JSON.stringify([...expanded]));
  }

  reassignOpportunity(from, to);
  scheduleUserStatePush();
}

function deleteOpportunity(name) {
  const key = name.toLowerCase();
  localStorage.setItem(OPPORTUNITIES_KEY, JSON.stringify(
    storedOpportunities().filter((item) => item.toLowerCase() !== key),
  ));
  const removed = storedRemovedOpportunities();
  removed.add(key);
  localStorage.setItem(REMOVED_OPPORTUNITIES_KEY, JSON.stringify([...removed]));
  reassignOpportunity(name);
  scheduleUserStatePush();
}

function sortAssessItems(items, sort, dir) {
  const arr = [...items];
  if (sort === 'alpha') arr.sort((a, b) => a.name.localeCompare(b.name));
  else arr.sort((a, b) => a.date - b.date);
  if (dir === 'desc') arr.reverse();
  return arr;
}

function storedExpandedOpportunities() {
  try {
    const value = JSON.parse(localStorage.getItem(EXPANDED_OPPORTUNITIES_KEY) || '[]');
    return new Set(Array.isArray(value) ? value : []);
  } catch {
    return new Set();
  }
}

function saveExpandedOpportunities(block) {
  const expanded = [...block.querySelectorAll('.nash-sidebar-opportunity.expanded')]
    .map((item) => item.dataset.opportunity);
  localStorage.setItem(EXPANDED_OPPORTUNITIES_KEY, JSON.stringify(expanded));
}

function isCurrentAssessment(href) {
  const target = new URL(href, window.location.origin);
  return target.pathname === window.location.pathname
    && target.search === window.location.search;
}

function renderAssessmentRow(item, opportunityName) {
  const allowDelete = canDelete(item.user) && (item.isLocal || item.slug);
  const current = isCurrentAssessment(item.href);
  return `
    <div class="nash-sidebar-recent-item"
      data-assessment-id="${esc(item.id)}"
      data-assessment-key="${esc(item.key)}"
      data-assessment-name="${esc(item.name)}"
      data-opportunity-name="${esc(opportunityName)}"
      data-local-id="${item.isLocal ? esc(item.id) : ''}"
      data-published-slug="${esc(item.slug)}"
      data-owner="${esc(item.user || '')}"
      data-can-delete="${allowDelete ? 'true' : 'false'}">
      <a class="nash-sidebar-recent ${statusClass(item.status)}${current ? ' active' : ''}" href="${esc(item.href)}" title="${esc(item.name)} (Right-click for options)"${current ? ' aria-current="page"' : ''}><span class="nash-sidebar-recent-branch" aria-hidden="true">└</span><span class="nash-sidebar-recent-name">${esc(item.name)}</span></a>
      ${allowDelete ? `<button class="nash-sidebar-recent-del" type="button" data-delete-assessment aria-label="Delete ${esc(item.name)}" title="Delete assessment">${ICONS.trash}</button>` : ''}
    </div>`;
}

function sortOpportunityGroups(entries, sort, dir) {
  const arr = [...entries];
  const latestDate = (items) => items.reduce((max, item) => Math.max(max, item.date || 0), 0);
  arr.sort(([nameA, itemsA], [nameB, itemsB]) => {
    const unassignedA = nameA.toLowerCase() === 'unassigned';
    const unassignedB = nameB.toLowerCase() === 'unassigned';
    if (unassignedA !== unassignedB) return unassignedA ? 1 : -1;

    let cmp = 0;
    if (sort === 'alpha') {
      cmp = nameA.localeCompare(nameB, undefined, { sensitivity: 'base' });
    } else {
      cmp = latestDate(itemsA) - latestDate(itemsB);
      if (cmp === 0) cmp = nameA.localeCompare(nameB, undefined, { sensitivity: 'base' });
    }
    return dir === 'desc' ? -cmp : cmp;
  });
  return arr;
}

function assessmentsHtml(reports) {
  const sort = localStorage.getItem(SORT_KEY) || 'date';
  const dir = localStorage.getItem(SORT_DIR_KEY) || defaultDir(sort);
  const items = sortAssessItems(buildAssessItems(reports), sort, dir);
  const groups = new Map(storedOpportunities().map((name) => [name, []]));
  items.forEach((item) => {
    const name = item.opportunity || 'Unassigned';
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(item);
  });
  const sortedGroups = sortOpportunityGroups([...groups.entries()], sort, dir);
  const expandedOpportunities = storedExpandedOpportunities();
  const hasSavedExpansion = expandedOpportunities.size > 0;

  const rows = sortedGroups.map(([name, assessments], groupIndex) => {
    const key = name.toLowerCase();
    const isUnassigned = key === 'unassigned';
    const deletableCount = assessments
      .filter((item) => canDelete(item.user) && (item.isLocal || item.slug)).length;
    const containsCurrentAssessment = assessments.some((item) => isCurrentAssessment(item.href));
    const isExpanded = expandedOpportunities.has(key)
      || containsCurrentAssessment
      || (!hasSavedExpansion && groupIndex === 0);
    return `
    <div class="nash-sidebar-opportunity${isExpanded ? ' expanded' : ''}" data-opportunity="${esc(key)}" data-opportunity-label="${esc(name)}">
      <div class="nash-sidebar-opportunity-row">
        <button class="nash-sidebar-opportunity-toggle" type="button" aria-expanded="${isExpanded}">
          <span class="nash-sidebar-opportunity-folder" aria-hidden="true">${ICONS.folderClosed}${ICONS.folderOpen}</span>
          <span class="nash-sidebar-opportunity-name">${esc(name)}</span>
        </button>
        <button class="nash-sidebar-opportunity-add" type="button" data-new-assessment="${esc(name)}" aria-label="New assessment for ${esc(name)}" title="New assessment">+</button>
        ${isUnassigned ? '' : `<button class="nash-sidebar-opportunity-edit" type="button" data-edit-opportunity="${esc(name)}" aria-label="Rename opportunity ${esc(name)}" title="Rename opportunity">${ICONS.edit}</button>`}
        ${!isUnassigned || deletableCount > 0 ? `<button class="nash-sidebar-opportunity-delete" type="button" data-delete-opportunity="${esc(name)}" aria-label="${isUnassigned ? 'Delete unassigned assessments' : `Delete opportunity ${esc(name)}`}" title="${isUnassigned ? 'Delete unassigned assessments' : 'Delete opportunity'}">${ICONS.trash}</button>` : ''}
      </div>
      <div class="nash-sidebar-opportunity-assessments">
        ${assessments.length ? assessments.map((item) => renderAssessmentRow(item, name)).join('') : '<span class="nash-sidebar-opportunity-empty">No assessments yet</span>'}
      </div>
    </div>`;
  }).join('');

  const shared = buildSharedItems(reports);
  const sharedHtml = `
    <div class="nash-sidebar-section nash-sidebar-shared">
      <div class="nash-sidebar-assess-head">
        <span class="nash-sidebar-label">Shared with me</span>
        ${shared.length ? `<span class="nash-sidebar-shared-count">${shared.length}</span>` : ''}
      </div>
      ${shared.length ? `<div class="nash-sidebar-shared-list">${shared.map((item) => `
        <div class="nash-sidebar-recent-item"
          data-assessment-id="${esc(item.id)}"
          data-assessment-key="${esc(item.key)}"
          data-assessment-name="${esc(item.name)}"
          data-opportunity-name="${esc(item.opportunity)}"
          data-local-id=""
          data-published-slug="${esc(item.slug)}"
          data-owner="${esc(item.user || '')}"
          data-can-delete="false">
          <a class="nash-sidebar-recent ${statusClass(item.status)}${isCurrentAssessment(item.href) ? ' active' : ''}" href="${esc(item.href)}" title="${esc(item.name)} · Shared by ${esc(item.user || 'colleague')} (Right-click for options)"${isCurrentAssessment(item.href) ? ' aria-current="page"' : ''}><span class="nash-sidebar-recent-name">${esc(item.name)}</span>${item.role ? `<span class="nash-sidebar-shared-role">${esc(item.role)}</span>` : ''}</a>
        </div>
      `).join('')}</div>` : '<p class="nash-sidebar-opportunity-none">Deals colleagues share with you appear here.</p>'}
    </div>
  `;

  const dirIcon = dir === 'asc' ? ICONS.arrowUp : ICONS.arrowDown;
  const sortTitle = sort === 'alpha'
    ? `Sorted ${dir === 'asc' ? 'A–Z' : 'Z–A'}`
    : `Sorted by date (${dir === 'desc' ? 'newest first' : 'oldest first'})`;

  return `
    <div class="nash-sidebar-section nash-sidebar-opportunities">
      <div class="nash-sidebar-assess-head">
        <span class="nash-sidebar-label">My Opportunities</span>
        <div class="nash-sidebar-opportunity-actions">
          <button class="nash-sidebar-search-opportunities" type="button" aria-label="Find opportunities" title="Find opportunities" aria-expanded="false">${ICONS.search}</button>
          <div class="nash-sidebar-sort-wrap">
            <button class="nash-sidebar-sort-btn" type="button" aria-label="Sort opportunities" title="${sortTitle}">${ICONS.sort}</button>
            <div class="nash-sidebar-sort-menu" hidden>
              <button class="nash-sidebar-sort-opt${sort === 'date' ? ' active' : ''}" type="button" data-sort-by="date"><span>Date</span>${sort === 'date' ? dirIcon : ''}</button>
              <button class="nash-sidebar-sort-opt${sort === 'alpha' ? ' active' : ''}" type="button" data-sort-by="alpha"><span>Alphabetical</span>${sort === 'alpha' ? dirIcon : ''}</button>
            </div>
          </div>
          <button class="nash-sidebar-create-opportunity" type="button" aria-label="Create opportunity" title="Create opportunity">+</button>
        </div>
      </div>
      <input class="nash-sidebar-opportunity-filter" type="search" placeholder="Find opportunities…" aria-label="Find opportunities" hidden/>
      <div class="nash-sidebar-opportunity-list">${rows || '<p class="nash-sidebar-opportunity-none">Create your first opportunity.</p>'}</div>
    </div>
    ${sharedHtml}
  `;
}

function badge(item, countEl) {
  if (!item.badge) return '';
  if (item.badge === 'count') {
    return `<span class="nash-sidebar-badge gray" id="nash-sidebar-count">${countEl}</span>`;
  }
  return `<span class="nash-sidebar-badge">${item.badge}</span>`;
}

function renderNav(block, reportCount) {
  const u = getUserInfo() || { name: 'Signed in', email: '', initials: '?' };
  const sectionsHtml = NAV.map((section) => `
    <div class="nash-sidebar-section">
      ${section.label ? `<span class="nash-sidebar-label">${section.label}</span>` : ''}
      ${section.items.map((item) => `
        <button class="nash-sidebar-item" data-view="${item.view}" ${item.href ? `data-href="${item.href}"` : ''} type="button" title="${item.text}">
          ${ICONS[item.icon] || ''}
          <span class="nash-sidebar-text">${item.text}</span>
          ${badge(item, reportCount)}
        </button>
      `).join('')}
    </div>
  `).join('');

  block.innerHTML = `
    <div class="nash-sidebar-head">
      <a class="nash-sidebar-brand" href="/indextest" aria-label="Nash home">
        <span class="nash-sidebar-logo" aria-hidden="true">
          <svg width="22" height="22" viewBox="0 0 240 234" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Adobe">
            <rect height="234" rx="42.5" width="240" fill="#fa0f00"/>
            <path fill="#fff" d="M186.617 175.95h-28.506a6.243 6.243 0 0 1-5.847-3.769l-30.947-72.359a1.364 1.364 0 0 0-2.611-.034L99.42 145.731a1.635 1.635 0 0 0 1.506 2.269h21.2a3.27 3.27 0 0 1 3.01 1.994l9.281 20.655a3.812 3.812 0 0 1-3.507 5.301H53.734a3.518 3.518 0 0 1-3.213-4.904l49.09-116.902A6.639 6.639 0 0 1 105.843 50h28.314a6.628 6.628 0 0 1 6.232 4.144l49.43 116.902a3.517 3.517 0 0 1-3.202 4.904z"/>
          </svg>
        </span>
        <span class="nash-sidebar-wordmark">Nash</span>
      </a>
      <button class="nash-sidebar-toggle" type="button" aria-label="Collapse sidebar">${ICONS.panel}</button>
    </div>
    <nav class="nash-sidebar-nav" aria-label="Nash navigation">
      ${sectionsHtml}
      <div class="nash-sidebar-assess"></div>
    </nav>
    <div class="nash-sidebar-bottom">
      <div class="nash-sidebar-usermenu" role="menu" hidden>
        <button class="nash-sidebar-themetoggle" type="button" role="menuitemcheckbox" aria-checked="false">
          <span class="nash-sidebar-theme-label">${ICONS.moon} Dark mode</span>
          <span class="nash-sidebar-switch" aria-hidden="true"><span class="nash-sidebar-switch-knob"></span></span>
        </button>
        <hr class="nash-sidebar-menudivider"/>
        ${USER_MENU.map((m) => `
          <a class="nash-sidebar-menuitem" href="${m.href}" role="menuitem">
            ${ICONS[m.icon] || ''}
            ${m.text}
          </a>
        `).join('')}
        ${(u.email || '').toLowerCase() === 'vgabriel@adobe.com' ? `
          <a class="nash-sidebar-menuitem" href="/admin" role="menuitem">
            ${ICONS.activity}
            Usage &amp; Feedback
          </a>
        ` : ''}
        <div class="nash-sidebar-feedback">
          <button class="nash-sidebar-menuitem nash-sidebar-feedback-btn" type="button" role="menuitem" aria-expanded="false">
            ${ICONS.message}
            <span>Send feedback</span>
          </button>
          <form class="nash-sidebar-feedback-form" hidden>
            <textarea class="nash-sidebar-feedback-input" rows="3" placeholder="Share a comment, idea, or bug…" aria-label="Your feedback"></textarea>
            <div class="nash-sidebar-feedback-actions">
              <button type="button" class="nash-sidebar-feedback-cancel">Cancel</button>
              <button type="submit" class="nash-sidebar-feedback-send">Send</button>
            </div>
            <p class="nash-sidebar-feedback-msg" hidden></p>
          </form>
        </div>
        <hr class="nash-sidebar-menudivider"/>
        <button class="nash-sidebar-menuitem nash-sidebar-logout" type="button" role="menuitem">
          ${ICONS.logout}
          Log out
        </button>
      </div>
      <div class="nash-sidebar-user" role="button" tabindex="0" aria-haspopup="true" aria-expanded="false" aria-label="User menu">
        <div class="nash-sidebar-user-av" aria-hidden="true">${esc(u.initials)}</div>
        <div class="nash-sidebar-user-name">${esc(u.name)}</div>
      </div>
    </div>
    <dialog class="nash-sidebar-opportunity-dialog">
      <form method="dialog" class="nash-sidebar-opportunity-form">
        <button class="nash-sidebar-dialog-close" type="button" aria-label="Close">×</button>
        <span class="nash-sidebar-dialog-kicker">New opportunity</span>
        <h2 class="nash-sidebar-dialog-heading">Name this opportunity</h2>
        <p class="nash-sidebar-dialog-desc">Assessments created later will stay grouped under this customer opportunity.</p>
        <label>Opportunity name
          <input name="opportunity" type="text" required placeholder="e.g. Acme digital platform" autocomplete="organization"/>
        </label>
        <button class="nash-sidebar-dialog-create" value="create" type="submit" disabled>Create opportunity</button>
      </form>
    </dialog>
    <dialog class="nash-sidebar-delete-dialog">
      <div class="nash-sidebar-opportunity-form nash-sidebar-delete-form">
        <button class="nash-sidebar-dialog-close nash-sidebar-delete-close" type="button" aria-label="Close">×</button>
        <span class="nash-sidebar-dialog-kicker nash-sidebar-delete-kicker">Delete opportunity</span>
        <h2 class="nash-sidebar-delete-title">Delete opportunity?</h2>
        <p class="nash-sidebar-delete-desc"></p>
        <p class="nash-sidebar-delete-error" hidden></p>
        <div class="nash-sidebar-delete-actions">
          <button type="button" class="nash-sidebar-delete-btn is-danger" data-delete-choice="delete-all">Delete opportunity &amp; all assessments</button>
          <button type="button" class="nash-sidebar-delete-btn is-secondary" data-delete-choice="move">Move assessments to Unassigned</button>
          <button type="button" class="nash-sidebar-delete-btn is-ghost" data-delete-choice="cancel">Cancel</button>
        </div>
      </div>
    </dialog>
  `;
}

function setActive(block, view) {
  block.querySelectorAll('.nash-sidebar-item').forEach((btn) => {
    const isActive = btn.dataset.view === view;
    btn.classList.toggle('active', isActive);
    if (isActive) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });
}

const COLLAPSE_KEY = 'nash-nav-collapsed';

function setupCollapse(block) {
  const toggleBtn = block.querySelector('.nash-sidebar-toggle');

  const apply = (collapsed) => {
    document.body.classList.toggle('nash-nav-collapsed', collapsed);
    if (toggleBtn) {
      toggleBtn.setAttribute('aria-label', collapsed ? 'Expand sidebar' : 'Collapse sidebar');
    }
    try { localStorage.setItem(COLLAPSE_KEY, collapsed ? '1' : '0'); } catch { /* ignore */ }
  };

  // restore saved state
  let collapsed = false;
  try { collapsed = localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { /* ignore */ }
  apply(collapsed);

  toggleBtn?.addEventListener('click', () => {
    apply(!document.body.classList.contains('nash-nav-collapsed'));
  });
}

const THEME_KEY = 'nash-theme';
function currentTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try { localStorage.setItem(THEME_KEY, theme); } catch { /* ignore */ }
}

function setupThemeToggle(block) {
  const btn = block.querySelector('.nash-sidebar-themetoggle');
  if (!btn) return;
  const sync = () => {
    const dark = currentTheme() === 'dark';
    btn.setAttribute('aria-checked', String(dark));
    btn.classList.toggle('on', dark);
  };
  sync();
  btn.addEventListener('click', (e) => {
    e.stopPropagation(); // keep the menu open
    applyTheme(currentTheme() === 'dark' ? 'light' : 'dark');
    sync();
  });
}

function setupUserMenu(block) {
  const user = block.querySelector('.nash-sidebar-user');
  const menu = block.querySelector('.nash-sidebar-usermenu');
  if (!user || !menu) return;

  const close = () => {
    menu.hidden = true;
    user.setAttribute('aria-expanded', 'false');
  };

  user.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = menu.hidden;
    menu.hidden = !open;
    user.setAttribute('aria-expanded', String(open));
  });

  menu.addEventListener('click', (e) => {
    e.stopPropagation();
  });

  document.addEventListener('click', close);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });

  block.querySelector('.nash-sidebar-logout')?.addEventListener('click', () => {
    logout();
    try { localStorage.removeItem('nash-auth'); } catch { /* ignore */ }
    window.location.href = '/login';
  });
}

function setupFeedback(block) {
  const wrap = block.querySelector('.nash-sidebar-feedback');
  if (!wrap) return;
  const btn = wrap.querySelector('.nash-sidebar-feedback-btn');
  const form = wrap.querySelector('.nash-sidebar-feedback-form');
  const input = wrap.querySelector('.nash-sidebar-feedback-input');
  const cancel = wrap.querySelector('.nash-sidebar-feedback-cancel');
  const send = wrap.querySelector('.nash-sidebar-feedback-send');
  const msg = wrap.querySelector('.nash-sidebar-feedback-msg');

  const setMsg = (text, ok) => {
    msg.textContent = text;
    msg.hidden = !text;
    msg.classList.toggle('is-error', !ok && !!text);
  };
  const open = (show) => {
    form.hidden = !show;
    btn.setAttribute('aria-expanded', String(show));
    if (show) input.focus();
  };

  btn.addEventListener('click', () => open(form.hidden));
  cancel.addEventListener('click', () => { open(false); setMsg('', true); });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const comment = input.value.trim();
    if (!comment) { input.focus(); return; }
    send.disabled = true;
    send.textContent = 'Sending…';
    setMsg('', true);
    try {
      await submitFeedback({ comment, email: getUserInfo()?.email || '' });
      input.value = '';
      setMsg('Thanks — your feedback was sent.', true);
      window.setTimeout(() => { open(false); setMsg('', true); }, 1600);
    } catch (err) {
      setMsg(err.message || 'Couldn’t send feedback.', false);
    } finally {
      send.disabled = false;
      send.textContent = 'Send';
    }
  });
}

/**
 * loads and decorates the nash-sidebar block
 * No authored content needed — navigation is programmatic.
 * @param {Element} block The block element
 */
export default async function decorate(block) {
  let reports = [];

  try {
    const resp = await fetch('/qualifications/query.json');
    if (resp.ok) {
      const data = await resp.json();
      reports = data.data || [];
    }
  } catch {
    reports = [];
  }
  if (!reports.length) reports = MOCK_RECENT; // dev fallback

  // Badge = all local assessments plus published assessments that do not have a
  // corresponding local copy.
  const localAssessments = listAssessments();
  const publishedSlugs = new Set(localAssessments.map((a) => a.publishedSlug).filter(Boolean));
  const legacySlugs = new Set(localAssessments
    .filter((a) => !a.publishedSlug)
    .map((a) => slugify(a.dr || a.opportunity || a.company)));
  const pubCount = reports.filter((r) => {
    const slug = (r.path || '').split('/').pop();
    return !publishedSlugs.has(slug) && !legacySlugs.has(slug);
  }).length;
  renderNav(block, localAssessments.length + pubCount);

  // Record a login once per browser session (best-effort, admin analytics).
  if (getUserInfo()?.email) logActivity('login');

  const refreshAssess = () => {
    const container = block.querySelector('.nash-sidebar-assess');
    if (!container) return;
    const filter = container.querySelector('.nash-sidebar-opportunity-filter')?.value || '';
    const expanded = new Set([...container.querySelectorAll('.nash-sidebar-opportunity.expanded')]
      .map((item) => item.dataset.opportunity));
    container.innerHTML = assessmentsHtml(reports);
    const nextFilter = container.querySelector('.nash-sidebar-opportunity-filter');
    if (nextFilter && filter) {
      nextFilter.value = filter;
      nextFilter.hidden = false;
      const searchButton = container.querySelector('.nash-sidebar-search-opportunities');
      searchButton?.classList.add('active');
      searchButton?.setAttribute('aria-expanded', 'true');
      container.querySelectorAll('.nash-sidebar-opportunity').forEach((opportunity) => {
        opportunity.hidden = !opportunity.dataset.opportunity.includes(filter.toLowerCase());
      });
    }
    if (expanded.size) {
      container.querySelectorAll('.nash-sidebar-opportunity').forEach((opportunity) => {
        const isExpanded = expanded.has(opportunity.dataset.opportunity);
        opportunity.classList.toggle('expanded', isExpanded);
        opportunity.querySelector('.nash-sidebar-opportunity-toggle')
          ?.setAttribute('aria-expanded', String(isExpanded));
      });
    }
    saveExpandedOpportunities(block);
  };
  refreshAssess();
  loadTeamState();
  syncUserState();
  document.addEventListener('nash:assessments-changed', refreshAssess);
  document.addEventListener('nash:team-changed', refreshAssess);
  document.addEventListener('nash:user-state-synced', refreshAssess);

  const opportunityDialog = block.querySelector('.nash-sidebar-opportunity-dialog');
  const opportunityForm = block.querySelector('.nash-sidebar-opportunity-form');
  const opportunityInput = opportunityForm?.elements.opportunity;
  const opportunityKicker = opportunityDialog?.querySelector('.nash-sidebar-dialog-kicker');
  const opportunityHeading = opportunityDialog?.querySelector('.nash-sidebar-dialog-heading');
  const opportunityDesc = opportunityDialog?.querySelector('.nash-sidebar-dialog-desc');
  const createOpportunityButton = block.querySelector('.nash-sidebar-dialog-create');
  let editingOpportunity = '';

  const syncOpportunitySubmit = () => {
    if (!createOpportunityButton || !opportunityInput) return;
    const val = opportunityInput.value.trim();
    createOpportunityButton.disabled = !val || (editingOpportunity && val === editingOpportunity);
  };

  const openOpportunityDialog = (existingName = '') => {
    if (!opportunityDialog) return;
    editingOpportunity = typeof existingName === 'string' ? existingName.trim() : '';
    opportunityForm?.reset();
    if (editingOpportunity) {
      if (opportunityKicker) opportunityKicker.textContent = 'Edit opportunity';
      if (opportunityHeading) opportunityHeading.textContent = 'Rename opportunity';
      if (opportunityDesc) opportunityDesc.textContent = 'Assessments in this folder will stay grouped under the new name.';
      if (createOpportunityButton) createOpportunityButton.textContent = 'Save name';
      if (opportunityInput) opportunityInput.value = editingOpportunity;
    } else {
      if (opportunityKicker) opportunityKicker.textContent = 'New opportunity';
      if (opportunityHeading) opportunityHeading.textContent = 'Name this opportunity';
      if (opportunityDesc) opportunityDesc.textContent = 'Assessments created later will stay grouped under this customer opportunity.';
      if (createOpportunityButton) createOpportunityButton.textContent = 'Create opportunity';
    }
    syncOpportunitySubmit();
    opportunityDialog.showModal();
    window.setTimeout(() => {
      opportunityInput?.focus();
      if (editingOpportunity) opportunityInput?.select();
    }, 0);
  };
  document.addEventListener('nash:create-opportunity', () => openOpportunityDialog());
  opportunityInput?.addEventListener('input', syncOpportunitySubmit);
  opportunityDialog?.querySelector('.nash-sidebar-dialog-close')?.addEventListener('click', () => {
    editingOpportunity = '';
    opportunityDialog.close();
  });
  opportunityForm?.addEventListener('submit', (event) => {
    if (event.submitter?.value !== 'create') return;
    const name = opportunityInput.value.trim();
    if (!name) {
      event.preventDefault();
      return;
    }
    if (editingOpportunity) {
      renameOpportunity(editingOpportunity, name);
      editingOpportunity = '';
    } else {
      saveOpportunity(name);
    }
    refreshAssess();
    document.dispatchEvent(new CustomEvent('nash:overview-refresh', { bubbles: true }));
  });

  const deleteDialog = block.querySelector('.nash-sidebar-delete-dialog');
  const deleteKicker = deleteDialog?.querySelector('.nash-sidebar-delete-kicker');
  const deleteTitle = deleteDialog?.querySelector('.nash-sidebar-delete-title');
  const deleteDesc = deleteDialog?.querySelector('.nash-sidebar-delete-desc');
  const deleteError = deleteDialog?.querySelector('.nash-sidebar-delete-error');
  const deleteMoveBtn = deleteDialog?.querySelector('[data-delete-choice="move"]');
  const deleteAllBtn = deleteDialog?.querySelector('[data-delete-choice="delete-all"]');
  const deleteCancelBtn = deleteDialog?.querySelector('[data-delete-choice="cancel"]');
  let pendingDelete = null;

  const setDeleteDialogBusy = (busy) => {
    [deleteMoveBtn, deleteAllBtn, deleteCancelBtn].forEach((b) => {
      if (b) b.disabled = busy;
    });
  };

  const closeDeleteDialog = () => {
    pendingDelete = null;
    setDeleteDialogBusy(false);
    if (deleteError) {
      deleteError.textContent = '';
      deleteError.hidden = true;
    }
    deleteDialog?.close();
  };

  const openDeleteOpportunityDialog = (name, oppEl) => {
    if (!deleteDialog) return;
    const items = [...(oppEl?.querySelectorAll('.nash-sidebar-recent-item') || [])];
    const deletable = items.filter((it) => it.dataset.canDelete === 'true');
    const isUnassigned = name.toLowerCase() === 'unassigned';
    const total = items.length;
    const delCount = deletable.length;
    const plural = (n) => (n === 1 ? 'assessment' : 'assessments');

    pendingDelete = {
      name, isUnassigned, items, deletable,
    };
    setDeleteDialogBusy(false);
    if (deleteError) {
      deleteError.textContent = '';
      deleteError.hidden = true;
    }

    if (isUnassigned) {
      if (deleteKicker) deleteKicker.textContent = 'Clear unassigned';
      if (deleteTitle) deleteTitle.textContent = 'Delete unassigned assessments?';
      if (deleteDesc) {
        deleteDesc.textContent = delCount < total
          ? `This will permanently delete ${delCount} of ${total} unassigned ${plural(total)} you can remove. This can’t be undone.`
          : `This will permanently delete all ${delCount} unassigned ${plural(delCount)}. This can’t be undone.`;
      }
      if (deleteMoveBtn) deleteMoveBtn.hidden = true;
      if (deleteAllBtn) {
        deleteAllBtn.hidden = false;
        deleteAllBtn.disabled = delCount === 0;
        deleteAllBtn.textContent = `Delete ${delCount} ${plural(delCount)}`;
      }
    } else if (total === 0) {
      if (deleteKicker) deleteKicker.textContent = 'Delete opportunity';
      if (deleteTitle) deleteTitle.textContent = `Delete "${name}"?`;
      if (deleteDesc) deleteDesc.textContent = 'This opportunity has no assessments inside it.';
      if (deleteMoveBtn) deleteMoveBtn.hidden = true;
      if (deleteAllBtn) {
        deleteAllBtn.hidden = false;
        deleteAllBtn.disabled = false;
        deleteAllBtn.textContent = 'Delete opportunity';
      }
    } else {
      if (deleteKicker) deleteKicker.textContent = 'Delete opportunity';
      if (deleteTitle) deleteTitle.textContent = `Delete "${name}"?`;
      if (deleteDesc) {
        if (delCount === 0) {
          deleteDesc.textContent = `Contains ${total} ${plural(total)} owned by colleagues. You can remove the folder and move them to Unassigned.`;
        } else if (delCount < total) {
          deleteDesc.textContent = `Contains ${total} ${plural(total)} (${delCount} you can delete). Choose whether to move them to Unassigned or delete the ones you own.`;
        } else {
          deleteDesc.textContent = `Contains ${total} ${plural(total)}. Do you want to delete all assessments inside it, or keep them in Unassigned?`;
        }
      }
      if (deleteMoveBtn) {
        deleteMoveBtn.hidden = false;
        deleteMoveBtn.textContent = 'Move assessments to Unassigned';
      }
      if (deleteAllBtn) {
        deleteAllBtn.hidden = delCount === 0;
        deleteAllBtn.disabled = delCount === 0;
        deleteAllBtn.textContent = `Delete opportunity & ${delCount === total ? 'all ' : ''}${delCount} ${plural(delCount)}`;
      }
    }

    deleteDialog.showModal();
  };

  deleteDialog?.querySelector('.nash-sidebar-delete-close')?.addEventListener('click', closeDeleteDialog);
  deleteCancelBtn?.addEventListener('click', closeDeleteDialog);

  deleteMoveBtn?.addEventListener('click', () => {
    if (!pendingDelete) return;
    const { name } = pendingDelete;
    deleteOpportunity(name);
    closeDeleteDialog();
    refreshAssess();
    document.dispatchEvent(new CustomEvent('nash:overview-refresh', { bubbles: true }));
  });

  deleteAllBtn?.addEventListener('click', async () => {
    if (!pendingDelete) return;
    const { name, isUnassigned, deletable } = pendingDelete;
    if (deletable.length === 0) {
      if (!isUnassigned) deleteOpportunity(name);
      closeDeleteDialog();
      refreshAssess();
      document.dispatchEvent(new CustomEvent('nash:overview-refresh', { bubbles: true }));
      return;
    }
    setDeleteDialogBusy(true);
    const origLabel = deleteAllBtn.textContent;
    deleteAllBtn.textContent = 'Deleting…';
    if (deleteError) {
      deleteError.textContent = '';
      deleteError.hidden = true;
    }
    let deletingCurrent = false;
    const failures = [];
    await deletable.reduce((chain, itemEl) => chain.then(async () => {
      const {
        publishedSlug: slug,
        localId,
        assessmentKey: key,
        assessmentName,
      } = itemEl.dataset;
      if (itemEl.querySelector('.nash-sidebar-recent.active')) deletingCurrent = true;
      try {
        if (slug) await unpublishAssessment(slug);
        if (localId) deleteAssessment(localId);
        if (key) hideFromList(key);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.error('Nash assessment delete failed', err);
        failures.push(assessmentName || slug || 'assessment');
      }
    }), Promise.resolve());
    if (!isUnassigned && failures.length === 0) {
      deleteOpportunity(name);
    }
    if (failures.length > 0) {
      setDeleteDialogBusy(false);
      deleteAllBtn.textContent = origLabel;
      if (deleteError) {
        deleteError.textContent = `Couldn’t delete: ${failures.join(', ')}.`;
        deleteError.hidden = false;
      }
      refreshAssess();
      document.dispatchEvent(new CustomEvent('nash:overview-refresh', { bubbles: true }));
      return;
    }
    closeDeleteDialog();
    if (deletingCurrent) {
      window.location.href = '/';
      return;
    }
    refreshAssess();
    document.dispatchEvent(new CustomEvent('nash:overview-refresh', { bubbles: true }));
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.nash-sidebar-sort-wrap')) {
      block.querySelectorAll('.nash-sidebar-sort-menu').forEach((m) => { m.hidden = true; });
    }
  });

  setupCollapse(block);
  setupUserMenu(block);
  setupThemeToggle(block);
  setupFeedback(block);

  // Detect active item from current URL
  const path = window.location.pathname.replace(/\/$/, '') || '/';
  const onAssessment = new URLSearchParams(window.location.search).has('a');
  const allItems = NAV.flatMap((s) => s.items);
  let matched = allItems.find((item) => {
    if (!item.href) return false;
    const itemPath = item.href.replace(/\/$/, '') || '/';
    if (itemPath === '/') return path === '/' || path === '';
    return path === itemPath || path.startsWith(`${itemPath}/`);
  });
  // Viewing an assessment (/indextest?a=…) is not "New Session".
  if (onAssessment && matched?.view === 'session') matched = null;
  setActive(block, matched?.view || '');

  async function deleteSidebarAssessment(itemEl) {
    const name = itemEl.dataset.assessmentName || 'this assessment';
    // eslint-disable-next-line no-alert
    if (!window.confirm(`Delete "${name}"? This can’t be undone.`)) return;
    const deletingCurrent = Boolean(itemEl.querySelector('.nash-sidebar-recent.active'));
    try {
      const {
        publishedSlug: slug,
        localId,
        assessmentKey: key,
      } = itemEl.dataset;
      if (slug) await unpublishAssessment(slug);
      if (localId) deleteAssessment(localId);
      if (key) hideFromList(key);
      if (deletingCurrent) {
        window.location.href = '/';
        return;
      }
      refreshAssess();
      document.dispatchEvent(new CustomEvent('nash:overview-refresh', { bubbles: true }));
    } catch (err) {
      // eslint-disable-next-line no-console
      console.error('Nash assessment delete failed', err);
      // eslint-disable-next-line no-alert
      window.alert(err.message || 'Couldn’t delete the assessment.');
    }
  }

  function closeContextMenu() {
    document.querySelector('.nash-sidebar-ctx-menu')?.remove();
  }

  function openAssessmentContextMenu(itemEl, event) {
    event.preventDefault();
    event.stopPropagation();
    closeContextMenu();

    const link = itemEl.querySelector('.nash-sidebar-recent');
    const href = link?.href || window.location.href;
    const owner = itemEl.dataset.owner || '';
    const allowDelete = itemEl.dataset.canDelete === 'true';
    const allowEdit = canEdit(owner);
    const slug = itemEl.dataset.publishedSlug || '';
    const name = itemEl.dataset.assessmentName || 'Assessment';
    const opportunity = itemEl.dataset.opportunityName || name;

    const menu = document.createElement('div');
    menu.className = 'nash-sidebar-ctx-menu';
    menu.setAttribute('role', 'menu');
    menu.innerHTML = `
      <button type="button" class="nash-sidebar-ctx-item" data-ctx="open" role="menuitem">Open report</button>
      <button type="button" class="nash-sidebar-ctx-item" data-ctx="team" role="menuitem">${allowEdit ? 'Manage team' : 'View team'}</button>
      <button type="button" class="nash-sidebar-ctx-item" data-ctx="copy" role="menuitem">Copy URL</button>
      ${allowDelete ? '<div class="nash-sidebar-ctx-sep" role="separator"></div><button type="button" class="nash-sidebar-ctx-item is-danger" data-ctx="delete" role="menuitem">Delete</button>' : ''}
    `;

    document.body.appendChild(menu);
    const rect = menu.getBoundingClientRect();
    const x = Math.min(event.clientX, window.innerWidth - rect.width - 8);
    const y = Math.min(event.clientY, window.innerHeight - rect.height - 8);
    menu.style.left = `${Math.max(8, x)}px`;
    menu.style.top = `${Math.max(8, y)}px`;

    const cleanup = () => {
      closeContextMenu();
      document.removeEventListener('mousedown', onOutside, true);
      document.removeEventListener('keydown', onKey);
    };
    function onOutside(e) {
      if (!menu.contains(e.target)) cleanup();
    }
    function onKey(e) {
      if (e.key === 'Escape') cleanup();
    }
    document.addEventListener('mousedown', onOutside, true);
    document.addEventListener('keydown', onKey);

    menu.addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-ctx]');
      if (!btn) return;
      const action = btn.dataset.ctx;
      cleanup();

      if (action === 'open' && link) {
        link.click();
      } else if (action === 'team') {
        openTeamModal({
          slug,
          opportunity,
          company: name,
          user: owner,
        }, {
          onCopyLink: () => copyText(href),
        });
      } else if (action === 'copy') {
        await copyText(href);
      } else if (action === 'delete') {
        await deleteSidebarAssessment(itemEl);
      }
    });
  }

  block.addEventListener('contextmenu', (e) => {
    const itemEl = e.target.closest('.nash-sidebar-recent-item');
    if (itemEl) openAssessmentContextMenu(itemEl, e);
  });

  block.addEventListener('click', async (e) => {
    const searchOpportunities = e.target.closest('.nash-sidebar-search-opportunities');
    if (searchOpportunities) {
      const filter = block.querySelector('.nash-sidebar-opportunity-filter');
      if (!filter) return;
      const opening = filter.hidden;
      filter.hidden = !opening;
      searchOpportunities.classList.toggle('active', opening);
      searchOpportunities.setAttribute('aria-expanded', String(opening));
      if (opening) {
        filter.focus();
      } else {
        filter.value = '';
        block.querySelectorAll('.nash-sidebar-opportunity').forEach((opportunity) => {
          opportunity.hidden = false;
        });
      }
      return;
    }

    const createOpportunity = e.target.closest('.nash-sidebar-create-opportunity');
    if (createOpportunity) {
      openOpportunityDialog();
      return;
    }

    const opportunityToggle = e.target.closest('.nash-sidebar-opportunity-toggle');
    if (opportunityToggle) {
      const opportunity = opportunityToggle.closest('.nash-sidebar-opportunity');
      const expanded = opportunity?.classList.toggle('expanded');
      opportunityToggle.setAttribute('aria-expanded', String(Boolean(expanded)));
      saveExpandedOpportunities(block);
      return;
    }

    const deleteAssessmentBtn = e.target.closest('[data-delete-assessment]');
    if (deleteAssessmentBtn) {
      e.preventDefault();
      e.stopPropagation();
      const itemEl = deleteAssessmentBtn.closest('.nash-sidebar-recent-item');
      if (itemEl) await deleteSidebarAssessment(itemEl);
      return;
    }

    const assessmentLink = e.target.closest('.nash-sidebar-recent');
    if (assessmentLink) {
      e.preventDefault();
      const opportunity = assessmentLink.closest('.nash-sidebar-opportunity');
      opportunity?.classList.add('expanded');
      opportunity?.querySelector('.nash-sidebar-opportunity-toggle')
        ?.setAttribute('aria-expanded', 'true');
      block.querySelectorAll('.nash-sidebar-recent.active').forEach((item) => {
        item.classList.remove('active');
        item.removeAttribute('aria-current');
      });
      assessmentLink.classList.add('active');
      assessmentLink.setAttribute('aria-current', 'page');
      saveExpandedOpportunities(block);
      document.dispatchEvent(new CustomEvent('nash:route', {
        detail: { url: assessmentLink.href },
        bubbles: true,
      }));
      return;
    }

    const newAssessment = e.target.closest('[data-new-assessment]');
    if (newAssessment) {
      window.location.href = `/indextest?opportunity=${encodeURIComponent(newAssessment.dataset.newAssessment)}`;
      return;
    }

    const editOpportunity = e.target.closest('[data-edit-opportunity]');
    if (editOpportunity) {
      openOpportunityDialog(editOpportunity.dataset.editOpportunity);
      return;
    }

    const removeOpportunity = e.target.closest('[data-delete-opportunity]');
    if (removeOpportunity) {
      const name = removeOpportunity.dataset.deleteOpportunity;
      const oppEl = removeOpportunity.closest('.nash-sidebar-opportunity');
      openDeleteOpportunityDialog(name, oppEl);
      return;
    }

    const sortBtn = e.target.closest('.nash-sidebar-sort-btn');
    if (sortBtn) {
      e.stopPropagation();
      const menu = sortBtn.closest('.nash-sidebar-sort-wrap')?.querySelector('.nash-sidebar-sort-menu');
      if (menu) menu.hidden = !menu.hidden;
      return;
    }

    const sortOpt = e.target.closest('.nash-sidebar-sort-opt');
    if (sortOpt) {
      // Same option again flips direction; a new option resets to its default dir.
      const key = sortOpt.dataset.sortBy;
      const curSort = localStorage.getItem(SORT_KEY) || 'date';
      const curDir = localStorage.getItem(SORT_DIR_KEY) || defaultDir(curSort);
      if (key === curSort) {
        localStorage.setItem(SORT_DIR_KEY, curDir === 'asc' ? 'desc' : 'asc');
      } else {
        localStorage.setItem(SORT_KEY, key);
        localStorage.setItem(SORT_DIR_KEY, defaultDir(key));
      }
      scheduleUserStatePush();
      refreshAssess();
      return;
    }

    const btn = e.target.closest('.nash-sidebar-item');
    if (!btn) return;
    const { view, href } = btn.dataset;
    // New Session: if already on the chat home, reset it in place; otherwise navigate.
    if (view === 'session' && window.location.pathname.startsWith('/indextest')) {
      document.dispatchEvent(new CustomEvent('nash:new-session', { bubbles: true }));
      return;
    }
    if (href) {
      window.location.href = href;
      return;
    }
    setActive(block, view);
    document.dispatchEvent(new CustomEvent('nash:navigate', { detail: { view }, bubbles: true }));
  });

  block.addEventListener('input', (e) => {
    if (!e.target.matches('.nash-sidebar-opportunity-filter')) return;
    const query = e.target.value.trim().toLowerCase();
    block.querySelectorAll('.nash-sidebar-opportunity').forEach((opportunity) => {
      opportunity.hidden = !opportunity.dataset.opportunity.includes(query);
    });
  });

  document.addEventListener('nash:navigate', (e) => {
    setActive(block, e.detail?.view);
  });

  document.addEventListener('nash:route-complete', (event) => {
    if (!block.isConnected) return;
    const currentUrl = new URL(event.detail?.url || window.location.href);
    block.querySelectorAll('.nash-sidebar-recent').forEach((item) => {
      const itemUrl = new URL(item.href, window.location.origin);
      const isActive = itemUrl.pathname === currentUrl.pathname
        && itemUrl.search === currentUrl.search;
      item.classList.toggle('active', isActive);
      if (isActive) {
        item.setAttribute('aria-current', 'page');
        const opportunity = item.closest('.nash-sidebar-opportunity');
        opportunity?.classList.add('expanded');
        opportunity?.querySelector('.nash-sidebar-opportunity-toggle')
          ?.setAttribute('aria-expanded', 'true');
      } else {
        item.removeAttribute('aria-current');
      }
    });
    saveExpandedOpportunities(block);
  });
}
