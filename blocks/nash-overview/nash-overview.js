/**
 * loads and decorates the nash-overview block
 * Fetches /qualifications/query.json for live data; falls back to mock data in dev.
 * Also merges locally-created assessments (localStorage) so completed runs appear here.
 * Document metadata: title, description, status, score, scoringstatus, verdict,
 * cms, user, lastModified.
 *
 * @param {Element} block The block element
 */

import {
  listAssessments, deleteAssessment, toggleBookmark, isBookmarked,
  hideFromList, isHidden,
} from '../../scripts/nash-assessments.js';
import { assessmentTitle, slugify } from '../../scripts/da-doc.js';
import { canDelete } from '../../scripts/nash-perms.js';
import { getUserInfo } from '../../scripts/nash-auth.js';
import {
  getTeamFor, isSharedWithUser, loadTeamState, opportunityTeamKey,
} from '../../scripts/nash-team.js';
import { unpublishAssessment } from '../../scripts/da-publish.js';
import { assessmentScore, dimensionPercent } from '../../scripts/nash-scoring.js';
import {
  RUBRIC, ratingValue, ratingsWithoutEvidence, verdictForScore,
} from '../../scripts/nash-rubric.js';
import {
  INTAKE_DIMENSIONS, INTAKE_VERSION, answerCounts, evidencedDimensions,
} from '../../scripts/nash-intake.js';
import { PILLARS, SOLUTION_PILLARS } from '../nash-solutions/nash-solutions.js';
import { getShareCount } from '../../scripts/nash-share.js';

const MOCK_REPORTS = [
  {
    id: 1, company: 'Fluidra', domain: 'fluidra.com', status: 'generating', pct: 74, steps: 17, total: 23, task: 'Product Assessment & Success Story', user: 'josec@adobe.com', cms: 'AEM Sites', time: 'just now', score: null, path: null,
  },
  {
    id: 2, company: 'Fnbo', domain: 'fnbo.com', status: 'generating', pct: 34, steps: 8, total: 23, task: 'Building report content', user: 'josec@adobe.com', cms: 'AEM Sites', time: 'just now', score: null, path: null,
  },
  {
    id: 3, company: 'Focus GTS', domain: 'focusgts.com', status: 'generating', pct: 21, steps: 5, total: 23, task: 'Building report content', user: 'josec@adobe.com', cms: 'Unknown', time: 'just now', score: null, path: null,
  },
  {
    id: 4, company: 'Fanatics', domain: 'fanatics.com', status: 'generating', pct: 95, steps: 22, total: 23, task: 'Building report content', user: 'josec@adobe.com', cms: 'Unknown', time: 'just now', score: null, path: null,
  },
  {
    id: 5, company: 'Ford', domain: 'ford.com', status: 'generating', pct: 4, steps: 1, total: 23, task: 'Building report content', user: 'josec@adobe.com', cms: 'AEM Sites', time: 'just now', score: null, path: null,
  },
  {
    id: 6, company: 'Fiserv', domain: 'fiserv.com', status: 'generating', pct: 58, steps: 13, total: 23, task: 'Core Analysis', user: 'josec@adobe.com', cms: 'Unknown', time: '2m ago', score: null, path: null,
  },
  {
    id: 7, company: 'Forescout', domain: 'forescout.com', status: 'done', pct: 100, steps: 23, total: 23, task: 'Complete', user: 'josec@adobe.com', cms: 'AEM Sites', time: '18m ago', score: 78, path: null,
  },
  {
    id: 8, company: 'Firstrand Group', domain: 'firstrand.co.za', status: 'done', pct: 100, steps: 23, total: 23, task: 'Complete', user: 'josec@adobe.com', cms: 'Unknown', time: '32m ago', score: 62, path: null,
  },
  {
    id: 9, company: 'Fortive Corp', domain: 'fortive.com', status: 'done', pct: 100, steps: 23, total: 23, task: 'Complete', user: 'josec@adobe.com', cms: 'AEM Sites', time: '1h ago', score: 85, path: null,
  },
  {
    id: 10, company: 'Frontier Airlines', domain: 'flyfrontier.com', status: 'done', pct: 100, steps: 23, total: 23, task: 'Complete', user: 'josec@adobe.com', cms: 'Sitecore', time: '2h ago', score: 71, path: null,
  },
  {
    id: 11, company: 'FNZ Group', domain: 'fnz.com', status: 'done', pct: 100, steps: 23, total: 23, task: 'Complete', user: 'josec@adobe.com', cms: 'Unknown', time: '3h ago', score: 44, path: null,
  },
  {
    id: 12, company: 'Ferretti Group', domain: 'ferrettigroup.com', status: 'done', pct: 100, steps: 23, total: 23, task: 'Complete', user: 'josec@adobe.com', cms: 'AEM Sites', time: '5h ago', score: 91, path: null,
  },
];

