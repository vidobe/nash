/* Dual-archetype Adobe architecture diagram renderer + 16:9 slide exporter (zero deps). */

const FLOW_STAGES = [
  {
    id: 'plan',
    label: 'PLAN & GOVERN',
    handoff: 'briefs',
    re: /\b(workfront|planning|fusion|intake|workflow)\b/i,
  },
  {
    id: 'create',
    label: 'CREATE & GUARDRAIL',
    handoff: 'assets',
    re: /\b(firefly|creative\s+cloud|photoshop|illustrator|indesign|premiere|after\s+effects|lightroom|substance|adobe\s+stock|genstudio|brand\s+intelligence|frame\.io|adobe\s+express|content\s+production)\b/i,
  },
  {
    id: 'manage',
    label: 'MANAGE & DELIVER',
    handoff: 'content',
    re: /\b(aem|experience\s+manager|edge\s+delivery|bynder|aprimo|widen|sitecore|tridion|contentful|drupal|dam)\b/i,
  },
  {
    id: 'activate',
    label: 'DECIDE & ACTIVATE',
    handoff: 'events',
    re: /\b(pega|journey\s+optimizer|\bajo\b|target|rtcdp|real-time\s+cdp|experience\s+platform|\baep\b|marketo|campaign)\b/i,
  },
  {
    id: 'measure',
    label: 'MEASURE',
    handoff: '',
    re: /\b(customer\s+journey\s+analytics|\bcja\b|analytics|mix\s+modeler|attribution|brand\s+visibility|monitoring)\b/i,
  },
];

const TRANSVERSAL_RE = /\b(coworker|agent\s+orchestrator|ai\s+assistant)\b/i;
const FOUNDATION_RE = /\b(salesforce|data\s+platform|kafka|onetrust|consent|identity|sso|idp|sap\b|erp\b|servicenow|crm\b)\b/i;

const FLOW_SIGNAL_RE = /\b(workfront|firefly|brand\s+intelligence|coworker|genstudio|journey\s+optimizer|\bajo\b|customer\s+journey\s+analytics|\bcja\b|rtcdp|real-time\s+cdp|marketo|pega|bynder)\b/i;

const KNOWN_RETAINED = [
  {
    re: /\bPega(?:\s+CDH)?\b/i,
    title: 'Pega CDH',
    subtitle: 'Decision authority — retained',
    stage: 'activate',
  },
  {
    re: /\bBynder\b/i,
    title: 'Bynder',
    subtitle: 'Asset library — retained',
    stage: 'manage',
  },
  {
    re: /\bTridion\b/i,
    title: 'Tridion',
    subtitle: 'Existing web CMS — retained',
    stage: 'manage',
  },
  {
    re: /\bSitecore\b/i,
    title: 'Sitecore',
    subtitle: 'Existing CMS — retained',
    stage: 'manage',
  },
  {
    re: /\bSalesforce\b/i,
    title: 'Salesforce',
    subtitle: 'CRM & account data — retained',
    stage: 'foundation',
  },
  {
    re: /\bSAP\b/i,
    title: 'SAP / ERP',
    subtitle: 'Enterprise system of record — retained',
    stage: 'foundation',
  },
  {
    re: /\bServiceNow\b/i,
    title: 'ServiceNow',
    subtitle: 'Enterprise ITSM — retained',
    stage: 'foundation',
  },
];

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function shortName(name) {
  return String(name || '')
    .replace(/^Adobe Experience Manager\s+/i, 'AEM ')
    .replace(/^Adobe Firefly Creative Production for Enterprise$/i, 'Firefly Creative Production')
    .replace(/^Adobe CX Enterprise Coworker$/i, 'CX Enterprise Coworker')
    .replace(/\s+as a Cloud Service$/i, ' CS')
    .trim();
}

function firstPhrase(text, maxLen = 68) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const first = clean.split(/(?<=[.;])\s+/)[0].replace(/[.;]+$/, '').trim();
  if (first.length <= maxLen) return first;
  return `${first.slice(0, maxLen - 1).trimEnd()}…`;
}

function solutionSelection(sol) {
  const raw = String(sol?.selection || sol?.status || '').toLowerCase().trim();
  if (['recommended', 'core', 'primary', 'baseline', 'selected'].includes(raw)) return 'recommended';
  if (['conditional', 'optional', 'add-on', 'addon', 'phase-2', 'phase 2'].includes(raw)) return 'conditional';
  if (['external', 'customer', 'incumbent', 'retained'].includes(raw)) return 'external';
  if (['excluded', 'alternative', 'not-recommended'].includes(raw)) return 'alternative';
  return 'recommended';
}

