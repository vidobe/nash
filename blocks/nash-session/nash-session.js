/* eslint-disable no-use-before-define */

import { streamQualification } from '../../scripts/fluffyjaws.js';
import {
  saveAssessment, getAssessment, newAssessmentId, rerunDraftFrom,
} from '../../scripts/nash-assessments.js';
import { isAuthenticated, login, getUserInfo } from '../../scripts/nash-auth.js';
import { publishAssessment } from '../../scripts/da-publish.js';
import { logActivity } from '../../scripts/nash-activity.js';
import {
  assessmentViewFor, referenceKind, scoreBreakdownFor, solutionSelection,
} from '../../scripts/nash-assessment-view.js';
import { solutionGuidanceText } from '../../scripts/nash-assessment-guidance.js';
import { buildQualPrompt } from '../../scripts/nash-assessment-prompts.js';
import {
  PATCH_PROMPT_INSTRUCTIONS,
  applyAssessmentPatch,
  extractAssessmentPatch,
  formatStreamingPatchText,
} from '../../scripts/nash-assessment-patch.js';
import {
  assessmentProjection, buildAssessmentChatContext, isCanonicalAssessment,
  isCustomerShareableUrl, promptDocumentText, requirementManifestForFiles, requirementsFromRows,
} from '../../scripts/nash-assessment-contract.js';
import {
  RUBRIC_METHOD, coverageShares, draftAgreement, functionalCoverage, ratingsWithoutEvidence,
} from '../../scripts/nash-rubric.js';
import { fetchSkillsText, generateAssessment } from '../../scripts/nash-assessment-workflow.js';
import { fetchTrustBaseline, isTrustBaselineEvidence } from '../../scripts/nash-trust-baseline.js';
import { assessmentScore, dimensionPercent } from '../../scripts/nash-scoring.js';
import {
  assessmentWorkspaceFor, disposeAssessmentWorkspace, mountAssessmentWorkspace,
} from './nash-session-workspace.js';
import { createGenerationProgress } from './nash-session-generation.js';
import { intakeRecapHtml, mountIntake } from './nash-session-intake.js';
import { INTAKE_VERSION, intakeInterviewText } from '../../scripts/nash-intake.js';
import { buildExecBrief, copyRichText, copyText } from '../../scripts/nash-share.js';
import {
  startRemoteAssessment, waitForRemoteAssessment,
} from '../../scripts/nash-remote-run.js';
import {
  editorialHeadTabsHtml,
  renderEditorialReport,
  wireEditorialReport,
} from './nash-session-editorial.js';
import { canEdit } from '../../scripts/nash-perms.js';
import { loadTeamState } from '../../scripts/nash-team.js';
import { openTeamModal, renderTeamHeaderHtml } from './nash-session-team.js';

let previousResponseId = null;
let current = null; // assessment being viewed in chat mode
// True while an assessment is actively streaming from FluffyJaws. Used to warn
// before navigating away (the stream can't survive a full page load) and to
// resume an interrupted run when the session is re-opened.
let isRunning = false;
// Whether FluffyJaws already has this assessment's context in the current thread.
// Reset on every (re)open so the first follow-up re-sends the report — FluffyJaws
// response IDs expire server-side, so we can't rely on a stored previousResponseId.
let chatGrounded = false;
// Documents attached in the composer, to fold into the next Fluffy message.
let pendingDocs = [];
// Set when the analyst asked to re-run but had to reattach the source documents
// first: the next completed reattachment continues the re-run.
let rerunAfterReattach = false;
let publishRetryTimer = null;
const renderBindings = new WeakMap();
const chatIntakes = new WeakMap();

function disposeRenderedSession(block) {
  isRunning = false;
  renderBindings.get(block)?.abort();
  renderBindings.delete(block);
  closeChatIntake(block);
  disposeAssessmentWorkspace(block);
}

function reportWorkspace(block, company) {
  const workspace = mountAssessmentWorkspace(block, { company });
  const bindings = renderBindings.get(block);
  if (bindings && workspace) {
    workspace.signal.addEventListener('abort', () => bindings.abort(), {
      once: true, signal: bindings.signal,
    });
  }
  return workspace;
}

const ICONS = {
  plus: '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  search: '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
  layers: '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>',
  attach: '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>',
  send: '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg>',
  back: '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>',
  close: '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
  doc: '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
  clipboard: '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 2h6a1 1 0 0 1 1 1v1h1a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h1V3a1 1 0 0 1 1-1z"/><path d="M9 4h6"/><path d="M9 11h6"/><path d="M9 15h4"/></svg>',
  quality: '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 4 6v5c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10V6l-8-3z"/><path d="m8.5 12 2.2 2.2 4.8-5"/></svg>',
  experiment: '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3h6"/><path d="M10 3v6.2l-5.3 8.6A2.1 2.1 0 0 0 6.5 21h11a2.1 2.1 0 0 0 1.8-3.2L14 9.2V3"/><path d="M8 15h8"/></svg>',
  plusadd: '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  rerun: '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/></svg>',
  share: '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>',
};

const EXPERIMENT_USER_EMAIL = 'vgabriel@adobe.com';

const TABS = [
  { tab: 'assessment', icon: 'clipboard', label: 'Assessment' },
  {
    tab: 'experiment', icon: 'experiment', label: 'Experimental report', experiment: true,
  },
];

function canViewReportExperiment() {
  return getUserInfo()?.email?.trim().toLowerCase() === EXPERIMENT_USER_EMAIL;
}

function visibleTabs() {
  return TABS.filter((tab) => !tab.experiment || canViewReportExperiment());
}

/* Questions of the retired form-based interview. Assessments saved before the chat
   intake keep their answers under these keys, so re-runs still label them. */
const LEGACY_INTERVIEW_ITEMS = [
  { key: 'meetingNotes', q: 'Any meeting notes or call summaries we should factor in? Paste the key points (or say "none").' },
  { key: 'rfpInfluence', q: 'Did we (Adobe) help shape or influence this RFI/RFP? If so, how — and does the wording favour us?' },
  { key: 'champions', q: 'Do we have known champions or blockers on the customer side? Who are they, and where do they stand?' },
  { key: 'customerContext', q: 'Customer context not already in the docs — industry, segment, and geography?' },
  { key: 'techStack', q: 'Current tech stack (CMS / MarTech / CRM / CDP / analytics / commerce) and any existing Adobe footprint?' },
  { key: 'competitors', q: 'Known incumbents or competitors in play — is this a competitive bake-off?' },
  { key: 'kpis', q: 'Target KPIs, success metrics, or ROI expectations?' },
  { key: 'budgetTiming', q: 'Budget signals, fiscal-year timing, or urgency?' },
  { key: 'decisionCriteria', q: 'The main criteria the customer will judge the decision on?' },
  { key: 'useCases', q: 'Specific capabilities or use cases the customer has explicitly asked for?' },
];

const LAUNCH = [
  {
    action: 'new', icon: 'plus', text: 'Create a new opportunity', desc: 'Name the customer and group its assessments',
  },
  {
    action: 'find', icon: 'search', text: 'Find a previous opportunity', desc: 'Browse all assessments',
  },
  {
    action: 'skills', icon: 'layers', text: 'Skills & solution files', desc: 'Review what Nash scores against',
  },
];

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

/* Safe for text and quoted attributes: source workbooks are untrusted input. */
function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function inlineMd(s) {
  return s
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/(^|[^_\w])_([^_\n]+)_(?![_\w])/g, '$1<em>$2</em>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
}

function splitRow(line) {
  const cells = line.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
  if (cells[0] === '') cells.shift();
  if (cells[cells.length - 1] === '') cells.pop();
  return cells;
}

/* Minimal, safe markdown → HTML for replies (escapes first). Handles headings,
   lists, inline styles, links, and GFM tables.
   With `{ headings: 'real' }` it emits real <h2>–<h6> tags (used for the
   published page, where the nash-qualification block splits the report into
   sections by heading and EDS strips custom <p> classes); otherwise it emits
   styled `<p class="nash-md-h">` for the in-app chat/preview. */