function relativeTime(ts) {
  if (!ts) return '';
  const diff = Math.floor((Date.now() - ts * 1000) / 1000);
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

function toTitleCase(str) {
  return str.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

/* Labels the app writes when there is no real name; never shown as the company. */
const PLACEHOLDER_NAME = /^(unassigned|untitled)$/i;

function realName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  return PLACEHOLDER_NAME.test(name) ? '' : name;
}

/* "DR 4710704" only for a real deal-registration number, never free text. */
function drLabel(value) {
  const number = String(value || '').trim().replace(/^DR[\s#:-]*/i, '');
  return /^\d[\d\s-]{3,}$/.test(number) ? `DR ${number.replace(/\s+/g, '')}` : '';
}

/* A run with no saved progress for this long was interrupted (e.g. the tab closed). */
const STALLED_AFTER_MS = 30 * 60 * 1000;
/* Background App Builder runs can execute up to 60 minutes without touching localStorage. */
const REMOTE_STALLED_AFTER_MS = 65 * 60 * 1000;

function runState(a) {
  const last = Math.max(Number(a.updatedAt) || 0, Number(a.runStartedAt) || 0);
  const limit = a.remoteJobId ? REMOTE_STALLED_AFTER_MS : STALLED_AFTER_MS;
  return {
    status: 'generating',
    startedAt: Number(a.runStartedAt) || 0,
    stalled: Boolean(last) && Date.now() - last > limit,
    updating: Boolean(a.reportMarkdown || a.report || a.reportHtml),
  };
}

/* What a draft already has: dimensions with customer evidence and answered questions. */
function draftState(a) {
  if (a.intake?.version !== INTAKE_VERSION) return { status: 'draft', intake: null };
  const answers = a.interview?.version === INTAKE_VERSION ? (a.interview.answers || {}) : {};
  const { total, answered } = answerCounts(a.intake, answers);
  return {
    status: 'draft',
    intake: { evidenced: [...evidencedDimensions(a.intake, answers)], total, answered },
  };
}

function mapQueryRow(row, idx) {
  const status = (row.status || '').toLowerCase() === 'generating' ? 'generating' : 'done';
  // Blank index metadata is authoritative, not an invitation to reconstruct a rating.
  const score = status === 'done' ? assessmentScore({
    score: row.score,
    scoringstatus: row.scoringstatus,
    assessmentView: row.assessmentView,
  }) : null;
  // Strip " | Nash" suffix from <title> and fall back to path slug
  const rawTitle = (row.title || '').replace(/\s*\|.*$/, '').trim();
  const pathSlug = (row.path || '').split('/').pop();
  // The opportunity is the customer as the analyst typed it; the extracted title can be noisy.
  const company = realName(row.opportunity) || realName(rawTitle) || toTitleCase(pathSlug);
  let dimensions = [];
  try {
    const parsed = JSON.parse(row.dimensionvalues || '[]');
    if (Array.isArray(parsed)) dimensions = parsed;
  } catch {
    dimensions = [];
  }
  if (!dimensions.length) {
    const names = Array.isArray(row.dimensionnames) ? row.dimensionnames : [];
    const scored = Array.isArray(row.dimensionscored) ? row.dimensionscored : [];
    const max = Array.isArray(row.dimensionmax) ? row.dimensionmax : [];
    dimensions = names.map((dimension, dimensionIndex) => ({
      dimension,
      scored: scored[dimensionIndex],
      max: max[dimensionIndex],
    }));
  }
  const solutions = row.solutionnames || '';
  return {
    id: idx,
    company,
    assessmentName: assessmentTitle({
      assessmentName: row.assessmentname,
      company,
      solutionNames: solutions,
    }),
    // The index description holds the DR number or, without one, the company name.
    dr: drLabel(row.description),
    status,
    pct: status === 'done' ? 100 : (parseInt(row.progress, 10) || 0),
    steps: parseInt(row.steps, 10) || 0,
    total: parseInt(row.totalsteps, 10) || 23,
    task: row.task || 'Processing',
    user: row.user || '',
    solutions,
    dimensions,
    assessmentView: row.assessmentView || null,
    time: relativeTime(row.lastmodified || row.lastModified),
    ts: Number(row.lastmodified || row.lastModified) || 0,
    score,
    scoringstatus: score === null ? 'not-calibrated' : 'scored',
    verdict: row.verdict || '',
    path: row.path || null,
    isLocal: false,
    slug: (row.path || '').split('/').pop(),
    key: row.path || `pub-${idx}`,
  };
}

/* Map a locally-created assessment (localStorage) to the card model. */
function mapLocalAssessment(a, idx) {
  const ts = Math.floor((a.updatedAt || a.createdAt || Date.now()) / 1000);
  const path = `/indextest?a=${encodeURIComponent(a.id)}`;
  const score = a.status === 'done' ? assessmentScore(a) : null;
  let state = { status: 'done' };
  if (a.status === 'running') state = runState(a);
  else if (a.status !== 'done') state = draftState(a);
  return {
    id: `local-${idx}`,
    company: realName(a.opportunity) || realName(a.company),
    assessmentName: assessmentTitle({
      ...a, company: realName(a.company), opportunity: realName(a.opportunity),
    }),
    dr: drLabel(a.dr),
    ...state,
    pct: state.status === 'done' ? 100 : 0,
    user: a.user || (getUserInfo()?.email || ''),
    solutions: (a.solutions || []).map((s) => s.name).join(', ') || a.solutionNames || '',
    solutionSlugs: (a.solutions || []).map((s) => s.slug).filter(Boolean),
    dimensions: Array.isArray(a.dimensions) ? a.dimensions : [],
    assessmentView: a.assessmentView || null,
    time: relativeTime(ts),
    ts,
    score,
    scoringstatus: score === null ? 'not-calibrated' : 'scored',
    verdict: a.verdict || '',
    path,
    isLocal: true,
    localId: a.id,
    slug: a.publishedSlug || '',
    key: path,
  };
}

function scoreColor(s) {
  if (s == null) return 'var(--ink-70, #4a4d55)';
  if (s >= 70) return 'var(--green, #0d7a45)';
  if (s >= 50) return 'var(--amber, #b45309)';
  return 'var(--red, #eb1000)';
}

function verdictStyle(s) {
  if (s == null) return 'background:var(--ink-08,#f4f4f6);color:var(--ink-70,#4a4d55);';
  if (s >= 70) return 'background:var(--green-lt,#edf7f2);color:var(--green,#0d7a45);';
  if (s >= 50) return 'background:var(--amber-lt,#fef3c7);color:var(--amber,#b45309);';
  return 'background:var(--red-lt,#fff0ef);color:var(--red,#eb1000);';
}

function percentTone(percent) {
  if (percent == null) return 'none';
  if (percent >= 70) return 'go';
  if (percent >= 50) return 'cond';
  return 'nogo';
}

/* Verdict chip label + tone — prefer the stored verdict, fall back to score. */
function verdictInfo(r) {
  const label = typeof r.verdict === 'string' ? r.verdict.trim() : '';
  const v = label.toLowerCase();
  let tone = 'none';
  if (/no.?go/.test(v)) tone = 'nogo';
  else if (/condition/.test(v)) tone = 'cond';
  else if (/\bgo\b/.test(v)) tone = 'go';
  if (label) return { label, tone, style: verdictStyle({ go: 80, cond: 60, nogo: 0 }[tone]) };
  if (r.score != null) {
    return {
      label: verdictForScore(r.score), tone: percentTone(r.score), style: verdictStyle(r.score),
    };
  }
  return { label: '', tone: 'none', style: '' };
}

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function solutionNames(solutions = '') {
  return String(solutions || '').split(',').map((solution) => solution.trim()).filter(Boolean);
}

/* Display names only: "Adobe Experience Manager Sites as a Cloud Service" → "AEM Sites". */
const SOLUTION_SHORT_FORMS = [
  [/^Experience Platform\b/i, 'AEP'],
  [/^Journey Optimizer\b/i, 'AJO'],
  [/^Real-Time (?:Customer Data Platform|CDP)\b/i, 'RT-CDP'],
  [/^Customer Journey Analytics\b/i, 'CJA'],
];

function shortSolution(name) {
  const short = SOLUTION_SHORT_FORMS.reduce(
    (text, [pattern, form]) => text.replace(pattern, form),
    name
      .replace(/^Adobe Experience Manager\b/i, 'AEM')
      .replace(/\s+as\s+(?:an?\s+)?Cloud Service$/i, '')
      .replace(/^Adobe\s+/i, '')
      .trim(),
  );
  return short || name;
}

/* Map display names from /qualifications/query.json to canonical solution slugs. */
const SOLUTION_NAME_PATTERNS = [
  [/\bassets?\b/i, 'aem-assets'],
  [/\bforms?\b/i, 'aem-forms'],
  [/\bguides?\b/i, 'aem-guides'],
  [/\bsites?\s+optimizer\b/i, 'sites-optimizer'],
  [/\bcommerce\s+optimizer\b/i, 'commerce-optimizer'],
  [/\bbrand\s+concierge\b/i, 'brand-concierge'],
  [/\b(?:brand\s+visibility|llmo)\b/i, 'llmo'],
  [/\bllm\s+apps?\b/i, 'llm-apps'],
  [/\badvertising\b/i, 'advertising'],
  [/\bcommerce\b/i, 'commerce'],
  [/\b(?:aem|experience\s+manager)\b/i, 'aem'],
  [/\bworkfront\b/i, 'workfront'],
  [/\bframe\.?io\b/i, 'frame-io'],
  [/\bgenstudio\b/i, 'genstudio-for-performance-marketing'],
  [/\bsubstance\s*3d\b/i, 'substance-3d'],
  [/\blearning\s+manager\b/i, 'learning-manager'],
  [/\bexpress\b/i, 'adobe-express'],
  [/\bfirefly\b/i, 'firefly-services'],
  [/\bexperimentation\s+accelerator\b/i, 'experimentation-accelerator'],
  [/\bjourney\s+optimizer\b|\bajo\b/i, 'journey-optimizer'],
  [/\breal[- ]?time\s+(?:customer\s+data\s+platform|cdp)\b|\brt-?cdp\b/i, 'rtcdp'],
  [/\bcustomer\s+journey\s+analytics\b|\bcja\b/i, 'cja'],
  [/\bcontent\s+analytics\b/i, 'content-analytics'],
  [/\bmarketing\s+campaign\s+analytics\b/i, 'marketing-campaign-analytics'],
  [/\baudience\s+manager\b/i, 'audience-manager'],
  [/\bmarketo\b/i, 'marketo'],
  [/\bcampaign\b/i, 'campaign'],
  [/\btarget\b/i, 'target'],
  [/\banalytics\b/i, 'analytics'],
  [/\bagent\s+orchestrator\b/i, 'agent-orchestrator'],
  [/\bcoworker\b/i, 'cx-enterprise-coworker'],
  [/\bbrand\s+intelligence\b/i, 'brand-intelligence'],
  [/\bengagement\s+intelligence\b/i, 'engagement-intelligence'],
  [/\bexperience\s+platform\b|\baep\b/i, 'experience-platform'],
  [/\bapp\s+builder\b|\bdeveloper\b/i, 'developer-app-builder'],
];

function slugForSolutionName(name) {
  const raw = String(name || '').trim();
  if (!raw) return '';
  const direct = raw.toLowerCase();
  if (SOLUTION_PILLARS[direct]) return direct;
  const match = SOLUTION_NAME_PATTERNS.find(([pattern]) => pattern.test(raw));
  return match ? match[1] : '';
}

function pillarsForReport(r) {
  const ids = new Set();
  (Array.isArray(r.solutionSlugs) ? r.solutionSlugs : []).forEach((slug) => {
    const pillarId = SOLUTION_PILLARS[slug];
    if (pillarId) ids.add(pillarId);
  });
  solutionNames(r.solutions).forEach((name) => {
    const pillarId = SOLUTION_PILLARS[slugForSolutionName(name)];
    if (pillarId) ids.add(pillarId);
  });
  return PILLARS.filter((pillar) => ids.has(pillar.id));
}

function pillarsForGroup(group) {
  const ids = new Set(group.flatMap((r) => pillarsForReport(r).map((p) => p.id)));
  return PILLARS.filter((pillar) => ids.has(pillar.id));
}

function hexToRgbTriplet(hex) {
  const clean = String(hex || '').replace('#', '').trim();
  if (clean.length !== 6) return '154 157 166';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `${r} ${g} ${b}`;
}

function applyCardPillarGlow(card, pillars) {
  if (!pillars.length) return;
  const shown = pillars.slice(0, 3);
  card.dataset.glowCount = String(shown.length);
  shown.forEach((pillar, idx) => {
    card.style.setProperty(`--glow-${idx + 1}`, hexToRgbTriplet(pillar.accent));
    card.style.setProperty(`--glow-dark-${idx + 1}`, hexToRgbTriplet(pillar.darkAccent || pillar.accent));
  });
}

function pillarTagsHtml(pillars) {
  if (!pillars.length) return '';
  const items = pillars.map((pillar) => `<span class="nash-overview-pillar" style="--pillar-light:${pillar.accent};--pillar-dark:${pillar.darkAccent}">
    <i class="nash-overview-pillar-dot" aria-hidden="true"></i>${esc(pillar.name)}
  </span>`).join('');
  return `<span class="nash-overview-tile-pillars" aria-label="Solution groups">${items}</span>`;
}

function tileFooterMetaHtml(pillars, meta) {
  const tags = pillarTagsHtml(pillars);
  if (!tags) return `<span class="nash-overview-tile-meta-text">${esc(meta || '—')}</span>`;
  if (!meta) return tags;
  return `${tags}<span class="nash-overview-tile-meta-text">${esc(meta)}</span>`;
}

const STAR = '<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';

/* Delete an assessment: local ones from localStorage, published ones by
   unpublishing them from DA. Permission is enforced by canDelete (client) and
   again server-side for published reports. */
async function deleteReport(r) {
  // eslint-disable-next-line no-alert, no-restricted-globals
  if (!window.confirm(`Delete the assessment${r.company ? ` for ${r.company}` : ''}? This can’t be undone.`)) return;
  const card = document.querySelector(`.nash-overview-card[data-id="${CSS.escape(String(r.id))}"]`);
  try {
    if (r.isLocal) {
      deleteAssessment(r.localId);
      if (r.slug) await unpublishAssessment(r.slug); // also remove any published copy
    } else if (r.slug) {
      await unpublishAssessment(r.slug);
    }
    // Persist the deletion locally so it sticks across reloads even while the
    // published query index is still catching up (it lags a publish/unpublish).
    if (r.key) hideFromList(r.key);
    card?.remove();
    document.dispatchEvent(new CustomEvent('nash:overview-remove', { detail: { id: r.id }, bubbles: true }));
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error('Nash delete failed', err);
    // eslint-disable-next-line no-alert
    window.alert(err.message || 'Couldn’t delete the assessment.');
  }
}

function openReport(r) {
  if (r.path) {
    // Cache-bust navigation to a published live page so a fresh re-publish
    // isn't hidden by the live host's 2h browser cache.
    const bust = r.path.startsWith('/qualifications/')
      ? `${r.path.includes('?') ? '&' : '?'}v=${Date.now()}` : '';
    window.location.href = `${r.path}${bust}`;
  } else {
    document.dispatchEvent(new CustomEvent('nash:open-detail', { detail: { report: r }, bubbles: true }));
  }
}

function combinedVerdictPill(r) {
  if (r.status === 'draft') {
    return '<span class="nash-overview-pill tone-none">Draft</span>';
  }
  if (r.status === 'generating') {
    if (r.stalled) return '<span class="nash-overview-pill tone-cond">Interrupted</span>';
    const label = r.updating ? 'Updating' : 'Generating';
    return `<span class="nash-overview-pill tone-none"><span class="nash-overview-spin" aria-hidden="true"></span>${label}</span>`;
  }
  const v = verdictInfo(r);
  if (r.score == null) {
    if (!v.label) {
      return '<span class="nash-overview-pill tone-none"><span class="nash-overview-sr">Fit score: </span>Not scored</span>';
    }
    return `<span class="nash-overview-pill tone-${v.tone}">${esc(v.label)}<span class="nash-overview-sr"> — Fit score: Not scored</span></span>`;
  }
  const text = v.label ? `${v.label} · ${r.score}/100` : `${r.score}/100`;
  return `<span class="nash-overview-pill tone-${v.tone}" title="${esc(r.score)} out of 100 fit score">
    <span class="nash-overview-sr">${esc(r.score)} out of 100 fit score — </span>${esc(text)}
  </span>`;
}

function tileSolutionsLine(r) {
  if (r.status === 'draft') {
    if (!r.intake) return { text: 'Nothing analysed yet — click to continue', title: '' };
    const { evidenced, total, answered } = r.intake;
    const qa = total ? `${answered} of ${total} answered` : 'Ready to run';
    return { text: `${evidenced.length} of 6 dimensions evidenced · ${qa}`, title: '' };
  }
  if (r.status === 'generating') {
    if (r.stalled) return { text: 'Stopped before finishing — click to resume', title: '' };
    if (r.isLocal && r.startedAt) return { text: `Started ${relativeTime(Math.floor(r.startedAt / 1000))}`, title: '' };
    if (r.task) return { text: `${r.task} (${Math.max(0, Math.min(100, Number(r.pct) || 0))}%)`, title: '' };
    return { text: 'Generating assessment…', title: '' };
  }
  const full = solutionNames(r.solutions);
  const short = [...new Set(full.map(shortSolution))];
  if (!short.length) return { text: 'No solutions specified', title: '' };
  const text = short.slice(0, 3).join(' · ') + (short.length > 3 ? ` · +${short.length - 3} more` : '');
  return { text, title: full.join(' · ') };
}

const CORE_DIMENSIONS = RUBRIC.filter((rule) => !rule.upside).map((rule) => rule.dimension);
const shortDimension = (name) => name.split(' ')[0];

function dimensionName(dimension) {
  return String(dimension?.dimension || dimension?.name || '').trim();
}

function cardDimensions(r) {
  const list = (Array.isArray(r.dimensions) ? r.dimensions : [])
    .filter((dimension) => dimension && typeof dimension === 'object' && dimensionName(dimension));
  const byName = new Map(list.map((dimension) => [
    dimensionName(dimension).toLowerCase(), dimension,
  ]));
  const known = CORE_DIMENSIONS.filter((name) => byName.has(name.toLowerCase())).length;
  const picked = known >= 3
    ? CORE_DIMENSIONS.map((name) => ({
      name, label: shortDimension(name), dimension: byName.get(name.toLowerCase()),
    }))
    : list.filter((dimension) => !/agentic/i.test(dimensionName(dimension))).slice(0, 6)
      .map((dimension) => {
        const name = dimensionName(dimension);
        return { name, label: name, dimension };
      });
  const assumed = new Set(ratingsWithoutEvidence(r.assessmentView).map((item) => item.dimension));
  return picked.map(({ name, label, dimension }) => {
    const percent = dimension ? dimensionPercent(dimension) : null;
    const rating = ratingValue(dimension?.rating);
    const isAssumed = rating !== null && assumed.has(name);
    let detail = 'not rated';
    if (rating !== null) detail = `${rating} of 5`;
    else if (percent !== null) {
      const scored = dimension.scored === undefined ? dimension.score : dimension.scored;
      detail = `${Number(scored)} of ${Number(dimension.max)} points`;
    }
    return {
      name,
      label,
      percent,
      isAssumed,
      filled: rating ?? (percent === null ? 0 : Math.round(percent / 20)),
      detail: isAssumed ? `${detail}, a default rating: no customer evidence yet` : detail,
    };
  });
}

function dimensionBars(dimensions) {
  const items = dimensions.map((dimension) => {
    const segments = [1, 2, 3, 4, 5]
      .map((step) => `<i${step <= dimension.filled ? ' class="on"' : ''}></i>`).join('');
    const text = `${dimension.name}: ${dimension.detail}`;
    const classes = [
      'nash-overview-dim',
      `tone-${percentTone(dimension.percent)}`,
      dimension.percent === null ? 'is-unrated' : '',
      dimension.isAssumed ? 'is-assumed' : '',
    ].filter(Boolean).join(' ');
    return `<li class="${classes}" title="${esc(text)}">
      <span class="nash-overview-dim-name" aria-hidden="true">${esc(dimension.label)}${dimension.isAssumed ? '*' : ''}</span>
      <span class="nash-overview-dim-bar" aria-hidden="true">${segments}</span>
      <span class="nash-overview-sr">${esc(text)}</span>
    </li>`;
  }).join('');
  const note = dimensions.some((dimension) => dimension.isAssumed)
    ? '<p class="nash-overview-sr">Default rating: no customer evidence yet.</p>' : '';
  return `<ul class="nash-overview-dims" aria-label="Dimension ratings">${items}</ul>${note}`;
}

function skeletonBars() {
  const items = CORE_DIMENSIONS.map((name) => `<li class="nash-overview-dim">
      <span class="nash-overview-dim-name">${esc(shortDimension(name))}</span>
      <i class="nash-overview-skel"></i>
    </li>`).join('');
  return `<ul class="nash-overview-dims" aria-hidden="true">${items}</ul>`;
}

function evidenceDots(evidenced = []) {
  const on = new Set(evidenced);
  const items = INTAKE_DIMENSIONS.map((dimension) => {
    const has = on.has(dimension.key);
    const text = `${dimension.name}: ${has ? 'customer evidence' : 'no customer evidence yet'}`;
    return `<li class="nash-overview-dim${has ? ' is-on' : ''}" title="${esc(text)}">
      <span class="nash-overview-dim-name" aria-hidden="true">${esc(shortDimension(dimension.name))}</span>
      <i class="nash-overview-ev" aria-hidden="true"></i>
      <span class="nash-overview-sr">${esc(text)}</span>
    </li>`;
  }).join('');
  return `<ul class="nash-overview-dims is-evidence" aria-label="Customer evidence by dimension">${items}</ul>`;
}

function tileDimensionsBody(r) {
  if (r.status === 'draft') {
    if (!r.intake) return '<p class="nash-overview-tile-empty-dims">Add documents or describe the opportunity to score the 6 dimensions.</p>';
    return evidenceDots(r.intake.evidenced);
  }
  if (r.status === 'generating') {
    if (r.stalled) return '<p class="nash-overview-tile-empty-dims">Run interrupted — click to resume scoring.</p>';
    return skeletonBars();
  }
  if (r.score == null) {
    return '<p class="nash-overview-tile-empty-dims">Qualitative verdict — open report for dimension review.</p>';
  }
  const dimensions = cardDimensions(r);
  if (!dimensions.length) {
    return '<p class="nash-overview-tile-empty-dims">Dimension ratings weren’t recorded for this report.</p>';
  }
  return dimensionBars(dimensions);
}

function tileOwnerDate(r) {
  const owner = r.user ? r.user.replace(/@adobe\.com$/i, '') : '';
  return [owner, r.time].filter(Boolean).join(' · ');
}

/**
 * Flags completed assessments that are missing full v2 report data or metadata.
 * Returns null for complete assessments and in-progress drafts/runs.
 */
function assessmentCompleteness(r) {
  if (!r || r.status !== 'done') return null;
  const missing = [];
  if (!r.verdict) missing.push('verdict & v2 sections');
  if (r.score == null) missing.push('fit score');
  if (!r.dimensions?.length) missing.push('dimension scores');
  if (!r.solutions) missing.push('solution scope');
  if (!missing.length) return null;
  if (r.verdict && missing.length === 1 && r.score == null) {
    return { label: 'Unscored', detail: 'Full v2 report — missing fit score' };
  }
  return {
    label: 'Partial data',
    detail: `Older or incomplete format — missing ${missing.join(', ')}`,
  };
}

function completenessBadgeHtml(r) {
  const info = assessmentCompleteness(r);
  if (!info) return '';
  return `<span class="nash-overview-incomplete-badge" title="${esc(info.detail)}">${esc(info.label)}</span>`;
}

function groupCompletenessBadgeHtml(group) {
  const flagged = group.map((r) => ({ r, info: assessmentCompleteness(r) })).filter((x) => x.info);
  if (!flagged.length) return '';
  const label = flagged.length === group.length
    ? 'Partial data'
    : `${flagged.length} partial`;
  const detail = flagged
    .map(({ r, info }) => `${r.assessmentName || r.company}: ${info.detail}`)
    .join('\n');
  return `<span class="nash-overview-incomplete-badge" title="${esc(detail)}">${esc(label)}</span>`;
}

function buildCard(r) {
  const card = document.createElement('div');
  const live = r.status === 'generating' && !r.stalled;
  card.className = `nash-overview-card${live ? ' generating' : ''}`;
  card.setAttribute('role', 'listitem');
  card.dataset.id = r.id;
  card.dataset.status = r.status;
  card.dataset.scoringStatus = r.scoringstatus || (r.score == null ? 'not-calibrated' : 'scored');
  card.dataset.company = r.company.toLowerCase();
  const bookmarked = isBookmarked(r.key);
  const allowDelete = canDelete(r.user);
  if (bookmarked) card.classList.add('is-bookmarked');
  const sols = tileSolutionsLine(r);
  const pillars = pillarsForReport(r);
  const meta = r.time || '';
  applyCardPillarGlow(card, pillars);

  card.innerHTML = `
    <div class="nash-overview-tile-head">
      <div class="nash-overview-tile-top">
        <h2 class="nash-overview-company${r.company ? '' : ' is-missing'}">${r.company ? esc(r.company) : 'Company not set'}<span class="nash-overview-star" role="img" aria-label="Bookmarked"${bookmarked ? '' : ' hidden'}>${STAR}</span></h2>
        ${combinedVerdictPill(r)}
      </div>
      <p class="nash-overview-tile-solutions" title="${esc(sols.title || sols.text)}">${esc(sols.text)}</p>
    </div>
    <div class="nash-overview-card-body">
      ${tileDimensionsBody(r)}
    </div>
    <div class="nash-overview-tile-foot">
      <span class="nash-overview-tile-meta">${tileFooterMetaHtml(pillars, meta)}${completenessBadgeHtml(r)}</span>
      <div class="nash-overview-menuwrap">
        <button class="nash-overview-menu-btn" aria-label="More options for ${esc(r.company || 'this assessment')}" type="button" aria-haspopup="true" aria-expanded="false">
          <svg width="14" height="14" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>
        </button>
        <div class="nash-overview-cardmenu" role="menu" hidden>
          <button type="button" role="menuitem" data-act="bookmark">${bookmarked ? 'Remove bookmark' : 'Bookmark'}</button>
          ${allowDelete ? '<button type="button" role="menuitem" class="danger" data-act="delete">Delete</button>' : ''}
        </div>
      </div>
    </div>
  `;

  const menu = card.querySelector('.nash-overview-cardmenu');
  const menuBtn = card.querySelector('.nash-overview-menu-btn');

  menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = menu.hidden;
    document.querySelectorAll('.nash-overview-cardmenu').forEach((m) => { m.hidden = true; });
    menu.hidden = !open;
    menuBtn.setAttribute('aria-expanded', String(open));
  });

  menu.addEventListener('click', (e) => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return;
    e.stopPropagation();
    menu.hidden = true;
    if (act === 'bookmark') {
      toggleBookmark(r.key);
      document.dispatchEvent(new CustomEvent('nash:overview-refresh', { bubbles: true }));
    } else if (act === 'delete') {
      deleteReport(r);
    }
  });

  card.addEventListener('click', (e) => {
    if (e.target.closest('.nash-overview-menuwrap')) return;
    openReport(r);
  });

  return card;
}