function toneForSelection(selection) {
  if (selection === 'conditional') return 'optional';
  if (selection === 'external') return 'external';
  return 'adobe';
}

function classifyStage(rawName, role = '') {
  const byName = FLOW_STAGES.find((stage) => stage.re.test(rawName));
  if (byName) return byName.id;
  const byRole = FLOW_STAGES.find((stage) => stage.re.test(role));
  return byRole ? byRole.id : 'plan';
}

function extractRetainedFromText(view) {
  const boundary = [
    view?.architectureBoundary || '',
    view?.architecture?.recommendation || '',
    view?.architecture?.summary || '',
  ].join(' ');
  return KNOWN_RETAINED.filter((item) => item.re.test(boundary))
    .map(({ title, subtitle, stage }) => ({
      title, subtitle, tone: 'external', stage,
    }));
}

function normalizeCustomDiagram(raw, fallbackTitle) {
  if (!raw || typeof raw !== 'object') return null;
  const title = String(raw.title || fallbackTitle || 'Target Architecture').trim();
  const footnote = String(raw.footnote || '').trim();

  if (raw.layout === 'flow' && Array.isArray(raw.stages) && raw.stages.length) {
    const stages = raw.stages
      .filter((st) => st && st.label && Array.isArray(st.items) && st.items.length)
      .slice(0, 5)
      .map((st) => ({
        label: String(st.label).trim().toUpperCase(),
        handoff: String(st.handoff || '').trim(),
        items: st.items
          .filter((it) => it && it.title)
          .slice(0, 4)
          .map((it) => ({
            title: shortName(it.title),
            subtitle: firstPhrase(it.subtitle || '', 68),
            tone: ['adobe', 'optional', 'external', 'light'].includes(it.tone) ? it.tone : 'adobe',
          })),
      }))
      .filter((st) => st.items.length);
    if (!stages.length) return null;
    const transversal = Array.isArray(raw.transversal)
      ? raw.transversal
        .filter((it) => it && it.title)
        .slice(0, 3)
        .map((it) => ({
          title: shortName(it.title),
          subtitle: firstPhrase(it.subtitle || '', 96),
          tone: ['adobe', 'optional', 'external', 'light'].includes(it.tone) ? it.tone : 'adobe',
        }))
      : [];
    const foundation = Array.isArray(raw.foundation)
      ? raw.foundation
        .filter((it) => it && it.title)
        .slice(0, 4)
        .map((it) => ({
          title: shortName(it.title),
          subtitle: firstPhrase(it.subtitle || '', 68),
          tone: 'external',
        }))
      : [];
    return {
      layout: 'flow',
      title,
      actors: String(raw.actors || '').trim(),
      transversal,
      stages,
      foundation,
      footnote,
    };
  }

  if (Array.isArray(raw.layers) && raw.layers.length) {
    const layers = raw.layers
      .filter((layer) => layer && layer.label && Array.isArray(layer.items) && layer.items.length)
      .slice(0, 5)
      .map((layer) => ({
        label: String(layer.label).trim().toUpperCase(),
        container: ['band', 'shared', 'plain'].includes(layer.container)
          ? layer.container : 'plain',
        items: layer.items
          .filter((item) => item && item.title)
          .slice(0, 5)
          .map((item) => ({
            title: shortName(item.title),
            subtitle: firstPhrase(item.subtitle || '', 72),
            tone: ['adobe', 'dark', 'light', 'shared', 'optional', 'external'].includes(item.tone)
              ? item.tone : 'light',
          })),
      }))
      .filter((layer) => layer.items.length);
    if (!layers.length) return null;
    return {
      layout: 'stack',
      title,
      layers,
      footnote,
    };
  }
  return null;
}

function companyName(view) {
  return String(
    view?.company || view?.meta?.company || view?.opportunity?.company || '',
  ).trim();
}