function renderMarkdown(src, { headings = 'p' } = {}) {
  const lines = escapeHtml(src).split('\n');
  const out = [];
  let list = null;
  const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
  const isSep = (l) => l && /\|/.test(l) && /^[\s|:-]+$/.test(l.trim()) && l.includes('-');
  let i = 0;

  while (i < lines.length) {
    const line = lines[i].trimEnd();

    if (line.includes('|') && isSep(lines[i + 1])) {
      closeList();
      const header = splitRow(line);
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) {
        rows.push(splitRow(lines[i].trimEnd()));
        i += 1;
      }
      out.push(`<table class="nash-md-table"><thead><tr>${header.map((h) => `<th>${inlineMd(h)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${inlineMd(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
    } else {
      const h = line.match(/^(#{1,6})\s+(.*)$/);
      const ul = line.match(/^[-*]\s+(.*)$/);
      const ol = line.match(/^\d+\.\s+(.*)$/);
      if (h) {
        closeList();
        if (headings === 'real') {
          // Offset by one so the page's single <h1> title stays unique and the
          // top-level "N. …" sections land on <h2> (what the block splits on).
          const lvl = Math.min(h[1].length + 1, 6);
          out.push(`<h${lvl}>${inlineMd(h[2])}</h${lvl}>`);
        } else {
          out.push(`<p class="nash-md-h" data-lvl="${h[1].length}">${inlineMd(h[2])}</p>`);
        }
      } else if (ul) {
        if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul'; }
        out.push(`<li>${inlineMd(ul[1])}</li>`);
      } else if (ol) {
        if (list !== 'ol') { closeList(); out.push('<ol>'); list = 'ol'; }
        out.push(`<li>${inlineMd(ol[1])}</li>`);
      } else if (!line) {
        closeList();
      } else {
        closeList();
        out.push(`<p>${inlineMd(line)}</p>`);
      }
      i += 1;
    }
  }
  closeList();
  return out.join('');
}

function autoResize(ta) {
  ta.style.height = 'auto';
  ta.style.height = `${Math.min(ta.scrollHeight, 220)}px`;
}

/* ── Architecture diagram (Spectrum-styled, no build/deps) ──────────────
   FluffyJaws emits a machine-readable NASH_ARCH block in Section 4; we render
   it as a layered boxes-and-arrows SVG. A mermaid flowchart fence is accepted
   as a fallback so older/looser output still draws instead of dumping text. */

const ARCH_FLOWS = ['ingress', 'intra', 'egress'];

function parseArch(text) {
  const arch = {
    layers: [], groups: [], nodes: [], edges: [],
  };
  text.split('\n').forEach((line) => {
    const l = line.trim();
    if (!l) return;
    let m = l.match(/^layers?\s*:\s*(.+)$/i);
    if (m) { arch.layers = m[1].split(/[;|]/).map((s) => s.trim()).filter(Boolean); return; }
    m = l.match(/^group\s*:\s*(.+)$/i);
    if (m) {
      const p = m[1].split('|').map((s) => s.trim());
      if (p[0]) arch.groups.push({ id: p[0], label: p[1] || p[0], layer: p[2] || '' });
      return;
    }
    m = l.match(/^node\s*:\s*(.+)$/i);
    if (m) {
      const p = m[1].split('|').map((s) => s.trim());
      if (p[0]) {
        arch.nodes.push({
          id: p[0], label: p[1] || p[0], layer: p[2] || '', group: p[3] || '',
        });
      }
      return;
    }
    m = l.match(/^edge\s*:\s*(.+)$/i);
    if (m) {
      const p = m[1].split('|').map((s) => s.trim());
      if (p[0] && p[1]) {
        let type = 'intra';
        let label = p[2] || '';
        if (p[2] && ARCH_FLOWS.includes(p[2].toLowerCase())) { type = p[2].toLowerCase(); label = p[3] || ''; }
        arch.edges.push({
          from: p[0], to: p[1], type, label,
        });
      }
    }
  });
  return arch;
}

/* Best-effort parse of a mermaid flowchart into the same node/edge model. */
function parseMermaidFlow(code) {
  const arch = {
    layers: [], groups: [], nodes: [], edges: [],
  };
  const labels = new Map();
  const grab = (token) => {
    const m = (token || '').trim().match(/^([A-Za-z0-9_]+)\s*(?:\[(.+?)\]|\((.+?)\)|\{(.+?)\})?$/);
    if (!m) return null;
    return { id: m[1], label: (m[2] || m[3] || m[4] || '').trim() };
  };
  code.split('\n').forEach((raw) => {
    const line = raw.trim();
    if (!line || /^(flowchart|graph|subgraph|end|%%)/i.test(line)) return;
    if (line.includes('-->')) {
      const parts = line.split('-->').map((s) => s.trim());
      for (let k = 0; k < parts.length - 1; k += 1) {
        let right = parts[k + 1];
        let elabel = '';
        const lm = right.match(/^\|(.+?)\|\s*(.*)$/);
        if (lm) { [, elabel, right] = lm; parts[k + 1] = right; }
        const L = grab(parts[k]);
        const R = grab(right);
        if (L) labels.set(L.id, L.label || labels.get(L.id) || L.id);
        if (R) labels.set(R.id, R.label || labels.get(R.id) || R.id);
        if (L && R) {
          arch.edges.push({
            from: L.id, to: R.id, type: 'intra', label: elabel,
          });
        }
      }
    } else {
      const N = grab(line);
      if (N) labels.set(N.id, N.label || labels.get(N.id) || N.id);
    }
  });
  arch.nodes = [...labels].map(([id, label]) => ({
    id, label, layer: '', group: '',
  }));
  return arch;
}

/* Assign each node a column index: by declared layers, else by flow depth. */
function archColumnIndex(arch) {
  const byId = new Map(arch.nodes.map((n) => [n.id, n]));
  const groupById = new Map(arch.groups.map((g) => [g.id, g]));
  const colOf = new Map();
  if (arch.layers.length) {
    const idx = new Map(arch.layers.map((l, i) => [l.toLowerCase(), i]));
    const extra = arch.layers.length;
    arch.nodes.forEach((n) => {
      let c = idx.has((n.layer || '').toLowerCase()) ? idx.get((n.layer || '').toLowerCase()) : -1;
      if (c < 0 && n.group && groupById.has(n.group)) {
        const gl = (groupById.get(n.group).layer || '').toLowerCase();
        if (idx.has(gl)) c = idx.get(gl);
      }
      colOf.set(n.id, c < 0 ? extra : c);
    });
    return colOf;
  }
  // No layers → longest-path levelling from the roots.
  const adj = new Map(arch.nodes.map((n) => [n.id, []]));
  const indeg = new Map(arch.nodes.map((n) => [n.id, 0]));
  arch.edges.forEach((e) => {
    if (adj.has(e.from) && byId.has(e.to)) {
      adj.get(e.from).push(e.to);
      indeg.set(e.to, indeg.get(e.to) + 1);
    }
  });
  const queue = arch.nodes.filter((n) => !indeg.get(n.id)).map((n) => n.id);
  const seen = new Set(queue);
  queue.forEach((id) => colOf.set(id, 0));
  for (let h = 0; h < queue.length; h += 1) {
    const u = queue[h];
    (adj.get(u) || []).forEach((v) => {
      colOf.set(v, Math.max(colOf.get(v) || 0, (colOf.get(u) || 0) + 1));
      if (!seen.has(v)) { seen.add(v); queue.push(v); }
    });
  }
  arch.nodes.forEach((n) => { if (!colOf.has(n.id)) colOf.set(n.id, 0); });
  return colOf;
}

/* Build ordered columns of cells (a cell is a standalone node or a group box). */
function archColumns(arch) {
  const groupById = new Map(arch.groups.map((g) => [g.id, g]));
  const colOf = archColumnIndex(arch);
  const numCols = Math.max(0, ...colOf.values()) + 1;
  const columns = Array.from({ length: numCols }, () => ({ label: '', cells: [], byGroup: new Map() }));
  arch.layers.forEach((l, i) => { if (columns[i]) columns[i].label = l; });
  arch.nodes.forEach((n) => {
    const col = columns[colOf.get(n.id)];
    if (!col) return;
    if (n.group && groupById.has(n.group)) {
      let gc = col.byGroup.get(n.group);
      if (!gc) {
        gc = { type: 'group', group: groupById.get(n.group), nodes: [] };
        col.byGroup.set(n.group, gc);
        col.cells.push(gc);
      }
      gc.nodes.push(n);
    } else {
      col.cells.push({ type: 'node', node: n });
    }
  });
  return columns.filter((c) => c.cells.length);
}

/* Collapse duplicate nodes: exact id repeats are dropped, and same label+layer
   nodes with different ids are merged (edges re-pointed to the kept node).
   Also removes duplicate and self edges so the diagram stays clean. */
function dedupeArch(arch) {
  const byId = new Set();
  const byLabel = new Map();
  const alias = new Map();
  const nodes = [];
  arch.nodes.forEach((n) => {
    if (byId.has(n.id)) return;
    const lk = `${(n.label || '').toLowerCase()}|${(n.layer || '').toLowerCase()}`;
    if (byLabel.has(lk)) { alias.set(n.id, byLabel.get(lk)); return; }
    byId.add(n.id);
    byLabel.set(lk, n.id);
    nodes.push(n);
  });
  const seen = new Set();
  const edges = [];
  arch.edges.forEach((e) => {
    const from = alias.get(e.from) || e.from;
    const to = alias.get(e.to) || e.to;
    if (from === to) return;
    const k = `${from}>${to}>${e.type}`;
    if (seen.has(k)) return;
    seen.add(k);
    edges.push({ ...e, from, to });
  });
  return { ...arch, nodes, edges };
}

function archToHtml(archIn) {
  if (!archIn || !archIn.nodes.length) return '';
  const arch = dedupeArch(archIn);
  const cols = archColumns(arch);
  if (!cols.length) return '';
  const showLayers = cols.some((c) => c.label);
  const BW = 178; const BH = 50; const CG = 92; const RG = 20; const PAD = 16;
  const GH = 24; const GP = 10; const LH = showLayers ? 26 : 0;
  const colX = (ci) => PAD + ci * (BW + CG);
  const nodeBox = (n, x, y) => `<foreignObject x="${x}" y="${y}" width="${BW}" height="${BH}"><div xmlns="http://www.w3.org/1999/xhtml" class="nash-arch-node"><span>${escapeHtml(n.label)}</span></div></foreignObject>`;
  const pos = new Map();
  const boxes = [];
  const groups = [];
  let maxBottom = 0;
  cols.forEach((col, ci) => {
    const x = colX(ci);
    let y = PAD + LH;
    col.cells.forEach((cell) => {
      if (cell.type === 'node') {
        pos.set(cell.node.id, { x, y });
        boxes.push(nodeBox(cell.node, x, y));
        y += BH + RG;
        return;
      }
      const top = y;
      const innerTop = top + GH + GP;
      cell.nodes.forEach((n, ri) => {
        const ny = innerTop + ri * (BH + RG);
        pos.set(n.id, { x, y: ny });
        boxes.push(nodeBox(n, x, ny));
      });
      const gh = GH + GP * 2 + cell.nodes.length * BH + Math.max(0, cell.nodes.length - 1) * RG;
      groups.push(`<rect class="nash-arch-group" x="${x - GP}" y="${top}" width="${BW + GP * 2}" height="${gh}" rx="8"/><rect class="nash-arch-ghead" x="${x - GP}" y="${top}" width="${BW + GP * 2}" height="${GH}" rx="8"/><text class="nash-arch-gtext" x="${x + BW / 2}" y="${top + 16}" text-anchor="middle">${escapeHtml(cell.group.label)}</text>`);
      y = top + gh + RG;
    });
    maxBottom = Math.max(maxBottom, y);
  });
  const W = PAD * 2 + cols.length * BW + (cols.length - 1) * CG;
  const H = maxBottom - RG + PAD;
  const uid = `n${Math.random().toString(36).slice(2, 8)}`;
  const used = new Set();
  const wires = arch.edges.map((e) => {
    const a = pos.get(e.from); const b = pos.get(e.to);
    if (!a || !b) return '';
    used.add(e.type);
    const sx = a.x + BW; const sy = a.y + BH / 2; const tx = b.x; const ty = b.y + BH / 2;
    let d;
    if (tx > sx) {
      const dx = Math.max(30, (tx - sx) / 2);
      d = `M${sx} ${sy} C${sx + dx} ${sy} ${tx - dx} ${ty} ${tx} ${ty}`;
    } else {
      const my = Math.max(sy, ty) + BH;
      d = `M${sx} ${sy} C${sx + 44} ${my} ${tx - 44} ${my} ${tx} ${ty}`;
    }
    return `<path class="nash-arch-wire ${e.type}" d="${d}" marker-end="url(#${uid}-${e.type})"/>`;
  }).join('');
  const layerLabels = cols.map((c, ci) => (c.label ? `<text class="nash-arch-layer" x="${colX(ci) + BW / 2}" y="${PAD + 14}" text-anchor="middle">${escapeHtml(c.label)}</text>` : '')).join('');
  const mk = (id, color) => `<marker id="${uid}-${id}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="${color}"/></marker>`;
  const defs = mk('ingress', '#1473e6') + mk('intra', '#6b6b6b') + mk('egress', '#eb1000');
  const legNames = { ingress: 'Ingress', intra: 'Intra-system', egress: 'Egress' };
  const order = ARCH_FLOWS.filter((t) => used.has(t));
  const legend = order.length > 1
    ? `<div class="nash-arch-legend">${order.map((t) => `<span class="nash-arch-leg ${t}"><i></i>${legNames[t]}</span>`).join('')}</div>`
    : '';
  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Target architecture diagram" preserveAspectRatio="xMidYMid meet"><defs>${defs}</defs>${layerLabels}${groups.join('')}${wires}${boxes.join('')}</svg>`;
  return `<div class="nash-arch">${svg}${legend}</div>`;
}

/* Render report markdown, swapping any NASH_ARCH block (or mermaid fence) for a
   rendered Spectrum diagram. */
/* Replace each NASH_ARCH block with a rendered-diagram token, tolerating a
   missing NASH_ARCH_END (the model often omits it): from a `NASH_ARCH:` line,
   consume the following layers/group/node/edge lines until a non-matching line. */
function stripArchBlocks(src, tokenFor) {
  const lines = src.split('\n');
  const out = [];
  const isArchLine = (l) => /^\s*(layers?|group|node|edge)\s*:/i.test(l);
  let i = 0;
  while (i < lines.length) {
    if (/^\s*NASH_ARCH\b/i.test(lines[i]) && !/^\s*NASH_ARCH_END/i.test(lines[i])) {
      i += 1;
      const body = [];
      while (i < lines.length) {
        if (/^\s*NASH_ARCH_END/i.test(lines[i])) { i += 1; break; }
        if (!isArchLine(lines[i]) && !/^\s*$/.test(lines[i])) break;
        body.push(lines[i]);
        i += 1;
      }
      out.push(tokenFor(archToHtml(parseArch(body.join('\n')))));
    } else {
      out.push(lines[i]);
      i += 1;
    }
  }
  return out.join('\n');
}

function evidenceMarkerHtml(id, evidence) {
  const item = evidence.find((entry) => entry.id.toLowerCase() === id.toLowerCase());
  if (!item) return `[[${escapeHtml(id)}]]`;
  const label = [item.source, item.locator].filter(Boolean).join(', ');
  return `<button type="button" class="nash-session-citation" data-evidence-ref="${escapeHtml(item.id)}" aria-label="View evidence ${escapeHtml(item.id)}${label ? `: ${escapeHtml(label)}` : ''}">${escapeHtml(item.id)}</button>`;
}

function renderReportMarkdown(src, opts = {}, evidence = []) {
  const diagrams = [];
  const tokenFor = (html) => {
    if (!html) return '';
    const tok = `ARCH${diagrams.length}`;
    diagrams.push({ tok, html });
    return `\n\n${tok}\n\n`;
  };
  const cleaned = stripArchBlocks(src || '', tokenFor)
    .replace(/```mermaid\s*([\s\S]*?)```/gi, (m, code) => tokenFor(archToHtml(parseMermaidFlow(code))));
  let html = renderMarkdown(cleaned, opts);
  if (opts.headings !== 'real') {
    const template = document.createElement('template');
    template.innerHTML = html;
    template.content.querySelectorAll('table').forEach((table) => {
      const wrapper = document.createElement('div');
      wrapper.className = 'nash-session-analysis-table-wrap';
      table.replaceWith(wrapper);
      wrapper.append(table);
    });
    html = template.innerHTML;
  }
  diagrams.forEach(({ tok, html: d }) => {
    html = html.split(`<p>${tok}</p>`).join(d).split(tok).join(d);
  });
  if (opts.evidenceMarkers === false) {
    html = html.replace(/\[\[([a-z0-9_-]+)\]\]/gi, '');
  } else if (evidence.length) {
    html = html.replace(/\[\[([a-z0-9_-]+)\]\]/gi, (match, id) => evidenceMarkerHtml(id, evidence));
  }
  return html;
}

function parseAssessmentView(text) {
  const block = String(text || '').match(
    /NASH_ASSESSMENT_V2:\s*([\s\S]*?)NASH_ASSESSMENT_V2_END/i,
  );
  if (!block) return null;
  let raw = block[1].trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '');
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) raw = raw.slice(start, end + 1);
  try {
    const parsed = JSON.parse(raw);
    if (parsed.version !== 2 || !parsed.executive || !Array.isArray(parsed.dimensionDetails)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/* ── Launcher ────────────────────────────────────────── */

function renderLauncher(block, name) {
  disposeRenderedSession(block);
  block.classList.remove('wide');
  block.innerHTML = `
    <div class="nash-session-hero">
      <div class="nash-session-mark" aria-hidden="true">
        <svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" fill="currentColor"><path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4z"/></svg>
      </div>
      <h1 class="nash-session-greeting">${greeting()}, ${name}</h1>
      <p class="nash-session-sub">What would you like to do?</p>
      <div class="nash-session-launch">
        ${LAUNCH.map((l) => `
          <button class="nash-session-launch-btn" data-action="${l.action}" type="button">
            <span class="nash-session-launch-icon" aria-hidden="true">${ICONS[l.icon]}</span>
            <span class="nash-session-launch-text">
              <span class="nash-session-launch-title">${l.text}</span>
              <span class="nash-session-launch-desc">${l.desc}</span>
            </span>
          </button>
        `).join('')}
      </div>
      <div class="nash-session-conn">
        ${isAuthenticated()
    ? '<span class="nash-session-conn-ok"><span class="nash-session-conn-dot"></span>Connected to FluffyJaws</span>'
    : '<button class="nash-session-conn-btn" type="button">Connect to FluffyJaws to run live assessments</button>'}
      </div>
    </div>
  `;

  block.querySelectorAll('.nash-session-launch-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const { action } = btn.dataset;
      if (action === 'new') document.dispatchEvent(new CustomEvent('nash:create-opportunity', { bubbles: true }));
      else if (action === 'find') window.location.href = '/';
      else if (action === 'skills') window.location.href = '/solutions/';
    });
  });

  block.querySelector('.nash-session-conn-btn')?.addEventListener('click', () => login());
}

/* Read every uploaded file: parse spreadsheets/CSV to text in the browser
   (FluffyJaws doesn't reliably mount uploads), else keep the raw bytes. */
async function processFiles(fileList) {
  const files = [];
  // eslint-disable-next-line no-restricted-syntax
  for (const f of fileList) {
    const mime = f.type || '';
    // eslint-disable-next-line no-await-in-loop
    const text = await extractFileText(f);
    let data = '';
    if (!text && f.size <= 4 * 1024 * 1024) {
      // eslint-disable-next-line no-await-in-loop
      data = await new Promise((resolve) => {
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result);
        fr.onerror = () => resolve('');
        fr.readAsDataURL(f);
      });
    }
    files.push({
      name: f.name, mime, text, data,
    });
  }
  return files;
}

/* Start a brand-new analysis: open a fresh session straight into the chat intake
   with Fluffy. Nothing is saved until the analyst adds documents or a description. */
function startNewAnalysis(block) {
  const opportunity = new URLSearchParams(window.location.search).get('opportunity') || '';
  const assessment = {
    id: newAssessmentId(),
    company: '',
    opportunity,
    status: 'draft',
    createdAt: Date.now(),
    solutions: [],
    files: [],
    messages: [],
  };
  current = assessment;
  previousResponseId = null;
  window.history.pushState({}, '', `/indextest?a=${encodeURIComponent(assessment.id)}`);
  renderAssessment(block, assessment, true);
}

function setSetupAvailability(block, unavailable) {
  block.classList.toggle('is-setting-up', unavailable);
  block.querySelectorAll('.nash-session-tab').forEach((tab) => {
    tab.disabled = unavailable;
  });
  const input = block.querySelector('.nash-session-composer .nash-session-input');
  const sendButton = block.querySelector('.nash-session-composer .nash-session-send');
  if (input) {
    input.disabled = unavailable;
    input.placeholder = unavailable
      ? 'Chat becomes available after setup…'
      : 'Ask Fluffy about this assessment, or add context…';
  }
  if (sendButton) sendButton.disabled = unavailable || !input?.value.trim();
}

/* ── Assessment view (with chat) ─────────────────────── */

/* Scroll the assessment column (or the thread itself) to the newest message. */
function scrollToBottom(thread) {
  const scroller = thread.closest('.nash-session-assess-scroll') || thread;
  scroller.scrollTop = scroller.scrollHeight;
}

const PIXEL_N_AVATAR = '<svg viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true"><rect x="3" y="3" width="2" height="10"/><rect x="5" y="4" width="2" height="2"/><rect x="6" y="6" width="2" height="2"/><rect x="8" y="8" width="2" height="2"/><rect x="9" y="10" width="2" height="2"/><rect x="11" y="3" width="2" height="10"/></svg>';

function addMessage(thread, role, html, { scroll = true } = {}) {
  const msg = document.createElement('div');
  msg.className = `nash-session-msg ${role}`;
  msg.innerHTML = role === 'assistant'
    ? `<div class="nash-session-avatar" aria-hidden="true">${PIXEL_N_AVATAR}</div><div class="nash-session-bubble">${html}</div>`
    : `<div class="nash-session-bubble">${html}</div>`;
  thread.append(msg);
  if (scroll) scrollToBottom(thread);
  return msg.querySelector('.nash-session-bubble');
}

function typingIndicator(thread) {
  const msg = document.createElement('div');
  msg.className = 'nash-session-msg assistant';
  msg.innerHTML = `<div class="nash-session-avatar" aria-hidden="true">${PIXEL_N_AVATAR}</div><div class="nash-session-bubble"><span class="nash-session-typing"><i></i><i></i><i></i></span></div>`;
  thread.append(msg);
  scrollToBottom(thread);
  return msg;
}

function dimColor(s) {
  if (s === null || s === undefined) return 'var(--ink-40)';
  if (s >= 70) return 'var(--green, #0d7a45)';
  if (s >= 50) return 'var(--amber, #b45309)';
  return 'var(--red, #eb1000)';
}

function verdictFor(score, explicit = '') {
  if (/conditional/i.test(explicit)) return { label: explicit, cls: 'conditional' };
  if (/^no[ -]?go$/i.test(explicit)) return { label: explicit, cls: 'nogo' };
  if (/^go$/i.test(explicit)) return { label: explicit, cls: 'go' };
  if (score === null || score === undefined) return { label: 'Not scored', cls: 'unscored' };
  if (score >= 70) return { label: 'Go', cls: 'go' };
  if (score >= 50) return { label: 'Conditional', cls: 'conditional' };
  return { label: 'No-go', cls: 'nogo' };
}

/* Comma-separated names of the Adobe solutions selected for this assessment. */
function solutionsLabel(a) {
  if (a && Array.isArray(a.solutions) && a.solutions.length) {
    return a.solutions.map((s) => s.name).join(', ');
  }
  return (a && a.solutionNames) || '';
}

function reportPanel(report, company) {
  if (!report) {
    return `
      <div class="nash-session-run">
        <span class="nash-session-typing"><i></i><i></i><i></i></span>
        <p class="nash-session-run-text">Preparing the assessment for <strong>${escapeHtml(company)}</strong>…</p>
      </div>
    `;
  }
  const v = verdictFor(report.score);
  const dims = report.dimensions.map((d) => `
    <div class="nash-session-dim">
      <div class="nash-session-dim-head"><span>${d.name}</span><span>${d.score}</span></div>
      <div class="nash-session-dim-track"><div class="nash-session-dim-fill" style="width:${d.score}%;background:${dimColor(d.score)}"></div></div>
    </div>
  `).join('');
  const list = (items) => `<ul class="nash-session-report-list">${items.map((i) => `<li>${escapeHtml(i)}</li>`).join('')}</ul>`;
  const section = (title, body) => (body ? `<h3 class="nash-session-report-h">${title}</h3>${body}` : '');

  return `
    <div class="nash-session-report">
      <div class="nash-session-report-top">
        <div class="nash-session-score" style="color:${dimColor(report.score)}">${report.score}<span>/ 100</span></div>
        <span class="nash-session-verdict ${v.cls}">${v.label}</span>
        ${solutionsLabel(current) ? `<span class="nash-session-report-cms">${escapeHtml(solutionsLabel(current))}</span>` : ''}
      </div>
      ${report.summary ? `<p class="nash-session-report-lead">${escapeHtml(report.summary)}</p>` : ''}

      ${section('Opportunity overview', report.overview ? `<p class="nash-session-report-summary">${escapeHtml(report.overview)}</p>` : '')}
      ${section('Detected signals', report.signals ? list(report.signals) : '')}
      ${section('Scoring dimensions', `<div class="nash-session-dims">${dims}</div>`)}
      ${section('Strengths', report.strengths ? list(report.strengths) : '')}
      ${section('Red flags', report.redFlags ? list(report.redFlags) : '')}
      ${section('Recommended products', report.products ? `<div class="nash-session-report-chips">${report.products.map((p) => `<span class="nash-session-report-chip">${escapeHtml(p)}</span>`).join('')}</div>` : '')}
      ${section('Competitive position', report.competitors ? `<p class="nash-session-report-summary">${escapeHtml(report.competitors)}</p>` : '')}
      ${section('Recommended next steps', report.nextSteps ? list(report.nextSteps) : '')}
    </div>
  `;
}

// Largest amount of extracted document text we embed in the prompt.
const MAX_DOC_CHARS = 120000;

/*
 * Extracts readable text from a file in the browser so it can go straight into
 * the prompt — we never rely on FluffyJaws mounting the upload into its tool
 * runtime (PDFs were coming back "not readable in-session"). Spreadsheets/CSV via
 * SheetJS, PDFs via pdf.js, .docx and .pptx via fflate (all loaded on demand).
 * Returns '' for formats we don't parse here (e.g. legacy binary .doc/.ppt) —
 * those still go to the model as an input_file attachment.
 */
function decodeXmlEntities(text) {
  return String(text || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

function extractDrawingMlText(xml) {
  const cleaned = String(xml || '').replace(/<a:fld\b[^>]*type="slidenum"[^>]*>[\s\S]*?<\/a:fld>/gi, '');
  const out = [];
  const tokenRe = /<a:t(?:\s[^>]*)?>([\s\S]*?)<\/a:t>|<a:br\b[^>]*\/?>|<a:tab\b[^>]*\/?>|<\/a:p>/gi;
  let match = tokenRe.exec(cleaned);
  while (match) {
    if (match[1] !== undefined) out.push(decodeXmlEntities(match[1]));
    else if (/^<a:tab/i.test(match[0])) out.push('\t');
    else out.push('\n');
    match = tokenRe.exec(cleaned);
  }
  return out.join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function resolvePptxTarget(baseDir, target) {
  const parts = `${baseDir}/${String(target || '').replace(/^\/+/, '')}`.split('/');
  const resolved = [];
  parts.forEach((part) => {
    if (!part || part === '.') return;
    if (part === '..') resolved.pop();
    else resolved.push(part);
  });
  return resolved.join('/');
}

function pptxSlidePaths(zip, strFromU8) {
  const presRaw = zip['ppt/presentation.xml'];
  const relsRaw = zip['ppt/_rels/presentation.xml.rels'];
  if (presRaw && relsRaw) {
    const relMap = new Map();
    const tagRe = /<Relationship\b([^>]*)\/?>/gi;
    const relsXml = strFromU8(relsRaw);
    let m = tagRe.exec(relsXml);
    while (m) {
      const id = m[1].match(/\bId="([^"]+)"/i)?.[1];
      const target = m[1].match(/\bTarget="([^"]+)"/i)?.[1];
      if (id && target) relMap.set(id, resolvePptxTarget('ppt', target));
      m = tagRe.exec(relsXml);
    }
    const ordered = [];
    const sldRe = /<p:sldId\b[^>]*\br:id="([^"]+)"[^>]*\/?>/gi;
    const presXml = strFromU8(presRaw);
    let s = sldRe.exec(presXml);
    while (s) {
      const target = relMap.get(s[1]);
      if (target && zip[target]) ordered.push(target);
      s = sldRe.exec(presXml);
    }
    if (ordered.length) return ordered;
  }
  return Object.keys(zip)
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
    .sort((a, b) => Number(a.match(/(\d+)\.xml$/i)[1]) - Number(b.match(/(\d+)\.xml$/i)[1]));
}

export function extractPptxTextFromZip(zip, strFromU8) {
  const slides = pptxSlidePaths(zip, strFromU8);
  const parts = [];
  let totalChars = 0;

  for (let i = 0; i < slides.length; i += 1) {
    const slidePath = slides[i];
    const slideFile = slidePath.split('/').pop();
    const slideText = extractDrawingMlText(strFromU8(zip[slidePath]));
    const relsPath = `ppt/slides/_rels/${slideFile}.rels`;
    const diagramTexts = [];
    let notesText = '';

    if (zip[relsPath]) {
      const relsXml = strFromU8(zip[relsPath]);
      const targetRe = /<Relationship\b[^>]*\bTarget="([^"]+)"[^>]*\/?>/gi;
      let rm = targetRe.exec(relsXml);
      while (rm) {
        const resolved = resolvePptxTarget('ppt/slides', rm[1]);
        if (/^ppt\/notesSlides\/notesSlide\d+\.xml$/i.test(resolved) && zip[resolved]) {
          notesText = extractDrawingMlText(strFromU8(zip[resolved]));
        } else if (/^ppt\/diagrams\/data\d+\.xml$/i.test(resolved) && zip[resolved]) {
          const dt = extractDrawingMlText(strFromU8(zip[resolved]));
          if (dt) diagramTexts.push(dt);
        }
        rm = targetRe.exec(relsXml);
      }
    }

    const body = [slideText, ...diagramTexts].filter(Boolean).join('\n\n');
    const section = [
      body,
      notesText ? `[Speaker Notes]\n${notesText}` : '',
    ].filter(Boolean).join('\n\n');

    if (section) {
      const blockText = `### Slide ${i + 1}\n${section}`;
      parts.push(blockText);
      totalChars += blockText.length;
      if (totalChars > MAX_DOC_CHARS) break;
    }
  }

  return parts.join('\n\n').slice(0, MAX_DOC_CHARS);
}

export async function extractFileText(file) {
  const name = (file.name || '').toLowerCase();
  const isText = name.endsWith('.csv') || name.endsWith('.txt')
    || name.endsWith('.json') || name.endsWith('.md')
    || file.type === 'text/csv' || file.type === 'text/plain';
  if (isText) {
    const t = await file.text();
    return t.slice(0, MAX_DOC_CHARS);
  }
  if (name.endsWith('.xlsx') || name.endsWith('.xls')) {
    try {
      const sheetjsUrl = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs';
      const XLSX = await import(sheetjsUrl);
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const sheets = wb.SheetNames.map((sheetName) => ({
        name: sheetName,
        requirements: requirementsFromRows(XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: '' }), file.name, sheetName),
      }));
      const requirements = sheets.flatMap((sheet) => sheet.requirements);
      // Context sheets first: requirement sheets are also captured in the manifest below,
      // so truncation removes duplicated rows rather than pricing, scope or decision context.
      const text = [...sheets.filter((sheet) => !sheet.requirements.length),
        ...sheets.filter((sheet) => sheet.requirements.length)]
        .map((sheet) => `### Sheet: ${sheet.name}\n${XLSX.utils.sheet_to_csv(wb.Sheets[sheet.name], { blankrows: false, strip: true })}`)
        .join('\n\n');
      const partial = text.length > MAX_DOC_CHARS
        ? '\n[NASH: auxiliary extracted text was truncated; the source question manifest below is separate.]' : '';
      return `${text.slice(0, MAX_DOC_CHARS)}${partial}${requirements.length
        ? `\nNASH_SOURCE_REQUIREMENTS:\n${JSON.stringify(requirements)}\nNASH_SOURCE_REQUIREMENTS_END` : ''}`;
    } catch (e) {
      return '';
    }
  }
  if (name.endsWith('.pdf') || file.type === 'application/pdf') {
    try {
      const pdfjsBase = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.7.76/build';
      const pdfjs = await import(`${pdfjsBase}/pdf.min.mjs`);
      pdfjs.GlobalWorkerOptions.workerSrc = `${pdfjsBase}/pdf.worker.min.mjs`;
      const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
      const parts = [];
      for (let i = 1; i <= pdf.numPages; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        const page = await pdf.getPage(i);
        // eslint-disable-next-line no-await-in-loop
        const content = await page.getTextContent();
        parts.push(content.items.map((it) => it.str).join(' '));
        if (parts.reduce((n, p) => n + p.length, 0) > MAX_DOC_CHARS) break;
      }
      return parts.join('\n\n').slice(0, MAX_DOC_CHARS);
    } catch (e) {
      return '';
    }
  }
  if (name.endsWith('.docx')) {
    try {
      const fflateUrl = 'https://cdn.jsdelivr.net/npm/fflate@0.8.2/esm/browser.js';
      const fflate = await import(fflateUrl);
      const zip = fflate.unzipSync(new Uint8Array(await file.arrayBuffer()));
      const raw = zip['word/document.xml'];
      if (!raw) return '';
      // .docx is a ZIP; word/document.xml holds the body. Turn paragraph/line/tab
      // tags into whitespace, strip the rest, and decode entities.
      const text = decodeXmlEntities(
        fflate.strFromU8(raw)
          .replace(/<w:tab\b[^>]*\/?>/g, '\t')
          .replace(/<w:br\b[^>]*\/?>/g, '\n')
          .replace(/<\/w:p>/g, '\n')
          .replace(/<[^>]+>/g, ''),
      )
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      return text.slice(0, MAX_DOC_CHARS);
    } catch (e) {
      return '';
    }
  }
  if (name.endsWith('.pptx')) {
    try {
      const fflateUrl = 'https://cdn.jsdelivr.net/npm/fflate@0.8.2/esm/browser.js';
      const fflate = await import(fflateUrl);
      const zip = fflate.unzipSync(new Uint8Array(await file.arrayBuffer()));
      return extractPptxTextFromZip(zip, fflate.strFromU8);
    } catch (e) {
      return '';
    }
  }
  return '';
}