function assessmentRowLabel(r, idx) {
  const name = (r.assessmentName || '').trim();
  const opp = (r.company || '').trim();
  if (name && name.toLowerCase() !== opp.toLowerCase()) return name;
  const sols = [...new Set(solutionNames(r.solutions).map(shortSolution))];
  if (sols.length) return sols.slice(0, 2).join(' · ') + (sols.length > 2 ? ` +${sols.length - 2}` : '');
  return `Assessment ${idx + 1}`;
}

function openGroupPicker(group) {
  document.querySelector('.nash-overview-picker-backdrop')?.remove();
  const lead = group[0];
  const backdrop = document.createElement('div');
  backdrop.className = 'nash-overview-picker-backdrop';
  backdrop.setAttribute('role', 'dialog');
  backdrop.setAttribute('aria-modal', 'true');
  backdrop.setAttribute('aria-label', `Assessments for ${lead.company}`);

  const itemsHtml = group.map((r, idx) => {
    const label = assessmentRowLabel(r, idx);
    const sols = tileSolutionsLine(r);
    const pillars = pillarsForReport(r);
    const meta = tileOwnerDate(r);
    return `
      <button type="button" class="nash-overview-picker-item" data-report-idx="${idx}">
        <span class="nash-overview-picker-main">
          <span class="nash-overview-picker-name">${esc(label)}</span>
          <span class="nash-overview-picker-sub" title="${esc(sols.title || sols.text)}">${esc(sols.text)}</span>
          ${(pillars.length || meta) ? `<span class="nash-overview-picker-meta">${tileFooterMetaHtml(pillars, meta)}</span>` : ''}
        </span>
        <span class="nash-overview-picker-right">
          ${combinedVerdictPill(r)}
        </span>
      </button>
    `;
  }).join('');

  backdrop.innerHTML = `
    <div class="nash-overview-picker">
      <div class="nash-overview-picker-head">
        <div>
          <h3 class="nash-overview-picker-title">${esc(lead.company)}</h3>
          <p class="nash-overview-picker-count">${group.length} assessments — choose one to open</p>
        </div>
        <button type="button" class="nash-overview-picker-close" aria-label="Close">×</button>
      </div>
      <div class="nash-overview-picker-list">${itemsHtml}</div>
    </div>
  `;

  function onKey(e) {
    if (e.key === 'Escape') {
      backdrop.remove();
      document.removeEventListener('keydown', onKey);
    }
  }
  const close = () => {
    backdrop.remove();
    document.removeEventListener('keydown', onKey);
  };
  document.addEventListener('keydown', onKey);
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop || e.target.closest('.nash-overview-picker-close')) {
      close();
      return;
    }
    const item = e.target.closest('.nash-overview-picker-item');
    if (item) {
      const target = group[Number(item.dataset.reportIdx)];
      close();
      if (target) openReport(target);
    }
  });
  document.body.append(backdrop);
}