function buildFlowSpec(view, solutions, fallbackTitle) {
  const company = companyName(view);
  const buckets = new Map(FLOW_STAGES.map((st) => [st.id, []]));
  const transversal = [];
  const foundation = [];
  const seen = new Set();

  const pushUnique = (target, item) => {
    const key = item.title.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    target.push(item);
  };

  solutions.forEach((sol) => {
    const sel = solutionSelection(sol);
    if (sel === 'alternative') return;
    const rawName = sol.product || sol.name || '';
    if (!rawName) return;
    const title = shortName(rawName);
    const subtitle = firstPhrase(sol.role || sol.deployment || sol.rationale, 84);
    const tone = toneForSelection(sel);
    if (TRANSVERSAL_RE.test(rawName)) {
      pushUnique(transversal, { title, subtitle, tone });
      return;
    }
    if (sel === 'external' && FOUNDATION_RE.test(`${rawName} ${sol.role || ''}`)) {
      pushUnique(foundation, { title, subtitle: firstPhrase(subtitle, 64), tone: 'external' });
      return;
    }
    const stageId = classifyStage(rawName, sol.role || '');
    pushUnique(buckets.get(stageId), { title, subtitle: firstPhrase(subtitle, 56), tone });
  });

  extractRetainedFromText(view).forEach((item) => {
    if (item.stage === 'foundation') {
      pushUnique(foundation, {
        title: item.title, subtitle: item.subtitle, tone: 'external',
      });
    } else {
      pushUnique(buckets.get(item.stage), {
        title: item.title, subtitle: item.subtitle, tone: 'external',
      });
    }
  });

  const stages = FLOW_STAGES
    .map((st) => ({
      label: st.label,
      handoff: st.handoff,
      items: buckets.get(st.id).slice(0, 4),
    }))
    .filter((st) => st.items.length > 0);

  if (stages.length) stages[stages.length - 1].handoff = '';

  if (foundation.length < 2) {
    foundation.push({
      title: 'Identity, Consent & Compliance',
      subtitle: 'Customer SSO, permissions & legal review — retained',
      tone: 'external',
    });
  }

  const arch = view.architecture || {};
  const footnote = firstPhrase(arch.summary || arch.recommendation, 145)
    || 'Adobe baseline operates alongside customer-retained systems of record.';

  return {
    layout: 'flow',
    title: fallbackTitle,
    heading: 'High-level solution flow by stage',
    actors: `${company ? `${company} ` : ''}Marketing, Creative, Compliance & Operations Teams`,
    transversal,
    stages,
    foundation: foundation.slice(0, 3),
    footnote,
  };
}

function buildStackSpec(view, solutions, fallbackTitle) {
  const recommended = solutions.filter((s) => solutionSelection(s) === 'recommended');
  const conditional = solutions.filter((s) => solutionSelection(s) === 'conditional');
  const external = solutions.filter((s) => solutionSelection(s) === 'external');
  const company = companyName(view);
  const layers = [];

  layers.push({
    label: 'USERS & CHANNELS',
    container: 'plain',
    items: [{
      title: `${company ? `${company} ` : ''}Web, Mobile & Customer Channels`,
      subtitle: 'End-user delivery via browser, app, and CDN / WAF edge',
      tone: 'light',
    }],
  });

  if (recommended.length) {
    layers.push({
      label: 'EXPERIENCE & DELIVERY',
      container: 'band',
      items: recommended.slice(0, 4).map((sol) => ({
        title: shortName(sol.product || sol.name),
        subtitle: firstPhrase(sol.role || sol.deployment || sol.rationale, 66),
        tone: 'adobe',
      })),
    });
  }

  if (conditional.length) {
    layers.push({
      label: 'OPTIONAL / PHASE 2',
      container: 'plain',
      items: conditional.slice(0, 4).map((sol) => ({
        title: shortName(sol.product || sol.name),
        subtitle: firstPhrase(sol.role || sol.rationale, 64) || 'Conditional add-on',
        tone: 'optional',
      })),
    });
  }

  const retained = external.length
    ? external.slice(0, 4).map((sol) => ({
      title: shortName(sol.product || sol.name),
      subtitle: firstPhrase(sol.role || 'System of record — retained', 64),
      tone: 'external',
    }))
    : extractRetainedFromText(view).map(({ title, subtitle }) => ({
      title, subtitle, tone: 'external',
    }));

  layers.push({
    label: 'SYSTEMS OF RECORD',
    container: 'plain',
    items: retained.length ? retained.slice(0, 4) : [{
      title: 'Customer Systems of Record',
      subtitle: 'Identity, CRM, ERP & commerce backends — retained',
      tone: 'external',
    }],
  });

  const arch = view.architecture || {};
  const footnote = firstPhrase(arch.summary || arch.recommendation, 145)
    || 'Recommended Adobe baseline integrates with retained customer systems of record.';

  return {
    layout: 'stack',
    title: fallbackTitle,
    heading: 'High-level delivery architecture',
    layers,
    footnote,
  };
}