function setStatusDone() {
  current.status = 'done';
}

/* Rendered report HTML for the published DA page body. */
function reportHtmlForPublish(a) {
  let header = `<h1>${escapeHtml(a.company)}</h1>`;
  const score = assessmentScore(a);
  if (score !== null) {
    const label = a.verdict || verdictFor(score).label;
    const platform = a.cms && a.cms.toLowerCase() !== 'n/a'
      ? ` · <strong>Platform:</strong> ${escapeHtml(a.cms)}` : '';
    header += `<p><strong>Fit score:</strong> ${score} / 100 — ${escapeHtml(label)}${platform}</p>`;
  } else if (a.assessmentView?.scoring) {
    header += `<p><strong>Assessment:</strong> ${escapeHtml(a.verdict || 'Not scored')} · Not numerically scored</p>`;
  }
  if (isCanonicalAssessment(a.assessmentView)) {
    const content = assessmentOverviewHtml(a)
      + a.dimensions.map((dimension, index) => dimensionReadingHtml(dimension, index, a)
        .replace(' hidden>', '>')).join('')
      + customerReferencesHtml(a) + decisionQualityHtml(a);
    return header + content.replace(/<details\b[^>]*>/g, '<section>')
      .replace(/<\/details>/g, '</section>').replace(/<summary>/g, '<h3>')
      .replace(/<\/summary>/g, '</h3>');
  }
  let body = '';
  if (a.reportMarkdown) body = renderReportMarkdown(a.reportMarkdown, { headings: 'real' }, a.evidence || []);
  else if (a.report) body = reportPanel(a.report, a.company);
  else if (a.reportHtml) body = a.reportHtml;
  return header + body;
}

/* Reflect on the composer menu Re-run control when chat notes exist. */
function renderRerunState(block) {
  const buttons = block?.querySelectorAll?.('.nash-session-rerun') || [];
  if (!buttons.length || !current) return;
  const pending = !!current.notesSinceRun;
  buttons.forEach((btn) => {
    btn.classList.toggle('has-notes', pending);
  });
}

function setRerunBusy(block, busy) {
  block.querySelectorAll('.nash-session-rerun').forEach((btn) => { btn.disabled = busy; });
}

/* This browser's own editable copy of a published report, when it has one. */
function ownLocalCopy(a) {
  const own = a?.published && a.id ? getAssessment(a.id) : null;
  return own && !own.published ? own : null;
}

function headScoreHtml(a) {
  const score = assessmentScore(a);
  if (score === null && !a.assessmentView?.scoring) return '';
  const verdict = verdictFor(score, a.verdict);
  return `<div class="nash-session-qual-score">
            <div class="nash-session-qual-ring${score === null ? ' nash-session__unscored' : ''}" style="color:${dimColor(score)}">${score === null ? 'Not scored' : `${score}<span>/ 100</span>`}</div>
            <span class="nash-session-verdict ${verdict.cls}">${escapeHtml(a.verdict || verdict.label)}</span>
          </div>`;
}

function headShareHtml(a) {
  if (!(a.reportMarkdown || a.report || a.reportHtml)) return '';
  return `<div class="nash-session-share">
    <button type="button" class="nash-session-head-share" aria-haspopup="menu" aria-expanded="false" title="Share report link or copy brief for Slack / Teams">
      <span>Share</span><span class="nash-ed-nav__caret" aria-hidden="true">&#x25BE;</span>
    </button>
    <div class="nash-session-share-menu" role="menu" hidden>
      <button type="button" class="nash-session-share-item" data-share="link" role="menuitem">Copy URL</button>
      <button type="button" class="nash-session-share-item" data-share="brief" role="menuitem">Copy solution rationale</button>
      <button type="button" class="nash-session-share-item" data-share="markdown" role="menuitem">Copy markdown</button>
    </div>
  </div>`;
}

async function handleShareAction(mode, notify) {
  if (!current) return false;
  const url = current.publishedUrl || window.location.href;
  let ok = false;
  if (mode === 'brief') {
    ok = await copyRichText(buildExecBrief(current, { url }));
  } else {
    let text = url;
    if (mode === 'markdown') {
      const score = assessmentScore(current);
      const verdict = current.verdict || (score !== null ? verdictFor(score).label : 'Qualitative');
      text = current.reportMarkdown
        || `# ${current.company || 'Qualification'} — ${score ?? '—'}/100 (${verdict})\n\n${current.assessmentView?.executive?.summary || ''}`;
    }
    ok = await copyText(text);
  }
  if (ok) {
    const labels = {
      link: 'Copied URL',
      brief: 'Copied solution rationale',
      markdown: 'Copied markdown',
    };
    notify?.(labels[mode] || 'Copied!');
  }
  return ok;
}

function wireShareActions(block) {
  const wrap = block.querySelector('.nash-session-share');
  if (!wrap || wrap.dataset.wired === 'true') return;
  wrap.dataset.wired = 'true';
  const toggle = wrap.querySelector('.nash-session-head-share');
  const menu = wrap.querySelector('.nash-session-share-menu');
  const close = () => {
    if (!menu || !toggle) return;
    menu.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
  };
  const signal = renderBindings.get(block)?.signal;
  toggle?.addEventListener('click', (event) => {
    event.stopPropagation();
    const open = menu.hidden;
    menu.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
  }, { signal });
  document.addEventListener('click', (event) => {
    if (!wrap.contains(event.target)) close();
  }, { signal });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') close();
  }, { signal });
  wrap.querySelectorAll('.nash-session-share-item').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const mode = btn.dataset.share;
      const toastEl = block.querySelector('.nash-ed-toast');
      const notify = (msg) => {
        if (toastEl) {
          toastEl.textContent = msg;
          toastEl.hidden = false;
          window.clearTimeout(toastEl.nashTimer);
          toastEl.nashTimer = window.setTimeout(() => { toastEl.hidden = true; }, 2200);
        }
        const label = toggle?.querySelector('span');
        if (label) {
          const prev = label.textContent;
          label.textContent = mode === 'link' ? 'Copied' : 'Copied!';
          window.setTimeout(() => { label.textContent = prev; }, 1600);
        }
      };
      await handleShareAction(mode, notify);
      close();
    }, { signal });
  });
}

function editorialHeadHtml(a) {
  return `
    <div class="nash-ed-head-left">
      ${editorialHeadTabsHtml(a)}
    </div>
    <div class="nash-session-assess-actions nash-ed-head-actions">
      <div class="nash-session-head-team-wrap">${renderTeamHeaderHtml(a)}</div>
      ${headShareHtml(a)}
    </div>
    <div class="nash-ed-top-progress" aria-hidden="true"></div>
  `;
}

function refreshTeamTrigger(block) {
  const wrap = block.querySelector('.nash-session-head-team-wrap');
  if (!wrap || !current) return;
  wrap.innerHTML = renderTeamHeaderHtml(current);
}

function wireTeamActions(block) {
  const wrap = block.querySelector('.nash-session-head-team-wrap');
  if (!wrap || wrap.dataset.wired === 'true') return;
  wrap.dataset.wired = 'true';
  const signal = renderBindings.get(block)?.signal;
  wrap.addEventListener('click', (event) => {
    if (!event.target.closest('[data-ed-team]') || !current) return;
    openTeamModal(current, {
      onCopyLink: () => handleShareAction('link'),
      onChange: () => refreshTeamTrigger(block),
    });
  }, { signal });
}

function wireEditorial(block) {
  const signal = renderBindings.get(block)?.signal;
  const openTeam = () => {
    if (!current) return;
    openTeamModal(current, {
      onCopyLink: () => handleShareAction('link'),
      onChange: () => refreshTeamTrigger(block),
    });
  };
  wireEditorialReport(block, {
    signal,
    onShareAction: (mode, notify) => handleShareAction(mode, notify),
    onTeamAction: openTeam,
    onTabChange: () => {
      assessmentWorkspaceFor(block)?.refresh();
    },
    onRename: (nextName, notify) => {
      if (!current || current.published || !canEdit(current.user)) return;
      current.assessmentName = nextName;
      current.updatedAt = Date.now();
      persist(current);
      if (current.publishedSlug || current.reportMarkdown) {
        publishAutomatically(block);
      }
      notify('Assessment renamed');
    },
  });
}

/* After a run, the header upgrades to the unified editorial bar with tabs, theme
   toggle, Re-run, and Share (no duplicate title or score ring). */
function refreshHeadActions(block) {
  const head = block.querySelector('.nash-session-assess-head');
  const assess = block.querySelector('.nash-session-assess');
  if (!head || !current) return;
  const hasReport = Boolean(current.reportMarkdown || current.report || current.reportHtml);
  if (hasReport && block.querySelector('.nash-ed-report')) {
    assess?.classList.add('nash-session-assess--editorial');
    head.classList.add('nash-session-assess-head--editorial');
    head.innerHTML = editorialHeadHtml(current);
    wireShareActions(block);
    wireTeamActions(block);
    renderRerunState(block);
    return;
  }
  const actions = block.querySelector('.nash-session-assess-actions');
  if (!actions) return;
  actions.querySelector('.nash-session-share')?.remove();
  actions.querySelector('.nash-session-head-rerun')?.remove();
  actions.querySelector('.nash-session-qual-score')?.remove();
  actions.insertAdjacentHTML('afterbegin', `${headShareHtml(current)}`);
  actions.insertAdjacentHTML('beforeend', headScoreHtml(current));
  wireShareActions(block);
  renderRerunState(block);
}

async function publishAutomatically(block, attempt = 0) {
  if (!current || !(current.reportMarkdown || current.report)) return;
  if (current.autoPublish === false) return;
  if (publishRetryTimer) {
    window.clearTimeout(publishRetryTimer);
    publishRetryTimer = null;
  }
  current.publishState = 'publishing';
  delete current.publishError;
  persist(current);
  try {
    const res = await publishAssessment(
      current,
      reportHtmlForPublish(current),
      getUserInfo()?.email || '',
    );
    current.publishedUrl = res.url;
    current.publishedSlug = res.slug;
    current.publishedAt = Date.now();
    current.publishedRev = current.reportRev || current.publishedAt;
    current.publishState = 'published';
    delete current.publishError;
    persist(current);
  } catch (error) {
    current.publishState = 'error';
    current.publishError = error.message;
    persist(current);
    const delays = [15000, 45000, 120000];
    if (attempt < delays.length) {
      publishRetryTimer = window.setTimeout(
        () => publishAutomatically(block, attempt + 1),
        delays[attempt],
      );
    } else {
      // eslint-disable-next-line no-console
      console.error('Nash background report sync failed after retries', error);
    }
  }
}

const SVG = (p) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
// One distinct icon per section position (standard 7-section order).
// Section nav icons, keyed by label so re-ordering sections never misaligns them.
const SECTION_ICONS = {
  Decision: SVG('<path d="M12 3 4 6v5c0 5 3.4 8.6 8 10 4.6-1.4 8-5 8-10V6l-8-3z"/><path d="m8.5 12 2.2 2.2 4.8-5"/>'),
  'Use Cases': SVG('<path d="M4 5h16M4 12h16M4 19h16"/><circle cx="7" cy="5" r="1"/><circle cx="7" cy="12" r="1"/><circle cx="7" cy="19" r="1"/>'),
  'Demo Storyline': SVG('<polygon points="5 3 19 12 5 21 5 3"/>'),
  Architecture: SVG('<rect x="3" y="3" width="7" height="6" rx="1"/><rect x="14" y="15" width="7" height="6" rx="1"/><path d="M10 6h4a3 3 0 0 1 3 3v6"/>'),
  'Evidence & Risks': SVG('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M9 15h6M9 11h2"/>'),
  Overview: SVG('<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>'),
  Market: SVG('<line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/>'),
  Business: SVG('<rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/>'),
  'Tech Fit': SVG('<rect x="4" y="4" width="16" height="16" rx="2"/><rect x="9" y="9" width="6" height="6"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M20 9h3M20 14h3M1 9h3M1 14h3"/>'),
  Discovery: SVG('<circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>'),
  Competition: SVG('<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/>'),
  Recommendation: SVG('<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" y1="22" x2="4" y2="15"/>'),
  Rationale: SVG('<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="9" y1="13" x2="15" y2="13"/><line x1="9" y1="17" x2="13" y2="17"/>'),
  Accelerators: SVG('<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>'),
  'AI & Agents': SVG('<path d="M12 3l1.8 4.4L18.2 9.2 13.8 11 12 15.4 10.2 11 5.8 9.2 10.2 7.4z"/><path d="M18.5 14.5l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z"/>'),
};
function sectionIcon(label) {
  return SECTION_ICONS[label] || SECTION_ICONS.Overview;
}

/* Map a heading to one of the ten canonical section labels, or null if it isn't
   one (so sub-headings like "Customer Context" or "Budget Indication" don't
   become nav sections). */
function canonicalSectionLabel(title) {
  const t = title.toLowerCase();
  if (/evidence.*risk|risk.*evidence/.test(t)) return 'Evidence & Risks';
  if (/demo|storyline/.test(t)) return 'Demo Storyline';
  if (/use cases?/.test(t)) return 'Use Cases';
  if (/architect/.test(t)) return 'Architecture';
  if (/decision/.test(t)) return 'Decision';
  if (/coworker|agentic|agents?\b/.test(t)) return 'AI & Agents';
  if (/executive|overview/.test(t)) return 'Overview';
  if (/market|financial|intelligence/.test(t)) return 'Market';
  if (/business/.test(t)) return 'Business';
  if (/technical|architect|tech/.test(t)) return 'Tech Fit';
  if (/qualification|discovery|question/.test(t)) return 'Discovery';
  if (/rationale/.test(t)) return 'Rationale';
  if (/accelerat|reference/.test(t)) return 'Accelerators';
  if (/competition|competitive|win|position/.test(t)) return 'Competition';
  if (/recommendation|scope|final|verdict/.test(t)) return 'Recommendation';
  return null;
}

/* Short nav label for a section, matched from its heading text. */
function sectionLabel(title) {
  return canonicalSectionLabel(title) || title.replace(/^\d+[.)]\s*/, '').slice(0, 24);
}

/* Split into the ten canonical report sections. Only a top-level (#) heading
   that maps to a canonical label starts a section, and each label is taken once
   (first occurrence) — so Rationale sub-headings (Customer Context, Budget
   Indication, a second "Recommendation Summary", …) and deeper headings stay in
   the body instead of exploding or duplicating the nav. */
