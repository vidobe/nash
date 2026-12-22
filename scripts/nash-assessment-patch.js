import {
  assessmentProjection,
  isCanonicalAssessment,
  repairAssessmentView,
} from './nash-assessment-contract.js';
import { applyAssessmentRubric } from './nash-rubric.js';

const PATCH_FENCE_RE = /(?:`{2,}|~{3,})\s*nash-patch[^\n\r]*\r?\n([\s\S]*?)(?:`{2,}|~{3,}|$)/i;
const PATCH_FENCE_OPEN_RE = /(?:`{2,}|~{3,})\s*nash-patch\b[\s\S]*$/i;

const SUPPORTED_KEYS = new Set([
  'solutions',
  'architecture',
  'architectureBoundary',
  'executive',
  'dimensionDetails',
  'dimensions',
  'useCases',
  'competitors',
  'deliveryPath',
  'verificationGates',
  'publicReferences',
]);

export const PATCH_PROMPT_INSTRUCTIONS = [
  '=== SCOPED ASSESSMENT UPDATES ===',
  'You are assisting an Adobe Solutions Consultant / AE reviewing this qualification.',
  '- For ordinary questions, analysis, or hypotheticals, answer in clear prose ONLY. Do NOT emit a patch block.',
  '- ONLY when the analyst explicitly asks to change, correct, replace, add, remove, or override part of the assessment (for example: "DM Prime is not suitable, they need Ultimate", "remove Workfront from the stack", "update the timeline risk"), explain the impact concisely AND append ONE fenced ```nash-patch block containing valid JSON at the very end of your reply.',
  '- Touch ONLY the specific fields affected by the requested change. Do NOT rewrite untouched sections, requirements, or evidence.',
  '- JSON schema inside ```nash-patch:',
  '  {',
  '    "summary": "Short title of the update (max 90 chars)",',
  '    "reason": "Why this SC override is being made",',
  '    "changes": [{ "label": "Section or item", "detail": "Before -> After" }],',
  '    "patch": {',
  '      "solutions": [',
  '        { "op": "replace", "match": "<existing solution name>", "value": { "name": "...", "selection": "recommended|conditional|excluded|alternative|external", "role": "...", "deployment": "...", "rationale": "..." } },',
  '        { "op": "upsert", "value": { "name": "...", "selection": "recommended", "role": "...", "rationale": "..." } },',
  '        { "op": "remove", "match": "<existing solution name>" }',
  '      ],',
  '      "architecture": { "headline": "...", "summary": "...", "recommendation": "<3-paragraph architect recommendation separated by \\\\n\\\\n: what to lead with & coexistence -> scalability & evolution path -> biggest open architectural questions>", "diagram": { "layout": "flow|stack", "title": "...", "actors": "...", "transversal": [{ "title": "CX Enterprise Coworker", "subtitle": "...", "tone": "adobe|optional" }], "stages": [{ "label": "PLAN & GOVERN|CREATE & GUARDRAIL|MANAGE ASSETS|DECIDE & ACTIVATE|MEASURE", "handoff": "briefs & approvals", "items": [{ "title": "...", "subtitle": "...", "tone": "adobe|optional|external" }] }], "foundation": [{ "title": "...", "subtitle": "...", "tone": "external" }], "footnote": "..." } },',
  '      "architectureBoundary": "...",',
  '      "executive": { "headline": "...", "summary": "<2-3 paragraph narrative separated by \\\\n\\\\n: customer challenge -> how Adobe solves it & where the value lands -> key boundary/condition>", "recommendation": "...", "bottomLine": "...", "nextSteps": [...], "topRisks": [...],',
  '        "programs": [{ "name": "...", "product": "...", "type": "free-trial|open-pilot|vip|early-access|beta|sandbox", "eligibility": "string", "source": "https://... or plain string", "evidenceRefs": ["E1"] }] },',
  '      "dimensionDetails": [{ "dimension": "<exact dimension name>", "takeaway": "...", "scoreRationale": "...", "criteria": [{ "match": "<existing criterion>", "criterion": "...", "status": "supported|conditional|gap|unknown", "rationale": "..." }], "unknowns": [...] }],',
  '      "dimensions": [{ "dimension": "<exact dimension name>", "score": 16, "max": 20 }],',
  '      "useCases": [{ "op": "upsert|remove", "match": "...", "value": { ... } }],',
  '      "competitors": [{ "op": "upsert|remove", "match": "...", "value": { ... } }],',
  '      "deliveryPath": [...],',
  '      "verificationGates": [{ "op": "upsert|remove", "match": "...", "value": { ... } }],',
  '      "publicReferences": [{ "op": "upsert|remove", "match": "<title or url>", "value": { "title": "...", "url": "https://...", "kind": "customer-story|product-documentation|trust-compliance|other", "relevance": "...", "supports": "...", "verification": "...", "limitation": "..." } }]',
  '    }',
  '  }',
  '- UI section mapping: Summary tab "Solution Rationale / Why Adobe is the right solution" = executive.summary; "Why this Adobe stack" = solutions[].role/rationale/deployment; "Customer references" = publicReferences; "Trials, open pilots & VIP programs" = executive.programs. Architecture tab "Architecture · Recommendation" = architecture.recommendation (write as a 3-paragraph architect view: what to lead with & coexistence, scalability & future expansion, biggest open architectural questions).',
  '- Include ONLY the keys inside "patch" that actually change. Omit everything else.',
].join('\n');