/**
 * Builds an architecture diagram spec: chooses horizontal lifecycle flow for Content Supply Chain
 * and MarTech deals, or vertical delivery stack for Web / Experience Delivery deals.
 */
export function buildArchDiagramSpec(view = {}) {
  const arch = view.architecture || {};
  const fallbackTitle = String(arch.headline || view.executive?.headline || 'Target architecture')
    .replace(/[.!?]+$/, '').trim();
  const custom = normalizeCustomDiagram(arch.diagram, fallbackTitle);
  if (custom) return custom;

  const solutions = Array.isArray(view.solutions) ? view.solutions : [];
  const active = solutions.filter((s) => solutionSelection(s) !== 'alternative');
  if (!active.length) return null;

  const corpus = [
    ...active.map((s) => `${s.product || s.name || ''} ${s.role || ''}`),
    arch.headline || '',
    arch.recommendation || '',
    view.architectureBoundary || '',
  ].join(' ');

  if (FLOW_SIGNAL_RE.test(corpus)) {
    return buildFlowSpec(view, active, fallbackTitle);
  }
  return buildStackSpec(view, active, fallbackTitle);
}

function renderLegendHtml() {
  return `<div class="nash-arch-v2__legend" aria-label="Ownership legend">
    <span class="nash-arch-v2__legend-item">
      <i class="nash-arch-v2__swatch nash-arch-v2__swatch--adobe"></i>Adobe baseline
    </span>
    <span class="nash-arch-v2__legend-item">
      <i class="nash-arch-v2__swatch nash-arch-v2__swatch--optional"></i>Conditional / Phase 2
    </span>
    <span class="nash-arch-v2__legend-item">
      <i class="nash-arch-v2__swatch nash-arch-v2__swatch--external"></i>Customer retained
    </span>
  </div>`;
}

function renderFlowHtml(spec) {
  const actorsHtml = spec.actors
    ? `<div class="nash-arch-actors">
        <span class="nash-arch-actors__label">TEAMS</span>
        <span class="nash-arch-actors__text">${esc(spec.actors)}</span>
      </div>`
    : '';

  const stagesHtml = spec.stages.map((stage, idx) => {
    const cards = stage.items.map((item) => `
      <div class="nash-arch-card nash-arch-card--${esc(item.tone)}">
        <div class="nash-arch-card__title">${esc(item.title)}</div>
        ${item.subtitle ? `<div class="nash-arch-card__sub">${esc(item.subtitle)}</div>` : ''}
      </div>
    `).join('');

    const connector = idx < spec.stages.length - 1
      ? `<div class="nash-arch-handoff" aria-hidden="true">
          <span class="nash-arch-handoff__arrow">&#8594;</span>
          ${stage.handoff ? `<span class="nash-arch-handoff__label">${esc(stage.handoff)}</span>` : ''}
        </div>`
      : '';

    return `<div class="nash-arch-stage">
      <div class="nash-arch-stage__head">
        <span class="nash-arch-stage__num">${idx + 1}</span>
        <span class="nash-arch-stage__label">${esc(stage.label)}</span>
      </div>
      <div class="nash-arch-stage__cards">${cards}</div>
    </div>${connector}`;
  }).join('');

  const foundationHtml = spec.foundation?.length
    ? `<div class="nash-arch-foundation">
        <div class="nash-arch-foundation__label">FOUNDATION &amp; SYSTEMS OF RECORD</div>
        <div class="nash-arch-foundation__items" style="--cols:${spec.foundation.length}">
          ${spec.foundation.map((item) => `
            <div class="nash-arch-card nash-arch-card--external nash-arch-card--compact">
              <div class="nash-arch-card__title">${esc(item.title)}</div>
              ${item.subtitle ? `<div class="nash-arch-card__sub">${esc(item.subtitle)}</div>` : ''}
            </div>
          `).join('')}
        </div>
      </div>`
    : '';

  const transversalHtml = spec.transversal?.length
    ? `<div class="nash-arch-transversal">
        ${spec.transversal.map((item) => `
          <div class="nash-arch-transversal__item nash-arch-transversal__item--${esc(item.tone)}">
            <div class="nash-arch-transversal__eyebrow">TRANSVERSAL AI · SPANS ALL STAGES</div>
            <div class="nash-arch-transversal__row">
              <span class="nash-arch-transversal__title">${esc(item.title)}</span>
              ${item.subtitle ? `<span class="nash-arch-transversal__sub">${esc(item.subtitle)}</span>` : ''}
            </div>
          </div>
        `).join('')}
      </div>`
    : '';

  return `${actorsHtml}${transversalHtml}<div class="nash-arch-stages">${stagesHtml}</div>${foundationHtml}`;
}