function splitReportSections(md) {
  if (!md) return [];
  const lines = md.split('\n');
  const canonical = [];
  const seen = new Set();
  let cur = null;
  lines.forEach((line) => {
    const h = line.match(/^#(?!#)\s+(.+)$/);
    const label = h ? canonicalSectionLabel(h[1].trim()) : null;
    if (label && !seen.has(label)) {
      seen.add(label);
      cur = { title: h[1].trim(), md: '' };
      canonical.push(cur);
    } else if (cur) {
      cur.md += `${line}\n`;
    }
  });
  if (canonical.length >= 2) return canonical;
  // Fallback for reports that don't use canonical "# " section headings.
  const scan = (re) => {
    const out = [];
    let c = null;
    lines.forEach((line) => {
      const m = line.match(re);
      if (m) { c = { title: m[1].trim(), md: '' }; out.push(c); } else if (c) c.md += `${line}\n`;
    });
    return out;
  };
  const h1 = scan(/^#(?!#)\s+(.+)$/);
  return h1.length >= 2 ? h1 : scan(/^#{1,2}(?!#)\s+(.+)$/);
}

function hasExperimentalReportShape(markdown) {
  const labels = splitReportSections(markdown).map((section) => sectionLabel(section.title));
  const experimental = ['Decision', 'Use Cases', 'Demo Storyline', 'Architecture', 'Evidence & Risks'];
  return labels.length === experimental.length
    && experimental.every((label, index) => labels[index] === label);
}

function confidencePanelHtml(confidence, evidence) {
  if (!Array.isArray(confidence) || !confidence.length) return '';
  const evidenceById = new Map((evidence || []).map((item) => [item.id.toLowerCase(), item]));
  const renderList = (value, emptyLabel) => {
    const values = String(value || '').split(';').map((item) => item.trim())
      .filter((item) => item && item.toLowerCase() !== 'none');
    if (!values.length) return `<p class="nash-session-confidence-empty">${escapeHtml(emptyLabel)}</p>`;
    return `<ul>${values.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`;
  };
  return `<section class="nash-session-confidence" aria-label="Score confidence and open questions">
    <div class="nash-session-confidence-head">
      <div>
        <span class="nash-session-evidence-eyebrow">Decision quality</span>
        <h2>Confidence and open questions</h2>
      </div>
      <p>See the evidence, assumptions and unknowns behind each conclusion.</p>
    </div>
    <div class="nash-session-confidence-list">${confidence.map((item, index) => {
    const facts = item.factRefs.map((id) => evidenceById.get(id.toLowerCase())).filter(Boolean);
    return `<details class="nash-session-confidence-item"${index === 0 ? ' open' : ''}>
        <summary>
          <span class="nash-session-confidence-dimension">${escapeHtml(item.dimension)}</span>
          <span class="nash-session-confidence-summary">
            <span class="nash-session-confidence-level is-${escapeHtml(item.level.toLowerCase())}">${escapeHtml(item.level)}</span>
            ${item.swing ? `<span class="nash-session-confidence-swing">${escapeHtml(item.swing)}</span>` : ''}
          </span>
        </summary>
        <div class="nash-session-confidence-body">
          <div>
            <h3>Linked evidence</h3>
            ${facts.length ? `<ul>${facts.map((fact) => `<li><strong>${escapeHtml(fact.id)}</strong> ${escapeHtml(fact.claim)}</li>`).join('')}</ul>` : '<p class="nash-session-confidence-empty">No verified fact linked.</p>'}
          </div>
          <div>
            <h3>Assumptions</h3>
            ${renderList(item.assumptions, 'No material assumption recorded.')}
          </div>
          <div>
            <h3>Unknowns</h3>
            ${renderList(item.unknowns, 'No critical unknown recorded.')}
          </div>
          <div class="nash-session-confidence-change">
            <h3>What would change this conclusion?</h3>
            <p>${escapeHtml(item.scoreChanger)}</p>
          </div>
        </div>
      </details>`;
  }).join('')}</div>
  </section>`;
}

const EVIDENCE_TYPE_LABELS = {
  'customer-document': 'Customer document',
  'analyst-context': 'Analyst context',
  'adobe-knowledge': 'Adobe knowledge',
  'public-source': 'Public source',
  'internal-source': 'Internal source',
  'source-citation': 'Cited in source document',
};

const evidenceTypeLabel = (item) => (isTrustBaselineEvidence(item)
  ? 'Adobe trust baseline' : EVIDENCE_TYPE_LABELS[item.type] || 'Supporting evidence');

function evidencePanelHtml(evidence) {
  if (!Array.isArray(evidence) || !evidence.length) return '';
  return `<section class="nash-session-evidence" aria-label="Evidence used">
    <div class="nash-session-evidence-head">
      <div>
        <span class="nash-session-evidence-eyebrow">Traceable assessment</span>
        <h2>Evidence used</h2>
      </div>
      <span class="nash-session-evidence-count">${evidence.length} ${evidence.length === 1 ? 'source' : 'sources'}</span>
    </div>
    <div class="nash-session-evidence-list">${evidence.map((item) => {
    const type = evidenceTypeLabel(item);
    const locator = /^https?:\/\//i.test(item.locator)
      ? `<a href="${escapeHtml(item.locator)}" target="_blank" rel="noopener">Open source</a>`
      : escapeHtml(item.locator);
    return `<article class="nash-session-evidence-item" data-evidence-id="${escapeHtml(item.id)}" tabindex="-1">
        <div class="nash-session-evidence-meta">
          <span class="nash-session-evidence-id">${escapeHtml(item.id)}</span>
          <span class="nash-session-evidence-type">${escapeHtml(type)}</span>
        </div>
        <h3>${escapeHtml(item.source)}</h3>
        ${locator ? `<div class="nash-session-evidence-locator">${locator}</div>` : ''}
        <p>${escapeHtml(item.claim)}</p>
      </article>`;
  }).join('')}</div>
  </section>`;
}

function dimensionEvidenceHtml(dimension, evidence) {
  const byId = new Map((evidence || []).map((item) => [item.id.toLowerCase(), item]));
  const refs = dimension.detail?.evidenceRefs?.length
    ? dimension.detail.evidenceRefs : dimension.evidenceRefs;
  const items = (refs || [])
    .map((id) => byId.get(id.toLowerCase())).filter(Boolean);
  if (!items.length) return '<p class="nash-session-gallery-empty">No evidence is linked directly to this score yet.</p>';
  return `<ul>${items.map((item) => `<li>
      <strong>${escapeHtml(item.source)}</strong>
      <p>${escapeHtml(item.claim)}</p>
      <span>${escapeHtml(evidenceTypeLabel(item))}${item.locator ? ` · ${escapeHtml(item.locator)}` : ''}</span>
    </li>`).join('')}</ul>`;
}

function listItemsHtml(items, empty) {
  if (!Array.isArray(items) || !items.length) {
    return `<p class="nash-session-gallery-empty">${escapeHtml(empty)}</p>`;
  }
  return `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`;
}

function requirementStatusClass(status) {
  const value = String(status || '').toLowerCase();
  if (value === 'covered') return 'covered';
  if (value.includes('partial')) return 'partial';
  if (value.includes('gap')) return 'gap';
  return 'clarify';
}

const DRAFT_AGREEMENT_LABELS = {
  agrees: 'matches the draft',
  upgraded: 'improves on the draft',
  downgraded: 'below the draft',
  answered: 'answers an open draft',
  open: 'still open',
};

/* Requirement sources: public links open directly; other evidence opens the register. */
function requirementSourcesHtml(refs, evidence = []) {
  if (!Array.isArray(refs) || !refs.length) return '<span class="nash-session__unsourced">No source cited</span>';
  return refs.map((id) => {
    const item = evidence.find((entry) => entry.id.toLowerCase() === String(id).toLowerCase());
    if (item && isCustomerShareableUrl(item.locator)) {
      return `<a class="nash-session__source-link" href="${escapeHtml(item.locator)}" target="_blank" rel="noopener" title="${escapeHtml(item.claim || item.source)}">${escapeHtml(item.source)}</a>`;
    }
    return scoreEvidenceHtml([id], evidence);
  }).join('');
}

const COVERAGE_PARTS = [
  ['standard', 'covered', 'Standard / config', 'met as standard or by configuration'],
  ['custom', 'partial', 'Custom / partner', 'custom work or a partner'],
  ['open', 'clarify', 'Open', 'still open'],
  ['unsupported', 'gap', 'Not supported', 'not supported'],
];

const OFFER_LABELS = {
  'Add-on': 'Add-on',
  'Not included': 'Outside the Adobe offer',
  Unknown: 'Offer unknown',
};

/* The four parts of coverage by priority weight: chips with row counts and one stacked bar. */
function coveragePartsHtml(parts) {
  const label = COVERAGE_PARTS.map(([key, , , phrase]) => `${parts[key].percent}% ${phrase}`).join(', ');
  return {
    chips: COVERAGE_PARTS.map(([key, tone, name]) => `<span class="${tone}"><b>${parts[key].percent}%</b>${name}<small>${parts[key].rows} ${parts[key].rows === 1 ? 'row' : 'rows'}</small></span>`).join(''),
    bar: `<div class="nash-session-coverage-bar" role="img" aria-label="By priority weight: ${escapeHtml(label)}">${COVERAGE_PARTS
      .filter(([key]) => parts[key].percent)
      .map(([key, tone]) => `<i class="${tone}" style="width:${parts[key].percent}%"></i>`).join('')}</div>`,
  };
}

function coverageBreakdownHtml(functional) {
  if (!functional?.counts) return '';
  const parts = Object.entries(functional.counts).filter(([, count]) => count)
    .map(([fit, count]) => `${escapeHtml(fit)} ${count}`);
  const addOns = functional.offers?.addOns || [];
  return `<p class="nash-session__coverage-note">Shares are by priority weight (Must ×3, Should ×2); the coverage score counts custom, partner and open requirements as half.<br>${parts.join(' · ')}${functional.unsourced ? ` · ${functional.unsourced} without a cited source` : ''}${addOns.length ? `<br><b>Add-ons the proposal must include (${addOns.length}):</b> ${escapeHtml(addOns.join(', '))}` : ''}${functional.mustGaps?.length ? `<br><b>Must requirements not supported:</b> ${escapeHtml(functional.mustGaps.join(', '))}` : ''}</p>`;
}

function requirementsAnalysisHtml(requirements, coverage, evidence, scoring) {
  if (!Array.isArray(requirements) || !requirements.length) return '';
  const fitted = requirements.some((item) => item.fit);
  const functional = scoring?.functionalCoverage;
  const counts = requirements.reduce((totals, requirement) => {
    const key = requirementStatusClass(requirement.status);
    totals[key] += 1;
    return totals;
  }, {
    covered: 0, partial: 0, clarify: 0, gap: 0,
  });
  let label = coverage?.status === 'verified-manifest' ? 'Complete source-question traceability' : 'Recorded requirement review';
  if (fitted && functional) label = `Coverage score ${functional.percent}% · rating ${functional.rating} / 5`;
  // Records saved before the four-part split get it from their rows.
  const parts = fitted && (functional?.parts || functionalCoverage(requirements)?.parts);
  const split = parts ? coveragePartsHtml(parts) : null;
  const fitCell = (item) => {
    const agreement = DRAFT_AGREEMENT_LABELS[draftAgreement(item)];
    const offer = OFFER_LABELS[item.offer];
    return `<span class="nash-session-coverage-status ${requirementStatusClass(item.status)}">${escapeHtml(item.fit || item.status || 'Needs clarification')}</span>${offer ? `<span class="nash-session-offer-tag${item.offer === 'Add-on' ? ' add-on' : ''}">${escapeHtml(offer)}</span>` : ''}${item.draft?.answer ? `<small>Draft: ${escapeHtml(item.draft.answer)}${agreement ? ` · ${escapeHtml(agreement)}` : ''}</small>` : ''}`;
  };
  return `<section class="nash-session-special-analysis">
    <div class="nash-session-analysis-head">
      <div><span>${escapeHtml(label)}</span><h3>Functional coverage · ${requirements.length} requirements</h3></div>
      <div class="nash-session-coverage-summary">
        ${split ? split.chips : `<span><b>${counts.covered}</b>Covered</span>
        <span><b>${counts.partial}</b>Partial</span>
        <span><b>${counts.clarify}</b>Clarify</span>
        <span><b>${counts.gap}</b>Gap</span>`}
      </div>
    </div>
    ${split ? split.bar : ''}
    ${fitted ? coverageBreakdownHtml(functional) : ''}
    <div class="nash-session__req-toolbar" role="search">
      <input type="search" class="nash-session__req-search" placeholder="Filter requirements by keyword, ID, or product…" aria-label="Filter requirements"/>
      <div class="nash-session__req-filters" role="group" aria-label="Filter by status">
        <button type="button" class="nash-session__req-chip active" data-req-filter="all">All (${requirements.length})</button>
        ${counts.covered ? `<button type="button" class="nash-session__req-chip" data-req-filter="covered">Covered (${counts.covered})</button>` : ''}
        ${counts.partial ? `<button type="button" class="nash-session__req-chip" data-req-filter="partial">Partial (${counts.partial})</button>` : ''}
        ${counts.clarify ? `<button type="button" class="nash-session__req-chip" data-req-filter="clarify">Clarify (${counts.clarify})</button>` : ''}
        ${counts.gap ? `<button type="button" class="nash-session__req-chip" data-req-filter="gap">Gap (${counts.gap})</button>` : ''}
      </div>
    </div>
    <div class="nash-session-analysis-table-wrap"><table>
      <thead><tr><th>ID</th><th>${fitted ? 'Fit' : 'Status'}</th><th>Requirement</th><th>Adobe response</th><th>Solution / deployment</th><th>${fitted ? 'Sources' : 'Validation'}</th></tr></thead>
      <tbody>${requirements.map((item) => `<tr data-req-status="${requirementStatusClass(item.status)}">
        <td>${escapeHtml(item.id || '—')}${item.priority ? `<small>Priority: ${escapeHtml(item.priority)}</small>` : ''}${item.sourceId && item.sourceId !== item.id ? `<small>Source ID: ${escapeHtml(item.sourceId)}</small>` : ''}</td>
        <td>${fitted ? fitCell(item) : `<span class="nash-session-coverage-status ${requirementStatusClass(item.status)}">${escapeHtml(item.status || 'Needs clarification')}</span>`}</td>
        <td><strong>${escapeHtml(item.requirement || '')}</strong>${item.category ? `<small>${escapeHtml(item.category)}</small>` : ''}${item.source ? `<small>${escapeHtml(item.source)}${item.sourceLocator ? ` · ${escapeHtml(item.sourceLocator)}` : ''}</small>` : ''}</td>
        <td>${escapeHtml(item.response || '')}${item.caveat ? `<small>${escapeHtml(item.caveat)}</small>` : ''}${!fitted && item.evidenceRefs?.length ? `<small>${scoreEvidenceHtml(item.evidenceRefs, evidence)}</small>` : ''}</td>
        <td>${escapeHtml(item.solution || '')}</td>
        <td>${fitted ? requirementSourcesHtml(item.evidenceRefs, evidence) : `${escapeHtml(item.validation || '')}${item.owner ? `<small>Owner: ${escapeHtml(item.owner)}</small>` : ''}`}</td>
      </tr>`).join('')}</tbody>
    </table></div>
  </section>`;
}

/* [row label, summary singular, summary plural] */
const COMPETITOR_STATUSES = {
  incumbent: ['Incumbent', 'incumbent', 'incumbents'],
  named: ['Named by the customer', 'named by the customer', 'named by the customer'],
  typical: ['Typical alternative · not named by the customer', 'typical alternative', 'typical alternatives'],
};

/* Incumbents first, then competitors the customer named, then typical alternatives. */
function competitorAnalysisHtml(competitors) {
  if (!Array.isArray(competitors) || !competitors.length) return '';
  const order = Object.keys(COMPETITOR_STATUSES);
  const rank = (item) => (order.includes(item.status) ? order.indexOf(item.status) : order.length);
  const sorted = [...competitors].sort((a, b) => rank(a) - rank(b));
  const known = competitors.every((item) => COMPETITOR_STATUSES[item.status]);
  const summary = known ? order.map((status) => {
    const count = competitors.filter((item) => item.status === status).length;
    const [, one, many] = COMPETITOR_STATUSES[status];
    return count ? `${count} ${count > 1 ? many : one}` : '';
  }).filter(Boolean).join(' · ') : 'Named alternatives';
  return `<section class="nash-session-special-analysis">
    <div class="nash-session-analysis-head"><div><span>${escapeHtml(summary)}</span><h3>Competitive proof plan</h3></div></div>
    <div class="nash-session-analysis-table-wrap"><table>
      <thead><tr><th>Competitor</th><th>Adobe can win</th><th>Adobe may lose</th><th>Proof required</th></tr></thead>
      <tbody>${sorted.map((item) => `<tr>
        <td><strong>${escapeHtml(item.name || '')}</strong>${item.status ? `<small>${escapeHtml(COMPETITOR_STATUSES[item.status]?.[0] || item.status)}</small>` : ''}</td>
        <td>${escapeHtml(item.win || '')}</td>
        <td>${escapeHtml(item.lose || '')}</td>
        <td>${escapeHtml(item.proof || '')}</td>
      </tr>`).join('')}</tbody>
    </table></div>
  </section>`;
}

function deliveryAnalysisHtml(deliveryPath) {
  if (!Array.isArray(deliveryPath) || !deliveryPath.length) return '';
  return `<section class="nash-session-special-analysis">
    <div class="nash-session-analysis-head"><div><span>Phased delivery</span><h3>Crawl, walk, run</h3></div></div>
    <div class="nash-session-delivery-path">${deliveryPath.map((item) => `<article>
      <span>${escapeHtml(item.phase || 'Phase')}</span>
      ${item.objective ? `<h4>${escapeHtml(item.objective)}</h4>` : ''}
      <dl>
        <div><dt>Entry gate</dt><dd>${escapeHtml(item.entryGate || '')}</dd></div>
        <div><dt>Exit gate</dt><dd>${escapeHtml(item.exitGate || '')}</dd></div>
      </dl>
      ${listItemsHtml(item.work, 'No workstream specified.')}
      ${item.agent ? `<p class="nash-session-agent-note"><strong>Agent / EMA</strong>${escapeHtml(item.agent)}</p>` : ''}
    </article>`).join('')}</div>
  </section>`;
}

function dimensionSpecialAnalysisHtml(dimension, assessment) {
  const name = dimension.dimension.toLowerCase();
  const view = assessment.assessmentView || {};
  if (name === 'functional coverage') {
    const { requirements, inputCoverage, scoring } = view;
    return requirementsAnalysisHtml(requirements, inputCoverage, assessment.evidence, scoring);
  }
  if (name === 'competitive position') return competitorAnalysisHtml(view.competitors);
  if (name === 'delivery risk') return deliveryAnalysisHtml(view.deliveryPath);
  return '';
}

function scoreEvidenceHtml(refs, evidence = []) {
  if (!Array.isArray(refs) || !refs.length) return 'No source linked';
  return refs.map((id) => (typeof id === 'string'
    && evidence.some((item) => item.id.toLowerCase() === id.toLowerCase())
    ? evidenceMarkerHtml(id, evidence)
    : `<span>Source ${escapeHtml(String(id))} not found</span>`)).join(' ');
}

function scoreBreakdownHtml(dimension, detail, evidence) {
  const breakdown = scoreBreakdownFor(dimension, detail);
  if (breakdown.status === 'missing') return '';
  if (!['valid', 'unscored', 'rubric'].includes(breakdown.status)) {
    return '<p class="nash-session__score-warning" role="alert">The supplied criterion breakdown does not reconcile with the recorded score or contains invalid values. The recorded score is unchanged; the points breakdown cannot be verified.</p>';
  }
  const unscored = breakdown.status !== 'valid';
  let label = escapeHtml(`${breakdown.scored} / ${breakdown.max} weighted points`);
  let title = 'Score breakdown';
  if (breakdown.status === 'unscored') {
    label = 'Evidence-led qualitative review';
    title = 'Reasons behind the conclusion';
  } else if (breakdown.status === 'rubric') {
    label = breakdown.rating === null ? 'Rubric review' : `Rated ${breakdown.rating} / 5`;
    title = 'Reasons for this rating';
  }
  return `<section class="nash-session-special-analysis nash-session__score-breakdown">
    <div class="nash-session-analysis-head"><div><span>${label}</span><h3>${title}</h3></div></div>
    <div class="nash-session-analysis-table-wrap"><table>
      <thead><tr><th>Criterion</th><th>${unscored ? 'Finding' : 'Points'}</th><th>${unscored ? 'Reason' : 'Why these points'}</th><th>Evidence</th></tr></thead>
      <tbody>${breakdown.criteria.map((item) => `<tr>
        <td><strong>${escapeHtml(item.criterion)}</strong></td>
        <td>${escapeHtml(unscored ? item.status : `${item.scored} / ${item.max}`)}</td>
        <td>${escapeHtml(item.rationale)}</td>
        <td>${scoreEvidenceHtml(item.evidenceRefs, evidence)}</td>
      </tr>`).join('')}</tbody>
    </table></div>
  </section>`;
}

function structuredDimensionSectionsHtml(detail, evidence) {
  return (detail?.sections || []).map((section) => `<section class="nash-session-special-analysis">
    <div class="nash-session-analysis-head"><div><h3>${escapeHtml(section.title)}</h3></div></div>
    ${section.paragraphs.map((paragraph) => `<p class="nash-session__dimension-analysis">${escapeHtml(paragraph)}</p>`).join('')}
    ${section.table ? `<div class="nash-session-analysis-table-wrap"><table>
      <thead><tr>${section.table.columns.map((column) => `<th>${escapeHtml(column)}</th>`).join('')}</tr></thead>
      <tbody>${section.table.rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join('')}</tr>`).join('')}</tbody>
    </table></div>` : ''}
    <div class="nash-session__section-evidence">${scoreEvidenceHtml(section.evidenceRefs, evidence)}</div>
  </section>`).join('');
}

function dimensionReadingHtml(dimension, index, assessment) {
  const confidence = (assessment.confidence || []).find(
    (item) => item.dimension.toLowerCase() === dimension.dimension.toLowerCase(),
  );
  const detail = (assessment.assessmentView?.dimensionDetails || []).find(
    (item) => item.name?.toLowerCase() === dimension.dimension.toLowerCase(),
  );
  const dimensionWithDetail = { ...dimension, detail };
  const pct = dimensionPercent(dimension);
  const rationale = detail?.scoreRationale || detail?.takeaway || dimension.notes || '';
  const unknowns = Array.isArray(detail?.unknowns) ? detail.unknowns : [];
  const assumptions = Array.isArray(detail?.assumptions) ? detail.assumptions : [];
  const provisional = detail?.scoreBasis === 'provisional'
    || confidence?.level?.toLowerCase() === 'low';
  const uncertainty = unknowns.length || assumptions.length || confidence?.scoreChanger;
  const rated = Number.isInteger(dimension.rating);
  const upside = rated && !dimension.max;
  let basis = provisional ? 'Provisional assessment' : 'Recorded assessment';
  let kicker = pct !== null && dimension.weight ? ` · ${escapeHtml(dimension.weight)}` : '';
  if (detail?.scoreBasis === 'unscored') {
    basis = 'Qualitative assessment · no calibrated numerical rubric';
  }
  if (rated) {
    kicker = upside ? ' · Upside, not counted in the total' : ` · Weight ${escapeHtml(dimension.max)}%`;
    basis = detail?.scoreBasis === 'computed'
      ? 'Computed from the requirement matrix' : 'Rated against the Nash rubric';
    if (!upside) basis += ` · ${dimension.scored} of ${dimension.max} points`;
  }
  const unevidenced = ratingsWithoutEvidence(assessment.assessmentView)
    .some((item) => item.dimension === dimension.dimension);
  return `<article class="nash-session-dimension-reading" data-dimension-index="${index}" hidden>
    <div class="nash-session-dimension-kicker"><i></i><span>Assessment dimension${kicker}</span></div>
    <div class="nash-session-dimension-title-row">
      <h2>${escapeHtml(dimension.dimension)}</h2>
      <div class="nash-session-dimension-score" style="color:${pct === null ? 'var(--ink-40)' : dimColor(pct)}"><strong>${rated ? dimension.rating : (pct ?? '—')}</strong><span>${rated ? '/ 5' : (pct === null && 'Not scored') || '/ 100'}</span></div>
    </div>
    <div class="nash-session__score-meta">
      <span>${basis}</span>
      ${confidence?.level ? `<span>${escapeHtml(confidence.level)} evidence confidence</span>` : ''}
      ${unevidenced ? '<span>No customer-specific evidence yet · rated 3 by default</span>' : ''}
      ${confidence?.swing ? `<span>Score sensitivity: ${escapeHtml(confidence.swing)}</span>` : ''}
    </div>
    <p class="nash-session-dimension-lead">${escapeHtml(rationale || 'No explanation was recorded for this score.')}</p>
    ${scoreBreakdownHtml(dimension, detail, assessment.evidence)}
    ${detail?.deepAnalysis && detail.deepAnalysis !== rationale ? `<p class="nash-session__dimension-analysis">${escapeHtml(detail.deepAnalysis)}</p>` : ''}
    ${structuredDimensionSectionsHtml(detail, assessment.evidence)}
    ${dimensionSpecialAnalysisHtml(dimension, assessment)}
    ${detail?.gateRefs?.length ? `<div class="nash-session__gate-links"><span>Acceptance gates</span>${detail.gateRefs.map((id) => `<button type="button" class="nash-session__gate-link" data-gate-id="${escapeHtml(id)}">${escapeHtml(id)}</button>`).join('')}</div>` : ''}
    ${uncertainty ? `<details class="nash-session-dimension-disclosure">
      <summary>Uncertainty and customer validation</summary>
      ${unknowns.length ? `<h3>Customer-specific unknowns</h3>${listItemsHtml(unknowns, '')}` : ''}
      ${assumptions.length ? `<h3>Assumptions behind the assessment</h3>${listItemsHtml(assumptions, '')}` : ''}
      ${confidence?.scoreChanger ? `<h3>${rated ? 'What would change the rating' : 'Highest-impact validation'}</h3><p>${escapeHtml(confidence.scoreChanger)}</p>` : ''}
    </details>` : ''}
    <details class="nash-session-dimension-disclosure"><summary>Evidence and sources</summary><div class="nash-session-dimension-evidence">${dimensionEvidenceHtml(dimensionWithDetail, assessment.evidence)}</div></details>
  </article>`;
}

function extractArchDiagramsHtml(markdown) {
  if (!markdown) return '';
  const blocks = [];
  const archRe = /NASH_ARCH:[\s\S]*?NASH_ARCH_END/gi;
  [...markdown.matchAll(archRe)].forEach((m) => blocks.push(m[0]));
  const mermaidRe = /```mermaid\s*[\s\S]*?```/gi;
  [...markdown.matchAll(mermaidRe)].forEach((m) => blocks.push(m[0]));
  if (!blocks.length) return '';
  return `<div class="nash-session__arch-diagrams">${renderReportMarkdown(blocks.join('\n\n'), { evidenceMarkers: false }, [])}</div>`;
}

function contextItems(context, key) {
  return String(context?.[key] || '').split(';').map((item) => item.trim()).filter(Boolean);
}

function customerReferencesHtml(assessment) {
  const references = (assessment.assessmentView?.publicReferences || []).filter(
    (item) => isCustomerShareableUrl(item.url),
  );
  if (!references.length) return '';
  const groups = [
    { kind: 'customer-story', title: 'Customer stories', items: [] },
    { kind: 'product-documentation', title: 'Product and technical documentation', items: [] },
    { kind: 'trust-compliance', title: 'Trust and compliance', items: [] },
    { kind: 'other', title: 'Other public sources', items: [] },
  ];
  references.forEach((item) => {
    const kind = referenceKind(item);
    const group = groups.find((entry) => entry.kind === kind)
      || groups.find((entry) => entry.kind === 'other');
    group.items.push({ ...item, kind });
  });
  const labels = {
    'customer-story': 'Customer story',
    'product-documentation': 'Product documentation',
    'trust-compliance': 'Trust and compliance',
    other: 'Public source',
  };
  return `<section class="nash-session-public-references">
    <div class="nash-session-overview-section-head">
      <div><span>Public and customer-shareable</span><h2>Reference pack</h2></div>
      <p>Customer experience and product capability are different kinds of evidence. Neither replaces customer-specific contractual or architecture acceptance.</p>
    </div>
    ${groups.filter((group) => group.kind !== 'other' || group.items.length).map((group) => `<section class="nash-session__reference-group" data-reference-kind="${group.kind}">
      <h3>${group.title}</h3>
      ${group.items.length ? `<div class="nash-session-reference-grid">${group.items.map((item) => `<a class="nash-session-reference-card" href="${escapeHtml(item.url)}" target="_blank" rel="noopener noreferrer">
        <span>${labels[item.kind]}</span>
        <h3>${escapeHtml(item.title || 'Public reference')}</h3>
        ${item.relevance ? `<p>${escapeHtml(item.relevance)}</p>` : ''}
        ${item.supports ? `<small>Supports: ${escapeHtml(item.supports)}</small>` : ''}
        ${item.limitation ? `<small>Does not prove: ${escapeHtml(item.limitation)}</small>` : ''}
        <b>Open public source &nearr;</b>
      </a>`).join('')}</div>` : `<p class="nash-session-gallery-empty">No verified ${group.title.toLowerCase()} were recorded in this assessment.</p>`}
    </section>`).join('')}
  </section>`;
}

function solutionCardsHtml(solutions) {
  if (!Array.isArray(solutions) || !solutions.length) return '';
  const selected = solutions.filter((item) => solutionSelection(item) === 'recommended');
  if (!selected.length) return '';
  return `<div class="nash-session-solution-stack">${selected.map((item) => `<article class="nash-session__solution-card">
    <header><h3>${escapeHtml(item.product || 'Solution')}</h3>${item.deployment ? `<span>${escapeHtml(item.deployment)}</span>` : ''}</header>
    ${item.role ? `<p>${escapeHtml(item.role)}</p>` : ''}
    ${item.rationale ? `<p class="nash-session__solution-why"><b>Why:</b> ${escapeHtml(item.rationale)}</p>` : ''}
    ${item.dependencies?.length || item.requirements?.length ? `<details class="nash-session__solution-dependencies">
      <summary>Dependencies and requirements</summary>
      ${Array.isArray(item.dependencies) && item.dependencies.length ? `<p>${escapeHtml(item.dependencies.join('; '))}</p>` : ''}
      ${Array.isArray(item.requirements) && item.requirements.length ? `<p><b>Requirements:</b> ${escapeHtml(item.requirements.join(', '))}</p>` : ''}
    </details>` : ''}
  </article>`).join('')}</div>`;
}

function architectureOptionsHtml(solutions, selection) {
  const items = solutions.filter((item) => (selection === 'alternatives'
    ? ['alternative', 'excluded', 'unclassified'].includes(solutionSelection(item))
    : solutionSelection(item) === selection));
  if (!items.length) return '';
  const labels = {
    conditional: 'Conditional components',
    external: 'Customer-owned systems',
    alternatives: 'Alternatives and excluded approaches',
  };
  const statuses = {
    conditional: 'Conditional',
    external: 'External',
    alternative: 'Alternative',
    excluded: 'Not selected',
    unclassified: 'Unrecognized selection status',
  };
  const table = `<div class="nash-session-analysis-table-wrap"><table>
    <thead><tr><th>Component</th><th>Role and delivery</th><th>Reason and dependencies</th></tr></thead>
    <tbody>${items.map((item) => `<tr data-selection="${solutionSelection(item)}">
      <td><strong>${escapeHtml(item.product || 'Component')}</strong><small>${statuses[solutionSelection(item)]}</small></td>
      <td>${escapeHtml(item.role || '')}${item.deployment ? `<small>${escapeHtml(item.deployment)}</small>` : ''}</td>
      <td>${escapeHtml(item.rationale || '')}
        ${item.dependencies?.length ? `<small>${escapeHtml(item.dependencies.join('; '))}</small>` : ''}
        ${item.requirements?.length ? `<small>Requirements: ${escapeHtml(item.requirements.join(', '))}</small>` : ''}
      </td>
    </tr>`).join('')}</tbody>
  </table></div>`;
  if (selection === 'alternatives') {
    return `<details class="nash-session__architecture-options" data-selection="${selection}"><summary>${labels[selection]} (${items.length})</summary>${table}</details>`;
  }
  return `<section class="nash-session__architecture-options" data-selection="${selection}"><h3>${labels[selection]}</h3>${table}</section>`;
}

function legacyExceptionsHtml(exceptions, evidence) {
  if (!Array.isArray(exceptions) || !exceptions.length) return '';
  return `<section class="nash-session__architecture-options nash-session__legacy-exceptions">
    <h3>Required older-stack exceptions</h3>
    <div class="nash-session-analysis-table-wrap"><table>
      <thead><tr><th>Requirement</th><th>Modern approach considered</th><th>Required older approach</th><th>Reason and trade-off</th></tr></thead>
      <tbody>${exceptions.map((item) => `<tr>
        <td>${escapeHtml(item.requirement || 'Requirement not specified')}</td>
        <td>${escapeHtml(item.modernApproach || 'Modern approach not recorded')}</td>
        <td>${escapeHtml(item.legacyApproach || 'Older approach not specified')}</td>
        <td>${escapeHtml(item.reason || 'Reason not supplied')}
          ${item.tradeOff ? `<small>Trade-off: ${escapeHtml(item.tradeOff)}</small>` : ''}
          <small>${scoreEvidenceHtml(item.evidenceRefs, evidence)}</small>
        </td>
      </tr>`).join('')}</tbody>
    </table></div>
  </section>`;
}

function valueMappingsHtml(mappings) {
  if (!Array.isArray(mappings) || !mappings.length) return '';
  return `<div class="nash-session-value-mapping nash-session-analysis-table-wrap"><table>
    <thead><tr><th>Customer need</th><th>Adobe capability</th><th>Expected outcome</th></tr></thead>
    <tbody>${mappings.map((item) => `<tr>
      <td>${escapeHtml(item.customerNeed || '')}</td>
      <td>${escapeHtml(item.adobeCapability || '')}</td>
      <td>${escapeHtml(item.outcome || '')}</td>
    </tr>`).join('')}</tbody>
  </table></div>`;
}

function useCaseCardsHtml(useCases, evidence) {
  if (!Array.isArray(useCases) || !useCases.length) return '';
  return `<div class="nash-session-use-case-grid">${useCases.map((item, index) => {
    let journeyHtml = '';
    if (item.currentState) {
      journeyHtml = `<div class="nash-session__use-case-compare">
      <div><strong>Today</strong><p>${escapeHtml(item.currentState)}</p></div>
      ${item.journey ? `<div><strong>With Adobe</strong><p>${escapeHtml(item.journey)}</p></div>` : ''}
    </div>`;
    } else if (item.journey) {
      journeyHtml = `<p>${escapeHtml(item.journey)}</p>`;
    }
    return `<article class="nash-session__use-case-card">
    <div class="nash-session__use-case-top">
      <span>Use case ${String(index + 1).padStart(2, '0')}</span>
      <div class="nash-session__use-case-tags">
        ${item.entitlement ? `<em class="nash-session__use-case-entitlement">${escapeHtml(item.entitlement)}</em>` : ''}
        ${item.priority ? `<b>${escapeHtml(item.priority)}</b>` : ''}
      </div>
    </div>
    <h3>${escapeHtml(item.name || '')}</h3>
    ${item.persona ? `<small class="nash-session__use-case-persona">${escapeHtml(item.persona)}</small>` : ''}
    ${journeyHtml}
    ${item.adobeAdvantage ? `<p class="nash-session__use-case-advantage"><b>Why Adobe wins here:</b> ${escapeHtml(item.adobeAdvantage)}</p>` : ''}
    ${Array.isArray(item.demoStoryline) && item.demoStoryline.length ? `<div class="nash-session__demo-storyline">
      <strong>Demo storyline</strong>
      <ol>${item.demoStoryline.map((step) => `<li>${escapeHtml(step)}</li>`).join('')}</ol>
    </div>` : ''}
    ${Array.isArray(item.products) && item.products.length
    ? `<ul>${item.products.map((product) => `<li>${escapeHtml(product)}</li>`).join('')}</ul>` : ''}
    ${item.outcome ? `<strong class="nash-session__use-case-outcome">${escapeHtml(item.outcome)}</strong>` : ''}
    ${item.proof ? `<small>Proof needed: ${escapeHtml(item.proof)}</small>` : ''}
    ${item.requirements?.length || item.prerequisites?.length || item.evidenceRefs?.length ? `<details class="nash-session__use-case-details">
      <summary>Requirements, prerequisites &amp; sources</summary>
      ${item.requirements?.length ? `<p><b>Requirements:</b> ${escapeHtml(item.requirements.join(', '))}</p>` : ''}
      ${item.prerequisites?.length ? `<p><b>Prerequisites:</b> ${escapeHtml(item.prerequisites.join('; '))}</p>` : ''}
      ${item.evidenceRefs?.length ? scoreEvidenceHtml(item.evidenceRefs, evidence) : ''}
    </details>` : ''}
  </article>`;
  }).join('')}</div>`;
}

/* How the overall score was produced, so the number is never a black box. */
function scoringNoteHtml(view) {
  if (view.scoring?.reason) {
    return `<p class="nash-session__scoring-note"><b>Qualitative assessment.</b> ${escapeHtml(view.scoring.reason)}</p>`;
  }
  if (view.scoring?.method !== RUBRIC_METHOD || typeof view.meta?.score !== 'number') return '';
  const coverage = view.scoring.functionalCoverage;
  const parts = (view.dimensions || []).filter((item) => item.max)
    .map((item) => `${item.dimension} ${item.scored}/${item.max}`);
  const split = coverage && (coverage.parts || functionalCoverage(view.requirements)?.parts);
  const unevidenced = ratingsWithoutEvidence(view).filter((item) => item.weight);
  const weight = unevidenced.reduce((sum, item) => sum + item.weight, 0);
  const names = unevidenced.map((item) => item.dimension);
  const listed = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0];
  return `<p class="nash-session__scoring-note"><b>${view.meta.score}/100 · ${escapeHtml(view.meta.verdict)}.</b> Each dimension is rated 1–5 against the Nash rubric and weighted: ${escapeHtml(parts.join(', '))}.${coverage ? ` Functional Coverage is computed from ${coverage.rows} requirement answers (coverage score ${coverage.percent}%${split ? `; by priority weight ${coverageShares(split)}` : ''}).` : ''}${names.length ? ` ${escapeHtml(listed)} ${names.length > 1 ? 'have' : 'has'} no customer-specific evidence yet and ${names.length > 1 ? 'are' : 'is'} rated 3 by default (${weight}% of the weight).` : ''} AI &amp; Agentic Fit is shown as upside and not counted. 70+ is Go, 50–69 Conditional-Go, below 50 No-go.</p>`;
}

function assessmentOverviewHtml(a) {
  const view = a.assessmentView || {};
  const executive = view.executive || {};
  const architecture = view.architecture || {};
  const objectives = contextItems(a.context, 'objectives');
  const challenges = contextItems(a.context, 'challenges');
  const contextList = (items) => (items.length
    ? `<ul>${items.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
    : '<p class="nash-session-gallery-empty">Not established in the available evidence.</p>');
  const solutionNames = solutionsLabel(a);
  const headline = executive.headline || 'Assessment summary';
  const summary = executive.summary || '';
  const conditions = Array.isArray(executive.conditions) ? executive.conditions : [];
  const nextAction = executive.nextAction || '';
  const verdict = a.verdict || (typeof a.score === 'number' ? verdictFor(a.score).label : '');
  const useCases = Array.isArray(view.useCases) ? view.useCases : [];
  const structuredSolutions = Array.isArray(view.solutions) ? view.solutions : [];
  return `<div class="nash-session-overview-content">
    <section class="nash-session-executive-summary">
      <span class="nash-session-overview-kicker">Executive summary</span>
      <h2>${escapeHtml(headline)}</h2>
      ${summary ? `<p class="nash-session-executive-lead">${escapeHtml(summary)}</p>` : '<p class="nash-session-gallery-empty">No executive summary was recorded in this assessment.</p>'}
      ${scoringNoteHtml(view)}
      ${verdict || nextAction ? `<div class="nash-session-executive-decision">
        ${verdict ? `<strong>${escapeHtml(verdict)}</strong>` : ''}
        ${nextAction ? `<p><b>Next best action</b>${escapeHtml(nextAction)}</p>` : ''}
      </div>` : ''}
      ${conditions.length ? `<div class="nash-session-executive-conditions"><h3>Conditions to proceed</h3>${listItemsHtml(conditions, '')}</div>` : ''}
    </section>
    <section class="nash-session-overview-context">
      <div><h3>Customer objectives</h3>${contextList(objectives)}</div>
      <div><h3>Biggest challenges</h3>${contextList(challenges)}</div>
    </section>
    <section class="nash-session-solution-rationale">
      <span class="nash-session-overview-kicker">Recommended architecture</span>
      <h2>Solution rationale</h2>
      ${architecture.headline || solutionNames ? `<p class="nash-session-solution-scope">${escapeHtml(architecture.headline || solutionNames)}</p>` : ''}
      ${architecture.summary ? `<p class="nash-session__architecture-summary">${escapeHtml(architecture.summary)}</p>` : ''}
      ${architecture.recommendation ? `<div class="nash-session-architecture-boundary"><b>${escapeHtml(architecture.status || 'Architecture recommendation')}</b><p>${escapeHtml(architecture.recommendation)}</p></div>` : ''}
      ${solutionCardsHtml(structuredSolutions) || `<p class="nash-session-gallery-empty">${structuredSolutions.length ? 'No component is marked as recommended. Review the selection information below.' : 'No product and deployment breakdown was recorded in this assessment.'}</p>`}
      ${architectureOptionsHtml(structuredSolutions, 'conditional')}
      ${legacyExceptionsHtml(architecture.legacyExceptions, a.evidence)}
      ${valueMappingsHtml(view.valueMappings)}
      ${view.architectureBoundary || structuredSolutions.some((item) => solutionSelection(item) === 'external') ? `<details class="nash-session__architecture-details">
        <summary>Architecture boundaries</summary>
        ${view.architectureBoundary ? `<p class="nash-session__architecture-summary">${escapeHtml(view.architectureBoundary)}</p>` : ''}
        ${architectureOptionsHtml(structuredSolutions, 'external')}
      </details>` : ''}
      ${architectureOptionsHtml(structuredSolutions, 'alternatives')}
    </section>
    <section class="nash-session-overview-use-cases">
      <div class="nash-session-overview-section-head">
        <div><span>Customer value</span><h2>Priority use cases</h2></div>
        <p>These use cases connect the proposed solution and deployment models to customer outcomes.</p>
      </div>
      ${useCaseCardsHtml(useCases, a.evidence) || '<p class="nash-session-gallery-empty">No priority use cases were captured in this assessment.</p>'}
    </section>
  </div>`;
}

function hasEditorialReport(a) {
  return Boolean(
    a?.reportMarkdown || isCanonicalAssessment(a?.assessmentView) || a?.assessmentView,
  );
}

/* Single-scroll 5-section report: Verdict -> Architecture -> Use Cases ->
   Competitive & Play -> Requirements -> Collapsed Sources & Gates drawer. */
function daPreviewHtml(a) {
  const sections = splitReportSections(a.reportMarkdown || '');
  const assessment = {
    ...a,
    assessmentView: isCanonicalAssessment(a.assessmentView)
      ? a.assessmentView : assessmentViewFor(a, Object.fromEntries(
        sections.map((section) => [sectionLabel(section.title), section.md]),
      )),
  };
  const archDiagramHtml = extractArchDiagramsHtml(assessment.reportMarkdown);
  return renderEditorialReport(assessment, { archDiagramHtml });
}

function wireRequirementsFilter(panel) {
  const toolbar = panel?.querySelector('.nash-session__req-toolbar');
  if (!toolbar || toolbar.dataset.wired === 'true') return;
  toolbar.dataset.wired = 'true';
  const search = toolbar.querySelector('.nash-session__req-search');
  const chips = [...toolbar.querySelectorAll('.nash-session__req-chip')];
  const rows = [...(toolbar.closest('.nash-session-special-analysis')?.querySelectorAll('tbody tr') || [])];
  let activeFilter = 'all';
  const apply = () => {
    const query = (search?.value || '').trim().toLowerCase();
    rows.forEach((row) => {
      const statusOk = activeFilter === 'all' || row.dataset.reqStatus === activeFilter;
      const textOk = !query || row.textContent.toLowerCase().includes(query);
      row.hidden = !(statusOk && textOk);
    });
  };
  chips.forEach((chip) => chip.addEventListener('click', () => {
    activeFilter = chip.dataset.reqFilter || 'all';
    chips.forEach((c) => c.classList.toggle('active', c === chip));
    apply();
  }));
  search?.addEventListener('input', apply);
}

function wireQualificationPanel(panel) {
  const navButtons = [...(panel?.querySelectorAll('[data-jump-target]') || [])];
  navButtons.forEach((button) => {
    button.addEventListener('click', () => {
      navButtons.forEach((b) => b.classList.toggle('active', b === button));
      const id = button.dataset.jumpTarget;
      const target = panel.querySelector(`[data-section-id="${CSS.escape(id)}"]`);
      if (id === 'sources') {
        const drawer = target?.querySelector('.nash-session__sources-drawer');
        if (drawer) drawer.open = true;
      }
      target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });
  wireRequirementsFilter(panel);
  panel?.querySelectorAll('.nash-session-qtab').forEach((tab) => {
    tab.addEventListener('click', () => {
      panel.querySelectorAll('.nash-session-qtab').forEach((b) => b.classList.toggle('active', b === tab));
      panel.querySelectorAll('.nash-session-qpanel').forEach((p) => p.classList.toggle('active', p.dataset.qidx === tab.dataset.qidx));
    });
  });
  wireEvidence(panel);
  panel?.querySelectorAll('.nash-session__gate-link').forEach((button) => {
    button.addEventListener('click', () => {
      const drawer = panel.querySelector('.nash-session__sources-drawer');
      if (drawer) drawer.open = true;
      const target = panel.querySelector(`.nash-session__acceptance-gate[data-gate-id="${CSS.escape(button.dataset.gateId)}"]`);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
  });
}

function decisionQualityHtml(a) {
  const hasQuality = a.confidence?.length || a.evidence?.length;
  if (!hasQuality) {
    return `<div class="nash-session-comingsoon">
      ${ICONS.quality}
      <h2>No decision-quality analysis yet</h2>
      <p>Run or re-run the assessment to identify facts, assumptions, unknowns, and score sensitivity.</p>
    </div>`;
  }
  return `<div class="nash-session-decision">
    <header class="nash-session-decision-head">
      <span class="nash-session-evidence-eyebrow">Assessment transparency</span>
      <h2>Decision quality</h2>
      <p>Understand the evidence behind the conclusions and the acceptance gates that remain open.</p>
    </header>
    ${a.assessmentView?.inputCoverage ? `<section class="nash-session-special-analysis"><h3>Source coverage</h3>
      <p>${escapeHtml(a.assessmentView.inputCoverage.note)}</p>
      <p>${a.assessmentView.inputCoverage.reviewed} requirement rows reviewed${a.assessmentView.inputCoverage.expected ? ` / ${a.assessmentView.inputCoverage.expected} source questions` : ''}.</p>
      ${a.assessmentView.scoring?.reason ? `<p>${escapeHtml(a.assessmentView.scoring.reason)}</p>` : ''}
    </section>` : ''}
    ${a.assessmentView?.verificationGates?.length ? `<section class="nash-session-special-analysis">
      <div class="nash-session-analysis-head"><div><span>Single acceptance register</span><h3>Verification gates</h3></div></div>
      <div class="nash-session-analysis-table-wrap"><table><thead><tr><th>Gate</th><th>Status / owner</th><th>Acceptance evidence</th><th>Traceability</th></tr></thead><tbody>
      ${a.assessmentView.verificationGates.map((gate) => `<tr class="nash-session__acceptance-gate" data-gate-id="${escapeHtml(gate.id)}" tabindex="-1">
        <td><strong>${escapeHtml(gate.id)} · ${escapeHtml(gate.title)}</strong></td>
        <td>${escapeHtml(gate.status)}<small>${escapeHtml(gate.owner)}</small></td>
        <td>${escapeHtml(gate.acceptance)}</td>
        <td>${escapeHtml(gate.requirements.join(', '))}${scoreEvidenceHtml(gate.evidenceRefs, a.evidence)}</td>
      </tr>`).join('')}</tbody></table></div>
    </section>` : ''}
    ${confidencePanelHtml(a.confidence, a.evidence)}
    ${evidencePanelHtml(a.evidence)}
  </div>`;
}

/* Pull the NASH_META header out of a dossier; returns { meta, body }. */
export function parseMeta(text) {
  const m = text.match(/NASH_META:\s*score=(\d+)\s*\|\s*verdict=([^|]+?)\s*\|\s*cms=([^\n]*)/i);
  const meta = m
    ? { score: parseInt(m[1], 10), verdict: m[2].trim(), cms: m[3].trim() }
    : null;

  // Optional structured scorecard between NASH_DIMS: and NASH_DIMS_END.
  const dimensions = [];
  const block = text.match(/NASH_DIMS:\s*([\s\S]*?)NASH_DIMS_END/i);
  if (block) {
    block[1].split('\n').forEach((line) => {
      const parts = line.split('|').map((p) => p.trim());
      if (parts.length >= 4 && parts[0]) {
        dimensions.push({
          dimension: parts[0],
          weight: /%/.test(parts[1]) ? parts[1] : `${parts[1]}%`,
          scored: parseInt(parts[2], 10) || 0,
          max: parseInt(parts[3], 10) || 0,
          notes: parts[4] || '',
          evidenceRefs: (parts[5] || '').split(',').map((id) => id.trim()).filter(Boolean),
        });
      }
    });
  }

  // Optional customer context (objectives, challenges, tech stack, success, use cases).
  const context = {};
  const cblock = text.match(/NASH_CONTEXT:\s*([\s\S]*?)NASH_CONTEXT_END/i);
  if (cblock) {
    cblock[1].split('\n').forEach((line) => {
      const kv = line.match(/^\s*([a-z_]+)\s*:\s*(.+)$/i);
      if (kv) context[kv[1].toLowerCase()] = kv[2].trim();
    });
  }

  const evidence = [];
  const eblock = text.match(/NASH_EVIDENCE:\s*([\s\S]*?)NASH_EVIDENCE_END/i);
  if (eblock) {
    eblock[1].split('\n').forEach((line) => {
      const parts = line.split('|').map((part) => part.trim());
      const id = parts[0] || '';
      if (/^[a-z0-9_-]+$/i.test(id) && parts.length >= 5) {
        evidence.push({
          id,
          type: parts[1].toLowerCase(),
          source: parts[2],
          locator: parts[3],
          claim: parts.slice(4).join(' | '),
        });
      }
    });
  }

  const knownUrls = new Set(evidence
    .filter((item) => /^https?:\/\//i.test(item.locator))
    .map((item) => item.locator));
  const knownIds = new Set(evidence.map((item) => item.id.toLowerCase()));
  let publicIndex = 1;
  [...text.matchAll(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g)].forEach((match) => {
    const source = match[1].trim();
    const locator = match[2].trim();
    if (knownUrls.has(locator)) return;
    let id = `P${publicIndex}`;
    while (knownIds.has(id.toLowerCase())) {
      publicIndex += 1;
      id = `P${publicIndex}`;
    }
    evidence.push({
      id,
      type: 'public-source',
      source,
      locator,
      claim: 'Public reference cited in the assessment.',
    });
    knownUrls.add(locator);
    knownIds.add(id.toLowerCase());
    publicIndex += 1;
  });

  const confidence = [];
  const confBlock = text.match(/NASH_CONFIDENCE:\s*([\s\S]*?)NASH_CONFIDENCE_END/i);
  if (confBlock) {
    confBlock[1].split('\n').forEach((line) => {
      const parts = line.split('|').map((part) => part.trim());
      if (parts.length >= 7 && parts[0] && /^(high|medium|low)$/i.test(parts[1])) {
        confidence.push({
          dimension: parts[0],
          level: parts[1][0].toUpperCase() + parts[1].slice(1).toLowerCase(),
          swing: parts[2],
          factRefs: parts[3].split(',').map((id) => id.trim()).filter(Boolean),
          assumptions: parts[4],
          unknowns: parts[5],
          scoreChanger: parts.slice(6).join(' | '),
        });
      }
    });
  }

  const assessmentView = parseAssessmentView(text);
  const body = text
    .replace(/NASH_META:[^\n]*\n?/i, '')
    .replace(/NASH_DIMS:[\s\S]*?NASH_DIMS_END\n?/i, '')
    .replace(/NASH_CONTEXT:[\s\S]*?NASH_CONTEXT_END\n?/i, '')
    .replace(/NASH_EVIDENCE:[\s\S]*?NASH_EVIDENCE_END\n?/i, '')
    .replace(/NASH_CONFIDENCE:[\s\S]*?NASH_CONFIDENCE_END\n?/i, '')
    .replace(/NASH_ASSESSMENT_V2:[\s\S]*?NASH_ASSESSMENT_V2_END\n?/i, '')
    .trimStart();
  return {
    meta, body, dimensions, context, evidence, confidence, assessmentView,
  };
}

function showEvidencePopover(trigger, item, target, block) {
  document.querySelectorAll('.nash-session__evidence-popover').forEach((el) => el.remove());
  const pop = document.createElement('div');
  pop.className = 'nash-session__evidence-popover';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', `Evidence ${item.id}`);
  const isUrl = /^https?:\/\//i.test(item.locator || '');
  pop.innerHTML = `
    <div class="nash-session__evidence-pop-head">
      <span class="nash-session-evidence-id">${escapeHtml(item.id)}</span>
      <span class="nash-session-evidence-type">${escapeHtml(evidenceTypeLabel(item))}</span>
      <button type="button" class="nash-session__evidence-pop-close" aria-label="Close">&times;</button>
    </div>
    <strong>${escapeHtml(item.source || 'Source')}</strong>
    <p>${escapeHtml(item.claim || '')}</p>
    <div class="nash-session__evidence-pop-foot">
      ${isUrl ? `<a href="${escapeHtml(item.locator)}" target="_blank" rel="noopener">Open source &rarr;</a>` : `<span>${escapeHtml(item.locator || '')}</span>`}
      ${target ? '<button type="button" class="nash-session__evidence-pop-jump">View in register</button>' : ''}
    </div>
  `;
  document.body.appendChild(pop);
  const rect = trigger.getBoundingClientRect();
  const popRect = pop.getBoundingClientRect();
  const top = Math.min(window.innerHeight - popRect.height - 12, Math.max(12, rect.bottom + 8));
  const left = Math.min(window.innerWidth - popRect.width - 12, Math.max(12, rect.left));
  pop.style.top = `${top}px`;
  pop.style.left = `${left}px`;
  const close = () => pop.remove();
  pop.querySelector('.nash-session__evidence-pop-close')?.addEventListener('click', close);
  pop.querySelector('.nash-session__evidence-pop-jump')?.addEventListener('click', () => {
    close();
    let ancestor = target.parentElement;
    while (ancestor && ancestor !== block) {
      if (ancestor.tagName === 'DETAILS') ancestor.open = true;
      ancestor = ancestor.parentElement;
    }
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.focus({ preventScroll: true });
    target.classList.add('is-highlighted');
    window.setTimeout(() => target.classList.remove('is-highlighted'), 1600);
  });
  const onDocClick = (event) => {
    if (!pop.contains(event.target) && event.target !== trigger) {
      close();
      document.removeEventListener('click', onDocClick);
    }
  };
  window.setTimeout(() => document.addEventListener('click', onDocClick), 0);
}

function wireEvidence(root) {
  root?.querySelectorAll('[data-evidence-ref]').forEach((trigger) => {
    if (trigger.dataset.evidenceWired === 'true') return;
    trigger.dataset.evidenceWired = 'true';
    trigger.addEventListener('click', (event) => {
      event.stopPropagation();
      const block = trigger.closest('.nash-session');
      const refId = (trigger.dataset.evidenceRef || '').toLowerCase();
      const target = [...(block?.querySelectorAll('[data-evidence-id]') || [])]
        .find((item) => item.dataset.evidenceId.toLowerCase() === refId);
      const item = (current?.evidence || [])
        .find((entry) => entry.id.toLowerCase() === refId);
      if (item) {
        showEvidencePopover(trigger, item, target, block);
        return;
      }
      if (!target) {
        // eslint-disable-next-line no-console -- Legacy reports may have missing source records.
        console.warn('[nash-session] Cited evidence is not available in this report:', trigger.dataset.evidenceRef);
        return;
      }
      let ancestor = target.parentElement;
      while (ancestor && ancestor !== block) {
        if (ancestor.tagName === 'DETAILS') ancestor.open = true;
        ancestor = ancestor.parentElement;
      }
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.focus({ preventScroll: true });
      target.classList.add('is-highlighted');
      window.setTimeout(() => target.classList.remove('is-highlighted'), 1600);
    });
  });
}

function resultTabsHtml(a, head, body) {
  const sections = splitReportSections(a.reportMarkdown || '');
  if (sections.length < 2) return `${head}${body}`;
  const nav = sections.map((section, index) => {
    const label = sectionLabel(section.title);
    return `<button type="button" class="nash-session-result-tab${index === 0 ? ' active' : ''}" data-result-index="${index}" role="tab" aria-selected="${index === 0}">${sectionIcon(label)}<span>${escapeHtml(label)}</span></button>`;
  }).join('');
  const panels = sections.map((section, index) => {
    const label = sectionLabel(section.title);
    const evidence = label === 'Evidence & Risks' ? evidencePanelHtml(a.evidence) : '';
    return `<section class="nash-session-result-panel${index === 0 ? ' active' : ''}" data-result-index="${index}" role="tabpanel">
      ${index === 0 ? head : ''}
      <div class="nash-md">${renderReportMarkdown(section.md, {}, a.evidence || [])}</div>
      ${evidence}
    </section>`;
  }).join('');
  return `<div class="nash-session-results">
    <nav class="nash-session-result-tabs" role="tablist" aria-label="Assessment results">${nav}</nav>
    <div class="nash-session-result-panels">${panels}</div>
  </div>`;
}

function wireResultTabs(root) {
  root?.querySelectorAll('.nash-session-result-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      root.querySelectorAll('.nash-session-result-tab').forEach((item) => {
        const active = item === tab;
        item.classList.toggle('active', active);
        item.setAttribute('aria-selected', String(active));
      });
      root.querySelectorAll('.nash-session-result-panel').forEach((panel) => {
        panel.classList.toggle('active', panel.dataset.resultIndex === tab.dataset.resultIndex);
      });
    });
  });
}

function dossierHeader(a) {
  const score = assessmentScore(a);
  const v = verdictFor(score, a.verdict);
  if (score === null && !a.assessmentView?.scoring) return '';
  return `<div class="nash-session-report-top">
    <div class="nash-session-score" style="color:${dimColor(score)}">${score === null ? 'Not scored' : `${score}<span>/ 100</span>`}</div>
    <span class="nash-session-verdict ${v.cls}">${escapeHtml(a.verdict || v.label)}</span>
    ${solutionsLabel(a) ? `<span class="nash-session-report-cms">${escapeHtml(solutionsLabel(a))}</span>` : ''}
  </div>`;
}

function dossierBody(a) {
  return a.reportMarkdown
    ? renderReportMarkdown(a.reportMarkdown, {}, a.evidence || [])
    : (a.reportHtml || '');
}

/* Stable assessments use the original ten-section qualification view. */
export function renderDossier(a) {
  if (hasExperimentalReportShape(a.reportMarkdown)) {
    return `<div class="nash-session-legacy-required">
      <span class="nash-session-kicker">Full assessment format restored</span>
      <h2>Re-run this assessment once</h2>
      <p>This result was created during the five-section report experiment and does not contain the full legacy sections. Use <strong>Re-run</strong> below to regenerate Overview, Market, Business, Architecture, Discovery, Competition, Recommendation, AI &amp; Agents, Rationale, and Accelerators with all score dimensions.</p>
    </div>`;
  }
  if (hasEditorialReport(a)) return daPreviewHtml(a);
  return `<div class="nash-session-report nash-md">${dossierHeader(a)}${dossierBody(a)}</div>`;
}

function experimentalDossier(a) {
  return {
    ...a,
    reportMarkdown: a.experimentalReportMarkdown || '',
    score: a.experimentalScore,
    verdict: a.experimentalVerdict,
    cms: a.experimentalCms,
    dimensions: a.experimentalDimensions || [],
    evidence: a.experimentalEvidence || [],
    confidence: a.experimentalConfidence || [],
    context: a.experimentalAssessmentView?.context || a.context,
    assessmentView: a.experimentalAssessmentView,
  };
}

/* The five-section experiment has its own generation and never replaces the stable report. */
function renderExperimentalDossier(a) {
  if (a.experimentalStatus === 'running') {
    return `<div class="nash-session-experiment-note" role="note">Private lab · visible only to you</div>
      <div class="nash-session-generation-host"></div>`;
  }
  const experimental = experimentalDossier(a);
  const error = a.experimentalError
    ? `<details class="nash-session-experiment-error"><summary>Experimental assessment not completed</summary><p>${escapeHtml(a.experimentalError)}</p></details>` : '';
  if (!experimental.reportMarkdown) {
    return `<div class="nash-session-experiment-intro">
      <div class="nash-session-experiment-note" role="note">Private lab · visible only to you</div>
      <h2>Five-section assessment experiment</h2>
      <p>This creates a separate Decision, Use Cases, Demo Storyline, Architecture, and Evidence &amp; Risks report. It does not change or publish the stable assessment.</p>
      ${error}
      <button type="button" class="nash-session-run-final nash-session-run-experiment">Run experimental report</button>
    </div>`;
  }
  const body = dossierBody(experimental);
  return `${error}<div class="nash-session-experiment-head">
      <div class="nash-session-experiment-note" role="note">Private lab · visible only to you</div>
      <button type="button" class="nash-session-run-experiment nash-session-experiment-rerun">↻ Re-run experiment</button>
    </div>
    ${isCanonicalAssessment(experimental.assessmentView) ? daPreviewHtml(experimental)
    : `<div class="nash-session-report nash-md">${resultTabsHtml(experimental, dossierHeader(experimental), body)}</div>`}`;
}

function refreshExperimentPanel(block) {
  const experiment = block.querySelector('.nash-session-experiment');
  if (!experiment) return;
  experiment.innerHTML = renderExperimentalDossier(current);
  wireResultTabs(experiment);
  wireEvidence(experiment);
  experiment.querySelector('.nash-session-run-experiment')?.addEventListener(
    'click',
    () => runExperimentalAssessment(block),
  );
}

/* Legacy single-file assessments → a uniform files array. */
function assessmentFiles(a) {
  if (Array.isArray(a.files) && a.files.length) return a.files;
  if (a.fileText || a.fileData) {
    return [{
      name: a.fileName || 'document', mime: a.fileMime || '', text: a.fileText || '', data: a.fileData || '',
    }];
  }
  if (a.fileName) {
    return String(a.fileName).split(',').map((name) => ({
      name: name.trim(), mime: '', text: '', data: '',
    })).filter((file) => file.name);
  }
  return [];
}

function sourceFileHasContent(file) {
  return Boolean(file?.text?.trim() || file?.data);
}

function missingSourceFiles(a) {
  if (!(a?.reportMarkdown || a?.report || a?.reportHtml)) return [];
  return assessmentFiles(a).filter((file) => !sourceFileHasContent(file));
}

function mergeAssessmentFiles(existing, incoming) {
  const merged = new Map((existing || []).map((file) => [file.name.toLowerCase(), file]));
  (incoming || []).forEach((file) => {
    const key = file.name.toLowerCase();
    const prior = merged.get(key) || {};
    merged.set(key, {
      ...prior,
      ...file,
      text: file.text || prior.text || '',
      data: file.data || prior.data || '',
    });
  });
  return [...merged.values()];
}

function missingSourcesHtml(files) {
  const names = files.map((file) => file.name).join(', ');
  return `<div class="nash-session-source-warning" role="alert">
    <strong>Source documents are required for a reliable re-run</strong>
    <p>Nash remembers the file names, but not their contents after a completed assessment. Reattach ${escapeHtml(names)} before generating a replacement report.</p>
    <button type="button" class="nash-session-source-attach">Reattach source documents</button>
  </div>`;
}

/* Persist an assessment without the large file bytes (keep localStorage small).
   Published views (reconstructed from a shared page) are read-only — never write
   them into this viewer's local list. */
function persist(a) {
  if (a.published) return;
  const copy = { ...a };
  delete copy.fileData;
  delete copy.fileText;
  if (Array.isArray(copy.files)) {
    let remainingText = 500000;
    const keepDraftText = copy.status === 'draft' || copy.status === 'running';
    copy.files = copy.files.map((file) => {
      const saved = { name: file.name, mime: file.mime };
      if (keepDraftText && file.text && remainingText > 0) {
        saved.text = file.text.slice(0, remainingText);
        remainingText -= saved.text.length;
      }
      return saved;
    });
  }
  // Keep the attached account-plan text out of localStorage (size); its name is
  // kept so the UI still shows what's attached.
  if (copy.sales && copy.sales.planText) {
    copy.sales = { ...copy.sales };
    delete copy.sales.planText;
  }
  saveAssessment(copy, getUserInfo()?.email || '');
}

/* Small 3×3 pixel cluster in the chat bar; animates while the AI is thinking. */
function pixelDots() {
  return Array.from({ length: 9 }).map(() => '<i></i>').join('');
}

/* Analyst answers, formatted for the qualification prompt. */
function interviewText(a) {
  if (a.interview?.version === INTAKE_VERSION) return intakeInterviewText(a.intake, a.interview);
  const ans = a.interview && a.interview.answers;
  if (!ans) return '';
  const all = [...LEGACY_INTERVIEW_ITEMS, ...(a.interview.items || [])];
  const byKey = new Map(all.map((it) => [it.key, it.q]));
  return Object.entries(ans)
    .filter(([, v]) => v)
    .map(([k, v]) => `- ${byKey.get(k) || k}\n  ${v}`)
    .join('\n');
}

/* `host` places the first run's progress inside the chat intake; `retry` restarts it there. */
async function pollRemoteJob(assessment, jobId, { progress, intervalMs = 3000 } = {}) {
  return waitForRemoteAssessment(jobId, {
    intervalMs,
    isCancelled: () => current !== assessment,
    onProgress: (info) => progress.update(info),
    onRetry: (retry) => progress.reconnecting(retry),
    onCheckpoint: (checkpoint) => {
      assessment.generationCheckpoint = checkpoint;
      persist(assessment);
    },
  });
}

async function runAssessment(block, attempt = 1, insights = '', options = {}) {
  const assessment = current;
  const firstReport = !(assessment.reportMarkdown || assessment.report || assessment.reportHtml);
  const area = block.querySelector('.nash-session-report-area');
  const resumingRemote = Boolean(assessment.remoteJobId && assessment.status === 'running' && !insights);
  const missing = resumingRemote ? [] : missingSourceFiles(assessment);
  if (missing.length) {
    setSetupAvailability(block, false);
    const thread = block.querySelector('.nash-session-thread');
    const warning = thread
      ? addMessage(thread, 'assistant', missingSourcesHtml(missing))
      : area;
    if (!thread) area.insertAdjacentHTML('afterbegin', missingSourcesHtml(missing));
    else assessmentWorkspaceFor(block)?.open();
    const scope = warning || area;
    scope.querySelector('.nash-session-source-attach')?.addEventListener('click', () => {
      rerunAfterReattach = true;
      block.querySelector('.nash-session-attach-input')?.click();
    });
    return;
  }

  if (!isAuthenticated()) {
    setSetupAvailability(block, false);
    const signIn = options.host || area;
    signIn.innerHTML = '<div class="nash-session-run"><p class="nash-session-run-text">Connect to FluffyJaws to generate a real assessment. No simulated assessment has been saved.</p><button class="nash-session-connect" type="button">Sign in</button></div>';
    signIn.querySelector('.nash-session-connect').addEventListener('click', () => login());
    return;
  }

  // Live run — ground FluffyJaws in the in-scope solution skills, stream the dossier.
  const sols = (assessment.solutions && assessment.solutions.length)
    ? assessment.solutions
    : [{ slug: 'aem', name: 'Adobe Experience Manager' }];
  const solutionNames = sols.map((s) => s.name).join(' and ');

  // Re-run (a report already exists): show progress as the last chat message so
  // it's visible without scrolling. Initial run: show it in the report area.
  const thread = block.querySelector('.nash-session-thread');
  const inThread = !!assessment.reportMarkdown && !!thread;
  const host = inThread ? addMessage(thread, 'assistant', '') : (options.host || area);
  const progress = createGenerationProgress(host, {
    title: insights ? 'Updating your assessment' : 'Generating your assessment',
    background: resumingRemote,
    startedAt: resumingRemote ? assessment.runStartedAt : undefined,
  });
  if (!inThread && !options.host) {
    const recap = intakeRecapHtml(assessment, escapeHtml, {
      open: true,
      files: assessmentFiles(assessment),
    });
    if (recap) host.insertAdjacentHTML('beforeend', recap);
  }
  setRerunBusy(block, true);
  if (inThread) assessmentWorkspaceFor(block)?.open();
  isRunning = true;
  assessment.status = 'running';
  if (!resumingRemote) assessment.runStartedAt = Date.now();
  persist(assessment);

  const scroll = () => { if (inThread) scrollToBottom(thread); };
  scroll();
  const failMsg = (msg) => {
    // A terminal failure — the run is no longer in flight. Roll the status back so
    // re-opening offers a fresh run rather than trying to resume a dead stream.
    if (current === assessment) isRunning = false;
    assessment.status = assessment.reportMarkdown || assessment.report || assessment.reportHtml
      ? 'done' : 'draft';
    delete assessment.runStartedAt;
    delete assessment.remoteJobId;
    persist(assessment);
    if (current !== assessment) { progress.dispose(); return; }
    setRerunBusy(block, false);
    setSetupAvailability(block, false);
    progress.fail(msg, options.retry || (() => runAssessment(block, attempt, insights, options)));
    scroll();
  };

  let result;
  if (resumingRemote) {
    try {
      result = await pollRemoteJob(assessment, assessment.remoteJobId, { progress });
      if (!result) { progress.dispose(); return; }
    } catch (error) {
      failMsg(error.message || 'The background assessment did not complete. No report was replaced.');
      return;
    }
  } else {
    let skills;
    try {
      skills = await fetchSkillsText(sols.map((s) => s.slug));
    } catch (error) {
      failMsg(error.message || 'The solution skills could not be loaded. Try again.');
      return;
    }
    const trustBaseline = await fetchTrustBaseline(sols.map((s) => s.slug));
    // FluffyJaws chains an Azure response per tool iteration; long loops expire the
    // chain (previous_response_not_found). Fewer searches → higher completion rate.
    // The retry is tighter still, so it's more likely to finish than the first pass.
    const maxSearches = attempt > 1 ? 3 : 6;
    // Combine every uploaded file: extracted text goes inline in the prompt;
    // binary files (pdf/docx) are attached separately.
    const files = assessmentFiles(assessment);
    let requirements;
    try {
      requirements = requirementManifestForFiles(files);
    } catch (error) {
      failMsg(error.message);
      return;
    }
    const docText = promptDocumentText(files, requirements);
    const attachments = files.filter((f) => f.data).map((f) => ({
      type: 'input_file',
      filename: f.name,
      file_data: f.data,
      ...(f.mime ? { mime_type: f.mime } : {}),
    }));
    const interview = interviewText(assessment);
    const solutionSlugs = sols.map((solution) => solution.slug);
    const fileName = files.map((f) => f.name).join(', ');

    const remote = await startRemoteAssessment({
      assessmentMeta: { id: assessment.id, company: assessment.company, dr: assessment.dr || '' },
      promptInput: {
        company: assessment.company,
        fileName,
        solutionNames,
        maxSearches,
        docText,
        interview,
        insights: insights || '',
        attachments,
      },
      requirements,
      skills,
      trustBaseline,
      solutionSlugs,
      checkpoint: assessment.generationCheckpoint || null,
      webSearch: true,
      reasoningEffort: 'medium',
      deepUseCases: true,
    });

    if (remote.ok && remote.jobId) {
      assessment.remoteJobId = remote.jobId;
      assessment.runStartedAt = remote.startedAt || assessment.runStartedAt;
      persist(assessment);
      progress.setBackground(true);
      try {
        result = await pollRemoteJob(assessment, remote.jobId, { progress });
        if (!result) { progress.dispose(); return; }
      } catch (error) {
        failMsg(error.message || 'The background assessment did not complete. No report was replaced.');
        return;
      }
    } else if (!remote.fallback) {
      failMsg(remote.reason || 'Could not start background assessment.');
      return;
    } else {
      // eslint-disable-next-line no-console
      console.warn('[nash] Background runner fallback:', remote.reason);
      progress.setBackground(
        false,
        'Background runner unavailable — running in this tab. Keep this page open until it finishes.',
      );
      const prompt = buildQualPrompt({
        company: assessment.company,
        fileName,
        solutionNames,
        skills,
        maxSearches,
        docText,
        interview,
        requirements,
        deferRequirements: requirements.length > 0,
        trustBaseline: trustBaseline.evidence,
      });
      const finalPrompt = insights
        ? `${prompt}\n\n=== ANALYST DISCUSSION & NEW INSIGHTS TO INCORPORATE ===\nRegenerate the complete canonical assessment. Reassess the ratings and conclusions using these insights, grounded in the rubric and the evidence.\n\n${insights}`
        : prompt;
      const userContent = attachments.length
        ? [{ type: 'input_text', text: finalPrompt }, ...attachments]
        : finalPrompt;
      try {
        result = await generateAssessment({
          stream: streamQualification,
          messages: [{ role: 'user', content: userContent }],
          requirements,
          skills,
          trustBaseline,
          sourceContext: `${docText}\n\n${interview}\n\n${insights || ''}`,
          solutionSlugs,
          checkpoint: assessment.generationCheckpoint,
          onCheckpoint: (checkpoint) => {
            assessment.generationCheckpoint = checkpoint;
            persist(assessment);
          },
          webSearch: true,
          reasoningEffort: 'medium',
          deepUseCases: true,
          onProgress: progress.update,
          onHeartbeat: progress.pulse,
          onRetry: progress.reconnecting,
        });
      } catch (error) {
        const message = error.message === 'content_filter'
          ? 'FluffyJaws blocked the output. No report was replaced. Try again with a concise paraphrase of the source material.'
          : error.message || 'The assessment did not complete. No report was replaced.';
        failMsg(message);
        return;
      }
    }
  }
  let projection;
  let rendered;
  try {
    projection = assessmentProjection(result.view);
    rendered = renderDossier({ ...assessment, ...projection });
  } catch (error) {
    failMsg(`The assessment could not be displayed: ${error.message}`);
    return;
  }
  Object.assign(assessment, projection, {
    reportRev: Date.now(), notesSinceRun: false, status: 'done',
  });
  delete assessment.report;
  delete assessment.reportHtml;
  delete assessment.runStartedAt;
  delete assessment.remoteJobId;
  delete assessment.previousResponseId;
  delete assessment.generationCheckpoint;
  persist(assessment);
  if (current !== assessment) { progress.dispose(); return; }
  isRunning = false;
  previousResponseId = null;
  chatGrounded = false;
  progress.complete();
  area.innerHTML = `<p class="nash-session-generation__ready" role="status">Assessment complete</p>${rendered}`;
  wireQualificationPanel(area);
  setSetupAvailability(block, false);
  setStatusDone(block);
  refreshHeadActions(block);
  wireEditorial(block);
  setRerunBusy(block, false);
  logActivity('assessment');
  publishAutomatically(block);
  if (inThread) {
    scroll();
  }
  const fromIntake = firstReport && closeChatIntake(block);
  const workspace = reportWorkspace(block, assessment.company);
  if (firstReport) seedReportThread(block, assessment);
  if (fromIntake) block.querySelector('.nash-session-assess-scroll')?.scrollTo({ top: 0 });
  workspace?.refresh();
}

async function runExperimentalAssessment(block, attempt = 1) {
  if (!canViewReportExperiment() || !current) return;
  const missing = missingSourceFiles(current);
  if (missing.length) {
    current.experimentalStatus = 'error';
    current.experimentalError = `Reattach ${missing.map((file) => file.name).join(', ')} in the Fluffy chat before generating an experimental report.`;
    persist(current);
    refreshExperimentPanel(block);
    return;
  }
  current.experimentalStatus = 'running';
  delete current.experimentalError;
  persist(current);
  refreshExperimentPanel(block);

  const panel = block.querySelector('.nash-session-experiment');
  const progress = createGenerationProgress(panel.querySelector('.nash-session-generation-host'), {
    title: 'Generating the experimental assessment',
  });
  const fail = (message) => {
    progress.dispose();
    current.experimentalStatus = 'error';
    current.experimentalError = message;
    persist(current);
    refreshExperimentPanel(block);
  };

  if (!isAuthenticated()) {
    fail('Connect to FluffyJaws to run the experimental report.');
    return;
  }

  try {
    const sols = current.solutions?.length
      ? current.solutions
      : [{ slug: 'aem', name: 'Adobe Experience Manager' }];
    const solutionNames = sols.map((solution) => solution.name).join(' and ');
    const skills = await fetchSkillsText(sols.map((solution) => solution.slug));
    const trustBaseline = await fetchTrustBaseline(sols.map((solution) => solution.slug));

    const files = assessmentFiles(current);
    const requirements = requirementManifestForFiles(files);
    const docText = promptDocumentText(files, requirements);
    const attachments = files.filter((file) => file.data).map((file) => ({
      type: 'input_file',
      filename: file.name,
      file_data: file.data,
      ...(file.mime ? { mime_type: file.mime } : {}),
    }));
    const prompt = buildQualPrompt({
      company: current.company,
      fileName: files.map((file) => file.name).join(', '),
      solutionNames,
      skills,
      maxSearches: attempt > 1 ? 3 : 6,
      docText,
      interview: interviewText(current),
      format: 'experimental',
      requirements,
      deferRequirements: requirements.length > 0,
      trustBaseline: trustBaseline.evidence,
    });
    const userContent = attachments.length
      ? [{ type: 'input_text', text: prompt }, ...attachments]
      : prompt;
    const result = await generateAssessment({
      stream: streamQualification,
      messages: [{ role: 'user', content: userContent }],
      requirements,
      skills,
      trustBaseline,
      sourceContext: `${docText}\n\n${interviewText(current)}`,
      solutionSlugs: sols.map((solution) => solution.slug),
      webSearch: true,
      reasoningEffort: 'medium',
      onProgress: progress.update,
      onHeartbeat: progress.pulse,
      onRetry: progress.reconnecting,
    });
    const { view } = result;
    current.experimentalReportMarkdown = view.reportMarkdown;
    current.experimentalDimensions = view.dimensions;
    current.experimentalEvidence = view.evidence;
    current.experimentalConfidence = view.confidence;
    current.experimentalScore = view.meta.score;
    current.experimentalVerdict = view.meta.verdict;
    current.experimentalCms = view.meta.cms;
    current.experimentalAssessmentView = view;
    current.experimentalGeneratedAt = Date.now();
    current.experimentalStatus = 'done';
    delete current.experimentalError;
    persist(current);
    progress.complete();
    refreshExperimentPanel(block);
    logActivity('experimental-assessment');
  } catch (error) {
    fail(error.message || 'The experimental report could not be generated.');
  }
}

/* The Fluffy panel next to a report opens with the intake answers, an invitation
   to ask, and any persisted chat turns from earlier in this assessment. */
function seedReportThread(block, a) {
  const thread = block.querySelector('.nash-session-thread');
  if (!thread) return;
  addMessage(thread, 'assistant', `${intakeRecapHtml(a, escapeHtml)}<p>Ask me anything about the <strong>${escapeHtml(a.company)}</strong> assessment above — scope, risks, competitors, next steps.</p>`, { scroll: false });
  const history = Array.isArray(a.messages) ? a.messages : [];
  history.forEach((entry) => {
    if (!entry || !entry.content) return;
    if (entry.role === 'user') {
      addMessage(thread, 'user', escapeHtml(entry.content), { scroll: false });
    } else if (entry.role === 'assistant') {
      const bubble = addMessage(thread, 'assistant', renderMarkdown(entry.content), { scroll: false });
      if (entry.patch && isCanonicalAssessment(a.assessmentView) && !a.published) {
        mountPatchCard(block, bubble, entry.patch, entry);
      }
    }
  });
  if (history.length) scrollToBottom(thread);
}

/* A report-less assessment is set up as one conversation with Fluffy in the assessment
   column; its run reports progress inside that conversation. */
function mountChatIntake(block, a, signal) {
  setSetupAvailability(block, true);
  block.classList.remove('is-setting-up');
  block.classList.add('nash-intake-active');
  chatIntakes.set(block, mountIntake(block, {
    assessment: a,
    catalog: loadSolutions(),
    signal,
    processFiles,
    mergeFiles: mergeAssessmentFiles,
    assessmentFiles,
    persist,
    escapeHtml,
    renderMarkdown,
    onRun: ({ host, retry }) => {
      setSetupAvailability(block, true);
      block.classList.remove('is-setting-up');
      return runAssessment(block, 1, '', { host, retry });
    },
  }));
}

function closeChatIntake(block) {
  const intake = chatIntakes.get(block);
  intake?.dispose();
  chatIntakes.delete(block);
  block.classList.remove('nash-intake-active');
  return Boolean(intake);
}

export function renderAssessment(block, record, autoRun = false) {
  disposeRenderedSession(block);
  const bindings = new AbortController();
  renderBindings.set(block, bindings);
  const a = isCanonicalAssessment(record.assessmentView)
    ? { ...record, ...assessmentProjection(record.assessmentView) } : record;
  current = a;
  block.classList.toggle('nash-session--readonly', !canEdit(current.user));
  loadTeamState();
  if (hasExperimentalReportShape(current.reportMarkdown)
      && !current.experimentalReportMarkdown) {
    current.experimentalReportMarkdown = current.reportMarkdown;
    current.experimentalScore = current.score;
    current.experimentalVerdict = current.verdict;
    current.experimentalCms = current.cms;
    current.experimentalDimensions = current.dimensions || [];
    current.experimentalEvidence = current.evidence || [];
    current.experimentalConfidence = current.confidence || [];
    current.experimentalGeneratedAt = current.reportRev || current.createdAt || Date.now();
    current.experimentalStatus = 'done';
    persist(current);
  }
  if (current.experimentalStatus === 'running') {
    current.experimentalStatus = 'error';
    current.experimentalError = 'The previous experimental run was interrupted. Run it again.';
    persist(current);
  }
  // Start a fresh FluffyJaws thread on open; the first follow-up re-grounds it
  // with the report (stored response IDs expire, so we don't reuse them).
  previousResponseId = null;
  chatGrounded = false;
  pendingDocs = [];
  rerunAfterReattach = false;
  block.classList.add('wide');
  const date = a.createdAt
    ? new Date(a.createdAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
    : '';
  const meta = [
    a.dr ? `DR ${escapeHtml(a.dr)}` : '',
    a.fileName ? escapeHtml(a.fileName) : '',
    date,
  ].filter(Boolean).join(' · ');
  const solutions = (a.solutions || [])
    .map((solution) => (typeof solution === 'string' ? solution : solution.name))
    .filter(Boolean).join(', ')
    || a.solutionNames || '';
  const tabs = visibleTabs();
  const experimentPanel = canViewReportExperiment()
    ? `<div class="nash-session-panel nash-session-experiment" data-panel="experiment">${renderExperimentalDossier(a)}</div>`
    : '';
  const isEditorial = hasEditorialReport(a);
  const hasReport = Boolean(isEditorial || a.report || a.reportHtml);
  const inlineThread = hasReport ? '' : '<div class="nash-session-thread" aria-live="polite"></div>';
  const reportThread = hasReport
    ? '<div class="nash-session-thread" aria-live="polite"></div>' : '';

  block.innerHTML = `
    <div class="nash-session-assess${isEditorial ? ' nash-session-assess--editorial' : ''}">
      <div class="nash-session-assess-head${isEditorial ? ' nash-session-assess-head--editorial' : ''}">
        ${isEditorial ? editorialHeadHtml(a) : `<div>
          <h1 class="nash-session-assess-title">${escapeHtml(a.company || 'New analysis')}</h1>
          ${solutions ? `<p class="nash-session-assess-solutions">${escapeHtml(solutions)}</p>` : ''}
          ${meta ? `<p class="nash-session-assess-meta">${meta}</p>` : ''}
        </div>
        <div class="nash-session-assess-actions">
          ${headShareHtml(a)}
          ${tabs.length > 1 ? `<div class="nash-session-tabs" role="tablist">
            ${tabs.map((t, i) => `
              <button type="button" class="nash-session-tab${i === 0 ? ' active' : ''}" data-tab="${t.tab}" role="tab" aria-selected="${i === 0}" title="${t.label}" aria-label="${t.label}">
                ${ICONS[t.icon]}
              </button>`).join('')}
          </div>` : ''}
          ${headScoreHtml(a)}
        </div>`}
      </div>
      <div class="nash-session-panels">
        <div class="nash-session-panel active" data-panel="assessment">
          <div class="nash-session-assess-scroll">
            <div class="nash-session-report-area">${(isEditorial || a.reportHtml)
    ? renderDossier(a)
    : reportPanel(a.report, a.company)}</div>
            ${inlineThread}
          </div>
          <div class="nash-session-fluffy-shell" hidden>
            ${reportThread}
            <div class="nash-session-fluffy-island">
              <div class="nash-session-attachments" hidden></div>
              <form class="nash-session-composer" autocomplete="off">
                <div class="nash-session-composer-main">
                  <span class="nash-session-pix" aria-hidden="true">${pixelDots()}</span>
                  <textarea class="nash-session-input" rows="1" placeholder="Ask Fluffy about this assessment, or add context…" aria-label="Message Nash"></textarea>
                </div>
                <div class="nash-session-composer-tools">
                  <div class="nash-session-action-menu">
                    <button type="button" class="nash-session-footer-btn nash-session-action-toggle" aria-label="More actions" title="More actions" aria-haspopup="menu" aria-expanded="false">${ICONS.plusadd}</button>
                    <div class="nash-session-action-popover" role="menu" hidden>
                      <button type="button" class="nash-session-action-item nash-session-attach" role="menuitem">${ICONS.attach}<span>Upload documents</span></button>
                      <button type="button" class="nash-session-action-item nash-session-rerun" role="menuitem" title="Start a full re-run with new documents and intake answers"><span class="nash-session-action-symbol" aria-hidden="true">↻</span><span class="nash-session-action-label">Re-run full assessment</span></button>
                      <p class="nash-session-action-hint">Full re-run requires uploading documents &amp; answering questions again. To improve just one part, ask Fluffy in chat.</p>
                    </div>
                    <input class="nash-session-attach-input" type="file" accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.csv,.txt" multiple hidden/>
                  </div>
                  <span class="nash-session-model">${isAuthenticated() ? '<span class="nash-session-conn-dot"></span>' : ''}FluffyJaws</span>
                  <button type="submit" class="nash-session-send" aria-label="Send" disabled>${ICONS.send}</button>
                </div>
              </form>
            </div>
          </div>
        </div>
        ${experimentPanel}
      </div>
    </div>
  `;

  block.querySelectorAll('.nash-session-tab').forEach((t) => {
    t.addEventListener('click', () => switchTab(block, t.dataset.tab));
  });
  refreshExperimentPanel(block);
  wireQualificationPanel(block.querySelector('.nash-session-report-area'));
  wireEvidence(block.querySelector('.nash-session-panel[data-panel="assessment"]'));
  wireShareActions(block);
  wireEditorial(block);
  renderRerunState(block);

  if (hasReport) reportWorkspace(block, a.company);
  const thread = block.querySelector('.nash-session-thread');
  const input = block.querySelector('.nash-session-input');
  const sendBtn = block.querySelector('.nash-session-send');
  const actionToggle = block.querySelector('.nash-session-action-toggle');
  const actionPopover = block.querySelector('.nash-session-action-popover');
  const closeActionPopover = () => {
    if (!actionPopover || !actionToggle) return;
    actionPopover.hidden = true;
    actionToggle.setAttribute('aria-expanded', 'false');
  };
  actionToggle?.addEventListener('click', (event) => {
    event.stopPropagation();
    const opening = actionPopover.hidden;
    actionPopover.hidden = !opening;
    actionToggle.setAttribute('aria-expanded', String(opening));
  });
  actionPopover?.addEventListener('click', (event) => event.stopPropagation());
  document.addEventListener('click', () => {
    if (block.isConnected) closeActionPopover();
  }, { signal: bindings.signal });
  const openChat = () => assessmentWorkspaceFor(block)?.open();
  block.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !event.defaultPrevented && !event.isComposing) {
      closeActionPopover();
      assessmentWorkspaceFor(block)?.close();
    }
  }, { signal: bindings.signal });

  // Replay any persisted chat history for completed reports; closing the
  // workspace keeps the thread and draft, and messages also feed re-run context.
  const willAutoRun = autoRun && !hasReport;
  // An interrupted run (status 'running', no report yet) resumes straight into the
  // assessment; any other draft opens the chat intake with Fluffy, which resumes
  // wherever the analyst left it.
  const willResume = willAutoRun && a.status === 'running';
  const willIntake = willAutoRun && !willResume;
  if (hasReport) seedReportThread(block, a);
  else if (willResume) {
    addMessage(thread, 'assistant', `Picking your <strong>${escapeHtml(a.company)}</strong> assessment back up — it was still running when you left, so I'm continuing it now.`);
  } else if (!willIntake) {
    addMessage(thread, 'assistant', `I've created the assessment for <strong>${escapeHtml(a.company)}</strong>. Once it runs I'll share the fit score, verdict, red flags, and recommendations here.`);
  }

  const syncSend = () => {
    sendBtn.disabled = input.value.trim().length === 0 && pendingDocs.length === 0;
  };
  input.addEventListener('focus', openChat);
  input.addEventListener('input', () => { autoResize(input); syncSend(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(block, input.value); }
  });
  block.querySelector('.nash-session-composer').addEventListener('submit', (e) => {
    e.preventDefault();
    openChat();
    send(block, input.value);
  });

  // Attach documents in the composer — their text is folded into the next Fluffy
  // message (and into current.files so a re-run picks them up too).
  const attachInput = block.querySelector('.nash-session-attach-input');
  const chips = block.querySelector('.nash-session-attachments');
  const renderChips = () => {
    chips.hidden = pendingDocs.length === 0;
    chips.innerHTML = pendingDocs.map((d, i) => `<span class="nash-session-chip">${ICONS.doc}<span>${escapeHtml(d.name)}</span><button type="button" data-i="${i}" aria-label="Remove ${escapeHtml(d.name)}">&times;</button></span>`).join('');
    chips.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      pendingDocs.splice(Number(b.dataset.i), 1);
      renderChips();
      syncSend();
    }));
    syncSend();
  };
  block.querySelector('.nash-session-attach').addEventListener('click', () => {
    closeActionPopover();
    attachInput.click();
  });
  attachInput.addEventListener('cancel', () => { rerunAfterReattach = false; });
  attachInput.addEventListener('change', async () => {
    const resumeRerun = rerunAfterReattach;
    rerunAfterReattach = false;
    const picked = [...attachInput.files];
    attachInput.value = '';
    const extracted = await processFiles(picked);
    current.files = mergeAssessmentFiles(assessmentFiles(current), extracted);
    persist(current);
    renderRerunState(block);
    // Reattached for a re-run: the documents feed the run itself, not the next
    // chat message. The run re-checks and asks again if any are still missing.
    if (resumeRerun && current === a && !isRunning) {
      runAssessment(block, 1, chatInsightsText());
      return;
    }
    pendingDocs.push(...extracted);
    renderChips();
  });

  if (willIntake) mountChatIntake(block, a, bindings.signal);
  else if (willResume) {
    setSetupAvailability(block, true);
    runAssessment(block, 1, '');
  }

  if (!a.published && hasReport && (!a.publishedUrl || a.reportRev !== a.publishedRev)) {
    publishAutomatically(block);
  }

  // Re-run from the Fluffy composer `+` menu. Always explains that a full
  // re-run requires uploading documents and answering intake questions again,
  // and reminds the user they can ask Fluffy in chat for targeted updates.
  block.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest('.nash-session-rerun-new')) {
      rerunPublished(a);
      return;
    }
    const rerun = target?.closest('.nash-session-rerun');
    if (!rerun || rerun.disabled || isRunning) return;
    closeActionPopover();
    switchTab(block, 'assessment');
    openChat();
    promptFullRerun(block, current || a);
  }, { capture: true, signal: bindings.signal });
}