function buildOpportunityCard(group) {
  const lead = group[0];
  const card = document.createElement('div');
  const live = group.some((r) => r.status === 'generating' && !r.stalled);
  card.className = `nash-overview-card nash-overview-card--group${live ? ' generating' : ''}`;
  card.setAttribute('role', 'listitem');
  card.dataset.id = lead.id;
  card.dataset.status = lead.status;
  card.dataset.company = (lead.company || '').toLowerCase();
  const anyBookmarked = group.some((r) => isBookmarked(r.key));
  if (anyBookmarked) card.classList.add('is-bookmarked');

  const allFull = [...new Set(group.flatMap((r) => solutionNames(r.solutions)))];
  const allShort = [...new Set(allFull.map(shortSolution))];
  const pillars = pillarsForGroup(group);
  applyCardPillarGlow(card, pillars);
  const solsText = allShort.length
    ? allShort.slice(0, 3).join(' · ') + (allShort.length > 3 ? ` · +${allShort.length - 3} more` : '')
    : 'Multiple assessments';
  const meta = lead.time || '';

  const previewRows = group.slice(0, 3).map((r, idx) => {
    const v = verdictInfo(r);
    const label = assessmentRowLabel(r, idx);
    let badge = 'Draft';
    let tone = 'none';
    if (r.status === 'generating') {
      badge = r.stalled ? 'Interrupted' : 'Generating';
      tone = r.stalled ? 'cond' : 'none';
    } else if (r.status === 'done') {
      tone = v.tone;
      badge = r.score != null ? `${r.score}/100` : (v.label || 'Not scored');
    }
    return `<div class="nash-overview-group-preview-row">
      <span class="nash-overview-group-preview-name">${esc(label)}</span>
      <span class="nash-overview-group-preview-score tone-${tone}">${esc(badge)}</span>
    </div>`;
  }).join('');

  card.innerHTML = `
    <div class="nash-overview-tile-head">
      <div class="nash-overview-tile-top">
        <h2 class="nash-overview-company">${esc(lead.company)}<span class="nash-overview-star" role="img" aria-label="Bookmarked"${anyBookmarked ? '' : ' hidden'}>${STAR}</span></h2>
        <span class="nash-overview-group-count">${group.length} assessments</span>
      </div>
      <p class="nash-overview-tile-solutions" title="${esc(allFull.join(' · ') || solsText)}">${esc(solsText)}</p>
    </div>
    <div class="nash-overview-card-body">
      <div class="nash-overview-group-preview">${previewRows}</div>
    </div>
    <div class="nash-overview-tile-foot">
      <span class="nash-overview-tile-meta">${tileFooterMetaHtml(pillars, meta)}${groupCompletenessBadgeHtml(group)}</span>
      <span class="nash-overview-tile-cta" aria-hidden="true">View all →</span>
    </div>
  `;

  card.addEventListener('click', () => openGroupPicker(group));

  return card;
}