const norm = (value) => String(value ?? '').trim().toLowerCase();

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function itemKey(item) {
  if (!item || typeof item !== 'object') return '';
  return norm(item.name || item.title || item.url || item.product || item.id || '');
}

function matchesItem(item, query) {
  const q = norm(query);
  if (!q || !item || typeof item !== 'object') return false;
  const candidates = [item.name, item.title, item.url, item.product, item.slug, item.id]
    .map(norm)
    .filter(Boolean);
  return candidates.some((c) => c === q || c.includes(q) || q.includes(c));
}

/**
 * While streaming, hides an in-progress ```nash-patch fence so the analyst never
 * sees raw JSON tokens mid-stream.
 */
export function formatStreamingPatchText(raw) {
  const text = String(raw || '');
  if (!PATCH_FENCE_OPEN_RE.test(text)) return { prose: text, draftingPatch: false };
  return {
    prose: text.replace(PATCH_FENCE_OPEN_RE, '').trimEnd(),
    draftingPatch: true,
  };
}

function parsePatchJson(raw) {
  const cleaned = String(raw || '').trim().replace(/,\s*([}\]])/g, '$1');
  if (!cleaned) return null;
  try {
    return JSON.parse(cleaned);
  } catch {
    // Handle LLM brace-nesting slip where "patch" closes early leaving an extra trailing "}".
    let candidate = cleaned;
    for (let i = 0; i < 3 && candidate.endsWith('}'); i += 1) {
      candidate = candidate.slice(0, -1).trimEnd();
      try {
        return JSON.parse(candidate);
      } catch {
        // continue trimming
      }
    }
    return null;
  }
}

/**
 * Extracts and validates a fenced ```nash-patch JSON block from Fluffy's reply.
 * Returns { cleanMarkdown, patch } where patch is null when absent or invalid.
 */
export function extractAssessmentPatch(markdown) {
  const text = String(markdown || '');
  const match = text.match(PATCH_FENCE_RE);
  if (!match) return { cleanMarkdown: text, patch: null };

  const cleanMarkdown = text.replace(PATCH_FENCE_RE, '').replace(/\n{3,}/g, '\n\n').trim();
  const parsed = parsePatchJson(match[1]);
  if (!parsed || typeof parsed !== 'object') {
    return { cleanMarkdown: text, patch: null };
  }

  const scoped = {};
  if (parsed.patch && typeof parsed.patch === 'object') {
    Object.keys(parsed.patch).forEach((key) => {
      if (SUPPORTED_KEYS.has(key) && parsed.patch[key] !== undefined) {
        scoped[key] = parsed.patch[key];
      }
    });
  }
  // Recover any supported patch keys that leaked to the top level if "patch" closed early.
  Object.keys(parsed).forEach((key) => {
    if (SUPPORTED_KEYS.has(key) && scoped[key] === undefined && parsed[key] !== undefined) {
      scoped[key] = parsed[key];
    }
  });
  if (!Object.keys(scoped).length) {
    return { cleanMarkdown: text, patch: null };
  }

  const changes = Array.isArray(parsed.changes)
    ? parsed.changes
      .filter((c) => c && typeof c === 'object' && (c.label || c.detail))
      .map((c) => ({
        label: String(c.label || '').trim(),
        detail: String(c.detail || '').trim(),
      }))
    : [];

  return {
    cleanMarkdown,
    patch: {
      summary: String(parsed.summary || 'Proposed assessment update').trim(),
      reason: String(parsed.reason || '').trim(),
      changes,
      patch: scoped,
    },
  };
}