function promptFullRerun(block, a) {
  const thread = block.querySelector('.nash-session-thread');
  if (!thread || !a) return;
  const bubble = addMessage(thread, 'assistant', '');
  const card = document.createElement('div');
  card.className = 'nash-patch-card nash-rerun-card';
  card.innerHTML = `
    <div class="nash-patch-card__head">
      <span class="nash-patch-card__kicker">Full re-run</span>
      <strong class="nash-patch-card__title">New document upload &amp; intake answers required</strong>
    </div>
    <p class="nash-rerun-card__body">Starting a full re-run creates a fresh assessment pass for <strong>${escapeHtml(a.company || 'this opportunity')}</strong> — you’ll need to upload your source documents and answer the intake questions again.</p>
    <p class="nash-patch-card__reason">Tip: If you only want to improve or change one part of this assessment, just ask Fluffy directly in this chat instead.</p>
    <div class="nash-patch-card__actions">
      <button type="button" class="nash-patch-card__apply nash-rerun-card__confirm">Start full re-run</button>
      <button type="button" class="nash-rerun-card__cancel">Cancel</button>
    </div>
  `;
  bubble.appendChild(card);
  scrollToBottom(thread);

  card.querySelector('.nash-rerun-card__confirm')?.addEventListener('click', () => {
    if (a.published) {
      rerunPublished(a);
      return;
    }
    const source = new URL(a.publishedUrl || window.location.href, window.location.href);
    source.search = '';
    source.hash = '';
    const draft = rerunDraftFrom(a, { url: source.href });
    saveAssessment(draft, getUserInfo()?.email || '');
    window.location.href = `/indextest?a=${encodeURIComponent(draft.id)}`;
  });

  card.querySelector('.nash-rerun-card__cancel')?.addEventListener('click', () => {
    bubble.closest('.nash-session-msg')?.remove();
    block.querySelector('.nash-session-input')?.focus();
  });
}