function renderStackHtml(spec) {
  const rowsHtml = spec.layers.map((layer, idx) => {
    const arrow = idx > 0
      ? '<div class="nash-arch-flow" aria-hidden="true"><span></span>'
        + '<div class="nash-arch-flow__arrow">&#8595;</div></div>'
      : '';
    const cardsHtml = layer.items.map((item) => `
      <div class="nash-arch-card nash-arch-card--${esc(item.tone)}">
        <div class="nash-arch-card__title">${esc(item.title)}</div>
        ${item.subtitle ? `<div class="nash-arch-card__sub">${esc(item.subtitle)}</div>` : ''}
      </div>
    `).join('');

    return `${arrow}<div class="nash-arch-row">
      <div class="nash-arch-row__label">${esc(layer.label)}</div>
      <div class="nash-arch-row__body nash-arch-row__body--${esc(layer.container)}" style="--cols:${layer.items.length}">
        ${cardsHtml}
      </div>
    </div>`;
  }).join('');

  return `<div class="nash-arch-v2__canvas">${rowsHtml}</div>`;
}

/** Renders the responsive in-app architecture diagram (adapts to light/dark theme). */
export function renderArchDiagramHtml(view = {}) {
  const spec = buildArchDiagramSpec(view);
  if (!spec) return '';

  const bodyHtml = spec.layout === 'flow' ? renderFlowHtml(spec) : renderStackHtml(spec);

  const heading = spec.heading
    || (spec.layout === 'flow' ? 'High-level solution flow by stage' : 'High-level delivery architecture');

  return `<div class="nash-arch-v2 nash-arch-v2--${esc(spec.layout)}" data-arch-diagram data-arch-spec="${esc(JSON.stringify(spec))}">
    <div class="nash-arch-v2__head">
      <div class="nash-arch-v2__title-wrap">
        <div class="nash-arch-v2__title">${esc(heading)}</div>
        ${renderLegendHtml()}
      </div>
      <div class="nash-arch-v2__actions">
        <button type="button" class="nash-arch-v2__btn" data-arch-export="png">Download slide (PNG)</button>
        <button type="button" class="nash-arch-v2__btn" data-arch-export="svg">SVG</button>
      </div>
    </div>
    ${bodyHtml}
    ${spec.footnote ? `<p class="nash-arch-v2__footnote">${esc(spec.footnote)}</p>` : ''}
  </div>`;
}

function wrapLines(text, maxChars, maxLines = 2) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines = [];
  let cur = '';
  words.forEach((word) => {
    const next = cur ? `${cur} ${word}` : word;
    if (next.length <= maxChars || !cur) {
      cur = next;
    } else {
      lines.push(cur);
      cur = word;
    }
  });
  if (cur) lines.push(cur);
  if (lines.length <= maxLines) return lines;
  const trimmed = lines.slice(0, maxLines);
  trimmed[maxLines - 1] = `${trimmed[maxLines - 1].slice(0, Math.max(4, maxChars - 1))}…`;
  return trimmed;
}

const SLIDE_TONES = {
  adobe: {
    fill: '#fff3f2', accent: '#eb1000', stroke: '#f5cbc7', dash: '', title: '#111318', sub: '#4a4d55',
  },
  dark: {
    fill: '#2c2c2c', accent: '#2c2c2c', stroke: '#2c2c2c', dash: '', title: '#ffffff', sub: '#d4d4d8',
  },
  light: {
    fill: '#ffffff', accent: '#9a9da6', stroke: '#dcdfe5', dash: '', title: '#111318', sub: '#4a4d55',
  },
  shared: {
    fill: '#f4f4f6', accent: '#6b707c', stroke: '#e5e6ea', dash: '', title: '#111318', sub: '#4a4d55',
  },
  optional: {
    fill: '#ffffff', accent: '#eb1000', stroke: '#eb1000', dash: '5 4', title: '#111318', sub: '#4a4d55',
  },
  external: {
    fill: '#f5f6f8', accent: '#9a9da6', stroke: '#e2e4ea', dash: '', title: '#111318', sub: '#4a4d55',
  },
};

