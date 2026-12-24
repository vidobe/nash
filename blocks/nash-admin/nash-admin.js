/*
 * nash-admin block — admin-only usage & feedback dashboard.
 *
 * Client-gated to the admin email (the underlying data is auth-gated in DA, and
 * the read/delete endpoints also verify admin server-side). Shows two tabs:
 *  - Usage: who has signed in, login counts, and assessments run per user.
 *  - Feedback: private messages submitted via the sidebar feedback form.
 */

import { getUserInfo } from '../../scripts/nash-auth.js';
import { fetchActivitySummary } from '../../scripts/nash-activity.js';
import { fetchFeedback, deleteFeedback } from '../../scripts/da-feedback.js';

const ADMIN = 'vgabriel@adobe.com';

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function relTime(iso) {
  if (!iso) return '—';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '—';
  const mins = Math.round((Date.now() - t) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  return `${days}d ago`;
}

function fullDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString();
}

function initials(email) {
  const local = String(email || '').split('@')[0] || '?';
  const parts = local.split(/[._-]+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return local.slice(0, 2).toUpperCase();
}

function initialTab() {
  const hash = (window.location.hash || '').replace(/^#/, '').toLowerCase();
  const param = (new URLSearchParams(window.location.search).get('tab') || '').toLowerCase();
  return (hash === 'feedback' || param === 'feedback') ? 'feedback' : 'usage';
}

function renderUsagePanel({
  totalUsers, totalLogins, totalAssessments, rows,
}) {
  const tile = (num, label) => `<div class="nash-admin-tile"><div class="nash-admin-num">${num}</div><div class="nash-admin-lbl">${label}</div></div>`;
  const tableRows = rows.length
    ? rows.map((r) => `<tr>
        <td class="nash-admin-user">${esc(r.email)}</td>
        <td>${r.logins}</td>
        <td>${Math.max(r.assessments, r.published)}</td>
        <td class="nash-admin-muted">${relTime(r.lastSeen)}</td>
      </tr>`).join('')
    : '<tr><td colspan="4" class="nash-admin-muted">No activity recorded yet.</td></tr>';

  return `
    <div class="nash-admin-tiles">
      ${tile(totalUsers, 'Users signed in')}
      ${tile(totalLogins, 'Total logins')}
      ${tile(totalAssessments, 'Assessments run')}
    </div>
    <table class="nash-admin-table">
      <thead><tr><th>User</th><th>Logins</th><th>Assessments</th><th>Last seen</th></tr></thead>
      <tbody>${tableRows}</tbody>
    </table>
  `;
}

function renderFeedbackList(items, errorMsg) {
  if (errorMsg) {
    return `<div class="nash-admin-empty nash-admin-error">${esc(errorMsg)}</div>`;
  }
  if (!items.length) {
    return '<div class="nash-admin-empty">No user feedback yet. Messages submitted from the sidebar will appear here.</div>';
  }
  return `<div class="nash-admin-fb-list">${items.map((item) => `
    <article class="nash-admin-fb-card" data-slug="${esc(item.slug)}">
      <div class="nash-admin-fb-head">
        <div class="nash-admin-fb-sender">
          <span class="nash-admin-fb-avatar" aria-hidden="true">${esc(initials(item.email))}</span>
          <div>
            <div class="nash-admin-fb-email">${esc(item.email || 'anonymous')}</div>
            <time class="nash-admin-fb-time" datetime="${esc(item.date || '')}" title="${esc(fullDate(item.date))}">${relTime(item.date)}${item.date ? ` · ${esc(fullDate(item.date))}` : ''}</time>
          </div>
        </div>
        <button type="button" class="nash-admin-fb-del" data-delete-slug="${esc(item.slug)}" aria-label="Delete feedback from ${esc(item.email || 'anonymous')}">Delete</button>
      </div>
      <div class="nash-admin-fb-body">${esc(item.comment || '(empty message)')}</div>
    </article>
  `).join('')}</div>`;
}

export default async function decorate(block) {
  const me = (getUserInfo()?.email || '').toLowerCase();
  if (me !== ADMIN) {
    block.innerHTML = '<div class="nash-admin-denied">This page is available to the Nash admin only.</div>';
    return;
  }

  block.innerHTML = '<div class="nash-admin-loading">Loading admin dashboard…</div>';

  const [summaryRes, pubRes, fbRes] = await Promise.allSettled([
    fetchActivitySummary(),
    fetch('/qualifications/query.json').then((r) => (r.ok ? r.json() : { data: [] })),
    fetchFeedback(),
  ]);

  const summary = summaryRes.status === 'fulfilled' && summaryRes.value ? summaryRes.value : { users: {} };
  const pub = pubRes.status === 'fulfilled' && Array.isArray(pubRes.value?.data) ? pubRes.value.data : [];
  let feedbackItems = fbRes.status === 'fulfilled' && Array.isArray(fbRes.value) ? fbRes.value : [];
  let feedbackError = fbRes.status === 'rejected' ? (fbRes.reason?.message || 'Couldn’t load feedback.') : '';

  const pubByUser = {};
  pub.forEach((row) => {
    const u = (row.user || '').toLowerCase();
    if (u) pubByUser[u] = (pubByUser[u] || 0) + 1;
  });

  const users = summary.users || {};
  const emails = new Set([...Object.keys(users), ...Object.keys(pubByUser)]);
  const rows = [...emails].map((k) => {
    const s = users[k] || {};
    return {
      email: s.email || k,
      logins: s.logins || 0,
      assessments: s.assessments || 0,
      published: pubByUser[k] || 0,
      lastSeen: s.lastSeen || '',
    };
  }).sort((a, b) => (b.lastSeen || '').localeCompare(a.lastSeen || ''));

  const usageData = {
    totalUsers: rows.length,
    totalLogins: rows.reduce((n, r) => n + r.logins, 0),
    totalAssessments: rows.reduce((n, r) => n + Math.max(r.assessments, r.published), 0),
    rows,
  };

  let activeTab = initialTab();

  block.innerHTML = `
    <div class="nash-admin">
      <div class="nash-admin-head">
        <div>
          <h1 class="nash-admin-title">Admin</h1>
          <p class="nash-admin-sub">Usage metrics and private user feedback. Admin only.</p>
        </div>
      </div>
      <div class="nash-admin-tabs" role="tablist" aria-label="Admin sections">
        <button type="button" class="nash-admin-tab" role="tab" data-tab="usage" aria-selected="false">Usage</button>
        <button type="button" class="nash-admin-tab" role="tab" data-tab="feedback" aria-selected="false">
          Feedback <span class="nash-admin-badge" data-fb-count>${feedbackItems.length}</span>
        </button>
      </div>
      <section class="nash-admin-panel" data-panel="usage" role="tabpanel">
        ${renderUsagePanel(usageData)}
      </section>
      <section class="nash-admin-panel" data-panel="feedback" role="tabpanel" hidden>
        <div class="nash-admin-fb-toolbar">
          <span class="nash-admin-fb-summary" data-fb-summary></span>
          <button type="button" class="nash-admin-fb-refresh">Refresh</button>
        </div>
        <div data-fb-container></div>
      </section>
    </div>
  `;

  const tabs = [...block.querySelectorAll('.nash-admin-tab')];
  const panels = [...block.querySelectorAll('.nash-admin-panel')];
  const fbCountEl = block.querySelector('[data-fb-count]');
  const fbSummaryEl = block.querySelector('[data-fb-summary]');
  const fbContainer = block.querySelector('[data-fb-container]');
  const refreshBtn = block.querySelector('.nash-admin-fb-refresh');

  function updateFeedbackView() {
    fbCountEl.textContent = String(feedbackItems.length);
    fbSummaryEl.textContent = feedbackItems.length === 1
      ? '1 message in DA (/feedback/)'
      : `${feedbackItems.length} messages in DA (/feedback/)`;
    fbContainer.innerHTML = renderFeedbackList(feedbackItems, feedbackError);
  }

  function setTab(tab) {
    activeTab = tab === 'feedback' ? 'feedback' : 'usage';
    tabs.forEach((btn) => {
      const on = btn.dataset.tab === activeTab;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    panels.forEach((panel) => {
      panel.hidden = panel.dataset.panel !== activeTab;
    });
    const nextHash = activeTab === 'feedback' ? '#feedback' : '';
    if (window.location.hash !== nextHash) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${nextHash}`);
    }
  }

  tabs.forEach((btn) => {
    btn.addEventListener('click', () => setTab(btn.dataset.tab));
  });

  refreshBtn.addEventListener('click', async () => {
    refreshBtn.disabled = true;
    refreshBtn.textContent = 'Refreshing…';
    try {
      feedbackItems = await fetchFeedback();
      feedbackError = '';
    } catch (err) {
      feedbackError = err?.message || 'Couldn’t load feedback.';
    } finally {
      refreshBtn.disabled = false;
      refreshBtn.textContent = 'Refresh';
      updateFeedbackView();
    }
  });

  fbContainer.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-delete-slug]');
    if (!btn) return;
    const slug = btn.dataset.deleteSlug;
    // eslint-disable-next-line no-alert
    if (!slug || !window.confirm('Delete this feedback message permanently from DA?')) return;
    btn.disabled = true;
    btn.textContent = 'Deleting…';
    try {
      await deleteFeedback(slug);
      feedbackItems = feedbackItems.filter((item) => item.slug !== slug);
      updateFeedbackView();
    } catch (err) {
      btn.disabled = false;
      btn.textContent = 'Delete';
      feedbackError = err?.message || 'Couldn’t delete feedback.';
      updateFeedbackView();
    }
  });

  updateFeedbackView();
  setTab(activeTab);
}