function groupByOpportunity(reports) {
  const groups = [];
  const byOpp = new Map();
  reports.forEach((r) => {
    const key = (r.company || '').trim().toLowerCase();
    if (!key) {
      groups.push([r]);
      return;
    }
    if (!byOpp.has(key)) {
      const bucket = [r];
      byOpp.set(key, bucket);
      groups.push(bucket);
    } else {
      byOpp.get(key).push(r);
    }
  });
  return groups;
}

function renderCards(block, reports) {
  const grid = block.querySelector('.nash-overview-grid');
  if (!grid) return;
  grid.innerHTML = '';
  groupByOpportunity(reports).forEach((group) => {
    grid.appendChild(group.length > 1 ? buildOpportunityCard(group) : buildCard(group[0]));
  });
}

function rowScoreCell(r) {
  if (r.status === 'draft') {
    return '<span class="nash-overview-t-muted">Draft</span>';
  }
  if (r.status === 'generating') {
    const label = r.stalled ? 'Interrupted' : `Generating${r.pct ? ` ${r.pct}%` : ''}`;
    return `<span class="nash-overview-t-gen">${label}</span>`;
  }
  if (r.score == null) {
    return '<span class="nash-overview__unscored-label" aria-label="Fit score: Not scored">Not scored</span>';
  }
  return `<span class="nash-overview-t-score" style="color:${scoreColor(r.score)}">${r.score}</span><span class="nash-overview-t-of">/100</span>`;
}