const FONT = "'Adobe Clean','DM Sans',system-ui,sans-serif";

function svgCard(x, y, w, h, item, titleSize = 15.5, subSize = 12) {
  const t = SLIDE_TONES[item.tone] || SLIDE_TONES.light;
  const strokeAttr = t.stroke ? ` stroke="${t.stroke}" stroke-width="1.2"` : '';
  const dashAttr = t.dash ? ` stroke-dasharray="${t.dash}"` : '';
  const out = [`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="8" fill="${t.fill}"${strokeAttr}${dashAttr}/>`];
  if (t.accent && !t.dash) {
    out.push(`<rect x="${x}" y="${y}" width="4" height="${h}" rx="2" fill="${t.accent}"/>`);
  }

  const padX = 16;
  const innerW = w - padX * 2;
  const titleMax = Math.max(14, Math.floor(innerW / (titleSize * 0.56)));
  const subMax = Math.max(16, Math.floor(innerW / (subSize * 0.55)));
  const titleLines = wrapLines(item.title, titleMax, 2);
  const subLines = item.subtitle ? wrapLines(item.subtitle, subMax, 2) : [];
  const totalH = titleLines.length * (titleSize + 4)
    + (subLines.length ? 5 + subLines.length * (subSize + 4) : 0);
  let ty = y + (h - totalH) / 2 + titleSize;

  titleLines.forEach((line) => {
    out.push(`<text x="${x + padX}" y="${ty}" font-family="${FONT}" font-size="${titleSize}" font-weight="700" fill="${t.title}">${esc(line)}</text>`);
    ty += titleSize + 4;
  });
  if (subLines.length) {
    ty += 3;
    subLines.forEach((line) => {
      out.push(`<text x="${x + padX}" y="${ty}" font-family="${FONT}" font-size="${subSize}" font-weight="400" fill="${t.sub}">${esc(line)}</text>`);
      ty += subSize + 4;
    });
  }
  return out.join('');
}

function svgHeaderAndLegend(parts, title, W, M) {
  parts.push(`<rect width="${W}" height="900" fill="#ffffff"/>`);
  parts.push(`<text x="${M}" y="64" font-family="${FONT}" font-size="34" font-weight="800" fill="#111318" letter-spacing="-0.5">${esc(title)}</text>`);

  const legendY = 92;
  const items = [
    {
      label: 'Adobe baseline', fill: '#eb1000', stroke: '#eb1000', dash: '',
    },
    {
      label: 'Conditional / Phase 2', fill: '#ffffff', stroke: '#eb1000', dash: '4 3',
    },
    {
      label: 'Customer retained', fill: '#f4f5f7', stroke: '#9a9da6', dash: '',
    },
  ];
  let lx = M;
  items.forEach((it) => {
    const dash = it.dash ? ` stroke-dasharray="${it.dash}"` : '';
    parts.push(`<rect x="${lx}" y="${legendY - 11}" width="14" height="14" rx="3" fill="${it.fill}" stroke="${it.stroke}" stroke-width="1.5"${dash}/>`);
    parts.push(`<text x="${lx + 20}" y="${legendY}" font-family="${FONT}" font-size="13" font-weight="500" fill="#4a4d55">${esc(it.label)}</text>`);
    lx += 26 + it.label.length * 7.6 + 22;
  });
}

function svgFooter(parts, footnote, W, M) {
  if (footnote) {
    parts.push(`<text x="${W / 2}" y="844" text-anchor="middle" font-family="${FONT}" font-size="13.5" font-style="italic" fill="#4a4d55">${esc(footnote)}</text>`);
  }
  parts.push(`<text x="${M}" y="876" font-family="${FONT}" font-size="22" font-weight="800" fill="#eb1000" letter-spacing="-0.5">Adobe</text>`);
  parts.push(`<text x="${W - M}" y="876" text-anchor="end" font-family="${FONT}" font-size="11" fill="#6b707c">© ${new Date().getFullYear()} Adobe. All Rights Reserved. Adobe Confidential.</text>`);
}