/* A published report is read-only. Re-run this browser's own copy when it has
   one; otherwise start a new assessment with the customer, DR and solutions
   filled in (the published report stays as it is). */
function rerunPublished(a) {
  const own = ownLocalCopy(a);
  if (own) {
    window.location.href = `/indextest?a=${encodeURIComponent(own.id)}&rerun=1`;
    return;
  }
  const source = new URL(a.publishedUrl || window.location.href, window.location.href);
  source.search = '';
  source.hash = '';
  const draft = rerunDraftFrom(a, { url: source.href });
  saveAssessment(draft, getUserInfo()?.email || '');
  window.location.href = `/indextest?a=${encodeURIComponent(draft.id)}`;
}

/* The chat discussion as plain text, to fold into a re-run. */
function chatInsightsText() {
  if (!current || !Array.isArray(current.messages)) return '';
  return current.messages
    .filter((m) => m && m.content)
    .map((m) => `${m.role === 'user' ? 'Analyst' : 'Fluffy'}: ${m.content}`)
    .join('\n\n')
    .slice(0, 20000);
}

/* Switch the active assessment tab (assessment | da | opp). */
function switchTab(block, name) {
  block.querySelectorAll('.nash-session-tab').forEach((t) => {
    const on = t.dataset.tab === name;
    t.classList.toggle('active', on);
    t.setAttribute('aria-selected', String(on));
  });
  block.querySelectorAll('.nash-session-panel').forEach((p) => {
    p.classList.toggle('active', p.dataset.panel === name);
  });
  assessmentWorkspaceFor(block)?.refresh();
}