function applyListOps(existing, ops, { preserveFields = false } = {}) {
  const list = Array.isArray(existing) ? existing.map((item) => deepClone(item)) : [];
  if (!Array.isArray(ops)) return list;

  ops.forEach((rawOp) => {
    if (!rawOp || typeof rawOp !== 'object') return;
    const op = rawOp.op || rawOp.value || rawOp.match ? rawOp : { op: 'upsert', value: rawOp };
    const action = norm(op.op || (op.match ? 'replace' : 'upsert'));
    const target = op.match || itemKey(op.value);

    if (action === 'remove') {
      const idx = list.findIndex((item) => matchesItem(item, target));
      if (idx >= 0) list.splice(idx, 1);
      return;
    }

    if (!op.value || typeof op.value !== 'object') return;
    const idx = target ? list.findIndex((item) => matchesItem(item, target)) : -1;
    if (idx >= 0) {
      const prev = list[idx];
      list[idx] = preserveFields ? { ...prev, ...deepClone(op.value) } : deepClone(op.value);
    } else {
      list.push(deepClone(op.value));
    }
  });

  return list;
}

function applyDimensionDetailsPatch(existing, detailOps) {
  const list = Array.isArray(existing) ? existing.map((item) => deepClone(item)) : [];
  if (!Array.isArray(detailOps)) return list;

  detailOps.forEach((op) => {
    if (!op || typeof op !== 'object' || !op.dimension) return;
    const idx = list.findIndex((d) => norm(d?.dimension) === norm(op.dimension));
    if (idx < 0) return;

    const current = list[idx];
    if (op.takeaway !== undefined) current.takeaway = op.takeaway;
    if (op.scoreRationale !== undefined) current.scoreRationale = op.scoreRationale;
    if (Array.isArray(op.unknowns)) current.unknowns = deepClone(op.unknowns);

    if (Array.isArray(op.criteria)) {
      const criteria = Array.isArray(current.criteria) ? current.criteria : [];
      op.criteria.forEach((cOp) => {
        if (!cOp || typeof cOp !== 'object') return;
        const query = norm(cOp.match || cOp.criterion);
        const cIdx = query
          ? criteria.findIndex((c) => {
            const name = norm(c?.criterion);
            return name === query || name.includes(query) || query.includes(name);
          })
          : -1;
        const nextCriterion = deepClone(cOp);
        delete nextCriterion.match;
        if (cIdx >= 0) {
          criteria[cIdx] = { ...criteria[cIdx], ...nextCriterion };
        } else if (nextCriterion.criterion) {
          criteria.push(nextCriterion);
        }
      });
      current.criteria = criteria;
    }
  });

  return list;
}

function applyDimensionsPatch(existing, dimOps) {
  const list = Array.isArray(existing) ? existing.map((item) => deepClone(item)) : [];
  if (!Array.isArray(dimOps)) return list;

  dimOps.forEach((op) => {
    if (!op || typeof op !== 'object' || !op.dimension) return;
    const idx = list.findIndex((d) => norm(d?.dimension) === norm(op.dimension));
    if (idx < 0) return;
    if (typeof op.score === 'number' && Number.isFinite(op.score)) list[idx].score = op.score;
    if (typeof op.max === 'number' && Number.isFinite(op.max)) list[idx].max = op.max;
  });

  return list;
}

/**
 * Applies a validated scoped patch to assessment.assessmentView, preserving all
 * untouched sections, re-running deterministic repair + rubric recalculation,
 * and recording an SC override audit entry.
 */
const VALID_REF_KINDS = new Set([
  'customer-story', 'product-documentation', 'trust-compliance', 'other',
]);

function normalizeRefKind(raw) {
  const k = norm(raw);
  if (VALID_REF_KINDS.has(k)) return k;
  if (k.includes('story') || k.includes('case') || k.includes('customer')) return 'customer-story';
  if (k.includes('doc')) return 'product-documentation';
  if (k.includes('trust') || k.includes('compliance') || k.includes('security')) {
    return 'trust-compliance';
  }
  return 'other';
}

function nextPublicRefId(evidence) {
  const used = new Set((evidence || []).map((e) => norm(e?.id)).filter(Boolean));
  let n = 1;
  while (used.has(`p${n}`)) n += 1;
  return `P${n}`;
}