function buildFlowDiagramSvg(spec) {
  const W = 1600;
  const M = 48;
  const parts = [];
  svgHeaderAndLegend(parts, spec.title, W, M);

  let topY = 118;
  if (spec.actors) {
    parts.push(`<text x="${M}" y="${topY + 14}" font-family="${FONT}" font-size="11.5" font-weight="700" fill="#6b707c" letter-spacing="1">TEAMS</text>`);
    parts.push(`<text x="${M + 68}" y="${topY + 14}" font-family="${FONT}" font-size="14" font-weight="500" fill="#111318">${esc(spec.actors)}</text>`);
    topY += 32;
  }

  if (spec.transversal?.length) {
    const tH = 56;
    const item = spec.transversal[0];
    parts.push(`<rect x="${M}" y="${topY}" width="${W - M * 2}" height="${tH}" rx="8" fill="#fff3f2" stroke="#f5cbc7" stroke-width="1.2"/>`);
    parts.push(`<rect x="${M}" y="${topY}" width="4" height="${tH}" rx="2" fill="#eb1000"/>`);
    parts.push(`<text x="${M + 18}" y="${topY + 21}" font-family="${FONT}" font-size="10.5" font-weight="700" fill="#eb1000" letter-spacing="0.9">TRANSVERSAL AI · SPANS ALL STAGES</text>`);
    parts.push(`<text x="${M + 18}" y="${topY + 42}" font-family="${FONT}" font-size="15" font-weight="700" fill="#111318">${esc(item.title)}</text>`);
    if (item.subtitle) {
      const subX = M + 28 + item.title.length * 8.6;
      parts.push(`<text x="${subX}" y="${topY + 42}" font-family="${FONT}" font-size="13" font-weight="400" fill="#4a4d55">${esc(item.subtitle)}</text>`);
    }
    topY += tH + 22;
  }

  const hasFoundation = spec.foundation?.length > 0;
  const foundationH = hasFoundation ? 96 : 0;
  const stagesH = 816 - topY - (hasFoundation ? foundationH + 24 : 0);
  const n = spec.stages.length;
  const gapW = n > 4 ? 34 : 44;
  const colW = (W - M * 2 - gapW * (n - 1)) / n;

  spec.stages.forEach((stage, idx) => {
    const cx = M + idx * (colW + gapW);
    parts.push(`<circle cx="${cx + 11}" cy="${topY + 12}" r="10" fill="#111318"/>`);
    parts.push(`<text x="${cx + 11}" y="${topY + 16}" text-anchor="middle" font-family="${FONT}" font-size="11" font-weight="700" fill="#ffffff">${idx + 1}</text>`);
    parts.push(`<text x="${cx + 28}" y="${topY + 16}" font-family="${FONT}" font-size="11.5" font-weight="700" fill="#4a4d55" letter-spacing="0.8">${esc(stage.label)}</text>`);
    parts.push(`<line x1="${cx}" y1="${topY + 30}" x2="${cx + colW}" y2="${topY + 30}" stroke="#dcdfe5" stroke-width="1.2"/>`);

    const cardGap = 12;
    const availH = stagesH - 44;
    const count = stage.items.length;
    const cardH = Math.min(116, (availH - cardGap * (count - 1)) / count);

    stage.items.forEach((item, ci) => {
      const cy = topY + 44 + ci * (cardH + cardGap);
      parts.push(svgCard(cx, cy, colW, cardH, item, 15, 12));
    });

    if (idx < n - 1) {
      const ax = cx + colW + gapW / 2;
      const ay = topY + 100;
      parts.push(`<path d="M${ax - 10} ${ay - 3} L${ax + 2} ${ay - 3} L${ax + 2} ${ay - 8} L${ax + 10} ${ay} L${ax + 2} ${ay + 8} L${ax + 2} ${ay + 3} L${ax - 10} ${ay + 3} Z" fill="#9a9da6"/>`);
      if (stage.handoff) {
        parts.push(`<text x="${ax}" y="${ay + 22}" text-anchor="middle" font-family="${FONT}" font-size="10.5" font-weight="500" fill="#6b707c">${esc(stage.handoff)}</text>`);
      }
    }
  });

  if (hasFoundation) {
    const fy = topY + stagesH + 16;
    parts.push(`<line x1="${M}" y1="${fy}" x2="${W - M}" y2="${fy}" stroke="#dcdfe5" stroke-width="1.2"/>`);
    parts.push(`<text x="${M}" y="${fy + 22}" font-family="${FONT}" font-size="11" font-weight="700" fill="#6b707c" letter-spacing="0.9">FOUNDATION &amp; SYSTEMS OF RECORD</text>`);

    const fc = spec.foundation.length;
    const fGap = 14;
    const fCardW = (W - M * 2 - fGap * (fc - 1)) / fc;
    spec.foundation.forEach((item, fi) => {
      const fx = M + fi * (fCardW + fGap);
      parts.push(svgCard(fx, fy + 34, fCardW, 64, item, 14, 11.5));
    });
  }

  svgFooter(parts, spec.footnote, W, M);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} 900" width="${W}" height="900">${parts.join('')}</svg>`;
}

