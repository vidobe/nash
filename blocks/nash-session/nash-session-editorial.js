/*
 * Claude-style editorial qualification report for Nash.
 *
 * Renders the 7-tab unboxed editorial dossier with a sticky right-hand rail
 * (TREE, live block-character reading progress, and SHARE links) so it sits
 * cleanly beside Nash's 240px left project sidebar.
 */

import { assessmentScore } from '../../scripts/nash-scoring.js';
import {
  classifyCustomKind,
  classifyReqScope,
  computeDealTriage,
  ratingsWithoutEvidence,
  verdictForScore,
} from '../../scripts/nash-rubric.js';
import { isCustomerShareableUrl } from '../../scripts/nash-assessment-contract.js';
import { renderTeamHeaderHtml } from './nash-session-team.js';
import { exportArchSpecSlide, renderArchDiagramHtml } from './nash-arch-diagram.js';
import { referenceKind, solutionSelection } from '../../scripts/nash-assessment-view.js';
import { assessmentTitle } from '../../scripts/da-doc.js';

export const EDITORIAL_TABS = [
  {
    id: 'summary', key: '1', label: 'Summary', readMin: 4,
  },
  {
    id: 'architecture', key: '2', label: 'Architecture', readMin: 5,
  },
  {
    id: 'use-cases', key: '3', label: 'Use cases', readMin: 4,
  },
  {
    id: 'competition', key: '4', label: 'Competition', readMin: 3,
  },
  {
    id: 'requirements', key: '5', label: 'Requirements', readMin: 12,
  },
  {
    id: 'scorecard', key: '6', label: 'Scorecard', readMin: 6,
  },
  {
    id: 'sources', key: '7', label: 'Sources', readMin: 8,
  },
];

const FIT_FILTERS = [
  'all',
  'Out of the box',
  'Configuration',
  'Custom build',
  'Needs clarification',
];

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function dimPct(dim) {
  if (typeof dim?.scored === 'number' && typeof dim?.max === 'number' && dim.max > 0) {
    return Math.round((dim.scored / dim.max) * 100);
  }
  if (Number.isInteger(dim?.rating)) return dim.rating * 20;
  return null;
}

function toneForPct(pct) {
  if (pct === null || pct === undefined) return 'muted';
  if (pct >= 70) return 'good';
  if (pct >= 50) return 'warn';
  return 'risk';
}

function asciiBar(pct, width = 18) {
  const safe = Math.max(0, Math.min(100, pct ?? 0));
  const filled = Math.round((safe / 100) * width);
  const tone = toneForPct(pct);
  const full = '█'.repeat(filled);
  const rest = '░'.repeat(width - filled);
  return `<span class="nash-ed-ascii" aria-hidden="true"><span class="nash-ed-ascii__fill--${tone}">${full}</span><span class="nash-ed-ascii__rest">${rest}</span></span>`;
}

function splitSemi(text) {
  return String(text || '')
    .split(';')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => item.charAt(0).toUpperCase() + item.slice(1));
}

function refButtons(refs = [], kind = 'evidence') {
  if (!Array.isArray(refs) || !refs.length) return '';
  return refs
    .filter((id) => id && String(id).trim())
    .map((id) => {
      const clean = escapeHtml(String(id).trim());
      return `<button type="button" class="nash-ed-ref" data-jump-kind="${kind}" data-jump-id="${clean}">${clean}</button>`;
    })
    .join('');
}

function shortProductName(name) {
  return String(name || '')
    .replace(/^Adobe Experience Manager\s+/i, 'AEM ')
    .replace(/\s+as a Cloud Service$/i, ' CS')
    .replace(/^AEM Content Fragment Delivery with OpenAPI$/i, 'CF OpenAPI');
}

function solutionTitle(sol) {
  const raw = String(sol?.product || sol?.name || 'Adobe component').trim();
  return raw.replace(/^Adobe Experience Manager\s+/i, 'AEM ');
}