function applyPublicReferencesPatch(existingRefs, existingEvidence, ops) {
  const refs = Array.isArray(existingRefs) ? existingRefs.map((item) => deepClone(item)) : [];
  const evidence = Array.isArray(existingEvidence)
    ? existingEvidence.map((item) => deepClone(item)) : [];
  if (!Array.isArray(ops)) return { publicReferences: refs, evidence };

  ops.forEach((rawOp) => {
    if (!rawOp || typeof rawOp !== 'object') return;
    const op = rawOp.op || rawOp.value || rawOp.match ? rawOp : { op: 'upsert', value: rawOp };
    const action = norm(op.op || (op.match ? 'replace' : 'upsert'));
    const target = op.match || itemKey(op.value);

    if (action === 'remove') {
      const idx = refs.findIndex((item) => matchesItem(item, target));
      if (idx >= 0) refs.splice(idx, 1);
      return;
    }

    if (!op.value || typeof op.value !== 'object') return;
    const val = deepClone(op.value);
    const url = String(val.url || '').trim();
    const title = String(val.title || url).trim();
    if (!url || !title) return;

    const idx = target ? refs.findIndex((item) => matchesItem(item, target)) : -1;
    const prev = idx >= 0 ? refs[idx] : null;
    const id = String(val.id || prev?.id || nextPublicRefId(evidence)).trim();
    const record = {
      ...(prev || {}),
      ...val,
      id,
      title,
      url,
      kind: normalizeRefKind(val.kind || prev?.kind || 'customer-story'),
      verification: String(
        val.verification || prev?.verification || 'Verified via live web review in Fluffy.',
      ).trim(),
      limitation: String(
        val.limitation || prev?.limitation
        || 'Public reference; confirm scope and relevance with the account team.',
      ).trim(),
    };
    if (idx >= 0) refs[idx] = record;
    else refs.push(record);

    const evIdx = evidence.findIndex((e) => norm(e?.id) === norm(id));
    const evRecord = {
      id,
      type: 'public-source',
      title,
      locator: url,
      summary: String(val.relevance || val.supports || title).trim(),
    };
    if (evIdx >= 0) evidence[evIdx] = { ...evidence[evIdx], ...evRecord };
    else evidence.push(evRecord);
  });

  return { publicReferences: refs, evidence };
}

export function applyAssessmentPatch(assessment, patchObj, { author = '', now = Date.now() } = {}) {
  if (!assessment || !isCanonicalAssessment(assessment.assessmentView)) {
    throw new Error('This assessment does not have a structured report to patch.');
  }
  const scoped = patchObj?.patch;
  if (!scoped || typeof scoped !== 'object' || !Object.keys(scoped).length) {
    throw new Error('The proposed update is empty.');
  }

  const previousView = deepClone(assessment.assessmentView);
  const next = deepClone(assessment.assessmentView);
  const appliedKeys = [];

  if (Array.isArray(scoped.solutions)) {
    next.solutions = applyListOps(next.solutions, scoped.solutions, { preserveFields: true });
    appliedKeys.push('solutions');
  }
  if (scoped.architecture && typeof scoped.architecture === 'object') {
    next.architecture = { ...(next.architecture || {}), ...deepClone(scoped.architecture) };
    appliedKeys.push('architecture');
  }
  if (typeof scoped.architectureBoundary === 'string') {
    next.architectureBoundary = scoped.architectureBoundary;
    appliedKeys.push('architectureBoundary');
  }
  if (scoped.executive && typeof scoped.executive === 'object') {
    next.executive = { ...(next.executive || {}), ...deepClone(scoped.executive) };
    appliedKeys.push('executive');
  }
  if (Array.isArray(scoped.dimensionDetails)) {
    next.dimensionDetails = applyDimensionDetailsPatch(
      next.dimensionDetails,
      scoped.dimensionDetails,
    );
    appliedKeys.push('dimensionDetails');
  }
  if (Array.isArray(scoped.dimensions)) {
    next.dimensions = applyDimensionsPatch(next.dimensions, scoped.dimensions);
    appliedKeys.push('dimensions');
  }
  if (Array.isArray(scoped.useCases)) {
    next.useCases = applyListOps(next.useCases, scoped.useCases, { preserveFields: true });
    appliedKeys.push('useCases');
  }
  if (Array.isArray(scoped.competitors)) {
    next.competitors = applyListOps(next.competitors, scoped.competitors, { preserveFields: true });
    appliedKeys.push('competitors');
  }
  if (Array.isArray(scoped.deliveryPath)) {
    next.deliveryPath = deepClone(scoped.deliveryPath);
    appliedKeys.push('deliveryPath');
  }
  if (Array.isArray(scoped.verificationGates)) {
    next.verificationGates = applyListOps(
      next.verificationGates,
      scoped.verificationGates,
      { preserveFields: true },
    );
    appliedKeys.push('verificationGates');
  }
  if (Array.isArray(scoped.publicReferences)) {
    const updated = applyPublicReferencesPatch(
      next.publicReferences,
      next.evidence,
      scoped.publicReferences,
    );
    next.publicReferences = updated.publicReferences;
    next.evidence = updated.evidence;
    appliedKeys.push('publicReferences');
  }

  const overrides = Array.isArray(next.overrides) ? next.overrides : [];
  overrides.push({
    summary: patchObj.summary || 'SC override',
    reason: patchObj.reason || '',
    changes: patchObj.changes || [],
    appliedKeys,
    ...(author ? { author } : {}),
    appliedAt: new Date(now).toISOString(),
  });
  next.overrides = overrides;

  const repaired = repairAssessmentView(next);
  const scored = applyAssessmentRubric(repaired);
  const projection = assessmentProjection(scored);

  return {
    previousView,
    nextView: scored,
    projection,
    appliedKeys,
  };
}