function buildStackDiagramSvg(spec) {
  const W = 1600;
  const M = 48;
  const BODY_X = 230;
  const BODY_W = 1322;
  const TOP_Y = 124;
  const BOT_Y = 808;
  const count = spec.layers.length;
  const GAP = 30;
  const totalGaps = Math.max(0, count - 1) * GAP;
  const rowH = Math.min(134, Math.floor((BOT_Y - TOP_Y - totalGaps) / count));
  const usedH = count * rowH + totalGaps;
  const startY = TOP_Y + Math.max(0, Math.floor((BOT_Y - TOP_Y - usedH) / 2));

  const parts = [];
  svgHeaderAndLegend(parts, spec.title, W, M);

  spec.layers.forEach((layer, idx) => {
    const y = startY + idx * (rowH + GAP);
    if (idx > 0) {
      const ay = y - GAP / 2;
      const cx = BODY_X + BODY_W / 2;
      parts.push(`<path d="M${cx - 5} ${ay - 9} L${cx + 5} ${ay - 9} L${cx + 5} ${ay} L${cx + 12} ${ay} L${cx} ${ay + 11} L${cx - 12} ${ay} L${cx - 5} ${ay} Z" fill="#6b707c"/>`);
    }

    const labelLines = wrapLines(layer.label, 14, 2);
    const labelStartY = y + rowH / 2 - ((labelLines.length - 1) * 16) / 2 + 5;
    labelLines.forEach((line, li) => {
      parts.push(`<text x="${M}" y="${labelStartY + li * 18}" font-family="${FONT}" font-size="13" font-weight="700" fill="#6b707c" letter-spacing="0.9">${esc(line)}</text>`);
    });

    const pad = layer.container === 'plain' ? 0 : 14;
    if (layer.container === 'band') {
      parts.push(`<rect x="${BODY_X}" y="${y}" width="${BODY_W}" height="${rowH}" rx="14" fill="#23252a"/>`);
    } else if (layer.container === 'shared') {
      parts.push(`<rect x="${BODY_X}" y="${y}" width="${BODY_W}" height="${rowH}" rx="14" fill="#ffffff" stroke="#eb1000" stroke-width="2.2"/>`);
    }

    const n = layer.items.length;
    const cardGap = 14;
    const cardW = (BODY_W - pad * 2 - cardGap * (n - 1)) / n;
    layer.items.forEach((item, ci) => {
      const cx = BODY_X + pad + ci * (cardW + cardGap);
      parts.push(svgCard(cx, y + pad, cardW, rowH - pad * 2, item, 17, 13));
    });
  });

  svgFooter(parts, spec.footnote, W, M);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} 900" width="${W}" height="900">${parts.join('')}</svg>`;
}

/** Generates a crisp 16:9 white-background Adobe slide SVG for either archetype. */
export function buildArchDiagramSvg(spec) {
  if (!spec) return '';
  return spec.layout === 'flow' ? buildFlowDiagramSvg(spec) : buildStackDiagramSvg(spec);
}

function triggerDownload(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Downloads a pre-built diagram spec as a 16:9 Adobe-branded SVG or high-res PNG (3200x1800). */
export async function exportArchSpecSlide(spec, format = 'png', slug = 'architecture') {
  if (!spec) return;
  const svgStr = buildArchDiagramSvg(spec);
  const safe = String(slug || 'architecture').replace(/[^a-z0-9-]+/gi, '-').replace(/^-|-$/g, '') || 'architecture';

  if (format === 'svg') {
    triggerDownload(new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' }), `${safe}-architecture.svg`);
    return;
  }

  const svgBlob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = reject;
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = 3200;
    canvas.height = 1800;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const pngBlob = await new Promise((resolve) => {
      canvas.toBlob(resolve, 'image/png');
    });
    if (pngBlob) triggerDownload(pngBlob, `${safe}-architecture.png`);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Downloads the 16:9 Adobe-branded slide as SVG or high-res PNG (3200x1800). */
export async function exportArchSlide(view, format = 'png', slug = 'architecture') {
  return exportArchSpecSlide(buildArchDiagramSpec(view), format, slug);
}