function refreshReportInPlace(block, a) {
  const area = block.querySelector('.nash-session-report-area');
  if (!area) return;
  const activeTab = block.querySelector('.nash-ed-nav__tab[aria-selected="true"]')?.dataset.edTab;
  const scrollEl = block.querySelector('.nash-session-assess-scroll');
  const scrollTop = scrollEl?.scrollTop || 0;

  area.innerHTML = renderDossier(a);
  refreshHeadActions(block);
  wireEditorial(block);

  if (activeTab && activeTab !== 'summary') {
    block.querySelector(`.nash-ed-nav__tab[data-ed-tab="${activeTab}"]`)?.click();
  }
  if (scrollEl) scrollEl.scrollTop = scrollTop;
  assessmentWorkspaceFor(block)?.refresh();
  if (a.publishedUrl) publishAutomatically(block);
}

function mountPatchCard(block, bubble, patch, msgEntry = null) {
  const alreadyApplied = Boolean(msgEntry?.patchApplied);
  const canApply = Boolean(current && canEdit(current.user) && !current.published);
  const card = document.createElement('div');
  card.className = `nash-patch-card${alreadyApplied ? ' is-applied' : ''}`;
  const items = patch.changes.length
    ? `<ul class="nash-patch-card__list">${patch.changes.map((c) => `<li>${c.label ? `<strong>${escapeHtml(c.label)}:</strong> ` : ''}${escapeHtml(c.detail)}</li>`).join('')}</ul>`
    : '';
  const reason = patch.reason
    ? `<p class="nash-patch-card__reason">${escapeHtml(patch.reason)}</p>`
    : '';
  let statusText = '';
  if (alreadyApplied) statusText = 'Report updated';
  else if (!canApply) statusText = 'Creator only';
  card.innerHTML = `
    <div class="nash-patch-card__head">
      <span class="nash-patch-card__kicker">${alreadyApplied ? 'Applied · SC override' : 'Proposed update'}</span>
      <strong class="nash-patch-card__title">${escapeHtml(patch.summary)}</strong>
    </div>
    ${items}
    ${reason}
    <div class="nash-patch-card__actions">
      ${alreadyApplied || !canApply ? '' : '<button type="button" class="nash-patch-card__apply">Apply to report</button>'}
      <span class="nash-patch-card__status" aria-live="polite">${statusText}</span>
    </div>
  `;
  bubble.appendChild(card);

  const kicker = card.querySelector('.nash-patch-card__kicker');
  const applyBtn = card.querySelector('.nash-patch-card__apply');
  const statusEl = card.querySelector('.nash-patch-card__status');
  if (!applyBtn) return;
  let undoSnapshot = null;

  applyBtn.addEventListener('click', () => {
    if (!current || !canEdit(current.user)) return;
    if (undoSnapshot) {
      const restored = undoSnapshot;
      undoSnapshot = null;
      const projection = assessmentProjection(restored);
      current = {
        ...current,
        ...projection,
        assessmentView: restored,
        reportRev: Date.now(),
      };
      if (msgEntry) msgEntry.patchApplied = false;
      chatGrounded = false;
      previousResponseId = null;
      persist(current);
      refreshReportInPlace(block, current);
      card.classList.remove('is-applied');
      kicker.textContent = 'Proposed update';
      applyBtn.textContent = 'Apply to report';
      statusEl.textContent = 'Reverted';
      return;
    }

    try {
      const result = applyAssessmentPatch(current, patch, {
        author: getUserInfo()?.email || '',
      });
      undoSnapshot = result.previousView;
      current = {
        ...current,
        ...result.projection,
        assessmentView: result.nextView,
        reportRev: Date.now(),
        notesSinceRun: false,
      };
      if (msgEntry) msgEntry.patchApplied = true;
      chatGrounded = false;
      previousResponseId = null;
      persist(current);
      refreshReportInPlace(block, current);
      card.classList.add('is-applied');
      kicker.textContent = 'Applied · SC override';
      applyBtn.textContent = 'Undo';
      statusEl.textContent = 'Report updated';
    } catch (err) {
      statusEl.textContent = err.message || 'Could not apply update';
    }
  });
}