function rowVerdictCell(r) {
  const v = verdictInfo(r);
  if (r.status !== 'done' || !v.label) return '<span class="nash-overview-t-muted">—</span>';
  return `<span class="nash-overview-pill tone-${v.tone}">${esc(v.label)}</span>`;
}

function rowTeamBadge(r) {
  const teamKey = opportunityTeamKey(r);
  const team = getTeamFor(teamKey, r.user);
  const shared = isSharedWithUser(teamKey, getUserInfo()?.email);
  if (shared) return '<span class="nash-overview-t-badge">Shared</span>';
  if (team.members.length) return `<span class="nash-overview-t-badge">Team +${team.members.length}</span>`;
  return '';
}

function singleTableRow(r) {
  const solutions = [...new Set(solutionNames(r.solutions).map(shortSolution))].join(' · ');
  const bookmarked = isBookmarked(r.key);
  const subName = r.assessmentName && r.assessmentName.toLowerCase() !== (r.company || '').toLowerCase()
    ? `<span class="nash-overview-t-sub"> · ${esc(r.assessmentName)}</span>`
    : '';
  return `<tr class="nash-overview-trow" data-id="${esc(r.id)}" data-status="${esc(r.status)}" data-scoring-status="${esc(r.scoringstatus || (r.score == null ? 'not-calibrated' : 'scored'))}" data-company="${esc(r.company.toLowerCase())}"${r.path ? ` data-path="${esc(r.path)}"` : ''}>
    <td class="nash-overview-t-name">
      <span class="nash-overview-t-title">${r.company ? esc(r.company) : '<span class="nash-overview-t-muted">Company not set</span>'}</span>${subName}
      ${bookmarked ? `<span class="nash-overview-t-star" aria-label="Bookmarked">${STAR}</span>` : ''}
      ${rowTeamBadge(r)}
      ${completenessBadgeHtml(r)}
    </td>
    <td class="nash-overview-t-sols" title="${esc(solutions)}">${esc(solutions || '—')}</td>
    <td class="nash-overview-t-scorecell">${rowScoreCell(r)}</td>
    <td>${rowVerdictCell(r)}</td>
    <td class="nash-overview-t-muted nash-overview-t-owner">${esc(r.user || '')}</td>
    <td class="nash-overview-t-muted nash-overview-t-time">${esc(r.time || '')}</td>
  </tr>`;
}

function groupTableRows(group, groupIdx) {
  const lead = group[0];
  const owners = [...new Set(group.map((r) => r.user).filter(Boolean))];
  const parentRow = `<tr class="nash-overview-trow nash-overview-trow--group is-expanded" data-group-idx="${groupIdx}" data-company="${esc(lead.company.toLowerCase())}" aria-expanded="true">
    <td class="nash-overview-t-name" colspan="2">
      <span class="nash-overview-t-chev" aria-hidden="true">▾</span>
      <span class="nash-overview-t-title">${esc(lead.company)}</span>
      <span class="nash-overview-group-count">${group.length} assessments</span>
      ${rowTeamBadge(lead)}
    </td>
    <td class="nash-overview-t-scorecell"></td>
    <td></td>
    <td class="nash-overview-t-muted nash-overview-t-owner">${esc(owners.slice(0, 2).join(', '))}</td>
    <td class="nash-overview-t-muted nash-overview-t-time">${esc(lead.time || '')}</td>
  </tr>`;

  const childRows = group.map((r, idx) => {
    const label = assessmentRowLabel(r, idx);
    const sols = [...new Set(solutionNames(r.solutions).map(shortSolution))].join(' · ');
    return `<tr class="nash-overview-trow nash-overview-trow--child" data-parent-group="${groupIdx}" data-id="${esc(r.id)}" data-status="${esc(r.status)}" data-scoring-status="${esc(r.scoringstatus || (r.score == null ? 'not-calibrated' : 'scored'))}" data-company="${esc(r.company.toLowerCase())}"${r.path ? ` data-path="${esc(r.path)}"` : ''}>
      <td class="nash-overview-t-childname">
        <span class="nash-overview-t-branch" aria-hidden="true"></span>
        <span>${esc(label)}</span>
        ${completenessBadgeHtml(r)}
      </td>
      <td class="nash-overview-t-sols" title="${esc(sols)}">${esc(sols || '—')}</td>
      <td class="nash-overview-t-scorecell">${rowScoreCell(r)}</td>
      <td>${rowVerdictCell(r)}</td>
      <td class="nash-overview-t-muted nash-overview-t-owner">${esc(r.user || '')}</td>
      <td class="nash-overview-t-muted nash-overview-t-time">${esc(r.time || '')}</td>
    </tr>`;
  }).join('');

  return parentRow + childRows;
}

function renderTable(block, reports) {
  const wrap = block.querySelector('.nash-overview-listwrap');
  if (!wrap) return;
  const groups = groupByOpportunity(reports);
  const bodyHtml = groups.map((group, idx) => (
    group.length > 1 ? groupTableRows(group, idx) : singleTableRow(group[0])
  )).join('');

  wrap.innerHTML = `<table class="nash-overview-table">
    <thead><tr>
      <th>Opportunity</th><th>Solutions</th><th>Score</th><th>Verdict</th><th>Owner</th><th>Updated</th>
    </tr></thead>
    <tbody>${bodyHtml}</tbody>
  </table>`;

  wrap.querySelectorAll('.nash-overview-trow--group').forEach((row) => {
    row.addEventListener('click', () => {
      const idx = row.dataset.groupIdx;
      const expanded = row.getAttribute('aria-expanded') === 'true';
      const next = !expanded;
      row.setAttribute('aria-expanded', String(next));
      row.classList.toggle('is-expanded', next);
      const chev = row.querySelector('.nash-overview-t-chev');
      if (chev) chev.textContent = next ? '▾' : '▸';
      wrap.querySelectorAll(`.nash-overview-trow--child[data-parent-group="${idx}"]`).forEach((child) => {
        child.hidden = !next;
      });
    });
  });

  wrap.querySelectorAll('.nash-overview-trow:not(.nash-overview-trow--group)').forEach((row) => {
    row.addEventListener('click', () => {
      const report = reports.find((r) => String(r.id) === row.dataset.id);
      if (report) openReport(report);
    });
  });
}

function estimateReportLines(report) {
  if (report.assessmentView) {
    const raw = JSON.stringify(report.assessmentView);
    return Math.max(40, Math.round(raw.length / 72));
  }
  if (report.status === 'done') return 185;
  if (report.status === 'generating') return 60;
  return 0;
}

function estimateSavedTokens(report) {
  if (report.status === 'done') {
    const outputChars = report.assessmentView
      ? JSON.stringify(report.assessmentView).length : 14000;
    const outputTokens = Math.max(3500, Math.round(outputChars / 4));
    // Rubric + skills + docs + research + multi-pass synthesis run on Fluffy.
    return 175000 + outputTokens;
  }
  if (report.status === 'generating') return 45000;
  return 0;
}

