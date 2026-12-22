/* Layered Adobe architecture diagram renderer + 16:9 slide exporter (zero deps). */

const DEFAULT_LAYERS = [
  { id: 'users', label: 'USERS' },
  { id: 'workflow', label: 'EXPERIENCE & WORKFLOW' },
  { id: 'shared', label: 'SHARED & GOVERNANCE' },
  { id: 'optional', label: 'OPTIONAL / FUTURE' },
  { id: 'records', label: 'SYSTEMS OF RECORD' },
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
    .replace(/\s+as a Cloud Service$/i, ' CS')
    .trim();
}

function firstPhrase(text, maxLen = 78) {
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

function extractRetainedSystems(view) {
  const boundary = [
    view?.architectureBoundary || '',
    view?.architecture?.recommendation || '',
    view?.architecture?.summary || '',
  ].join(' ');
  const known = [
    { re: /\bPega(?:\s+CDH)?\b/i, title: 'Pega CDH', subtitle: 'Decision authority — not replaced' },
    { re: /\bBynder\b/i, title: 'Bynder', subtitle: 'Asset library — not replaced' },
    { re: /\bSalesforce\b/i, title: 'Salesforce', subtitle: 'CRM & account data — not replaced' },
    { re: /\bSAP\b/i, title: 'SAP / ERP', subtitle: 'Enterprise system of record — not replaced' },
    { re: /\bTridion\b/i, title: 'Tridion', subtitle: 'Existing web CMS — outside baseline' },
    { re: /\bSitecore\b/i, title: 'Sitecore', subtitle: 'Existing CMS — outside baseline' },
    { re: /\bServiceNow\b/i, title: 'ServiceNow', subtitle: 'Enterprise ITSM — not replaced' },
  ];
  const found = known.filter((item) => item.re.test(boundary))
    .map(({ title, subtitle }) => ({ title, subtitle, tone: 'external' }));
  if (found.length) {
    if (found.length < 3) {
      found.push({
        title: 'Customer Data · Consent · Channels',
        subtitle: 'Stay systems of record — not replaced',
        tone: 'external',
      });
    }
    return found.slice(0, 4);
  }
  return [
    {
      title: 'Customer Systems of Record',
      subtitle: firstPhrase(view?.architectureBoundary, 72) || 'Identity, CRM, ERP & channels — not replaced',
      tone: 'external',
    },
  ];
}

function normalizeCustomDiagram(raw, fallbackTitle) {
  if (!raw || !Array.isArray(raw.layers) || !raw.layers.length) return null;
  const layers = raw.layers
    .filter((layer) => layer && layer.label && Array.isArray(layer.items) && layer.items.length)
    .slice(0, 6)
    .map((layer) => ({
      label: String(layer.label).trim().toUpperCase(),
      container: ['band', 'shared', 'plain'].includes(layer.container) ? layer.container : 'plain',
      items: layer.items
        .filter((item) => item && item.title)
        .slice(0, 5)
        .map((item) => ({
          title: shortName(item.title),
          subtitle: firstPhrase(item.subtitle || '', 84),
          tone: ['adobe', 'dark', 'light', 'shared', 'optional', 'external'].includes(item.tone)
            ? item.tone : 'light',
        })),
    }))
    .filter((layer) => layer.items.length);
  if (!layers.length) return null;
  return {
    title: String(raw.title || fallbackTitle || 'Target Architecture').trim(),
    layers,
    footnote: String(raw.footnote || '').trim(),
  };
}

/**
 * Builds a consistent 5-layer Adobe architecture diagram spec from either an
 * explicit `view.architecture.diagram` or the assessment's structured solutions.
 */
export function buildArchDiagramSpec(view = {}) {
  const arch = view.architecture || {};
  const fallbackTitle = String(arch.headline || view.executive?.headline || 'Target architecture')
    .replace(/[.!?]+$/, '').trim();
  const custom = normalizeCustomDiagram(arch.diagram, fallbackTitle);
  if (custom) return custom;

  const solutions = Array.isArray(view.solutions) ? view.solutions : [];
  const recommended = solutions.filter((s) => solutionSelection(s) === 'recommended');
  const conditional = solutions.filter((s) => solutionSelection(s) === 'conditional');
  const external = solutions.filter((s) => solutionSelection(s) === 'external');
  if (!recommended.length && !conditional.length && !external.length) return null;

  const company = view.meta?.company || 'Customer';
  const layers = [];

  layers.push({
    label: DEFAULT_LAYERS[0].label,
    container: 'plain',
    items: [{
      title: `${company} Marketing, Creative & Operations Teams`,
      subtitle: 'Unified intake, production, review and governance',
      tone: 'light',
    }],
  });

  if (recommended.length) {
    layers.push({
      label: DEFAULT_LAYERS[1].label,
      container: 'band',
      items: recommended.slice(0, 4).map((sol, idx) => ({
        title: shortName(sol.product || sol.name),
        subtitle: firstPhrase(sol.role || sol.deployment || sol.rationale, 74),
        tone: idx < 2 ? 'adobe' : 'light',
      })),
    });
  }

  layers.push({
    label: DEFAULT_LAYERS[2].label,
    container: 'shared',
    items: [
      { title: 'Identity / SSO', subtitle: 'Customer IdP & role permissions', tone: 'shared' },
      { title: 'AI & Brand Governance', subtitle: 'Human review & enterprise guardrails', tone: 'shared' },
      { title: 'Integration & APIs', subtitle: 'Approved connectors & contracts', tone: 'shared' },
      { title: 'Measurement & Audit', subtitle: 'Cycle time, reviews & traceability', tone: 'shared' },
    ],
  });

  if (conditional.length) {
    layers.push({
      label: DEFAULT_LAYERS[3].label,
      container: 'plain',
      items: conditional.slice(0, 4).map((sol) => ({
        title: `${shortName(sol.product || sol.name)} (optional)`,
        subtitle: firstPhrase(sol.role || sol.rationale, 70) || 'Conditional add-on',
        tone: 'optional',
      })),
    });
  }

  const recordItems = external.length
    ? external.slice(0, 4).map((sol) => ({
      title: shortName(sol.product || sol.name),
      subtitle: firstPhrase(sol.role || 'System of record — not replaced', 70),
      tone: 'external',
    }))
    : extractRetainedSystems(view);

  layers.push({
    label: DEFAULT_LAYERS[4].label,
    container: 'plain',
    items: recordItems,
  });

  const footnote = firstPhrase(arch.summary || arch.recommendation, 150)
    || 'Recommended Adobe baseline operates alongside retained customer systems of record.';

  return { title: fallbackTitle, layers, footnote };
}

/** Renders the responsive in-app layered architecture diagram (adapts to light/dark theme). */
export function renderArchDiagramHtml(view = {}) {
  const spec = buildArchDiagramSpec(view);
  if (!spec) return '';

  const rowsHtml = spec.layers.map((layer, idx) => {
    const arrow = idx > 0
      ? '<div class="nash-arch-flow" aria-hidden="true"><span></span><div class="nash-arch-flow__arrow">&#8595;</div></div>'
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

  return `<div class="nash-arch-v2" data-arch-diagram data-arch-spec="${esc(JSON.stringify(spec))}">
    <div class="nash-arch-v2__head">
      <div class="nash-arch-v2__title">${esc(spec.title)}</div>
      <div class="nash-arch-v2__actions">
        <button type="button" class="nash-arch-v2__btn" data-arch-export="png">Download slide (PNG)</button>
        <button type="button" class="nash-arch-v2__btn" data-arch-export="svg">SVG</button>
      </div>
    </div>
    <div class="nash-arch-v2__canvas">
      ${rowsHtml}
    </div>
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
    fill: '#eb1000', stroke: '#eb1000', dash: '', title: '#ffffff', sub: '#ffe8e6',
  },
  dark: {
    fill: '#2c2c2c', stroke: '#2c2c2c', dash: '', title: '#ffffff', sub: '#d4d4d8',
  },
  light: {
    fill: '#ffffff', stroke: '#b8bcc4', dash: '', title: '#111318', sub: '#4a4d55',
  },
  shared: {
    fill: '#f4f4f6', stroke: '#e5e6ea', dash: '', title: '#111318', sub: '#4a4d55',
  },
  optional: {
    fill: '#ffffff', stroke: '#eb1000', dash: '6 5', title: '#111318', sub: '#4a4d55',
  },
  external: {
    fill: '#f6f7f9', stroke: '#9a9da6', dash: '', title: '#111318', sub: '#4a4d55',
  },
};

/** Generates a crisp 16:9 white-background Adobe slide SVG matching the executive diagram style. */
export function buildArchDiagramSvg(spec) {
  if (!spec) return '';
  const W = 1600;
  const H = 900;
  const RAIL_X = 48;
  const BODY_X = 230;
  const BODY_W = 1322;
  const TOP_Y = 104;
  const BOT_Y = 808;
  const count = spec.layers.length;
  const GAP = 28;
  const totalGaps = Math.max(0, count - 1) * GAP;
  const rowH = Math.min(124, Math.floor((BOT_Y - TOP_Y - totalGaps) / count));
  const usedH = count * rowH + totalGaps;
  const startY = TOP_Y + Math.max(0, Math.floor((BOT_Y - TOP_Y - usedH) / 2));

  const parts = [];
  parts.push(`<rect width="${W}" height="${H}" fill="#ffffff"/>`);
  parts.push(`<text x="${RAIL_X}" y="68" font-family="'Adobe Clean','DM Sans',system-ui,sans-serif" font-size="38" font-weight="800" fill="#111318" letter-spacing="-0.6">${esc(spec.title)}</text>`);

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
      parts.push(`<text x="${RAIL_X}" y="${labelStartY + li * 18}" font-family="'Adobe Clean','DM Sans',system-ui,sans-serif" font-size="13" font-weight="700" fill="#6b707c" letter-spacing="0.9">${esc(line)}</text>`);
    });

    const pad = layer.container === 'plain' ? 0 : 14;
    if (layer.container === 'band') {
      parts.push(`<rect x="${BODY_X}" y="${y}" width="${BODY_W}" height="${rowH}" rx="14" fill="#23252a"/>`);
    } else if (layer.container === 'shared') {
      parts.push(`<rect x="${BODY_X}" y="${y}" width="${BODY_W}" height="${rowH}" rx="14" fill="#ffffff" stroke="#eb1000" stroke-width="2.2"/>`);
    }

    const n = layer.items.length;
    const cardGap = 14;
    const innerW = BODY_W - pad * 2;
    const cardW = (innerW - cardGap * (n - 1)) / n;
    const cardH = rowH - pad * 2;
    const cardY = y + pad;
    const maxChars = Math.max(18, Math.floor(cardW / 8.5));

    layer.items.forEach((item, ci) => {
      const cx = BODY_X + pad + ci * (cardW + cardGap);
      const t = SLIDE_TONES[item.tone] || SLIDE_TONES.light;
      const strokeAttr = t.stroke ? ` stroke="${t.stroke}" stroke-width="1.5"` : '';
      const dashAttr = t.dash ? ` stroke-dasharray="${t.dash}"` : '';
      parts.push(`<rect x="${cx}" y="${cardY}" width="${cardW}" height="${cardH}" rx="10" fill="${t.fill}"${strokeAttr}${dashAttr}/>`);

      const titleLines = wrapLines(item.title, Math.max(16, Math.floor(cardW / 10)), 2);
      const subLines = item.subtitle ? wrapLines(item.subtitle, maxChars, 2) : [];
      const totalTextH = titleLines.length * 21 + (subLines.length ? 6 + subLines.length * 16 : 0);
      let ty = cardY + (cardH - totalTextH) / 2 + 16;

      titleLines.forEach((line) => {
        parts.push(`<text x="${cx + cardW / 2}" y="${ty}" text-anchor="middle" font-family="'Adobe Clean','DM Sans',system-ui,sans-serif" font-size="17" font-weight="700" fill="${t.title}">${esc(line)}</text>`);
        ty += 21;
      });
      if (subLines.length) {
        ty += 4;
        subLines.forEach((line) => {
          parts.push(`<text x="${cx + cardW / 2}" y="${ty}" text-anchor="middle" font-family="'Adobe Clean','DM Sans',system-ui,sans-serif" font-size="13" font-weight="400" fill="${t.sub}">${esc(line)}</text>`);
          ty += 16;
        });
      }
    });
  });

  if (spec.footnote) {
    parts.push(`<text x="${BODY_X + BODY_W / 2}" y="844" text-anchor="middle" font-family="'Adobe Clean','DM Sans',system-ui,sans-serif" font-size="13.5" font-style="italic" fill="#4a4d55">${esc(spec.footnote)}</text>`);
  }

  parts.push(`<text x="${RAIL_X}" y="876" font-family="'Adobe Clean','DM Sans',system-ui,sans-serif" font-size="22" font-weight="800" fill="#eb1000" letter-spacing="-0.5">Adobe</text>`);
  parts.push(`<text x="${W - RAIL_X}" y="876" text-anchor="end" font-family="'Adobe Clean','DM Sans',system-ui,sans-serif" font-size="11" fill="#6b707c">© ${new Date().getFullYear()} Adobe. All Rights Reserved. Adobe Confidential.</text>`);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${parts.join('')}</svg>`;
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