function formatAssessedDate(assessment) {
  const ts = assessment?.reportRev || assessment?.publishedAt || assessment?.updatedAt;
  if (!ts) return 'Recent';
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return 'Recent';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function currentTheme() {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement?.dataset?.theme === 'dark' ? 'dark' : 'light';
}

function availableTabs(assessment) {
  const view = assessment?.assessmentView || {};
  const reqCount = Array.isArray(view.requirements) ? view.requirements.length : 0;
  return EDITORIAL_TABS.filter((tab) => tab.id !== 'requirements' || reqCount > 0);
}

/** Bracketed mono tabs for the unified sticky report bar. */
export function editorialHeadTabsHtml(assessment, activeTab = 'summary') {
  const tabs = availableTabs(assessment);
  return `<nav class="nash-ed-nav__tabs" role="tablist" aria-label="Report views">
    ${tabs.map((tab) => {
    const selected = activeTab === tab.id;
    return `<button type="button" role="tab" class="nash-ed-nav__tab" data-ed-tab="${tab.id}" aria-selected="${selected}">
      <span class="nash-ed-nav__key">[${tab.key}]</span><span>${escapeHtml(tab.label)}</span>
    </button>`;
  }).join('')}
  </nav>`;
}

/** Theme toggle button synced with localStorage 'nash-theme'. */
export function editorialThemeToggleHtml() {
  const nextLabel = currentTheme() === 'dark' ? 'LIGHT' : 'DARK';
  return `<button type="button" class="nash-ed-nav__icon-btn nash-ed-theme-toggle" title="Toggle theme (T)">
    <span class="nash-ed-nav__key">[T]</span>
    <span class="nash-ed-theme-label">${nextLabel}</span>
  </button>`;
}

function renderCompletenessNote(assessment, view, score) {
  const missing = [];
  const hasVerdict = Boolean(assessment.verdict || view.meta?.verdict);
  const hasDims = (Array.isArray(assessment.dimensions) && assessment.dimensions.length > 0)
    || (Array.isArray(view.dimensions) && view.dimensions.length > 0);
  const hasUseCases = Array.isArray(view.useCases) && view.useCases.length > 0;
  const hasRequirements = Array.isArray(view.requirements) && view.requirements.length > 0;
  const hasGates = Array.isArray(view.verificationGates) && view.verificationGates.length > 0;

  if (!hasVerdict) missing.push('stored verdict');
  if (score === null) missing.push('fit score');
  if (!hasDims) missing.push('dimension ratings');
  if (!hasUseCases) missing.push('priority use cases');
  if (!hasGates) missing.push('decision gates');
  if (!hasRequirements && (!hasVerdict || !hasUseCases || !hasGates)) {
    missing.push('requirements matrix');
  }

  if (!missing.length) return '';

  const isUnscoredOnly = hasVerdict && missing.length === 1 && score === null;
  const badge = isUnscoredOnly ? 'Unscored' : 'Partial data';
  const copy = isUnscoredOnly
    ? 'Full v2 report — numeric fit score was not recorded for this assessment.'
    : `Older or incomplete format — missing ${missing.join(', ')}. Re-run to generate the full v2 report.`;

  return `<aside class="nash-ed-hero__notice" role="note" aria-label="Assessment completeness note">
    <span class="nash-ed-hero__notice-badge">${badge}</span>
    <span class="nash-ed-hero__notice-text">${escapeHtml(copy)}</span>
  </aside>`;
}

function renderHeroHtml(assessment, view) {
  const company = assessment.company || view.meta?.company || 'Qualification Report';
  const assessName = assessmentTitle(assessment);
  const canRename = !assessment.published;
  const score = assessmentScore(assessment);
  const verdict = assessment.verdict
    || view.meta?.verdict
    || (score !== null ? verdictForScore(score) : 'Qualitative');
  const tone = toneForPct(score);
  const solutions = Array.isArray(view.solutions) ? view.solutions : [];
  const recommended = solutions.filter((s) => solutionSelection(s) === 'recommended');
  const shortStack = recommended.map((s) => shortProductName(solutionTitle(s))).join(' · ')
    || (Array.isArray(assessment.solutions) ? assessment.solutions.join(' · ') : '')
    || 'AEM';
  const files = Array.isArray(assessment.files) ? assessment.files : [];
  const reqCount = Array.isArray(view.requirements) ? view.requirements.length : 0;
  let sourceSummary = 'Discovery inputs';
  if (files.length) {
    const fileLabel = files.length === 1 ? 'file' : 'files';
    const reqSuffix = reqCount ? ` (${reqCount} reqs)` : '';
    sourceSummary = `${files.length} source ${fileLabel}${reqSuffix}`;
  } else if (reqCount) {
    sourceSummary = `${reqCount} requirements analyzed`;
  }
  const headline = String(view.executive?.headline || '').trim();
  const rawArchHeadline = String(view.architecture?.headline || '').trim();
  const normHead = (s) => s.toLowerCase().replace(/[.!?\s]+$/g, '').trim();
  const titleAlreadyShowsHeadline = Boolean(headline)
    && normHead(headline) === normHead(assessName);
  const standfirstLead = titleAlreadyShowsHeadline ? '' : headline;
  const archHeadline = rawArchHeadline
    && normHead(rawArchHeadline) !== normHead(assessName)
    && normHead(rawArchHeadline) !== normHead(headline)
    && !normHead(headline).includes(normHead(rawArchHeadline))
    ? rawArchHeadline : '';
  const standfirstHtml = (standfirstLead || archHeadline)
    ? `<p class="nash-ed-hero__standfirst">
      ${standfirstLead ? `<strong>${escapeHtml(standfirstLead)}${/[.!?]$/.test(standfirstLead) ? '' : '.'}</strong>` : ''}
      ${archHeadline ? `${standfirstLead ? ' ' : ''}${escapeHtml(archHeadline)}` : ''}
    </p>`
    : '';
  const scoreVal = score === null ? '—' : String(score);
  const scoreSub = score === null ? 'UNSCORED' : '/100';
  const verdictMeta = score === null ? verdict : `${verdict} (${score}/100)`;
  const triage = computeDealTriage(view);

  return `<section class="nash-ed-hero" aria-label="Qualification overview">
    <div class="nash-ed-hero__badge-row">
      <div class="nash-ed-hero__tile nash-ed-hero__tile--${tone}" aria-label="${score === null ? 'Not numerically scored' : `Fit score ${score} out of 100`}">
        <span class="nash-ed-hero__tile-score">${escapeHtml(scoreVal)}</span>
        <span class="nash-ed-hero__tile-denom">${scoreSub}</span>
      </div>
      <div class="nash-ed-hero__meta">
        <div class="nash-ed-hero__meta-item">
          <div class="nash-ed-hero__meta-label">Verdict</div>
          <div class="nash-ed-hero__meta-val">
            <span class="nash-ed-hero__verdict-tag nash-ed-hero__verdict-tag--${tone}">${escapeHtml(verdictMeta)}</span>
            <span class="nash-ed-hero__posture-tag nash-ed-hero__posture-tag--${triage.posture.tone}" title="${escapeHtml(triage.posture.reason)}">${escapeHtml(triage.posture.shortLabel)} · ${escapeHtml(`${triage.confidence.evidenced}/${triage.confidence.total}`)} evidenced</span>
          </div>
        </div>
        <div class="nash-ed-hero__meta-item">
          <div class="nash-ed-hero__meta-label">Recommended stack</div>
          <div class="nash-ed-hero__meta-val"><span>${escapeHtml(shortStack)}</span></div>
        </div>
        <div class="nash-ed-hero__meta-item">
          <div class="nash-ed-hero__meta-label">Source files</div>
          <div class="nash-ed-hero__meta-val"><span>${escapeHtml(sourceSummary)}</span></div>
        </div>
        <div class="nash-ed-hero__meta-item">
          <div class="nash-ed-hero__meta-label">Assessed</div>
          <div class="nash-ed-hero__meta-val"><span>${escapeHtml(formatAssessedDate(assessment))}</span></div>
        </div>
      </div>
    </div>

    <div class="nash-ed-hero__heading">
      <h1 class="nash-ed-hero__title nash-session-assess-title">${escapeHtml(company)}</h1>
      <div class="nash-ed-hero__assessment-name">
        <span class="nash-ed-hero__assessment-label${canRename ? ' is-editable' : ''}" data-ed-assessment-name${canRename ? ' title="Click to rename assessment"' : ''}>${escapeHtml(assessName)}</span>
        ${canRename ? `<button type="button" class="nash-ed-hero__rename-btn" data-ed-rename aria-label="Rename assessment" title="Rename assessment">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 113 3L7 19l-4 1 1-4Z"/></svg>
        </button>` : ''}
      </div>
    </div>
    ${standfirstHtml}
    ${renderCompletenessNote(assessment, view, score)}
  </section>`;
}

function renderSummaryTab(assessment, view) {
  const exec = view.executive || {};
  const arch = view.architecture || {};
  const context = assessment.context || view.context || {};
  const score = assessmentScore(assessment);
  const verdict = assessment.verdict
    || view.meta?.verdict
    || (score !== null ? verdictForScore(score) : 'Qualitative');
  const solutions = Array.isArray(view.solutions) ? view.solutions : [];
  const recommended = solutions.filter((s) => solutionSelection(s) === 'recommended');
  const conditional = solutions.filter((s) => solutionSelection(s) === 'conditional');
  const conditions = Array.isArray(exec.conditions) ? exec.conditions : [];
  const challenges = splitSemi(context.challenges);
  const objectives = splitSemi(context.objectives);
  const mappings = Array.isArray(view.valueMappings) ? view.valueMappings : [];
  const publicRefs = (view.publicReferences || []).filter(
    (item) => isCustomerShareableUrl(item.url),
  );
  const customerStories = publicRefs.filter(
    (item) => referenceKind(item) === 'customer-story',
  );
  const programs = (Array.isArray(exec.programs) ? exec.programs : [])
    .filter((item) => item && (item.name || item.product));
  const formatProgramType = (type) => ({
    'free-trial': 'Free trial',
    'open-pilot': 'Open pilot',
    'vip-program': 'VIP program',
    vip: 'VIP program',
    'early-access': 'Early access',
    beta: 'Beta',
    sandbox: 'Sandbox',
  }[String(type || '').toLowerCase()] || (type ? String(type) : 'Program'));

  const normalizeProgramSources = (raw) => {
    if (!raw) return [];
    const items = Array.isArray(raw) ? raw : [raw];
    const out = [];
    items.forEach((entry) => {
      if (!entry) return;
      if (typeof entry === 'string') {
        const text = entry.trim();
        if (text) out.push({ label: text, url: isCustomerShareableUrl(text) ? text : '' });
        return;
      }
      if (typeof entry === 'object') {
        const rawUrl = String(entry.url || entry.href || entry.link || '').trim();
        const url = isCustomerShareableUrl(rawUrl) ? rawUrl : '';
        const label = String(
          entry.title || entry.name || entry.label || entry.source || entry.channel
          || rawUrl || '',
        ).trim();
        if (label || url) out.push({ label: label || url, url });
      }
    });
    return out;
  };

  const programBodyText = (p) => {
    const pick = (v) => {
      if (!v) return '';
      if (typeof v === 'string') return v.trim();
      if (Array.isArray(v)) {
        return v.map((x) => (typeof x === 'string' ? x.trim() : '')).filter(Boolean).join(' ');
      }
      return '';
    };
    const parts = [
      pick(p.eligibility),
      pick(p.availability),
      pick(p.status),
      pick(p.summary),
      pick(p.rationale),
      pick(p.relevance),
      pick(p.details),
      pick(p.description),
      pick(p.caveats),
      pick(p.notes),
      pick(p.requirements),
    ].filter(Boolean);
    return [...new Set(parts)].join(' ');
  };

  const splitNarrative = (raw) => {
    const text = String(raw || '').trim();
    if (!text) return [];
    const blocks = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    if (blocks.length > 1) return blocks;
    const sentences = text.split(/(?<=[.!?])\s+(?=[A-Z])/).map((s) => s.trim()).filter(Boolean);
    const out = [];
    for (let i = 0; i < sentences.length; i += 2) {
      out.push(sentences.slice(i, i + 2).join(' '));
    }
    return out;
  };
  const execSummary = String(exec.summary || '').trim();
  const archSummary = String(arch.summary || '').trim();
  const rationaleParagraphs = splitNarrative(execSummary || archSummary);
  if (execSummary && execSummary.length < 380 && archSummary
    && !execSummary.toLowerCase().includes(archSummary.toLowerCase().slice(0, 60))) {
    rationaleParagraphs.push(...splitNarrative(archSummary));
  }

  const hasContext = objectives.length > 0 || challenges.length > 0;
  const ensurePeriod = (s) => {
    const t = String(s || '').trim();
    if (!t) return '';
    return /[.!?]$/.test(t) ? t : `${t}.`;
  };

  const triage = computeDealTriage(view);
  const reqs = Array.isArray(view.requirements) ? view.requirements : [];
  const cmsText = String(view.meta?.cms || '').trim();
  const nextActionText = String(exec.nextAction || '').trim();
  let scopeSnapshotHtml = '';
  if (reqs.length > 0) {
    const nativeCount = reqs.filter((r) => ['Out of the box', 'Configuration', 'Covered'].includes(r.fit || r.status)).length;
    const customCount = reqs.filter((r) => ['Custom build', 'Partner or third party', 'Partially covered'].includes(r.fit || r.status)).length;
    const gapCount = reqs.filter((r) => ['Not supported', 'Not covered'].includes(r.fit || r.status)).length;
    const addOnCount = reqs.filter((r) => r.offer === 'Add-on').length;
    scopeSnapshotHtml = `<div class="nash-ed-triage__pills">
      <button type="button" class="nash-ed-triage__pill nash-ed-triage__pill--good" data-tab-jump="requirements">${nativeCount} OOTB/Config</button>
      <button type="button" class="nash-ed-triage__pill nash-ed-triage__pill--warn" data-tab-jump="requirements">${customCount} Custom/3P</button>
      ${gapCount ? `<button type="button" class="nash-ed-triage__pill nash-ed-triage__pill--risk" data-tab-jump="requirements">${gapCount} Gap</button>` : ''}
      ${addOnCount ? `<button type="button" class="nash-ed-triage__pill nash-ed-triage__pill--accent" data-tab-jump="requirements">${addOnCount} Add-on</button>` : ''}
    </div>`;
  } else {
    scopeSnapshotHtml = '<p class="nash-ed-triage__detail">Discovery / deck stage — no RFP requirement matrix attached yet.</p>';
  }

  const blockersHtml = triage.blockers.length
    ? `<ul class="nash-ed-triage__blockers">${triage.blockers.slice(0, 3).map((b) => {
      const targetTab = b.kind === 'must-gap' ? 'requirements' : 'scorecard';
      return `<li><button type="button" class="nash-ed-link" data-tab-jump="${targetTab}">${escapeHtml(b.label)}</button></li>`;
    }).join('')}${triage.blockers.length > 3 ? `<li class="nash-ed-triage__more">+${triage.blockers.length - 3} more</li>` : ''}</ul>`
    : '<p class="nash-ed-triage__ok">0 hard blockers detected (no unsupported Musts or 1/5 dims).</p>';

  const triageHtml = `
    <section class="nash-ed-triage" id="ed-triage" aria-label="60-second deal triage">
      <div class="nash-ed-triage__head">
        <span class="nash-ed-kicker">60-Second Deal Triage</span>
        <span class="nash-ed-triage__posture nash-ed-triage__posture--${triage.posture.tone}">${escapeHtml(triage.posture.label)}</span>
      </div>
      <div class="nash-ed-triage__grid">
        <div class="nash-ed-triage__cell">
          <div class="nash-ed-triage__label">Evidence confidence</div>
          <div class="nash-ed-triage__val">
            <strong>${escapeHtml(triage.confidence.level)}</strong>
            <span>${triage.confidence.evidenced} of ${triage.confidence.total} weighted dims evidenced</span>
          </div>
          <button type="button" class="nash-ed-link nash-ed-triage__jump" data-tab-jump="scorecard">Inspect scorecard →</button>
        </div>
        <div class="nash-ed-triage__cell">
          <div class="nash-ed-triage__label">Kill-switch &amp; hard blockers</div>
          ${blockersHtml}
        </div>
        <div class="nash-ed-triage__cell">
          <div class="nash-ed-triage__label">Current stack &amp; scope</div>
          ${cmsText ? `<p class="nash-ed-triage__cms"><strong>Current:</strong> ${escapeHtml(cmsText)}</p>` : ''}
          ${scopeSnapshotHtml}
        </div>
      </div>
      ${nextActionText ? `<div class="nash-ed-triage__action">
        <span class="nash-ed-triage__action-label">Next best action</span>
        <span class="nash-ed-triage__action-text">${escapeHtml(nextActionText)}</span>
      </div>` : ''}
    </section>
  `;

  const html = `
    ${triageHtml}
    <section class="nash-ed-section" id="ed-rationale">
      <span class="nash-ed-kicker">Solution Rationale &middot; ${escapeHtml(verdict)}</span>
      <h2 class="nash-ed-h2">Why Adobe is the right solution</h2>
      ${rationaleParagraphs.length
    ? rationaleParagraphs.map((p) => `<p class="nash-ed-p">${escapeHtml(p)}</p>`).join('')
    : '<p class="nash-ed-p">No solution rationale was recorded in this assessment.</p>'}

      ${recommended.length ? `<div class="nash-ed-summary-group" id="ed-stack">
        <div class="nash-ed-subhead">Why this Adobe stack</div>
        <div class="nash-ed-narrative-list">
          ${recommended.map((sol) => {
    const body = [
      sol.role ? ensurePeriod(sol.role) : '',
      sol.rationale ? ensurePeriod(sol.rationale) : '',
      sol.deployment ? ensurePeriod(sol.deployment) : '',
    ].filter(Boolean).map(escapeHtml).join(' ');
    return `<p class="nash-ed-p nash-ed-narrative-item"><strong>${escapeHtml(solutionTitle(sol))}</strong>${body ? ` — ${body}` : ''}</p>`;
  }).join('')}
        </div>
        ${conditional.length ? `<div class="nash-ed-addons-strip">
          <span class="nash-ed-addons-strip__label">Conditional add-ons</span>
          ${conditional.map((c) => `<button type="button" class="nash-ed-link" data-tab-jump="architecture" data-anchor="ed-arch-conditional">└ ${escapeHtml(solutionTitle(c))}</button>`).join('')}
        </div>` : ''}
      </div>` : ''}

      ${hasContext ? `<div class="nash-ed-summary-group nash-ed-context-cols" id="ed-challenges">
        ${objectives.length ? `<div class="nash-ed-context-col">
          <div class="nash-ed-subhead">Customer objectives</div>
          <ul class="nash-ed-plain-list">
            ${objectives.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
          </ul>
        </div>` : ''}
        ${challenges.length ? `<div class="nash-ed-context-col">
          <div class="nash-ed-subhead">Customer challenges</div>
          <ul class="nash-ed-plain-list">
            ${challenges.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
          </ul>
        </div>` : ''}
      </div>` : ''}

      ${mappings.length ? `<div class="nash-ed-summary-group" id="ed-value">
        <div class="nash-ed-subhead">Adobe value delivered</div>
        <div class="nash-ed-table-wrap">
          <table class="nash-ed-table">
            <thead>
              <tr><th>Customer need</th><th>Adobe capability</th><th>Expected outcome</th></tr>
            </thead>
            <tbody>
              ${mappings.map((m) => `<tr>
                <td><strong>${escapeHtml(String(m.customerNeed || '').trim().replace(/\.$/, ''))}</strong></td>
                <td>${escapeHtml(String(m.adobeCapability || '').trim().replace(/\.$/, ''))}</td>
                <td>${escapeHtml(ensurePeriod(m.outcome))}</td>
              </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </div>` : ''}

      <div class="nash-ed-summary-group" id="ed-references">
        <div class="nash-ed-subhead">Customer references</div>
        ${customerStories.length ? `<div class="nash-ed-stack-list">
          ${customerStories.map((r) => `<div class="nash-ed-stack-row">
            <div class="nash-ed-stack-row__left">
              <strong><a class="nash-ed-link" href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.title || 'Customer story')} &nearr;</a></strong>
              <span>Customer story</span>
            </div>
            <div class="nash-ed-stack-row__right">
              <p>${escapeHtml(r.relevance || '')}</p>
              ${r.supports ? `<p class="nash-ed-lead-note nash-ed-mt-xs">Supports: ${escapeHtml(r.supports)}</p>` : ''}
            </div>
          </div>`).join('')}
        </div>` : `<p class="nash-ed-lead-note">No verified Adobe customer stories were captured in this assessment run. Re-run qualification to pull relevant industry stories${publicRefs.length ? `, or view ${publicRefs.length} public reference${publicRefs.length === 1 ? '' : 's'} in Sources` : ''}.</p>`}
      </div>

      <div class="nash-ed-summary-group" id="ed-programs">
        <div class="nash-ed-subhead">Trials, open pilots &amp; VIP programs</div>
        ${programs.length ? `<div class="nash-ed-table-wrap">
          <table class="nash-ed-table">
            <thead>
              <tr><th>Program</th><th>Product &amp; type</th><th>Eligibility &amp; caveats</th></tr>
            </thead>
            <tbody>
              ${programs.map((p) => {
    const sources = normalizeProgramSources(p.source || p.sources || p.url || p.link);
    const primaryLink = sources.find((s) => s.url)?.url || '';
    const nameText = escapeHtml(p.name || p.product);
    const titleHtml = primaryLink
      ? `<a class="nash-ed-program-link" href="${escapeHtml(primaryLink)}" target="_blank" rel="noopener noreferrer">${nameText} &nearr;</a>`
      : nameText;
    const productType = [p.product, formatProgramType(p.type || p.programType || p.category)]
      .filter(Boolean).join(' · ');
    const body = programBodyText(p);
    return `<tr>
                <td><strong>${titleHtml}</strong></td>
                <td>${escapeHtml(productType)}</td>
                <td>${escapeHtml(body)}</td>
              </tr>`;
  }).join('')}
            </tbody>
          </table>
        </div>
        <p class="nash-ed-programs-footnote">Availability and eligibility change frequently — always verify with the relevant Adobe product team before offering any trial, pilot, or VIP program to the customer.</p>` : '<p class="nash-ed-lead-note">No active Adobe trials, open pilots, or VIP programs were verified in this run. Check internal Adobe channels or re-run to refresh current program availability.</p>'}
      </div>

      ${exec.nextAction ? `<div class="nash-ed-callout">
        <span class="nash-ed-callout__label">Next best action · ${escapeHtml(verdict)}</span>
        <p>${escapeHtml(exec.nextAction)}</p>
      </div>` : ''}
    </section>

    ${conditions.length ? `<section class="nash-ed-section" id="ed-conditions">
      <span class="nash-ed-kicker">Deal Gates</span>
      <h2 class="nash-ed-h2">Conditions to clear before committing</h2>
      <ol class="nash-ed-num-list">
        ${conditions.map((item, i) => `<li>
          <span class="nash-ed-num-list__idx">${String(i + 1).padStart(2, '0')}</span>
          <span>${escapeHtml(item)}</span>
        </li>`).join('')}
      </ol>
    </section>` : ''}
  `;

  const tree = [
    { id: 'ed-triage', label: 'Deal triage' },
    { id: 'ed-rationale', label: 'Verdict & rationale' },
    ...(recommended.length ? [{ id: 'ed-stack', label: 'Why this stack', val: String(recommended.length) }] : []),
    ...(hasContext ? [{ id: 'ed-challenges', label: 'Objectives & challenges' }] : []),
    ...(mappings.length ? [{ id: 'ed-value', label: 'Adobe value', val: String(mappings.length) }] : []),
    { id: 'ed-references', label: 'Customer references', ...(customerStories.length ? { val: String(customerStories.length) } : {}) },
    { id: 'ed-programs', label: 'Trials, pilots & VIP', ...(programs.length ? { val: String(programs.length) } : {}) },
    ...(conditions.length ? [{ id: 'ed-conditions', label: 'Conditions to clear', val: String(conditions.length) }] : []),
  ];

  return { html, tree };
}

function renderScorecardTab(assessment, view, unevidenced) {
  const dims = assessment.dimensions || view.dimensions || [];
  const details = view.dimensionDetails || [];
  const confList = assessment.confidence || view.confidence || [];

  const seen = new Set();
  const discovery = [];
  const pushQuestion = (text, dim) => {
    const clean = String(text || '').trim();
    if (!clean || /^none\b/i.test(clean)) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    discovery.push({ dim: dim || 'Discovery', text: clean });
  };
  details.forEach((d) => {
    (d.unknowns || []).forEach((u) => pushQuestion(u, d.name || d.dimension));
  });
  confList.forEach((c) => {
    if (c.scoreChanger) pushQuestion(c.scoreChanger, c.dimension);
  });

  const rows = dims.map((dim, idx) => {
    const pct = dimPct(dim);
    const dimLower = dim.dimension?.toLowerCase();
    const detail = details.find(
      (d) => (d.name || d.dimension)?.toLowerCase() === dimLower,
    ) || {};
    const conf = confList.find((c) => c.dimension?.toLowerCase() === dimLower) || {};
    const isUpside = !dim.max;
    const scoreText = isUpside && Number.isInteger(dim.rating)
      ? `${dim.rating}/5`
      : `${dim.scored ?? '—'}/${dim.max ?? '—'}`;
    let subText = pct === null ? '—' : `${pct}%`;
    if (isUpside) subText = 'upside';
    const assumed = unevidenced.has(dim.dimension);
    const slug = `ed-dim-${idx}`;
    const criteria = Array.isArray(detail.criteria) ? detail.criteria : [];
    const unknowns = Array.isArray(detail.unknowns) && detail.unknowns.length
      ? detail.unknowns
      : splitSemi(conf.unknowns);

    return `<details class="nash-ed-disclosure" id="${slug}" data-dim-name="${escapeHtml(dim.dimension)}"${idx === 0 ? ' open' : ''}>
      <summary>
        <span class="nash-ed-score-name">
          ${escapeHtml(dim.dimension)}
          ${assumed ? '<span class="nash-ed-tag nash-ed-tag--warn">assumed</span>' : ''}
        </span>
        ${asciiBar(pct, 16)}
        <span class="nash-ed-score-num">${escapeHtml(scoreText)}<small>${escapeHtml(subText)}</small></span>
        <span class="nash-ed-disclosure__chev" aria-hidden="true">&rsaquo;</span>
      </summary>
      <div class="nash-ed-disclosure__body">
        ${detail.takeaway ? `<p class="nash-ed-p"><strong>${escapeHtml(detail.takeaway)}</strong></p>` : ''}
        ${detail.scoreRationale ? `<p class="nash-ed-disclosure__rationale">${escapeHtml(detail.scoreRationale)}</p>` : ''}
        ${criteria.length ? `<ul class="nash-ed-criteria-list">
          ${criteria.map((c) => {
    const good = c.status === 'supported' || c.status === 'met';
    return `<li>
            <div class="nash-ed-criteria-head">
              <strong>${escapeHtml(c.criterion || '')}</strong>
              <span class="nash-ed-tag ${good ? 'nash-ed-tag--good' : 'nash-ed-tag--warn'}">${escapeHtml(c.status || '')}</span>
            </div>
            <div>${escapeHtml(c.rationale || c.explanation || '')} ${refButtons(c.evidenceRefs, 'evidence')}</div>
          </li>`;
  }).join('')}
        </ul>` : ''}
        ${unknowns.length ? `<h4 class="nash-ed-kicker">Open customer unknowns</h4>
        <ul class="nash-ed-bullet-list">${unknowns.map((u) => `<li>${escapeHtml(u)}</li>`).join('')}</ul>` : ''}
        ${conf.scoreChanger ? `<p class="nash-ed-lead-note nash-ed-mt-sm"><strong>What moves this score:</strong> ${escapeHtml(conf.scoreChanger)}</p>` : ''}
        ${(detail.evidenceRefs?.length || detail.gateRefs?.length) ? `<div class="nash-ed-lead-note nash-ed-mt-xs">
          ${detail.evidenceRefs?.length ? `Sources: ${refButtons(detail.evidenceRefs, 'evidence')}` : ''}
          ${detail.gateRefs?.length ? ` &nbsp; Gates: ${refButtons(detail.gateRefs, 'gate')}` : ''}
        </div>` : ''}
      </div>
    </details>`;
  }).join('');

  const html = `
    <section class="nash-ed-section" id="ed-sc-dimensions">
      <span class="nash-ed-kicker">Scoring Rubric</span>
      <h2 class="nash-ed-h2">Dimension-by-dimension evidence</h2>
      <div>${rows}</div>
    </section>

    ${discovery.length ? `<section class="nash-ed-section" id="ed-sc-discovery">
      <span class="nash-ed-kicker">Score Movers</span>
      <h2 class="nash-ed-h2">Discovery questions to validate next</h2>
      <ol class="nash-ed-num-list">
        ${discovery.slice(0, 10).map((q, i) => `<li>
          <span class="nash-ed-num-list__idx">${String(i + 1).padStart(2, '0')}</span>
          <span><strong class="nash-ed-ink">${escapeHtml(q.dim)}:</strong> ${escapeHtml(q.text)}</span>
        </li>`).join('')}
      </ol>
    </section>` : ''}
  `;

  const tree = [
    ...dims.map((d, i) => ({
      id: `ed-dim-${i}`,
      label: d.dimension,
      val: d.max ? `${dimPct(d) ?? '—'}%` : `${d.rating ?? '—'}/5`,
    })),
    ...(discovery.length ? [{ id: 'ed-sc-discovery', label: 'Discovery questions', val: String(Math.min(10, discovery.length)) }] : []),
  ];

  return { html, tree };
}

function renderArchitectureTab(view, archDiagramHtml = '') {
  const arch = view.architecture || {};
  const solutions = Array.isArray(view.solutions) ? view.solutions : [];
  const bySel = (sel) => solutions.filter((s) => solutionSelection(s) === sel);
  const table = (items) => `<div class="nash-ed-table-wrap"><table class="nash-ed-table">
    <thead><tr><th>Component</th><th>Role &amp; delivery</th><th>Rationale &amp; dependencies</th></tr></thead>
    <tbody>${items.map((s) => {
    const reqs = s.requirements || s.requirementIds || [];
    const deps = Array.isArray(s.dependencies) ? s.dependencies : [];
    return `<tr>
      <td><strong>${escapeHtml(solutionTitle(s))}</strong><small>${escapeHtml(solutionSelection(s))}</small></td>
      <td>${escapeHtml(s.role || '')}${s.deployment ? `<small>${escapeHtml(s.deployment)}</small>` : ''}</td>
      <td>${escapeHtml(s.rationale || '')}
        ${deps.length ? `<small>Depends on: ${escapeHtml(deps.join('; '))}</small>` : ''}
        ${reqs.length ? `<small>Reqs: ${escapeHtml(reqs.slice(0, 8).join(', '))}${reqs.length > 8 ? '…' : ''}</small>` : ''}
      </td>
    </tr>`;
  }).join('')}</tbody>
  </table></div>`;

  const recommended = bySel('recommended');
  const conditional = bySel('conditional');
  const external = bySel('external');
  const excluded = solutions.filter((s) => ['excluded', 'alternative'].includes(solutionSelection(s)));
  const legacy = Array.isArray(arch.legacyExceptions) ? arch.legacyExceptions : [];
  const delivery = Array.isArray(view.deliveryPath) ? view.deliveryPath : [];
  const aiDetail = (view.dimensionDetails || []).find(
    (d) => /ai\s*&\s*agentic/i.test(d.name || d.dimension || ''),
  );
  const aiCriteria = Array.isArray(aiDetail?.criteria) ? aiDetail.criteria : [];
  const hasAiArch = Boolean(
    aiDetail && (aiDetail.takeaway || aiDetail.scoreRationale || aiCriteria.length),
  );

  const splitArchParagraphs = (raw) => {
    const text = String(raw || '').trim();
    if (!text) return [];
    const blocks = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    if (blocks.length > 1) return blocks;
    return [text];
  };
  const archParagraphs = (() => {
    const sum = String(arch.summary || '').trim();
    const rec = String(arch.recommendation || '').trim();
    if (!sum && !rec) return [];
    if (!sum) return splitArchParagraphs(rec);
    if (!rec) return splitArchParagraphs(sum);
    const tokens = (s) => new Set(
      s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter((w) => w.length >= 4),
    );
    const a = tokens(sum);
    const b = tokens(rec);
    const shared = [...a].filter((w) => b.has(w)).length;
    const minSize = Math.min(a.size, b.size) || 1;
    if (shared / minSize >= 0.35) return splitArchParagraphs(rec.length >= sum.length ? rec : sum);
    return [...splitArchParagraphs(sum), ...splitArchParagraphs(rec)];
  })();

  const layeredDiagramHtml = renderArchDiagramHtml(view) || archDiagramHtml || '';

  const html = `
    <section class="nash-ed-section" id="ed-arch-rec">
      <span class="nash-ed-kicker">Architecture · Recommendation</span>
      <h2 class="nash-ed-h2">${escapeHtml(arch.headline || 'Target architecture')}</h2>
      ${archParagraphs.map((p) => `<p class="nash-ed-p">${escapeHtml(p)}</p>`).join('')}
      ${layeredDiagramHtml}
    </section>

    ${recommended.length ? `<section class="nash-ed-section" id="ed-arch-recommended">
      <span class="nash-ed-kicker">Core Selection</span>
      <h2 class="nash-ed-h2">Recommended Adobe components</h2>
      ${table(recommended)}
    </section>` : ''}

    ${conditional.length ? `<section class="nash-ed-section" id="ed-arch-conditional">
      <span class="nash-ed-kicker">Optional / Scope-Dependent</span>
      <h2 class="nash-ed-h2">Conditional components</h2>
      ${table(conditional)}
    </section>` : ''}

    ${hasAiArch ? `<section class="nash-ed-section" id="ed-arch-ai">
      <span class="nash-ed-kicker">AI, Agents &amp; Coworker</span>
      <h2 class="nash-ed-h2">Native AI, Coworker &amp; MCP capabilities</h2>
      ${aiDetail.takeaway ? `<p class="nash-ed-p"><strong>${escapeHtml(aiDetail.takeaway)}</strong></p>` : ''}
      ${aiDetail.scoreRationale ? `<p class="nash-ed-p">${escapeHtml(aiDetail.scoreRationale)}</p>` : ''}
      ${aiCriteria.length ? `<div class="nash-ed-table-wrap"><table class="nash-ed-table">
        <thead><tr><th>Capability area</th><th>Status</th><th>Application &amp; governance</th></tr></thead>
        <tbody>${aiCriteria.map((c) => {
    const good = c.status === 'supported' || c.status === 'met';
    return `<tr>
          <td><strong>${escapeHtml(c.criterion || '')}</strong></td>
          <td><span class="nash-ed-tag ${good ? 'nash-ed-tag--good' : 'nash-ed-tag--warn'}">${escapeHtml(c.status || '')}</span></td>
          <td>${escapeHtml(c.rationale || c.explanation || '')} ${refButtons(c.evidenceRefs, 'evidence')}</td>
        </tr>`;
  }).join('')}</tbody>
      </table></div>` : ''}
    </section>` : ''}

    ${(view.architectureBoundary || external.length) ? `<section class="nash-ed-section" id="ed-arch-boundary">
      <span class="nash-ed-kicker">Responsibility Split</span>
      <h2 class="nash-ed-h2">Architecture boundaries &amp; customer-owned systems</h2>
      ${view.architectureBoundary ? `<p class="nash-ed-p">${escapeHtml(view.architectureBoundary)}</p>` : ''}
      ${external.length ? table(external) : ''}
    </section>` : ''}

    ${legacy.length ? `<section class="nash-ed-section" id="ed-arch-legacy">
      <span class="nash-ed-kicker">Deployment Exceptions</span>
      <h2 class="nash-ed-h2">Legacy deployment exceptions</h2>
      <ul class="nash-ed-bullet-list">
        ${legacy.map((item) => `<li>${escapeHtml(typeof item === 'string' ? item : `${item.product || item.title || ''}: ${item.rationale || item.reason || ''}`)}</li>`).join('')}
      </ul>
    </section>` : ''}

    ${delivery.length ? `<section class="nash-ed-section" id="ed-arch-delivery">
      <span class="nash-ed-kicker">Phased Rollout</span>
      <h2 class="nash-ed-h2">Crawl, Walk, Run delivery path</h2>
      <div class="nash-ed-stack-list">
        ${delivery.map((d) => `<div class="nash-ed-stack-row">
          <div class="nash-ed-stack-row__left">
            <strong>${escapeHtml(d.phase || 'Phase')}</strong>
            <span>${escapeHtml(d.entryGate || '')}</span>
          </div>
          <div class="nash-ed-stack-row__right">
            ${d.objective ? `<p>${escapeHtml(d.objective)}</p>` : ''}
            ${(d.work || []).length ? `<ul class="nash-ed-bullet-list nash-ed-mt-xs">${d.work.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>` : ''}
            ${d.exitGate ? `<small>Exit gate: ${escapeHtml(d.exitGate)}</small>` : ''}
          </div>
        </div>`).join('')}
      </div>
    </section>` : ''}

    ${excluded.length ? `<section class="nash-ed-section" id="ed-arch-excluded">
      <span class="nash-ed-kicker">Not Selected</span>
      <h2 class="nash-ed-h2">Alternatives &amp; excluded approaches</h2>
      ${table(excluded)}
    </section>` : ''}
  `;

  const tree = [
    { id: 'ed-arch-rec', label: 'Recommendation' },
    ...(recommended.length ? [{ id: 'ed-arch-recommended', label: 'Recommended stack', val: String(recommended.length) }] : []),
    ...(conditional.length ? [{ id: 'ed-arch-conditional', label: 'Conditional add-ons', val: String(conditional.length) }] : []),
    ...(hasAiArch ? [{ id: 'ed-arch-ai', label: 'AI, Coworker & MCP' }] : []),
    ...((view.architectureBoundary || external.length) ? [{ id: 'ed-arch-boundary', label: 'Customer boundaries' }] : []),
    ...(delivery.length ? [{ id: 'ed-arch-delivery', label: 'Delivery path', val: String(delivery.length) }] : []),
    ...(excluded.length ? [{ id: 'ed-arch-excluded', label: 'Excluded approaches', val: String(excluded.length) }] : []),
  ];

  return { html, tree };
}

function renderUseCasesTab(view) {
  const cases = Array.isArray(view.useCases) ? view.useCases : [];
  const aiDetail = (view.dimensionDetails || []).find(
    (d) => /ai\s*&\s*agentic/i.test(d.name || d.dimension || ''),
  );
  const aiWorkflowCriteria = (aiDetail?.criteria || []).filter(
    (c) => /coworker|mcp|agent|native/i.test(c.criterion || ''),
  );
  const html = `
    <section class="nash-ed-section" id="ed-uc-intro">
      <span class="nash-ed-kicker">Customer Value &amp; Proof</span>
      <h2 class="nash-ed-h2">Priority use cases &amp; demo storyline</h2>
      <p class="nash-ed-p">Each use case links the proposed Adobe stack to a concrete buyer workflow, acceptance proof, and prerequisites before production rollout.</p>
      ${cases.length ? cases.map((uc, idx) => {
    const title = uc.name || uc.title || `Use case ${idx + 1}`;
    const products = Array.isArray(uc.products) ? uc.products : (uc.solutions || []);
    const prereqs = Array.isArray(uc.prerequisites) ? uc.prerequisites : [];
    const agent = String(uc.aiCoworker || uc.agent || '').trim();
    const hasAgent = agent && !/^(none|n\/a|not required|not applicable)$/i.test(agent);
    return `<article class="nash-ed-use-case" id="ed-uc-${idx}">
        <div class="nash-ed-use-case__meta">
          <span>${String(idx + 1).padStart(2, '0')}</span>
          <span class="nash-ed-tag ${uc.priority === 'Core' ? 'nash-ed-tag--accent' : ''}">${escapeHtml(uc.priority || 'Priority')}</span>
          ${refButtons(uc.evidenceRefs, 'evidence')}
        </div>
        <h3>${escapeHtml(title)}</h3>
        <dl class="nash-ed-kv-grid">
          ${uc.persona ? `<dt>Persona</dt><dd>${escapeHtml(uc.persona)}</dd>` : ''}
          ${uc.journey ? `<dt>Journey</dt><dd>${escapeHtml(uc.journey)}</dd>` : ''}
          ${uc.outcome ? `<dt>Outcome</dt><dd>${escapeHtml(uc.outcome)}</dd>` : ''}
          ${uc.proof ? `<dt>Demo proof</dt><dd>${escapeHtml(uc.proof)}</dd>` : ''}
          ${products.length ? `<dt>Products</dt><dd>${escapeHtml(products.join(' · '))}</dd>` : ''}
          ${hasAgent ? `<dt>AI &amp; Coworker</dt><dd>${escapeHtml(agent)}</dd>` : ''}
          ${prereqs.length ? `<dt>Prerequisites</dt><dd><ul class="nash-ed-bullet-list">${prereqs.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}</ul></dd>` : ''}
        </dl>
      </article>`;
  }).join('') : '<p class="nash-ed-lead-note">No priority use cases were captured in this assessment.</p>'}
    </section>

    ${aiWorkflowCriteria.length ? `<section class="nash-ed-section" id="ed-uc-coworker">
      <span class="nash-ed-kicker">AI &amp; Agentic Workflows</span>
      <h2 class="nash-ed-h2">How Coworker, MCP &amp; AI change day-to-day work</h2>
      <div class="nash-ed-table-wrap"><table class="nash-ed-table">
        <thead><tr><th>AI capability</th><th>Readiness</th><th>Workflow impact for this customer</th></tr></thead>
        <tbody>${aiWorkflowCriteria.map((c) => {
    const good = c.status === 'supported' || c.status === 'met';
    return `<tr>
          <td><strong>${escapeHtml(c.criterion || '')}</strong></td>
          <td><span class="nash-ed-tag ${good ? 'nash-ed-tag--good' : 'nash-ed-tag--warn'}">${escapeHtml(c.status || '')}</span></td>
          <td>${escapeHtml(c.rationale || c.explanation || '')} ${refButtons(c.evidenceRefs, 'evidence')}</td>
        </tr>`;
  }).join('')}</tbody>
      </table></div>
    </section>` : ''}
  `;

  const tree = [
    ...cases.map((uc, idx) => {
      const name = uc.name || uc.title || `Use case ${idx + 1}`;
      return {
        id: `ed-uc-${idx}`,
        label: name.length > 30 ? `${name.slice(0, 29)}…` : name,
        val: uc.priority || '',
      };
    }),
    ...(aiWorkflowCriteria.length ? [{ id: 'ed-uc-coworker', label: 'Coworker & MCP upside' }] : []),
  ];

  return { html, tree: tree.length ? tree : [{ id: 'ed-uc-intro', label: 'Use cases' }] };
}

function renderCompetitionTab(view) {
  const competitors = Array.isArray(view.competitors) ? view.competitors : [];

  const html = `
    <section class="nash-ed-section" id="ed-comp-landscape">
      <span class="nash-ed-kicker">Competitive Landscape</span>
      <h2 class="nash-ed-h2">Named vendors &amp; positioning</h2>
      ${competitors.length ? `<div class="nash-ed-table-wrap"><table class="nash-ed-table">
        <thead><tr><th>Vendor</th><th>Where Adobe wins</th><th>Watch out &amp; proof</th></tr></thead>
        <tbody>${competitors.map((c) => `<tr>
          <td><strong>${escapeHtml(c.name || '')}</strong><small>${escapeHtml(c.status || '')}</small></td>
          <td>${escapeHtml(c.win || '')}</td>
          <td>${escapeHtml(c.lose || '')}${c.proof ? `<small>Proof: ${escapeHtml(c.proof)}</small>` : ''}</td>
        </tr>`).join('')}</tbody>
      </table></div>` : '<p class="nash-ed-lead-note">No named competitors were captured in this assessment.</p>'}
    </section>
  `;

  const tree = [
    { id: 'ed-comp-landscape', label: 'Competitors', val: String(competitors.length) },
  ];

  return { html, tree };
}

function fitTone(fit) {
  if (fit === 'Out of the box' || fit === 'Covered') return 'nash-ed-tag--good';
  if (fit === 'Configuration') return '';
  if (fit === 'Custom build' || fit === 'Partially covered') return 'nash-ed-tag--warn';
  return 'nash-ed-tag--accent';
}

function fitCategoryKey(fit) {
  const s = String(fit || '').toLowerCase();
  if (s === 'out of the box' || s === 'covered') return 'ootb';
  if (s === 'configuration') return 'config';
  if (s === 'custom build' || s === 'partially covered') return 'custom';
  if (s.includes('partner') || s.includes('third party')) return 'partner';
  if (s.includes('clarification') || s.includes('tbd') || s.includes('pending')) return 'clarify';
  if (s.includes('not supported') || s.includes('not covered') || s.includes('gap')) return 'unsupported';
  return 'other';
}

function renderReqSummaryHtml(reqs, counts, categories) {
  const total = reqs.length;
  if (!total || !categories.length) return '';

  const ootbCount = (counts['Out of the box'] || 0) + (counts.Covered || 0);
  const configCount = counts.Configuration || 0;
  const nativeCount = ootbCount + configCount;
  const nativePct = Math.round((nativeCount / total) * 100);
  const headline = nativeCount > 0
    ? `<span class="nash-ed-req-summary__hero"><strong>${nativePct}%</strong> native fit</span><span class="nash-ed-req-summary__sub">${nativeCount} of ${total} out of the box or configuration</span>`
    : `<span class="nash-ed-req-summary__hero">Fit distribution</span><span class="nash-ed-req-summary__sub">${total} requirements assessed</span>`;

  const barSegments = categories.map((cat) => {
    const count = counts[cat] || 0;
    const pct = Math.round((count / total) * 100);
    const key = fitCategoryKey(cat);
    return `<button type="button" class="nash-ed-req-bar__seg nash-ed-req-bar__seg--${key}" data-req-filter="${escapeHtml(cat)}" style="flex-grow:${count}" title="${escapeHtml(`${cat}: ${count} (${pct}%)`)}" aria-label="${escapeHtml(`Filter by ${cat}: ${count} requirements, ${pct}%`)}"></button>`;
  }).join('');

  const statCards = categories.map((cat) => {
    const count = counts[cat] || 0;
    const pct = Math.round((count / total) * 100);
    const exactPct = (count / total) * 100;
    const pctLabel = count > 0 && pct === 0 ? '<1%' : `${pct}%`;
    const key = fitCategoryKey(cat);
    return `<button type="button" class="nash-ed-req-stat nash-ed-req-stat--${key}" data-req-filter="${escapeHtml(cat)}" aria-pressed="false">
      <span class="nash-ed-req-stat__head">
        <span class="nash-ed-req-stat__dot" aria-hidden="true"></span>
        <span class="nash-ed-req-stat__label">${escapeHtml(cat)}</span>
      </span>
      <span class="nash-ed-req-stat__nums">
        <strong class="nash-ed-req-stat__pct">${pctLabel}</strong>
        <span class="nash-ed-req-stat__count">${count}</span>
      </span>
      <span class="nash-ed-req-stat__track" aria-hidden="true"><span class="nash-ed-req-stat__fill" style="width:${exactPct.toFixed(1)}%"></span></span>
    </button>`;
  }).join('');

  return `<div class="nash-ed-req-summary" aria-label="Requirements fit breakdown">
    <div class="nash-ed-req-summary__head">${headline}</div>
    <div class="nash-ed-req-bar" role="group" aria-label="Proportional fit bar">${barSegments}</div>
    <div class="nash-ed-req-stats">${statCards}</div>
  </div>`;
}

function offerTone(offer) {
  const s = String(offer || '').toLowerCase();
  if (s === 'included') return 'nash-ed-offer--included';
  if (s === 'add-on') return 'nash-ed-offer--addon';
  if (s === 'not included') return 'nash-ed-offer--excluded';
  return 'nash-ed-offer--unknown';
}

function renderReqRowHtml(r) {
  const fit = r.fit || r.status || '';
  const offer = String(r.offer || '').trim();
  const scope = classifyReqScope(r);
  const customKind = classifyCustomKind(r);
  const refs = (r.evidenceRefs || []).filter((e) => /^E\d+$/i.test(e));
  const hay = `${r.id || ''} ${r.category || ''} ${r.requirement || ''} ${r.response || ''} ${r.solution || ''} ${offer} ${customKind}`.toLowerCase();
  return `<tr data-req-fit="${escapeHtml(fit)}" data-req-offer="${escapeHtml(offer)}" data-req-scope="${escapeHtml(scope)}" data-req-custom="${escapeHtml(customKind)}" data-req-id="${escapeHtml(r.id || '')}" data-req-priority="${escapeHtml(r.priority || '')}" data-req-category="${escapeHtml(r.category || '')}" data-req-solution="${escapeHtml(r.solution || '')}" data-req-search="${escapeHtml(hay)}">
    <td><strong>${escapeHtml(r.id || '—')}</strong><small>${escapeHtml(r.priority || '')}</small></td>
    <td>${escapeHtml(r.requirement || '')}</td>
    <td>
      <span class="nash-ed-tag ${fitTone(fit)}">${escapeHtml(fit)}</span>
      ${offer ? `<span class="nash-ed-offer ${offerTone(offer)}">${escapeHtml(offer)}</span>` : ''}
      ${customKind ? `<span class="nash-ed-custom-kind">${escapeHtml(customKind)}</span>` : ''}
    </td>
    <td>${escapeHtml(r.response || '')}
      ${r.caveat ? `<small>Caveat: ${escapeHtml(r.caveat)}</small>` : ''}
      ${refs.length ? `<small>${refButtons(refs, 'evidence')}</small>` : ''}
    </td>
  </tr>`;
}

function renderRequirementsTab(view) {
  const reqs = Array.isArray(view.requirements) ? view.requirements : [];
  const counts = reqs.reduce((acc, r) => {
    const k = r.fit || r.status || 'Other';
    acc[k] = (acc[k] || 0) + 1;
    return acc;
  }, {});
  const scopeCounts = reqs.reduce((acc, r) => {
    const s = classifyReqScope(r);
    acc[s] = (acc[s] || 0) + 1;
    return acc;
  }, { product: 0, governance: 0 });
  const addOnCount = reqs.filter((r) => r.offer === 'Add-on').length;
  const extraFits = Object.keys(counts).filter((k) => !FIT_FILTERS.includes(k));
  const filters = [...FIT_FILTERS, ...extraFits].filter((f) => f === 'all' || counts[f]);
  const categories = filters.filter((f) => f !== 'all');
  const hasBothScopes = scopeCounts.product > 0 && scopeCounts.governance > 0;

  const html = `
    <section class="nash-ed-section" id="ed-req-matrix">
      <div class="nash-ed-req-head-row">
        <div>
          <span class="nash-ed-kicker">RFP / RFI Traceability</span>
          <h2 class="nash-ed-h2">Requirements matrix (${reqs.length})</h2>
        </div>
        ${reqs.length ? '<button type="button" class="nash-ed-req-export" id="reqExportCsv">Export CSV</button>' : ''}
      </div>
      ${renderReqSummaryHtml(reqs, counts, categories)}
      <div class="nash-ed-req-controls">
        ${hasBothScopes ? `<div class="nash-ed-req-scopes" role="group" aria-label="Requirement scope filter">
          <button type="button" class="nash-ed-req-scope is-active" data-req-scope-filter="all" aria-pressed="true">All (${reqs.length})</button>
          <button type="button" class="nash-ed-req-scope" data-req-scope-filter="product" aria-pressed="false">Product &amp; Tech (${scopeCounts.product})</button>
          <button type="button" class="nash-ed-req-scope" data-req-scope-filter="governance" aria-pressed="false">Legal, Security &amp; SLA (${scopeCounts.governance})</button>
        </div>` : ''}
        <div class="nash-ed-req-search-wrap">
          <span class="nash-ed-req-prompt" aria-hidden="true">&gt;</span>
          <input type="search" class="nash-ed-req-search" id="reqSearchInput" placeholder="Filter ${reqs.length} requirements by ID, topic, offer, or response…" aria-label="Filter requirements">
        </div>
        <div class="nash-ed-req-filters">
          ${filters.map((f) => {
    const label = f === 'all' ? `All (${reqs.length})` : `${f} (${counts[f] || 0})`;
    return `<button type="button" class="nash-ed-req-chip${f === 'all' ? ' is-active' : ''}" data-req-filter="${escapeHtml(f)}">${escapeHtml(label)}</button>`;
  }).join('')}
          ${addOnCount ? `<button type="button" class="nash-ed-req-chip nash-ed-req-chip--addon" data-req-addon-filter aria-pressed="false">Add-on (${addOnCount})</button>` : ''}
          <span class="nash-ed-req-count" id="reqVisibleCount">${reqs.length} shown</span>
        </div>
      </div>

      <div class="nash-ed-table-wrap"><table class="nash-ed-table nash-ed-table--reqs">
        <thead><tr><th>ID</th><th>Requirement</th><th>Fit &amp; Offer</th><th>Assessment response</th></tr></thead>
        <tbody id="reqTableBody">${reqs.map(renderReqRowHtml).join('')}</tbody>
      </table></div>
    </section>
  `;

  return {
    html,
    tree: [{ id: 'ed-req-matrix', label: 'All requirements', val: String(reqs.length) }],
  };
}

function renderSourcesTab(assessment, view) {
  const gates = Array.isArray(view.verificationGates) ? view.verificationGates : [];
  const evidence = assessment.evidence || view.evidence || [];
  const refs = (view.publicReferences || []).filter((item) => isCustomerShareableUrl(item.url));

  const html = `
    ${gates.length ? `<section class="nash-ed-section" id="ed-src-gates">
      <span class="nash-ed-kicker">Verification Gates</span>
      <h2 class="nash-ed-h2">Acceptance gates to close (${gates.length})</h2>
      <div class="nash-ed-table-wrap"><table class="nash-ed-table nash-ed-table--sources">
        <thead><tr><th>Gate</th><th>Owner</th><th>Acceptance criteria</th></tr></thead>
        <tbody>${gates.map((g) => `<tr id="ed-gate-${escapeHtml(g.id)}" data-gate-id="${escapeHtml(g.id)}" tabindex="-1">
          <td><strong>${escapeHtml(g.id)}</strong><small class="nash-ed-tag nash-ed-tag--warn">${escapeHtml(g.status || 'open')}</small></td>
          <td><strong>${escapeHtml(g.title || '')}</strong><small>${escapeHtml(g.owner || '')}</small></td>
          <td>${escapeHtml(g.acceptance || '')}
            ${(g.evidenceRefs || []).length ? `<small>Sources: ${refButtons(g.evidenceRefs, 'evidence')}</small>` : ''}
          </td>
        </tr>`).join('')}</tbody>
      </table></div>
    </section>` : ''}

    <section class="nash-ed-section" id="ed-src-evidence">
      <span class="nash-ed-kicker">Evidence Register</span>
      <h2 class="nash-ed-h2">Cited sources (${evidence.length})</h2>
      ${evidence.length ? `<div class="nash-ed-table-wrap"><table class="nash-ed-table nash-ed-table--sources">
        <thead><tr><th>ID</th><th>Source &amp; locator</th><th>Claim</th></tr></thead>
        <tbody>${evidence.map((e) => `<tr id="ed-ev-${escapeHtml(e.id)}" data-evidence-id="${escapeHtml(e.id)}" tabindex="-1">
          <td><strong>${escapeHtml(e.id)}</strong><small>${escapeHtml(e.type || '')}</small></td>
          <td><strong>${escapeHtml(e.source || '')}</strong><small>${escapeHtml(e.locator || '')}</small></td>
          <td>${escapeHtml(e.claim || '')}</td>
        </tr>`).join('')}</tbody>
      </table></div>` : '<p class="nash-ed-lead-note">No evidence records were captured in this assessment.</p>'}
    </section>

    ${refs.length ? `<section class="nash-ed-section" id="ed-src-refs">
      <span class="nash-ed-kicker">Public &amp; Shareable</span>
      <h2 class="nash-ed-h2">Public references (${refs.length})</h2>
      <div class="nash-ed-stack-list">
        ${refs.map((r) => `<div class="nash-ed-stack-row">
          <div class="nash-ed-stack-row__left">
            <strong><a class="nash-ed-link" href="${escapeHtml(r.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(r.title || 'Public reference')} &nearr;</a></strong>
            <span>${escapeHtml(r.kind || 'Reference')}</span>
          </div>
          <div class="nash-ed-stack-row__right">
            <p>${escapeHtml(r.relevance || '')}</p>
            ${r.supports ? `<p class="nash-ed-lead-note nash-ed-mt-xs">Supports: ${escapeHtml(r.supports)}</p>` : ''}
          </div>
        </div>`).join('')}
      </div>
    </section>` : ''}
  `;

  const tree = [
    ...(gates.length ? [{ id: 'ed-src-gates', label: 'Verification gates', val: String(gates.length) }] : []),
    { id: 'ed-src-evidence', label: 'Evidence register', val: String(evidence.length) },
    ...(refs.length ? [{ id: 'ed-src-refs', label: 'Public references', val: String(refs.length) }] : []),
  ];

  return { html, tree };
}

function renderTreeLinksHtml(treeItems) {
  return treeItems.map((item, idx) => `<a class="nash-ed-rail__link${idx === 0 ? ' is-active' : ''}" href="#${escapeHtml(item.id)}" data-tree-target="${escapeHtml(item.id)}">
    <span class="nash-ed-rail__link-main"><span class="br">└</span><span>${escapeHtml(item.label)}</span></span>
    ${item.val ? `<span class="nash-ed-rail__link-val">${escapeHtml(item.val)}</span>` : ''}
  </a>`).join('');
}

/**
 * Renders the full Claude-style editorial qualification report with a sticky
 * right-hand TREE / block progress / SHARE rail.
 */
export function renderEditorialReport(assessment, { archDiagramHtml = '' } = {}) {
  const view = assessment.assessmentView || {};
  const company = assessment.company || view.meta?.company || 'Qualification Report';
  const score = assessmentScore(assessment);
  const unevidenced = new Set(ratingsWithoutEvidence(view).map((item) => item.dimension));
  const tabs = availableTabs(assessment);

  const panels = {
    summary: renderSummaryTab(assessment, view),
    architecture: renderArchitectureTab(view, archDiagramHtml),
    'use-cases': renderUseCasesTab(view),
    competition: renderCompetitionTab(view),
    requirements: renderRequirementsTab(view),
    scorecard: renderScorecardTab(assessment, view, unevidenced),
    sources: renderSourcesTab(assessment, view),
  };

  const scoreLabel = score === null ? 'Qualitative' : `${score}/100`;
  const fitLabel = score === null ? 'QUALITATIVE' : `${score}/100 FIT`;

  const panelsHtml = tabs.map((tab, idx) => {
    const entry = panels[tab.id];
    const treeJson = escapeHtml(JSON.stringify(entry.tree));
    return `<div class="nash-ed-tabpanel" data-ed-panel="${tab.id}" data-read-min="${tab.readMin}" data-tree="${treeJson}"${idx === 0 ? '' : ' hidden'}>
      ${entry.html}
    </div>`;
  }).join('');

  return `<div class="nash-ed-report" data-fit-label="${escapeHtml(fitLabel)}">
    <div class="nash-ed-compact-bar">
      <details class="nash-ed-compact-tree">
        <summary class="nash-ed-compact-tree__trigger">
          <span class="br" aria-hidden="true">&#x2514;</span>
          <span class="nash-ed-compact-tree__label">${escapeHtml(panels.summary.tree[0]?.label || 'Sections')}</span>
          <span class="nash-ed-compact-tree__chev" aria-hidden="true">&#x25BE;</span>
        </summary>
        <nav class="nash-ed-compact-tree__menu" aria-label="Current view sections">
          ${renderTreeLinksHtml(panels.summary.tree)}
        </nav>
      </details>
      <div class="nash-ed-compact-progress" aria-label="Reading progress">
        <span class="nash-ed-compact-progress__fill"></span><span class="nash-ed-compact-progress__rest">░░░░░░░░░░░░</span>
        <span class="nash-ed-compact-progress__pct">00%</span>
      </div>
    </div>
    <div class="nash-ed-shell">
      <div class="nash-ed-grid">
        <div class="nash-ed-main">
          ${renderHeroHtml(assessment, view)}
          <div class="nash-ed-prose" tabindex="-1">
            ${panelsHtml}
          </div>
        </div>

        <aside class="nash-ed-rail" aria-label="Report navigation and share">
          <div class="nash-ed-rail__title">${escapeHtml(company)} &middot; ${escapeHtml(scoreLabel)}</div>

          <div class="nash-ed-rail__section">
            <div class="nash-ed-rail__heading">TREE</div>
            <nav class="nash-ed-rail__tree" aria-label="Current view sections">
              ${renderTreeLinksHtml(panels.summary.tree)}
            </nav>
          </div>

          <div class="nash-ed-rail__progress" aria-label="Reading progress">
            <span class="nash-ed-rail__bar-fill"></span><span class="nash-ed-rail__bar-rest">░░░░░░░░░░░░░░░░░░░░░░</span>
            <span class="nash-ed-rail__pct">00%</span>
          </div>
          <div class="nash-ed-rail__read-meta">${tabs[0].readMin} MIN READ &middot; ${escapeHtml(fitLabel)}</div>

          <div class="nash-ed-rail__share">
            <div class="nash-ed-rail__heading">SHARE</div>
            <div class="nash-ed-rail__share-links">
              <button type="button" data-ed-share="link">Copy URL</button>
              <button type="button" data-ed-share="brief">Copy solution rationale</button>
              <button type="button" data-ed-share="markdown">Copy markdown</button>
            </div>
          </div>

          <div class="nash-ed-rail__team">
            <div class="nash-ed-rail__heading">TEAM</div>
            <div class="nash-ed-rail__team-wrap">${renderTeamHeaderHtml(assessment)}</div>
          </div>
        </aside>
      </div>
    </div>
    <div class="nash-ed-toast" role="status" aria-live="polite" hidden></div>
  </div>`;
}

/**
 * Wires interactive tabs, keyboard shortcuts, requirements filtering, deep-link
 * jumps, scroll-spy + block progress bar, theme toggle, and right-rail share.
 */
export function wireEditorialReport(block, {
  signal,
  onShareAction = () => {},
  onTeamAction = () => {},
  onTabChange = () => {},
  onRename = null,
} = {}) {
  const report = block?.querySelector('.nash-ed-report');
  if (!report || report.dataset.edWired === 'true') return;
  report.dataset.edWired = 'true';

  const scrollHost = block.querySelector('.nash-session-assess-scroll');
  const head = block.querySelector('.nash-session-assess-head');
  const railTitle = report.querySelector('.nash-ed-rail__title');
  const railTree = report.querySelector('.nash-ed-rail__tree');
  const progFill = report.querySelector('.nash-ed-rail__bar-fill');
  const progRest = report.querySelector('.nash-ed-rail__bar-rest');
  const progPct = report.querySelector('.nash-ed-rail__pct');
  const railMeta = report.querySelector('.nash-ed-rail__read-meta');
  const compactTree = report.querySelector('.nash-ed-compact-tree');
  const compactMenu = report.querySelector('.nash-ed-compact-tree__menu');
  const compactLabel = report.querySelector('.nash-ed-compact-tree__label');
  const compactFill = report.querySelector('.nash-ed-compact-progress__fill');
  const compactRest = report.querySelector('.nash-ed-compact-progress__rest');
  const compactPct = report.querySelector('.nash-ed-compact-progress__pct');
  const toastEl = report.querySelector('.nash-ed-toast');
  const fitLabel = report.dataset.fitLabel || '';

  let pinnedTreeId = '';
  let pinnedTreeUntil = 0;
  const setActiveTreeId = (id) => {
    const links = [...(railTree?.querySelectorAll('[data-tree-target]') || [])];
    links.forEach((l) => l.classList.toggle('is-active', l.dataset.treeTarget === id));
    const compactLinks = [...(compactMenu?.querySelectorAll('[data-tree-target]') || [])];
    compactLinks.forEach((l) => l.classList.toggle('is-active', l.dataset.treeTarget === id));
    const activeLink = links.find((l) => l.dataset.treeTarget === id);
    if (compactLabel && activeLink) {
      const textNode = activeLink.querySelector('.nash-ed-rail__link-main');
      compactLabel.textContent = textNode
        ? textNode.textContent.replace(/^\s*└\s*/, '').trim()
        : activeLink.textContent.trim();
    }
  };
  const clearTreePin = () => {
    pinnedTreeId = '';
    pinnedTreeUntil = 0;
  };
  (scrollHost || window).addEventListener('wheel', clearTreePin, { passive: true, signal });
  (scrollHost || window).addEventListener('touchmove', clearTreePin, { passive: true, signal });

  let toastTimer = null;
  const showToast = (msg) => {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.hidden = false;
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => { toastEl.hidden = true; }, 2200);
  };

  const getScrollMetrics = () => {
    if (scrollHost && scrollHost.scrollHeight > scrollHost.clientHeight + 2) {
      return {
        top: scrollHost.scrollTop,
        max: Math.max(1, scrollHost.scrollHeight - scrollHost.clientHeight),
        offsetTop: scrollHost.getBoundingClientRect().top,
      };
    }
    return {
      top: window.scrollY,
      max: Math.max(1, document.documentElement.scrollHeight - window.innerHeight),
      offsetTop: 0,
    };
  };

  const updateScrollProgress = () => {
    const { top, max, offsetTop } = getScrollMetrics();
    const ratio = Math.max(0, Math.min(1, top / max));
    const pct = Math.round(ratio * 100);
    const pctStr = `${String(pct).padStart(2, '0')}%`;
    const topProgress = head?.querySelector('.nash-ed-top-progress');
    if (topProgress) topProgress.style.transform = `scaleX(${ratio})`;
    head?.classList.toggle('is-scrolled', top > 12);

    const heroTitle = report.querySelector('.nash-ed-hero__title');
    if (railTitle) {
      const heroHidden = !heroTitle || Boolean(heroTitle.closest('[hidden]'));
      const visible = heroHidden || heroTitle.getBoundingClientRect().bottom < offsetTop + 72;
      railTitle.classList.toggle('is-visible', visible);
    }

    const totalBlocks = 22;
    const filled = Math.round(ratio * totalBlocks);
    if (progFill) progFill.textContent = '█'.repeat(filled);
    if (progRest) progRest.textContent = '░'.repeat(totalBlocks - filled);
    if (progPct) progPct.textContent = pctStr;

    const compactBlocks = 12;
    const compactFilled = Math.round(ratio * compactBlocks);
    if (compactFill) compactFill.textContent = '█'.repeat(compactFilled);
    if (compactRest) compactRest.textContent = '░'.repeat(compactBlocks - compactFilled);
    if (compactPct) compactPct.textContent = pctStr;

    const links = [...(railTree?.querySelectorAll('[data-tree-target]') || [])];
    if (!links.length) return;
    let currentId = links[0].dataset.treeTarget;
    if (pinnedTreeId && Date.now() < pinnedTreeUntil
      && links.some((l) => l.dataset.treeTarget === pinnedTreeId)) {
      currentId = pinnedTreeId;
    } else if (max > 1 && top >= max - 6) {
      currentId = links[links.length - 1].dataset.treeTarget;
    } else {
      links.forEach((link) => {
        const target = report.querySelector(`#${CSS.escape(link.dataset.treeTarget)}`);
        if (target && target.getBoundingClientRect().top <= offsetTop + 150) {
          currentId = link.dataset.treeTarget;
        }
      });
    }
    setActiveTreeId(currentId);
  };

  const flashElement = (el) => {
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.remove('is-highlighted');
    // eslint-disable-next-line no-unused-expressions
    el.offsetWidth;
    el.classList.add('is-highlighted');
  };

  const revealTarget = ({ dimName, elementId } = {}) => {
    if (dimName) {
      const disclosures = [...report.querySelectorAll('.nash-ed-disclosure[data-dim-name]')];
      const match = disclosures.find(
        (node) => node.dataset.dimName.toLowerCase() === dimName.toLowerCase(),
      );
      if (match) {
        disclosures.forEach((d) => { if (d !== match) d.open = false; });
        match.open = true;
        flashElement(match);
      }
      return;
    }
    if (elementId) {
      const el = report.querySelector(`#${CSS.escape(elementId)}`);
      if (el) flashElement(el);
    }
  };

  const persistTabHash = (tabId) => {
    try {
      const url = new URL(window.location.href);
      url.hash = tabId && tabId !== 'summary' ? `#${tabId}` : '';
      window.history.replaceState(window.history.state, '', url);
    } catch {
      // ignore history errors in restricted frames
    }
  };

  const readTabFromUrl = () => {
    try {
      const fromHash = (window.location.hash || '').replace(/^#/, '').trim();
      if (EDITORIAL_TABS.some((t) => t.id === fromHash)) return fromHash;
      const fromQuery = new URLSearchParams(window.location.search).get('tab') || '';
      if (EDITORIAL_TABS.some((t) => t.id === fromQuery)) return fromQuery;
    } catch {
      // ignore malformed URL
    }
    return 'summary';
  };

  const switchEdTab = (
    tabId,
    { pendingTarget = null, scrollTop = true, updateUrl = true } = {},
  ) => {
    const targetPanel = report.querySelector(`.nash-ed-tabpanel[data-ed-panel="${CSS.escape(tabId)}"]`);
    if (!targetPanel) return;

    block.querySelectorAll('.nash-ed-nav__tab[data-ed-tab]').forEach((btn) => {
      btn.setAttribute('aria-selected', String(btn.dataset.edTab === tabId));
    });
    report.querySelectorAll('.nash-ed-tabpanel').forEach((panel) => {
      panel.hidden = panel !== targetPanel;
    });

    try {
      const treeItems = JSON.parse(targetPanel.dataset.tree || '[]');
      const treeHtml = renderTreeLinksHtml(treeItems);
      if (railTree) railTree.innerHTML = treeHtml;
      if (compactMenu) compactMenu.innerHTML = treeHtml;
      if (compactTree) compactTree.open = false;
    } catch {
      // ignore malformed tree data
    }
    if (railMeta) {
      const readMin = targetPanel.dataset.readMin || '4';
      railMeta.textContent = `${readMin} MIN READ · ${fitLabel}`;
    }

    const hero = report.querySelector('.nash-ed-hero');
    if (hero) hero.hidden = tabId !== 'summary';

    if (updateUrl) persistTabHash(tabId);
    onTabChange(tabId);

    if (pendingTarget) {
      window.requestAnimationFrame(() => {
        revealTarget(pendingTarget);
        updateScrollProgress();
      });
      return;
    }

    if (scrollTop && scrollHost) {
      if (tabId !== 'summary') {
        scrollHost.scrollTo({ top: 0, behavior: 'instant' });
      } else if (hero) {
        const heroBottom = hero.offsetTop + hero.offsetHeight;
        if (scrollHost.scrollTop > heroBottom) {
          scrollHost.scrollTo({ top: Math.max(0, heroBottom - 20), behavior: 'instant' });
        }
      }
    }
    updateScrollProgress();
  };

  // Header tab clicks
  block.querySelectorAll('.nash-ed-nav__tab[data-ed-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      // Ensure assessment main panel is active if switching from experimental tab
      const assessTab = block.querySelector('.nash-session-tab[data-tab="assessment"]');
      if (assessTab && !assessTab.classList.contains('active')) assessTab.click();
      switchEdTab(btn.dataset.edTab);
    }, { signal });
  });

  // Theme toggle
  const toggleTheme = () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem('nash-theme', next); } catch { /* ignore */ }
    block.querySelectorAll('.nash-ed-theme-label').forEach((el) => {
      el.textContent = next === 'dark' ? 'LIGHT' : 'DARK';
    });
  };
  block.querySelectorAll('.nash-ed-theme-toggle').forEach((btn) => {
    btn.addEventListener('click', toggleTheme, { signal });
  });

  // Delegated clicks inside report (dimension/tab/evidence/gate jumps, rail tree, share)
  report.addEventListener('click', (event) => {
    const openDim = event.target.closest('[data-open-dim]');
    if (openDim) {
      switchEdTab('scorecard', { pendingTarget: { dimName: openDim.dataset.openDim } });
      return;
    }
    const tabJump = event.target.closest('[data-tab-jump]');
    if (tabJump) {
      const anchor = tabJump.dataset.anchor || '';
      switchEdTab(tabJump.dataset.tabJump, {
        pendingTarget: anchor ? { elementId: anchor } : null,
      });
      return;
    }
    const refBtn = event.target.closest('[data-jump-kind]');
    if (refBtn) {
      event.stopPropagation();
      const prefix = refBtn.dataset.jumpKind === 'gate' ? 'ed-gate-' : 'ed-ev-';
      switchEdTab('sources', { pendingTarget: { elementId: `${prefix}${refBtn.dataset.jumpId}` } });
      return;
    }
    const treeLink = event.target.closest('[data-tree-target]');
    if (treeLink) {
      event.preventDefault();
      if (compactTree) compactTree.open = false;
      const targetId = treeLink.dataset.treeTarget;
      const target = report.querySelector(`#${CSS.escape(targetId)}`);
      pinnedTreeId = targetId;
      pinnedTreeUntil = Date.now() + 900;
      setActiveTreeId(targetId);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' });
        target.classList.remove('is-highlighted');
        // eslint-disable-next-line no-unused-expressions
        target.offsetWidth;
        target.classList.add('is-highlighted');
      }
      return;
    }
    const archExportBtn = event.target.closest('[data-arch-export]');
    if (archExportBtn) {
      const host = archExportBtn.closest('[data-arch-diagram]');
      try {
        const spec = JSON.parse(host?.dataset?.archSpec || 'null');
        const fmt = archExportBtn.dataset.archExport || 'png';
        const slug = report.querySelector('.nash-ed-hero__title')?.textContent?.trim() || 'architecture';
        exportArchSpecSlide(spec, fmt, slug);
      } catch {
        // ignore malformed spec
      }
      return;
    }
    const renameTrigger = event.target.closest('[data-ed-rename], [data-ed-assessment-name].is-editable');
    if (renameTrigger && onRename) {
      const row = report.querySelector('.nash-ed-hero__assessment-name');
      const label = row?.querySelector('[data-ed-assessment-name]');
      if (!row || !label || row.querySelector('.nash-ed-hero__rename-input')) return;
      const currentName = label.textContent.trim();
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'nash-ed-hero__rename-input';
      input.value = currentName;
      input.setAttribute('aria-label', 'Assessment name');
      const btn = row.querySelector('[data-ed-rename]');
      label.hidden = true;
      if (btn) btn.hidden = true;
      row.append(input);
      input.focus();
      input.select();

      let finished = false;
      const finish = (commit) => {
        if (finished) return;
        finished = true;
        const next = input.value.trim();
        input.remove();
        label.hidden = false;
        if (btn) btn.hidden = false;
        if (commit && next && next !== currentName) {
          label.textContent = next;
          onRename(next, showToast);
        }
      };

      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          finish(true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finish(false);
        }
      });
      input.addEventListener('blur', () => finish(true));
      return;
    }
    const shareBtn = event.target.closest('[data-ed-share]');
    if (shareBtn) {
      onShareAction(shareBtn.dataset.edShare, showToast);
      return;
    }
    const teamBtn = event.target.closest('[data-ed-team]');
    if (teamBtn) {
      onTeamAction();
    }
  }, { signal });

  // Requirements live search + fit filter (in-place DOM filtering preserves input focus)
  const searchInput = report.querySelector('#reqSearchInput');
  const reqTbody = report.querySelector('#reqTableBody');
  const reqCountEl = report.querySelector('#reqVisibleCount');
  const reqFilterControls = [...report.querySelectorAll('[data-req-filter]')];
  const reqScopeControls = [...report.querySelectorAll('[data-req-scope-filter]')];
  const reqAddonBtn = report.querySelector('[data-req-addon-filter]');
  const reqExportBtn = report.querySelector('#reqExportCsv');
  let activeReqFilter = 'all';
  let activeReqScope = 'all';
  let activeAddonOnly = false;

  const applyReqFilter = () => {
    if (!reqTbody) return;
    const query = (searchInput?.value || '').trim().toLowerCase();
    let visible = 0;
    reqTbody.querySelectorAll('tr').forEach((row) => {
      const fitOk = activeReqFilter === 'all' || row.dataset.reqFit === activeReqFilter;
      const scopeOk = activeReqScope === 'all' || row.dataset.reqScope === activeReqScope;
      const addonOk = !activeAddonOnly || row.dataset.reqOffer === 'Add-on';
      const queryOk = !query || (row.dataset.reqSearch || '').includes(query);
      const show = fitOk && scopeOk && addonOk && queryOk;
      row.hidden = !show;
      if (show) visible += 1;
    });
    if (reqCountEl) reqCountEl.textContent = `${visible} shown`;
    reqFilterControls.forEach((ctrl) => {
      const isActive = (ctrl.dataset.reqFilter || 'all') === activeReqFilter;
      ctrl.classList.toggle('is-active', isActive);
      if (ctrl.hasAttribute('aria-pressed')) ctrl.setAttribute('aria-pressed', String(isActive));
    });
    reqScopeControls.forEach((ctrl) => {
      const isActive = (ctrl.dataset.reqScopeFilter || 'all') === activeReqScope;
      ctrl.classList.toggle('is-active', isActive);
      ctrl.setAttribute('aria-pressed', String(isActive));
    });
    if (reqAddonBtn) {
      reqAddonBtn.classList.toggle('is-active', activeAddonOnly);
      reqAddonBtn.setAttribute('aria-pressed', String(activeAddonOnly));
    }
    const summaryEl = report.querySelector('.nash-ed-req-summary');
    summaryEl?.classList.toggle('has-filter', activeReqFilter !== 'all');
    updateScrollProgress();
  };

  searchInput?.addEventListener('input', applyReqFilter, { signal });
  reqFilterControls.forEach((ctrl) => {
    ctrl.addEventListener('click', () => {
      const next = ctrl.dataset.reqFilter || 'all';
      const isSummaryControl = !ctrl.classList.contains('nash-ed-req-chip');
      activeReqFilter = (isSummaryControl && next === activeReqFilter) ? 'all' : next;
      applyReqFilter();
    }, { signal });
  });
  reqScopeControls.forEach((ctrl) => {
    ctrl.addEventListener('click', () => {
      activeReqScope = ctrl.dataset.reqScopeFilter || 'all';
      applyReqFilter();
    }, { signal });
  });
  reqAddonBtn?.addEventListener('click', () => {
    activeAddonOnly = !activeAddonOnly;
    applyReqFilter();
  }, { signal });
  reqExportBtn?.addEventListener('click', () => {
    if (!reqTbody) return;
    const csvCell = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`;
    const header = ['ID', 'Priority', 'Scope', 'Category', 'Requirement', 'Fit', 'Offer', 'Custom Type', 'Solution', 'Response'];
    const lines = [header.map(csvCell).join(',')];
    reqTbody.querySelectorAll('tr').forEach((row) => {
      if (row.hidden) return;
      const cells = row.querySelectorAll('td');
      const reqText = cells[1]?.textContent?.trim() || '';
      const respText = cells[3]?.textContent?.replace(/\s+/g, ' ').trim() || '';
      lines.push([
        row.dataset.reqId || '',
        row.dataset.reqPriority || '',
        row.dataset.reqScope === 'governance' ? 'Legal, Security & SLA' : 'Product & Tech',
        row.dataset.reqCategory || '',
        reqText,
        row.dataset.reqFit || '',
        row.dataset.reqOffer || '',
        row.dataset.reqCustom || '',
        row.dataset.reqSolution || '',
        respText,
      ].map(csvCell).join(','));
    });
    const companySlug = (report.querySelector('.nash-ed-hero__title')?.textContent || 'requirements')
      .trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'requirements';
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${companySlug}-requirements.csv`;
    document.body.append(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`Exported ${lines.length - 1} requirements to CSV`);
  }, { signal });

  // Keyboard shortcuts 1-7 and T (never while typing in inputs/textareas/contenteditable)
  document.addEventListener('keydown', (event) => {
    if (!block.isConnected || event.metaKey || event.ctrlKey || event.altKey) return;
    const active = document.activeElement;
    const tag = active?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active?.isContentEditable) {
      return;
    }
    if (event.key === 't' || event.key === 'T') {
      toggleTheme();
      return;
    }
    const tab = EDITORIAL_TABS.find((t) => t.key === event.key);
    if (tab) switchEdTab(tab.id);
  }, { signal });

  // Scroll & resize listeners
  if (scrollHost) {
    scrollHost.addEventListener('scroll', updateScrollProgress, { passive: true, signal });
  }
  window.addEventListener('scroll', updateScrollProgress, { passive: true, signal });
  window.addEventListener('resize', updateScrollProgress, { passive: true, signal });
  window.addEventListener('hashchange', () => {
    const hashTab = readTabFromUrl();
    switchEdTab(hashTab, { scrollTop: false, updateUrl: false });
  }, { signal });

  const initialTab = readTabFromUrl();
  if (initialTab !== 'summary') {
    switchEdTab(initialTab, { scrollTop: false, updateUrl: false });
  } else {
    updateScrollProgress();
  }
}