function formatCompactNum(n) {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 10000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function reportStats(reports) {
  const completed = reports.filter((report) => report.status === 'done');
  const scored = completed.filter((report) => Number.isFinite(report.score));
  const go = scored.filter((report) => report.score >= 70).length;
  const published = reports.filter((report) => !report.isLocal || Boolean(report.slug)).length;
  const copies = getShareCount();
  const linesWritten = reports.reduce((sum, report) => sum + estimateReportLines(report), 0);
  const tokensSaved = reports.reduce((sum, report) => sum + estimateSavedTokens(report), 0);
  const hoursSaved = completed.length * 4;
  return {
    total: reports.length,
    done: completed.length,
    gen: reports.filter((report) => report.status === 'generating').length,
    draft: reports.filter((report) => report.status === 'draft').length,
    avg: scored.length
      ? Math.round(scored.reduce((sum, report) => sum + report.score, 0) / scored.length) : null,
    winRate: scored.length ? Math.round((go / scored.length) * 100) : null,
    go,
    cond: scored.filter((report) => report.score >= 50 && report.score < 70).length,
    nogo: scored.filter((report) => report.score < 50).length,
    scoredCount: scored.length,
    unscoredCount: completed.length - scored.length,
    published,
    copies,
    shared: published + copies,
    linesWritten,
    pagesWritten: Math.max(1, Math.round(linesWritten / 40)),
    tokensSaved,
    hoursSaved,
    workdaysSaved: Math.max(1, Math.round(hoursSaved / 8)),
    flagged: scored.filter((report) => report.score < 70).length,
  };
}

/* Numeric metrics exclude unscored reports, even when they have a qualitative verdict. */
function statsStrip(s) {
  const avgColor = scoreColor(s.avg);
  const unscoredClass = ' nash-overview__stat-unscored';
  const avg = s.avg == null ? 'Not scored' : `${s.avg}<span class="nash-overview-stat-unit">/100</span>`;
  const seg = (n, cls) => (n > 0 ? `<span class="nash-overview-seg ${cls}" style="flex:${n}"></span>` : '');
  const shareSub = s.copies > 0
    ? `${s.published} live &middot; ${s.copies} brief${s.copies === 1 ? '' : 's'} copied`
    : `${s.published} live team link${s.published === 1 ? '' : 's'}`;
  return `
    <div class="nash-overview-stat">
      <div class="nash-overview-stat-num">${s.total}</div>
      <div class="nash-overview-stat-label">Assessments</div>
      <div class="nash-overview-stat-sub">${s.done} complete &middot; ${s.total - s.done} in progress</div>
    </div>
    <div class="nash-overview-stat">
      <div class="nash-overview-stat-num${s.avg == null ? unscoredClass : ''}" style="color:${avgColor}">${avg}</div>
      <div class="nash-overview-stat-label">Avg fit score</div>
      ${s.avg == null ? '' : `<div class="nash-overview-stat-bar" aria-hidden="true"><div style="width:${s.avg}%;background:${avgColor}"></div></div>`}
      <div class="nash-overview-stat-sub">${s.scoredCount} scored &middot; ${s.unscoredCount} not scored</div>
    </div>
    <div class="nash-overview-stat">
      <div class="nash-overview-stat-num${s.winRate == null ? unscoredClass : ''}">${s.winRate == null ? 'Not scored' : `${s.winRate}%`}</div>
      <div class="nash-overview-stat-label">Go rate</div>
      <div class="nash-overview-stat-sub">${s.go} of ${s.scoredCount} rated Go</div>
    </div>
    <div class="nash-overview-stat">
      <div class="nash-overview-stat-num">${s.shared}</div>
      <div class="nash-overview-stat-label">Times shared</div>
      <div class="nash-overview-stat-sub">${shareSub}</div>
    </div>
    <div class="nash-overview-stat">
      <div class="nash-overview-stat-num">~${formatCompactNum(s.linesWritten)}</div>
      <div class="nash-overview-stat-label">Lines written</div>
      <div class="nash-overview-stat-sub">&approx; ${s.pagesWritten} briefing pages drafted</div>
    </div>
    <div class="nash-overview-stat">
      <div class="nash-overview-stat-num">${s.hoursSaved}<span class="nash-overview-stat-unit">h</span></div>
      <div class="nash-overview-stat-label">Research saved</div>
      <div class="nash-overview-stat-sub">&approx; ${s.workdaysSaved} workdays back for customers</div>
    </div>
    <div class="nash-overview-stat">
      <div class="nash-overview-stat-num">${s.tokensSaved > 0 ? `~${formatCompactNum(s.tokensSaved)}` : '0'}</div>
      <div class="nash-overview-stat-label">Tokens saved</div>
      <div class="nash-overview-stat-sub">Run on Fluffy &middot; off personal AI quota</div>
    </div>
    <div class="nash-overview-stat">
      <div class="nash-overview-stat-num">${s.flagged}</div>
      <div class="nash-overview-stat-label">Risks flagged</div>
      <div class="nash-overview-stat-sub">${s.nogo} No-go &middot; ${s.cond} Conditional caught early</div>
    </div>
    <div class="nash-overview-stat nash-overview-stat-wide">
      <div class="nash-overview-stat-label">Verdict mix</div>
      <div class="nash-overview-mixbar" role="img" aria-label="${s.go} Go, ${s.cond} Conditional, ${s.nogo} No-go, ${s.unscoredCount} not scored">${seg(s.go, 'go')}${seg(s.cond, 'cond')}${seg(s.nogo, 'nogo')}${seg(s.unscoredCount, 'unscored')}</div>
      <div class="nash-overview-mixlegend">
        <span class="go">${s.go} Go</span>
        <span class="cond">${s.cond} Cond</span>
        <span class="nogo">${s.nogo} No-go</span>
        <span>${s.unscoredCount} Unscored</span>
      </div>
    </div>`;
}

export default async function decorate(block) {
  loadTeamState();
  let reports = [];
  let usingMock = false;
  try {
    // Cache-bust: the listing must reflect a just-published/re-run assessment,
    // so bypass the browser cache on the query index.
    const resp = await fetch(`/qualifications/query.json?ts=${Date.now()}`, { cache: 'no-store' });
    if (resp.ok) {
      const json = await resp.json();
      reports = (json.data || []).map(mapQueryRow);
    } else {
      reports = MOCK_REPORTS;
      usingMock = true;
    }
  } catch {
    reports = MOCK_REPORTS;
    usingMock = true;
  }

  // Merge locally-created assessments (newest first) ahead of published ones,
  // deduped by opportunity: keep the local (editable) copy and drop any published
  // doc for the same opp.
  const localRaw = listAssessments();
  const local = localRaw.map(mapLocalAssessment);
  const localPublishedSlugs = new Set(localRaw.map((a) => a.publishedSlug).filter(Boolean));
  const localLegacySlugs = new Set(localRaw
    .filter((a) => !a.publishedSlug)
    .map((a) => slugify(a.dr || a.opportunity || a.company)));
  // Drop published docs that are duplicates of a local copy, or that the user has
  // deleted/removed locally (so a lagging query index can't resurrect them).
  const publishedDeduped = reports.filter((r) => {
    const slug = (r.path || '').split('/').pop();
    return !localPublishedSlugs.has(slug)
      && !localLegacySlugs.has(slug)
      && !isHidden(r.key)
      && !isHidden(r.path);
  });
  reports = [...local, ...publishedDeduped];

  const stats = reportStats(reports);
  const incompleteCount = reports.filter((r) => Boolean(assessmentCompleteness(r))).length;

  block.innerHTML = `
    <div class="nash-overview-head">
      <span class="nash-overview-kicker">Overview</span>
      <h1 class="nash-overview-title">All assessments</h1>
      <p class="nash-overview-subtitle">Every qualification across your Nash opportunities.</p>
    </div>
    <div class="nash-overview-stats">
      ${statsStrip(stats)}
    </div>
    <div class="nash-overview-toolbar">
      <div class="nash-overview-search-wrap">
        <span class="nash-overview-search-prompt" aria-hidden="true">&gt;</span>
        <input class="nash-overview-search" type="search" placeholder="Search ${reports.length} qualifications&#8230;" aria-label="Search qualifications"/>
      </div>
      <div class="nash-overview-filters" role="group" aria-label="Filter assessments">
        <button class="nash-overview-fbtn active" type="button" data-filter="all">All <span>${reports.length}</span></button>
        <button class="nash-overview-fbtn" type="button" data-filter="go">Go <span>${stats.go}</span></button>
        <button class="nash-overview-fbtn" type="button" data-filter="cond">Conditional <span>${stats.cond}</span></button>
        <button class="nash-overview-fbtn" type="button" data-filter="nogo">No-go <span>${stats.nogo}</span></button>
        ${incompleteCount > 0 ? `<button class="nash-overview-fbtn" type="button" data-filter="incomplete">Partial <span>${incompleteCount}</span></button>` : ''}
        ${stats.draft + stats.gen > 0 ? `<button class="nash-overview-fbtn" type="button" data-filter="active">In progress <span>${stats.draft + stats.gen}</span></button>` : ''}
      </div>
      <div class="nash-overview-toolbar-right">
        <button class="nash-overview-sort-btn" type="button">
          <svg width="13" height="13" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><line x1="3" y1="6" x2="21" y2="6"/><line x1="6" y1="12" x2="18" y2="12"/><line x1="9" y1="18" x2="15" y2="18"/></svg>
          <span class="nash-overview-sort-label">Last updated</span>
        </button>
        <div class="nash-overview-view-toggle" role="group" aria-label="View layout">
          <button class="nash-overview-vt-btn active" data-layout="grid" type="button" aria-pressed="true" aria-label="Grid view">
            <svg width="14" height="14" viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="2" y="2" width="5" height="5"/><rect x="9" y="2" width="5" height="5"/><rect x="2" y="9" width="5" height="5"/><rect x="9" y="9" width="5" height="5"/></svg>
          </button>
          <button class="nash-overview-vt-btn" data-layout="list" type="button" aria-pressed="false" aria-label="List view">
            <svg width="14" height="14" viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="2" y="3" width="12" height="2"/><rect x="2" y="7" width="12" height="2"/><rect x="2" y="11" width="12" height="2"/></svg>
          </button>
        </div>
      </div>
    </div>
    <div class="nash-overview-area" data-layout="grid">
      <div class="nash-overview-grid" aria-label="Qualification reports" role="list"></div>
      <div class="nash-overview-listwrap"></div>
      <div class="nash-overview-noresults" hidden>No qualifications match your search.</div>
      <div class="nash-overview-pagination"></div>
      ${reports.length === 0 ? `<div class="nash-overview-empty">
        <svg width="40" height="40" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>
        <p>No qualifications yet. Start a new analysis to get going.</p>
      </div>` : ''}
      ${usingMock ? '<div class="nash-overview-mock-banner" role="status">Preview mode — showing sample data.</div>' : ''}
    </div>
  `;

  // Client-side view model: filter + sort + paginate (20 per page).
  const PAGE_SIZE = 20;
  const state = {
    q: '', filter: 'all', sort: 'updated', page: 1,
  };

  const matchesFilter = (r) => {
    if (state.filter === 'all') return true;
    if (state.filter === 'active') return r.status === 'draft' || r.status === 'generating';
    if (state.filter === 'incomplete') return Boolean(assessmentCompleteness(r));
    if (r.status !== 'done') return false;
    const { tone } = verdictInfo(r);
    return tone === state.filter;
  };

  const view = () => {
    let list = reports.filter(matchesFilter);
    if (state.q) {
      list = list.filter((r) => r.company.toLowerCase().includes(state.q)
        || (r.assessmentName || '').toLowerCase().includes(state.q)
        || (r.solutions || '').toLowerCase().includes(state.q)
        || pillarsForReport(r).some((p) => p.name.toLowerCase().includes(state.q)));
    }
    const by = state.sort === 'score'
      ? (a, b) => {
        if (a.score == null) return b.score == null ? 0 : 1;
        if (b.score == null) return -1;
        return b.score - a.score;
      }
      : (a, b) => (b.ts || 0) - (a.ts || 0);
    return [...list].sort(by);
  };

  // Recompute the KPI strip + filter counts from the current `reports` set, so a
  // delete (or any change to the set) updates the totals — not just the grid.
  function refreshStats() {
    const nextStats = reportStats(reports);
    const strip = block.querySelector('.nash-overview-stats');
    if (strip) strip.innerHTML = statsStrip(nextStats);
    const counts = {
      all: reports.length,
      go: nextStats.go,
      cond: nextStats.cond,
      nogo: nextStats.nogo,
      active: nextStats.draft + nextStats.gen,
    };
    block.querySelectorAll('.nash-overview-fbtn[data-filter]').forEach((btn) => {
      const span = btn.querySelector('span');
      if (span && counts[btn.dataset.filter] !== undefined) {
        span.textContent = String(counts[btn.dataset.filter]);
      }
    });
  }

  function renderPage() {
    refreshStats();
    const list = view();
    const pages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    state.page = Math.min(Math.max(1, state.page), pages);
    const startIdx = (state.page - 1) * PAGE_SIZE;
    const pageItems = list.slice(startIdx, startIdx + PAGE_SIZE);
    renderCards(block, pageItems);
    renderTable(block, pageItems);
    const noRes = block.querySelector('.nash-overview-noresults');
    if (noRes) noRes.hidden = list.length !== 0;

    const pag = block.querySelector('.nash-overview-pagination');
    if (!pag) return;
    if (pages <= 1) { pag.innerHTML = ''; return; }
    const to = Math.min(state.page * PAGE_SIZE, list.length);
    pag.innerHTML = `
      <span class="nash-overview-page-info">${startIdx + 1}–${to} of ${list.length}</span>
      <div class="nash-overview-page-btns">
        <button class="nash-overview-page-btn" data-nav="prev" type="button"${state.page <= 1 ? ' disabled' : ''}>&lsaquo; Prev</button>
        <span class="nash-overview-page-cur">Page ${state.page} of ${pages}</span>
        <button class="nash-overview-page-btn" data-nav="next" type="button"${state.page >= pages ? ' disabled' : ''}>Next &rsaquo;</button>
      </div>`;
    pag.querySelector('[data-nav="prev"]')?.addEventListener('click', () => { state.page -= 1; renderPage(); });
    pag.querySelector('[data-nav="next"]')?.addEventListener('click', () => { state.page += 1; renderPage(); });
  }

  renderPage();

  block.querySelector('.nash-overview-search').addEventListener('input', (e) => {
    state.q = e.target.value.toLowerCase();
    state.page = 1;
    renderPage();
  });

  block.querySelectorAll('.nash-overview-fbtn[data-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      block.querySelectorAll('.nash-overview-fbtn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.filter = btn.dataset.filter;
      state.page = 1;
      renderPage();
    });
  });

  block.querySelector('.nash-overview-sort-btn')?.addEventListener('click', () => {
    state.sort = state.sort === 'updated' ? 'score' : 'updated';
    const label = block.querySelector('.nash-overview-sort-label');
    if (label) label.textContent = state.sort === 'score' ? 'Fit score' : 'Last updated';
    state.page = 1;
    renderPage();
  });

  // View toggle (grid ⇄ list table)
  block.querySelectorAll('.nash-overview-vt-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      block.querySelectorAll('.nash-overview-vt-btn').forEach((b) => {
        b.classList.remove('active');
        b.setAttribute('aria-pressed', 'false');
      });
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
      block.querySelector('.nash-overview-area').dataset.layout = btn.dataset.layout;
    });
  });

  // Close any open card menu when clicking elsewhere.
  document.addEventListener('click', () => {
    block.querySelectorAll('.nash-overview-cardmenu').forEach((m) => { m.hidden = true; });
  });

  // Re-render after a bookmark toggle (updates the star).
  document.addEventListener('nash:overview-refresh', () => renderPage());

  // Drop a deleted card from the in-memory list and re-render.
  document.addEventListener('nash:overview-remove', (e) => {
    const i = reports.findIndex((x) => String(x.id) === String(e.detail.id));
    if (i >= 0) reports.splice(i, 1);
    renderPage();
  });
}
