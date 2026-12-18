/*
 * Claude-style editorial qualification report for Nash.
 *
 * Renders the 7-tab unboxed editorial dossier with a sticky right-hand rail
 * (TREE, live block-character reading progress, and SHARE links) so it sits
 * cleanly beside Nash's 240px left project sidebar.
 */

import { assessmentScore } from '../../scripts/nash-scoring.js';
import { ratingsWithoutEvidence, verdictForScore } from '../../scripts/nash-rubric.js';
import { isCustomerShareableUrl } from '../../scripts/nash-assessment-contract.js';
import { solutionSelection } from '../../scripts/nash-assessment-view.js';

export const EDITORIAL_TABS = [
  {
    id: 'summary', key: '1', label: 'Summary', readMin: 4,
  },
  {
    id: 'scorecard', key: '2', label: 'Scorecard', readMin: 6,
  },
  {
    id: 'architecture', key: '3', label: 'Architecture', readMin: 5,
  },
  {
    id: 'use-cases', key: '4', label: 'Use cases', readMin: 4,
  },
  {
    id: 'playbook', key: '5', label: 'Playbook', readMin: 5,
  },
  {
    id: 'requirements', key: '6', label: 'Requirements', readMin: 12,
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
  return sol?.product || sol?.name || 'Adobe component';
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
  const view = assessment?.assessmentView || {};
  const counts = {
    scorecard: (assessment?.dimensions || view.dimensions || []).length,
    'use-cases': (view.useCases || []).length,
    requirements: (view.requirements || []).length,
    sources: (assessment?.evidence || view.evidence || []).length,
  };
  const tabs = availableTabs(assessment);
  return `<nav class="nash-ed-nav__tabs" role="tablist" aria-label="Report views">
    ${tabs.map((tab) => {
    const count = counts[tab.id] ? `<small>${counts[tab.id]}</small>` : '';
    const selected = activeTab === tab.id;
    return `<button type="button" role="tab" class="nash-ed-nav__tab" data-ed-tab="${tab.id}" aria-selected="${selected}">
      <span class="nash-ed-nav__key">[${tab.key}]</span><span>${escapeHtml(tab.label)}</span>${count}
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

function renderHeroHtml(assessment, view) {
  const company = assessment.company || view.meta?.company || 'Qualification Report';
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
  const headline = view.executive?.headline || 'Qualification summary';
  const archHeadline = view.architecture?.headline || '';
  const scoreVal = score === null ? '—' : String(score);
  const scoreSub = score === null ? 'UNSCORED' : '/100';
  const verdictMeta = score === null ? verdict : `${verdict} (${score}/100)`;

  return `<section class="nash-ed-hero" aria-label="Qualification overview">
    <div class="nash-ed-hero__badge-row">
      <div class="nash-ed-hero__tile nash-ed-hero__tile--${tone}" aria-label="${score === null ? 'Not numerically scored' : `Fit score ${score} out of 100`}">
        <span class="nash-ed-hero__tile-score">${escapeHtml(scoreVal)}</span>
        <span class="nash-ed-hero__tile-denom">${scoreSub}</span>
      </div>
      <div class="nash-ed-hero__eyebrow">
        <span class="nash-ed-hero__verdict-tag nash-ed-hero__verdict-tag--${tone}">${escapeHtml(verdict)}</span>
        <span>AEM Qualification Brief · Nash Rubric</span>
      </div>
    </div>

    <h1 class="nash-ed-hero__title nash-session-assess-title">${escapeHtml(company)}</h1>
    <p class="nash-ed-hero__standfirst">
      <strong>${escapeHtml(headline)}${/[.!?]$/.test(headline) ? '' : '.'}</strong>
      ${archHeadline ? ` ${escapeHtml(archHeadline)}` : ''}
    </p>

    <div class="nash-ed-hero__meta">
      <div class="nash-ed-hero__meta-item">
        <div class="nash-ed-hero__meta-label">Verdict</div>
        <div class="nash-ed-hero__meta-val"><span class="br">└</span><span>${escapeHtml(verdictMeta)}</span></div>
      </div>
      <div class="nash-ed-hero__meta-item">
        <div class="nash-ed-hero__meta-label">Recommended stack</div>
        <div class="nash-ed-hero__meta-val"><span class="br">└</span><span>${escapeHtml(shortStack)}</span></div>
      </div>
      <div class="nash-ed-hero__meta-item">
        <div class="nash-ed-hero__meta-label">Source files</div>
        <div class="nash-ed-hero__meta-val"><span class="br">└</span><span>${escapeHtml(sourceSummary)}</span></div>
      </div>
      <div class="nash-ed-hero__meta-item">
        <div class="nash-ed-hero__meta-label">Assessed</div>
        <div class="nash-ed-hero__meta-val"><span class="br">└</span><span>${escapeHtml(formatAssessedDate(assessment))}</span></div>
      </div>
    </div>
  </section>`;
}

function renderSummaryTab(assessment, view, unevidenced) {
  const exec = view.executive || {};
  const arch = view.architecture || {};
  const score = assessmentScore(assessment);
  const verdict = assessment.verdict
    || view.meta?.verdict
    || (score !== null ? verdictForScore(score) : 'Qualitative');
  const dims = assessment.dimensions || view.dimensions || [];
  const details = view.dimensionDetails || [];
  const solutions = Array.isArray(view.solutions) ? view.solutions : [];
  const recommended = solutions.filter((s) => solutionSelection(s) === 'recommended');
  const conditional = solutions.filter((s) => solutionSelection(s) === 'conditional');
  const conditions = Array.isArray(exec.conditions) ? exec.conditions : [];
  const mappings = Array.isArray(view.valueMappings) ? view.valueMappings : [];
  const fc = view.scoring?.functionalCoverage;

  const summaryParagraphs = String(exec.summary || '')
    .split(/(?<=\.)\s+(?=[A-Z])/)
    .reduce((acc, sentence, idx) => {
      if (!sentence.trim()) return acc;
      if (idx === 0 || idx === 2) acc.push(sentence);
      else acc[acc.length - 1] += ` ${sentence}`;
      return acc;
    }, []);

  const scoreRows = dims.map((dim) => {
    const pct = dimPct(dim);
    const dimLower = dim.dimension?.toLowerCase();
    const detail = details.find(
      (item) => (item.name || item.dimension)?.toLowerCase() === dimLower,
    );
    const isUpside = !dim.max;
    const scoreText = isUpside && Number.isInteger(dim.rating)
      ? `${dim.rating}/5`
      : `${dim.scored ?? '—'}/${dim.max ?? '—'}`;
    let subText = pct === null ? '—' : `${pct}%`;
    if (isUpside) subText = 'upside';
    const assumed = unevidenced.has(dim.dimension);
    const takeaway = detail?.takeaway || detail?.verdict || dim.notes || '';
    return `<li class="nash-ed-score-item">
      <button type="button" class="nash-ed-score-btn" data-open-dim="${escapeHtml(dim.dimension)}">
        <div class="nash-ed-score-row">
          <span class="nash-ed-score-name">
            ${escapeHtml(dim.dimension)}
            ${assumed ? '<span class="nash-ed-tag nash-ed-tag--warn" title="No customer-specific evidence yet; rated 3 by default">assumed</span>' : ''}
            ${isUpside ? '<span class="nash-ed-tag">upside</span>' : ''}
          </span>
          ${asciiBar(pct, 18)}
          <span class="nash-ed-score-num">${escapeHtml(scoreText)}<small>${escapeHtml(subText)}</small></span>
          <span class="nash-ed-score-arrow" aria-hidden="true">&rarr;</span>
        </div>
        ${takeaway ? `<p class="nash-ed-score-takeaway">${escapeHtml(takeaway)}</p>` : ''}
      </button>
    </li>`;
  }).join('');

  const html = `
    <section class="nash-ed-section" id="ed-verdict">
      <span class="nash-ed-kicker">01 · Executive Verdict</span>
      <h2 class="nash-ed-h2">Results at a glance</h2>
      ${summaryParagraphs.length
    ? summaryParagraphs.map((p) => `<p class="nash-ed-p">${escapeHtml(p)}</p>`).join('')
    : '<p class="nash-ed-p">No executive summary was recorded in this assessment.</p>'}
      ${exec.nextAction ? `<div class="nash-ed-callout">
        <span class="nash-ed-callout__label">Next best action · ${escapeHtml(verdict)}</span>
        <p>${escapeHtml(exec.nextAction)}</p>
      </div>` : ''}
    </section>

    <section class="nash-ed-section" id="ed-score">
      <div class="nash-ed-section-head">
        <div>
          <span class="nash-ed-kicker">02 · Qualification Score</span>
          <h2 class="nash-ed-h2">${score === null ? 'Dimension breakdown' : `How the ${score} adds up`}</h2>
        </div>
        <button type="button" class="nash-ed-link" data-tab-jump="scorecard">Full scorecard (${dims.length}) &rarr;</button>
      </div>
      <p class="nash-ed-lead-note">
        ${fc ? `Functional Coverage computed from ${fc.rows} requirement answers (${fc.percent}% coverage score). ` : ''}
        Select any dimension to open its rubric rationale, criteria, unknowns, and cited sources.
      </p>
      <ul class="nash-ed-score-ledger">${scoreRows}</ul>
      <div class="nash-ed-ledger-foot">
        <span>70+ Go &middot; 50–69 Conditional-Go &middot; &lt;50 No-go &middot; AI &amp; Agentic Fit excluded from total</span>
        <button type="button" class="nash-ed-link" data-tab-jump="scorecard">Inspect criteria &amp; unknowns &rarr;</button>
      </div>
    </section>

    ${conditions.length ? `<section class="nash-ed-section" id="ed-conditions">
      <span class="nash-ed-kicker">03 · Deal Gates</span>
      <h2 class="nash-ed-h2">Conditions to clear before committing</h2>
      <ol class="nash-ed-num-list">
        ${conditions.map((item, i) => `<li>
          <span class="nash-ed-num-list__idx">${String(i + 1).padStart(2, '0')}</span>
          <span>${escapeHtml(item)}</span>
        </li>`).join('')}
      </ol>
    </section>` : ''}

    <section class="nash-ed-section" id="ed-rationale">
      <div class="nash-ed-section-head">
        <div>
          <span class="nash-ed-kicker">04 · Solution Rationale${arch.status ? ` &middot; ${escapeHtml(arch.status)}` : ''}</span>
          <h2 class="nash-ed-h2">${escapeHtml(arch.headline || 'Recommended Adobe stack')}</h2>
        </div>
        <button type="button" class="nash-ed-link" data-tab-jump="architecture">Architecture &amp; boundaries &rarr;</button>
      </div>
      ${arch.summary ? `<p class="nash-ed-p">${escapeHtml(arch.summary)}</p>` : ''}

      ${recommended.length ? `<h3 class="nash-ed-h3" id="ed-stack">Recommended Adobe stack</h3>
      <div class="nash-ed-stack-list">
        ${recommended.map((sol) => `<div class="nash-ed-stack-row">
          <div class="nash-ed-stack-row__left">
            <strong>${escapeHtml(solutionTitle(sol))}</strong>
            ${sol.deployment ? `<span>${escapeHtml(sol.deployment)}</span>` : ''}
          </div>
          <div class="nash-ed-stack-row__right">
            ${sol.role ? `<p>${escapeHtml(sol.role)}</p>` : ''}
            ${sol.rationale ? `<p class="nash-ed-stack-row__why"><b>Why:</b> ${escapeHtml(sol.rationale)}</p>` : ''}
          </div>
        </div>`).join('')}
      </div>` : ''}

      ${conditional.length ? `<div class="nash-ed-addons-strip">
        <span class="nash-ed-addons-strip__label">Conditional add-ons</span>
        ${conditional.map((c) => `<button type="button" class="nash-ed-link" data-tab-jump="architecture" data-anchor="ed-arch-conditional">└ ${escapeHtml(solutionTitle(c))}</button>`).join('')}
      </div>` : ''}

      ${mappings.length ? `<h3 class="nash-ed-h3" id="ed-value">How it maps to customer needs</h3>
      <div class="nash-ed-table-wrap">
        <table class="nash-ed-table">
          <thead>
            <tr><th>Customer need</th><th>Adobe capability</th><th>Expected outcome</th></tr>
          </thead>
          <tbody>
            ${mappings.map((m) => `<tr>
              <td><strong>${escapeHtml(m.customerNeed || '')}</strong></td>
              <td>${escapeHtml(m.adobeCapability || '')}</td>
              <td>${escapeHtml(m.outcome || '')}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>` : ''}
    </section>
  `;

  const tree = [
    { id: 'ed-verdict', label: 'Executive verdict' },
    { id: 'ed-score', label: 'Fit score breakdown', val: score === null ? '' : `${score}/100` },
    ...(conditions.length ? [{ id: 'ed-conditions', label: 'Conditions to clear', val: String(conditions.length) }] : []),
    { id: 'ed-rationale', label: 'Solution rationale' },
    ...(recommended.length ? [{ id: 'ed-stack', label: 'Recommended stack', val: String(recommended.length) }] : []),
    ...(mappings.length ? [{ id: 'ed-value', label: 'Value mapping', val: String(mappings.length) }] : []),
  ];

  return { html, tree };
}

function renderScorecardTab(assessment, view, unevidenced) {
  const dims = assessment.dimensions || view.dimensions || [];
  const details = view.dimensionDetails || [];
  const confList = assessment.confidence || view.confidence || [];
  const context = assessment.context || view.context || {};
  const objectives = splitSemi(context.objectives);
  const challenges = splitSemi(context.challenges);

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
    <section class="nash-ed-section" id="ed-sc-context">
      <span class="nash-ed-kicker">Scorecard · Customer Context</span>
      <h2 class="nash-ed-h2">Objectives, challenges &amp; ${dims.length}-dimension rubric</h2>
      <div class="nash-ed-two-col">
        <div>
          <h3>Customer objectives</h3>
          ${objectives.length
    ? `<ul class="nash-ed-bullet-list">${objectives.map((o) => `<li>${escapeHtml(o)}</li>`).join('')}</ul>`
    : '<p class="nash-ed-lead-note">Not established in the available evidence.</p>'}
        </div>
        <div>
          <h3>Biggest challenges</h3>
          ${challenges.length
    ? `<ul class="nash-ed-bullet-list">${challenges.map((c) => `<li>${escapeHtml(c)}</li>`).join('')}</ul>`
    : '<p class="nash-ed-lead-note">Not established in the available evidence.</p>'}
        </div>
      </div>
    </section>

    <section class="nash-ed-section" id="ed-sc-dimensions">
      <span class="nash-ed-kicker">Rubric Breakdown</span>
      <h2 class="nash-ed-h2">Dimension-by-dimension evidence</h2>
      <div>${rows}</div>
    </section>
  `;

  const tree = [
    { id: 'ed-sc-context', label: 'Customer context' },
    ...dims.map((d, i) => ({
      id: `ed-dim-${i}`,
      label: d.dimension,
      val: d.max ? `${dimPct(d) ?? '—'}%` : `${d.rating ?? '—'}/5`,
    })),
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

  const html = `
    <section class="nash-ed-section" id="ed-arch-rec">
      <span class="nash-ed-kicker">Architecture · ${escapeHtml(arch.status || 'Recommendation')}</span>
      <h2 class="nash-ed-h2">${escapeHtml(arch.headline || 'Target architecture')}</h2>
      ${arch.summary ? `<p class="nash-ed-p">${escapeHtml(arch.summary)}</p>` : ''}
      ${arch.recommendation ? `<div class="nash-ed-callout nash-ed-callout--accent">
        <span class="nash-ed-callout__label">Architecture recommendation</span>
        <p>${escapeHtml(arch.recommendation)}</p>
      </div>` : ''}
      ${archDiagramHtml || ''}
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
    ...((view.architectureBoundary || external.length) ? [{ id: 'ed-arch-boundary', label: 'Customer boundaries' }] : []),
    ...(excluded.length ? [{ id: 'ed-arch-excluded', label: 'Excluded approaches', val: String(excluded.length) }] : []),
  ];

  return { html, tree };
}

function renderUseCasesTab(view) {
  const cases = Array.isArray(view.useCases) ? view.useCases : [];
  const html = `
    <section class="nash-ed-section" id="ed-uc-intro">
      <span class="nash-ed-kicker">Customer Value &amp; Proof</span>
      <h2 class="nash-ed-h2">Priority use cases &amp; demo storyline</h2>
      <p class="nash-ed-p">Each use case links the proposed Adobe stack to a concrete buyer workflow, acceptance proof, and prerequisites before production rollout.</p>
      ${cases.length ? cases.map((uc, idx) => {
    const title = uc.name || uc.title || `Use case ${idx + 1}`;
    const products = Array.isArray(uc.products) ? uc.products : (uc.solutions || []);
    const prereqs = Array.isArray(uc.prerequisites) ? uc.prerequisites : [];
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
          ${prereqs.length ? `<dt>Prerequisites</dt><dd><ul class="nash-ed-bullet-list">${prereqs.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}</ul></dd>` : ''}
        </dl>
      </article>`;
  }).join('') : '<p class="nash-ed-lead-note">No priority use cases were captured in this assessment.</p>'}
    </section>
  `;

  const tree = cases.map((uc, idx) => {
    const name = uc.name || uc.title || `Use case ${idx + 1}`;
    return {
      id: `ed-uc-${idx}`,
      label: name.length > 30 ? `${name.slice(0, 29)}…` : name,
      val: uc.priority || '',
    };
  });

  return { html, tree: tree.length ? tree : [{ id: 'ed-uc-intro', label: 'Use cases' }] };
}

function renderPlaybookTab(assessment, view) {
  const competitors = Array.isArray(view.competitors) ? view.competitors : [];
  const delivery = Array.isArray(view.deliveryPath) ? view.deliveryPath : [];
  const refs = (view.publicReferences || []).filter((item) => isCustomerShareableUrl(item.url));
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
  (view.dimensionDetails || []).forEach((d) => {
    (d.unknowns || []).forEach((u) => pushQuestion(u, d.name || d.dimension));
  });
  (assessment.confidence || view.confidence || []).forEach((c) => {
    if (c.scoreChanger) pushQuestion(c.scoreChanger, c.dimension);
  });

  const html = `
    <section class="nash-ed-section" id="ed-play-comp">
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

    ${delivery.length ? `<section class="nash-ed-section" id="ed-play-delivery">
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

    ${discovery.length ? `<section class="nash-ed-section" id="ed-play-discovery">
      <span class="nash-ed-kicker">Customer Call Prep</span>
      <h2 class="nash-ed-h2">Questions to validate next</h2>
      <ol class="nash-ed-num-list">
        ${discovery.slice(0, 10).map((q, i) => `<li>
          <span class="nash-ed-num-list__idx">${String(i + 1).padStart(2, '0')}</span>
          <span><strong class="nash-ed-ink">${escapeHtml(q.dim)}:</strong> ${escapeHtml(q.text)}</span>
        </li>`).join('')}
      </ol>
    </section>` : ''}

    ${refs.length ? `<section class="nash-ed-section" id="ed-play-refs">
      <span class="nash-ed-kicker">Public &amp; Shareable</span>
      <h2 class="nash-ed-h2">Reference pack</h2>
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
    { id: 'ed-play-comp', label: 'Competitors', val: String(competitors.length) },
    ...(delivery.length ? [{ id: 'ed-play-delivery', label: 'Delivery path', val: String(delivery.length) }] : []),
    ...(discovery.length ? [{ id: 'ed-play-discovery', label: 'Discovery questions', val: String(Math.min(10, discovery.length)) }] : []),
    ...(refs.length ? [{ id: 'ed-play-refs', label: 'Public references', val: String(refs.length) }] : []),
  ];

  return { html, tree };
}

function fitTone(fit) {
  if (fit === 'Out of the box' || fit === 'Covered') return 'nash-ed-tag--good';
  if (fit === 'Configuration') return '';
  if (fit === 'Custom build' || fit === 'Partially covered') return 'nash-ed-tag--warn';
  return 'nash-ed-tag--accent';
}

function renderReqRowHtml(r) {
  const fit = r.fit || r.status || '';
  const refs = (r.evidenceRefs || []).filter((e) => /^E\d+$/i.test(e));
  const hay = `${r.id || ''} ${r.requirement || ''} ${r.response || ''} ${r.solution || ''}`.toLowerCase();
  return `<tr data-req-fit="${escapeHtml(fit)}" data-req-search="${escapeHtml(hay)}">
    <td><strong>${escapeHtml(r.id || '—')}</strong><small>${escapeHtml(r.priority || '')}</small></td>
    <td>${escapeHtml(r.requirement || '')}</td>
    <td><span class="nash-ed-tag ${fitTone(fit)}">${escapeHtml(fit)}</span></td>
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
  const extraFits = Object.keys(counts).filter((k) => !FIT_FILTERS.includes(k));
  const filters = [...FIT_FILTERS, ...extraFits].filter((f) => f === 'all' || counts[f]);

  const html = `
    <section class="nash-ed-section" id="ed-req-matrix">
      <span class="nash-ed-kicker">RFP / RFI Traceability</span>
      <h2 class="nash-ed-h2">Requirements matrix (${reqs.length})</h2>
      <div class="nash-ed-req-controls">
        <div class="nash-ed-req-search-wrap">
          <span class="nash-ed-req-prompt" aria-hidden="true">&gt;</span>
          <input type="search" class="nash-ed-req-search" id="reqSearchInput" placeholder="Filter ${reqs.length} requirements by ID, topic, or response…" aria-label="Filter requirements">
        </div>
        <div class="nash-ed-req-filters">
          ${filters.map((f) => {
    const label = f === 'all' ? `All (${reqs.length})` : `${f} (${counts[f] || 0})`;
    return `<button type="button" class="nash-ed-req-chip${f === 'all' ? ' is-active' : ''}" data-req-filter="${escapeHtml(f)}">${escapeHtml(label)}</button>`;
  }).join('')}
          <span class="nash-ed-req-count" id="reqVisibleCount">${reqs.length} shown</span>
        </div>
      </div>

      <div class="nash-ed-table-wrap"><table class="nash-ed-table nash-ed-table--reqs">
        <thead><tr><th>ID</th><th>Requirement</th><th>Fit</th><th>Assessment response</th></tr></thead>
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
  `;

  const tree = [
    ...(gates.length ? [{ id: 'ed-src-gates', label: 'Verification gates', val: String(gates.length) }] : []),
    { id: 'ed-src-evidence', label: 'Evidence register', val: String(evidence.length) },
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
    summary: renderSummaryTab(assessment, view, unevidenced),
    scorecard: renderScorecardTab(assessment, view, unevidenced),
    architecture: renderArchitectureTab(view, archDiagramHtml),
    'use-cases': renderUseCasesTab(view),
    playbook: renderPlaybookTab(assessment, view),
    requirements: renderRequirementsTab(view),
    sources: renderSourcesTab(assessment, view),
  };

  const scoreLabel = score === null ? 'Qualitative' : `${score}/100`;
  const fitLabel = score === null ? 'QUALITATIVE' : `${score}/100 FIT`;
  const showPublish = !assessment.published && !assessment.publishedUrl;

  const panelsHtml = tabs.map((tab, idx) => {
    const entry = panels[tab.id];
    const treeJson = escapeHtml(JSON.stringify(entry.tree));
    return `<div class="nash-ed-tabpanel" data-ed-panel="${tab.id}" data-read-min="${tab.readMin}" data-tree="${treeJson}"${idx === 0 ? '' : ' hidden'}>
      ${entry.html}
    </div>`;
  }).join('');

  return `<div class="nash-ed-report" data-fit-label="${escapeHtml(fitLabel)}">
    <div class="nash-ed-top-progress" aria-hidden="true"></div>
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
          <hr class="nash-ed-rule">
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
              <button type="button" data-ed-share="brief">Exec brief</button>
              ${showPublish ? '<button type="button" data-ed-share="da">Publish to DA</button>' : ''}
              <button type="button" data-ed-share="markdown">Copy markdown</button>
            </div>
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
  onTabChange = () => {},
} = {}) {
  const report = block?.querySelector('.nash-ed-report');
  if (!report || report.dataset.edWired === 'true') return;
  report.dataset.edWired = 'true';

  const scrollHost = block.querySelector('.nash-session-assess-scroll');
  const head = block.querySelector('.nash-session-assess-head');
  const topProgress = report.querySelector('.nash-ed-top-progress');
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
    if (topProgress) topProgress.style.transform = `scaleX(${ratio})`;
    head?.classList.toggle('is-scrolled', top > 12);

    const heroTitle = report.querySelector('.nash-ed-hero__title');
    if (heroTitle && railTitle) {
      const visible = heroTitle.getBoundingClientRect().bottom < offsetTop + 72;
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
    links.forEach((link) => {
      const target = report.querySelector(`#${CSS.escape(link.dataset.treeTarget)}`);
      if (target && target.getBoundingClientRect().top <= offsetTop + 150) {
        currentId = link.dataset.treeTarget;
      }
    });
    links.forEach((l) => l.classList.toggle('is-active', l.dataset.treeTarget === currentId));
    const compactLinks = [...(compactMenu?.querySelectorAll('[data-tree-target]') || [])];
    compactLinks.forEach((l) => l.classList.toggle('is-active', l.dataset.treeTarget === currentId));
    const activeLink = links.find((l) => l.dataset.treeTarget === currentId);
    if (compactLabel && activeLink) {
      const textNode = activeLink.querySelector('.nash-ed-rail__link-main');
      compactLabel.textContent = textNode
        ? textNode.textContent.replace(/^\s*└\s*/, '').trim()
        : activeLink.textContent.trim();
    }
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

  const switchEdTab = (tabId, { pendingTarget = null, scrollTop = true } = {}) => {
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

    onTabChange(tabId);

    if (pendingTarget) {
      window.requestAnimationFrame(() => {
        revealTarget(pendingTarget);
        updateScrollProgress();
      });
      return;
    }

    if (scrollTop) {
      const hero = report.querySelector('.nash-ed-hero');
      if (scrollHost && hero) {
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
      const target = report.querySelector(`#${CSS.escape(treeLink.dataset.treeTarget)}`);
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }
    const shareBtn = event.target.closest('[data-ed-share]');
    if (shareBtn) {
      onShareAction(shareBtn.dataset.edShare, showToast);
    }
  }, { signal });

  // Requirements live search + fit filter (in-place DOM filtering preserves input focus)
  const searchInput = report.querySelector('#reqSearchInput');
  const reqTbody = report.querySelector('#reqTableBody');
  const reqCountEl = report.querySelector('#reqVisibleCount');
  const reqChips = [...report.querySelectorAll('[data-req-filter]')];
  let activeReqFilter = 'all';

  const applyReqFilter = () => {
    if (!reqTbody) return;
    const query = (searchInput?.value || '').trim().toLowerCase();
    let visible = 0;
    reqTbody.querySelectorAll('tr').forEach((row) => {
      const fitOk = activeReqFilter === 'all' || row.dataset.reqFit === activeReqFilter;
      const queryOk = !query || (row.dataset.reqSearch || '').includes(query);
      const show = fitOk && queryOk;
      row.hidden = !show;
      if (show) visible += 1;
    });
    if (reqCountEl) reqCountEl.textContent = `${visible} shown`;
    updateScrollProgress();
  };

  searchInput?.addEventListener('input', applyReqFilter, { signal });
  reqChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      activeReqFilter = chip.dataset.reqFilter || 'all';
      reqChips.forEach((c) => c.classList.toggle('is-active', c === chip));
      applyReqFilter();
    }, { signal });
  });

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
  updateScrollProgress();
}