function buildChatContext(a) {
  const slugs = (a.solutions || []).map((solution) => (
    typeof solution === 'string' ? solution : solution.slug
  )).filter(Boolean);
  const isCreator = canEdit(a.user) && !a.published;
  let patchGuidance = '';
  if (isCreator && isCanonicalAssessment(a.assessmentView)) {
    patchGuidance = `\n\n${PATCH_PROMPT_INSTRUCTIONS}`;
  } else if (!isCreator) {
    patchGuidance = '\n\nViewer Q&A mode: this user is reviewing the assessment, not its creator. Answer their questions about the report thoroughly, but do NOT emit nash-patch blocks or claim to edit or update the report.';
  }
  return `${solutionGuidanceText(slugs)}\n\n${buildAssessmentChatContext(a)}${patchGuidance}`;
}

async function send(block, text) {
  const value = text.trim();
  if ((!value && !pendingDocs.length) || !current) return;
  const thread = block.querySelector('.nash-session-thread');
  const input = block.querySelector('.nash-session-input');

  // Take any composer attachments for this turn, then clear the chips.
  const docs = pendingDocs;
  pendingDocs = [];
  const chips = block.querySelector('.nash-session-attachments');
  if (chips) { chips.hidden = true; chips.innerHTML = ''; }

  const question = value || 'Please factor in the attached document(s) in your answer.';
  const docNote = docs.length
    ? ` <span class="nash-session-msg-files">📎 ${docs.length} file${docs.length > 1 ? 's' : ''}</span>` : '';
  addMessage(thread, 'user', escapeHtml(question) + docNote);
  input.value = '';
  autoResize(input);
  block.querySelector('.nash-session-send').disabled = true;

  const isCreator = canEdit(current.user) && !current.published;
  current.messages.push({ role: 'user', content: question });
  if (isCreator) {
    // Chat notes only reach the report on a re-run — flag it so the Re-run button
    // shows it's needed (the published/report copy is now behind the discussion).
    if (current.reportMarkdown || current.report) {
      current.notesSinceRun = true;
      renderRerunState(block);
    }
    // Fold attached docs into current.files so a later re-run includes them too.
    current.files = mergeAssessmentFiles(assessmentFiles(current), docs);
    persist(current);
  }

  const docsText = docs.length
    ? `\n\n=== ATTACHED DOCUMENT(S) ===\n${docs.map((d) => `--- ${d.name} ---\n${d.text || '(this file could not be read)'}`).join('\n\n')}`
    : '';

  const needsContext = !!(current.reportMarkdown || current.report || current.reportHtml);
  const activeView = assessmentWorkspaceFor(block)?.getContext();
  const viewContext = activeView ? `\n\nThe analyst is viewing: ${activeView}.` : '';
  const priorTurns = !chatGrounded && current.messages.length > 1
    ? current.messages.slice(0, -1).slice(-10)
      .filter((m) => m && m.content)
      .map((m) => `${m.role === 'user' ? 'Analyst' : 'Fluffy'}: ${m.content}`)
      .join('\n\n')
      .slice(-6000)
    : '';
  const historyContext = priorTurns
    ? `\n\n=== PRIOR DISCUSSION ===\n${priorTurns}` : '';
  const payload = needsContext
    ? `${buildChatContext(current)}${viewContext}${historyContext}${docsText}\n\n---\n\nMy question: ${question}`
    : `${question}${docsText}`;

  const composer = block.querySelector('.nash-session-composer');
  composer?.classList.add('is-thinking');
  const typing = typingIndicator(thread);
  let bubble = null;
  let answer = '';
  let thinking = '';

  await streamQualification({
    messages: [{ role: 'user', content: payload }],
    previousResponseId: chatGrounded ? previousResponseId : null,
    onThinking: (delta) => {
      thinking += delta;
      if (!bubble) {
        typing.remove();
        bubble = addMessage(thread, 'assistant', '');
      }
      if (!answer) { bubble.textContent = thinking; scrollToBottom(thread); }
    },
    onDelta: (delta) => {
      if (!bubble) { typing.remove(); bubble = addMessage(thread, 'assistant', ''); }
      answer += delta;
      const { prose, draftingPatch } = formatStreamingPatchText(answer);
      bubble.textContent = draftingPatch
        ? `${prose}${prose ? '\n\n' : ''}Drafting proposed assessment update…`
        : prose;
      scrollToBottom(thread);
    },
    onDone: ({ responseId }) => {
      const content = answer || thinking;
      if (!content) {
        // Nothing came back (e.g. the thread expired mid-turn) — re-ground next time.
        if (!bubble) typing.remove(); else bubble.remove();
        chatGrounded = false;
        previousResponseId = null;
        addMessage(thread, 'assistant', 'I didn’t get a response that time — ask again and I’ll re-read the assessment.');
        return;
      }
      if (responseId) previousResponseId = responseId;
      chatGrounded = true;
      const { cleanMarkdown, patch } = extractAssessmentPatch(content);
      bubble.innerHTML = renderMarkdown(cleanMarkdown || content);
      const canPatch = isCreator && patch && isCanonicalAssessment(current.assessmentView);
      const msgEntry = {
        role: 'assistant',
        content: cleanMarkdown || content,
        ...(canPatch ? { patch, patchApplied: false } : {}),
      };
      current.messages.push(msgEntry);
      if (canPatch) {
        mountPatchCard(block, bubble, patch, msgEntry);
      }
      if (isCreator) {
        current.previousResponseId = previousResponseId;
        persist(current);
      }
      scrollToBottom(thread);
    },
    onError: (err) => {
      typing.remove();
      // If FluffyJaws' thread expired, drop it so the next question re-grounds.
      if (/previous_response_not_found/i.test(err.message)) {
        chatGrounded = false;
        previousResponseId = null;
      }
      addMessage(thread, 'assistant', escapeHtml(`Something went wrong reaching FluffyJaws: ${err.message}`));
    },
  });
  composer?.classList.remove('is-thinking');
}

/**
 * loads and decorates the nash-session block.
 * Default: launcher (buttons + new-analysis modal).
 * With ?a=<id>: the assessment view with its chat.
 * @param {Element} block The block element
 */
async function loadSolutions() {
  try {
    const r = await fetch('/solutions/query.json');
    if (!r.ok) return [];
    const d = await r.json();
    return (d.data || [])
      .filter((s) => s.path && s.path !== '/solutions/index' && !s.path.endsWith('/'))
      .map((s) => ({ slug: (s.path || '').split('/').pop(), name: (s.title || '').replace(/\s*\|.*$/, '').trim() }))
      .filter((s) => s.slug && s.name);
  } catch {
    return [];
  }
}

export default async function decorate(block) {
  const name = 'Vitor';
  const params = new URLSearchParams(window.location.search);
  const id = params.get('a');
  const opportunity = params.get('opportunity');
  const assessment = id ? getAssessment(id) : null;

  if (assessment) {
    // autoRun only takes effect when there's no report yet, so a finished
    // assessment just re-opens, while an unfinished one restarts automatically.
    renderAssessment(block, assessment, true);
    // Re-run requested from the published copy of this report. Consume the flag
    // first so a reload doesn't start another run.
    if (params.get('rerun') === '1') {
      const url = new URL(window.location.href);
      url.searchParams.delete('rerun');
      window.history.replaceState(window.history.state, '', url);
      block.querySelector('.nash-session-head-rerun.nash-session-rerun')?.click();
    }
  } else if (opportunity) {
    startNewAnalysis(block);
  } else {
    renderLauncher(block, name);
  }

  // "New Session" in the sidebar returns to the launcher.
  document.addEventListener('nash:new-session', () => {
    if (!block.isConnected) return;
    if (new URLSearchParams(window.location.search).get('a')) {
      window.location.href = '/indextest';
    } else {
      current = null;
      previousResponseId = null;
      renderLauncher(block, name);
    }
  });

  document.addEventListener('nash:session-route', (event) => {
    if (!block.isConnected) return;
    const route = new URL(event.detail?.url || window.location.href);
    const nextId = route.searchParams.get('a');
    const nextOpportunity = route.searchParams.get('opportunity');
    const nextAssessment = nextId ? getAssessment(nextId) : null;
    current = null;
    previousResponseId = null;
    chatGrounded = false;
    if (nextAssessment) renderAssessment(block, nextAssessment, true);
    else if (nextOpportunity) startNewAnalysis(block);
    else renderLauncher(block, name);
  });
}
