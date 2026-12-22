/*
 * Builds a DA source document from a Nash (Fluffy) assessment.
 *
 * Output matches how /qualifications pages are authored so it renders in the
 * existing nash-qualification block and is indexed by helix-query.yaml:
 *
 *   <main>
 *     <div>                         ← section 1
 *       <div class="nash-qualification">
 *         <div>account|solution|score|verdict|date|engagementType|proposedSolution</div>
 *         <div>dimension|weight|scored|max|notes</div>   ← optional, repeated
 *       </div>
 *     </div>
 *     <div>                         ← section 2
 *       …report body (headings, paragraphs, tables)…
 *       <div class="metadata"> Title|status|score|scoringstatus|cms|verdict|user|description </div>
 *     </div>
 *   </main>
 *
 * This module only builds the document string — writing it to DA + publishing is
 * handled by the publish Worker (scripts/da-publish.js / tools/da-publish).
 */

import { assessmentScore } from './nash-scoring.js';

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** kebab-case slug from a company name, safe for a DA path. */
export function slugify(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'assessment';
}

function solutionLabels(assessment) {
  if (Array.isArray(assessment?.solutions)) {
    return assessment.solutions
      .map((solution) => solution?.name || solution)
      .filter(Boolean);
  }
  return String(assessment?.solutionNames || assessment?.solutions || '')
    .split(',')
    .map((solution) => solution.trim())
    .filter(Boolean);
}

function isDocumentName(value) {
  return /\.(pdf|docx?|xlsx?|pptx?|csv|txt)$/i.test(String(value || '').trim());
}

function generatedAssessmentTitle(assessment = {}) {
  const solutions = solutionLabels(assessment);
  if (solutions.length === 1) return `${solutions[0]} assessment`;
  if (solutions.length === 2) return `${solutions[0]} + ${solutions[1]} assessment`;
  if (solutions.length > 2) return `${solutions[0]} + ${solutions.length - 1} more assessment`;
  return `${assessment.company || assessment.opportunity || 'Untitled'} assessment`;
}

function isAutoAssessmentTitle(value, assessment) {
  const text = String(value || '').trim();
  if (!text) return true;
  if (text === generatedAssessmentTitle(assessment)) return true;
  return /\+\s*\d+\s+more\s+assessment$/i.test(text);
}

function shortExecutiveHeadline(assessment = {}) {
  const raw = String(assessment?.assessmentView?.executive?.headline || '').trim();
  if (!raw) return '';
  const cleaned = raw.replace(/[.!?]+$/, '').trim();
  if (!cleaned || cleaned.length > 90 || /[.!?]\s+/.test(cleaned)) return '';
  return cleaned;
}

/** Returns a human assessment title without exposing an uploaded document name. */
export function assessmentTitle(assessment = {}) {
  const explicit = String(assessment.assessmentName || assessment.title || '').trim();
  if (explicit && !isDocumentName(explicit) && !isAutoAssessmentTitle(explicit, assessment)) {
    return explicit;
  }
  const headline = shortExecutiveHeadline(assessment);
  if (headline) return headline;
  if (explicit && !isDocumentName(explicit)) return explicit;
  return generatedAssessmentTitle(assessment);
}

function today() {
  return new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

const cell = (v) => `<div><div>${esc(v)}</div></div>`;
const kv = (k, v) => `<div><div>${esc(k)}</div><div>${esc(v)}</div></div>`;

/* The nash-qualification block: metadata row + optional scorecard rows. */
function qualificationBlock(a) {
  const solution = (a.solutions || []).map((s) => s.name).join(', ') || a.solutionNames || '';
  const row1 = `<div>${[
    a.company, solution, assessmentScore(a) ?? '', a.verdict || '', today(),
    a.opp?.salesStage || '', a.proposedSolution || '',
  ].map((v) => `<div>${esc(v)}</div>`).join('')}</div>`;

  const dims = Array.isArray(a.dimensions) ? a.dimensions : [];
  const dimRows = dims.map((d) => `<div>${[
    d.dimension || d.name, d.weight, d.scored, d.max, d.notes,
  ].map((v) => `<div>${esc(v)}</div>`).join('')}</div>`).join('');

  return `<div class="nash-qualification">${row1}${dimRows}</div>`;
}

/* Base64 (Unicode-safe) payload so a published page can reconstruct the full
   assessment — report markdown + opp + meta — and render the interactive view.
   Keep this publication allowlist explicit: experimental* lab fields, including
   experimentalAssessmentView, are local-only and must not be added here. */
function encodePayload(a) {
  const score = assessmentScore(a);
  const data = {
    v: 2,
    id: a.id || '',
    company: a.company,
    opportunity: a.opportunity || a.company,
    assessmentName: assessmentTitle(a),
    dr: a.dr || '',
    fileName: a.fileName || '',
    solutions: a.solutions || [],
    solutionNames: a.solutionNames || '',
    proposedSolution: a.proposedSolution || '',
    score,
    scoringstatus: score === null ? 'not-calibrated' : 'scored',
    verdict: a.verdict || '',
    cms: a.cms || '',
    context: a.context || {},
    dimensions: Array.isArray(a.dimensions) ? a.dimensions : [],
    evidence: Array.isArray(a.evidence) ? a.evidence : [],
    confidence: Array.isArray(a.confidence) ? a.confidence : [],
    assessmentView: a.assessmentView || null,
    reportMarkdown: a.reportMarkdown || '',
    opp: a.opp || {},
  };
  try {
    return btoa(unescape(encodeURIComponent(JSON.stringify(data))));
  } catch {
    return '';
  }
}

/** Reads the complete published payload without discarding canonical assessmentView fields. */
export function decodeAssessmentPayload(encoded) {
  if (typeof encoded !== 'string' || !encoded.trim()) return null;
  try {
    const bytes = Uint8Array.from(atob(encoded), (character) => character.charCodeAt(0));
    const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : null;
  } catch {
    return null;
  }
}

function metadataBlock(a, user) {
  const opportunity = a.opportunity || a.company;
  const assessmentName = assessmentTitle(a);
  const score = assessmentScore(a);
  return `<div class="metadata">${
    kv('Title', a.company)
    + kv('opportunity', opportunity)
    + kv('assessmentname', assessmentName)
    + kv('status', 'done')
    + kv('score', score ?? '')
    + kv('scoringstatus', score === null ? 'not-calibrated' : 'scored')
    + kv('cms', a.cms || 'n/a')
    + kv('solutionnames', (a.solutions || []).map((s) => s.name).join(', ') || a.solutionNames || '')
    + kv('dimensionvalues', JSON.stringify(Array.isArray(a.dimensions) ? a.dimensions : []))
    + kv('verdict', a.verdict || '')
    + kv('user', user || '')
    + kv('description', a.dr || a.company)
    + kv('nash-payload', encodePayload(a))
  }</div>`;
}

/**
 * Builds the full DA document HTML for an assessment.
 * @param {object} a assessment ({ company, dr, score, verdict, cms, solutions, ... })
 * @param {string} bodyHtml the rendered report body (headings/paragraphs/tables)
 * @param {string} [user] the author email, for the `user` metadata
 * @returns {string} DA source HTML
 */
export function buildDaDocument(a, bodyHtml = '', user = '') {
  return `<body>
  <header></header>
  <main>
    <div>${qualificationBlock(a)}</div>
    <div>
${bodyHtml || `<p>${esc(a.company)}</p>`}
      ${metadataBlock(a, user)}
    </div>
  </main>
  <footer></footer>
</body>`;
}

// Cell helpers kept exported in case the Worker wants to reuse them.
export { cell };
