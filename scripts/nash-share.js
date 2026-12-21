/*
 * Formats a Nash assessment into a concise, ready-to-paste brief for Slack or
 * Microsoft Teams, plus a clipboard copy helper.
 */
import { assessmentScore } from './nash-scoring.js';
import { solutionSelection } from './nash-assessment-view.js';

function clean(value) {
  return String(value ?? '').replace(/\s+/g, ' ').trim();
}

function verdictLine(assessment, view) {
  const score = assessmentScore(assessment);
  const verdict = clean(view.meta?.verdict || assessment.verdict);
  if (verdict && typeof score === 'number') return `${verdict} (${score}/100)`;
  if (verdict) return verdict;
  if (typeof score === 'number') return `${score}/100`;
  return 'Qualitative assessment';
}

function recommendedStack(assessment, view) {
  const structured = (view.solutions || [])
    .filter((item) => solutionSelection(item) === 'recommended')
    .map((item) => clean(item.product))
    .filter(Boolean);
  if (structured.length) return structured;
  const fallback = (assessment.solutions || [])
    .map((item) => clean(typeof item === 'string' ? item : item?.name))
    .filter(Boolean);
  if (fallback.length) return fallback;
  return clean(assessment.solutionNames).split(',').map(clean).filter(Boolean);
}

function shareUrl(assessment, fallbackUrl = '') {
  const raw = clean(assessment?.publishedUrl || fallbackUrl);
  return /^https?:\/\//i.test(raw) ? raw : '';
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function splitItems(value) {
  if (Array.isArray(value)) return value.map(clean).filter(Boolean);
  return String(value || '')
    .split(/[;\n]+/)
    .map((s) => clean(s).replace(/^[•\-*]\s*/, '').replace(/\.$/, ''))
    .filter(Boolean);
}

function extractBriefData(assessment = {}, url = '') {
  const view = assessment.assessmentView || {};
  const executive = view.executive || {};
  const context = view.customerContext || {};
  const valueMappings = (Array.isArray(view.valueMappings) ? view.valueMappings : [])
    .map((m) => ({
      need: clean(m?.customerNeed).replace(/\.$/, ''),
      capability: clean(m?.adobeCapability).replace(/\.$/, ''),
      outcome: clean(m?.outcome),
    }))
    .filter((m) => m.need || m.capability || m.outcome)
    .slice(0, 6);
  return {
    company: clean(assessment.opportunity || assessment.company) || 'Customer Qualification',
    dr: clean(assessment.dr),
    headline: clean(executive.headline),
    summary: clean(executive.summary),
    verdict: verdictLine(assessment, view),
    stack: recommendedStack(assessment, view),
    objectives: splitItems(context.objectives).slice(0, 5),
    challenges: splitItems(context.challenges).slice(0, 5),
    valueMappings,
    conditions: (Array.isArray(executive.conditions) ? executive.conditions : [])
      .map(clean).filter(Boolean).slice(0, 3),
    useCases: (Array.isArray(view.useCases) ? view.useCases : [])
      .filter((item) => clean(item?.name))
      .slice(0, 5)
      .map((item) => ({ name: clean(item.name), outcome: clean(item.outcome) })),
    nextAction: clean(executive.nextAction),
    link: shareUrl(assessment, url),
  };
}

function formatValueItem(item) {
  const lead = [item.need, item.capability].filter(Boolean).join(' → ');
  if (lead && item.outcome) return `${lead}: ${item.outcome}`;
  return lead || item.outcome;
}

/**
 * Builds a universal executive brief with both rich HTML (for Slack, Teams,
 * Outlook, Docs, Notes) and clean plain text fallback.
 * @param {object} assessment The assessment record
 * @param {{ url?: string }} [options]
 * @returns {{ text: string, html: string }}
 */
export function buildExecBrief(assessment = {}, { url = '' } = {}) {
  const d = extractBriefData(assessment, url);
  const textLines = [
    `Nash Qualification: ${d.company}${d.dr ? ` (DR ${d.dr})` : ''}`,
    `Verdict: ${d.verdict}${d.headline ? ` — ${d.headline}` : ''}`,
  ];
  if (d.stack.length) textLines.push(`Recommended stack: ${d.stack.join(', ')}`);
  if (d.summary) textLines.push('', d.summary);
  if (d.objectives.length) {
    textLines.push('', 'Customer objectives:');
    d.objectives.forEach((item) => textLines.push(`• ${item}`));
  }
  if (d.challenges.length) {
    textLines.push('', 'Customer challenges:');
    d.challenges.forEach((item) => textLines.push(`• ${item}`));
  }
  if (d.useCases.length) {
    textLines.push('', 'Priority use cases:');
    d.useCases.forEach((item) => {
      textLines.push(`• ${item.outcome ? `${item.name} — ${item.outcome}` : item.name}`);
    });
  }
  if (d.valueMappings.length) {
    textLines.push('', 'Adobe value:');
    d.valueMappings.forEach((item) => textLines.push(`• ${formatValueItem(item)}`));
  }
  if (d.conditions.length) {
    textLines.push('', 'Key conditions / risks:');
    d.conditions.forEach((item) => textLines.push(`• ${item}`));
  }
  if (d.nextAction) textLines.push('', `Next action: ${d.nextAction}`);
  if (d.link) textLines.push('', `Open full Nash report: ${d.link}`);

  const htmlParts = [
    `<p><strong>Nash Qualification: ${escapeHtml(d.company)}</strong>${d.dr ? ` (DR ${escapeHtml(d.dr)})` : ''}<br>`
      + `<strong>Verdict:</strong> ${escapeHtml(d.verdict)}${d.headline ? ` — ${escapeHtml(d.headline)}` : ''}`
      + `${d.stack.length ? `<br><strong>Recommended stack:</strong> ${escapeHtml(d.stack.join(', '))}` : ''}</p>`,
  ];
  if (d.summary) htmlParts.push(`<p>${escapeHtml(d.summary)}</p>`);
  if (d.objectives.length) {
    htmlParts.push(`<p><strong>Customer objectives:</strong></p><ul>${
      d.objectives.map((item) => `<li>${escapeHtml(item)}</li>`).join('')
    }</ul>`);
  }
  if (d.challenges.length) {
    htmlParts.push(`<p><strong>Customer challenges:</strong></p><ul>${
      d.challenges.map((item) => `<li>${escapeHtml(item)}</li>`).join('')
    }</ul>`);
  }
  if (d.useCases.length) {
    htmlParts.push(`<p><strong>Priority use cases:</strong></p><ul>${
      d.useCases.map((item) => `<li>${escapeHtml(item.outcome ? `${item.name} — ${item.outcome}` : item.name)}</li>`).join('')
    }</ul>`);
  }
  if (d.valueMappings.length) {
    htmlParts.push(`<p><strong>Adobe value:</strong></p><ul>${
      d.valueMappings.map((item) => `<li>${escapeHtml(formatValueItem(item))}</li>`).join('')
    }</ul>`);
  }
  if (d.conditions.length) {
    htmlParts.push(`<p><strong>Key conditions / risks:</strong></p><ul>${
      d.conditions.map((item) => `<li>${escapeHtml(item)}</li>`).join('')
    }</ul>`);
  }
  if (d.nextAction) {
    htmlParts.push(`<p><strong>Next action:</strong> ${escapeHtml(d.nextAction)}</p>`);
  }
  if (d.link) {
    htmlParts.push(`<p><a href="${escapeHtml(d.link)}">Open full Nash report</a></p>`);
  }

  return { text: textLines.join('\n'), html: htmlParts.join('') };
}

/**
 * Builds a concise executive brief for Slack (mrkdwn) or Teams (Markdown).
 * @param {object} assessment The assessment record
 * @param {{ format?: 'slack' | 'teams', url?: string }} [options]
 * @returns {string}
 */
export function buildShareBrief(assessment = {}, { format = 'slack', url = '' } = {}) {
  const isSlack = format === 'slack';
  const bold = (text) => (isSlack ? `*${text}*` : `**${text}**`);
  const bullet = (text) => (isSlack ? `• ${text}` : `- ${text}`);
  const d = extractBriefData(assessment, url);

  const lines = [];
  lines.push(`${bold(`Nash Qualification: ${d.company}`)}${d.dr ? ` (DR ${d.dr})` : ''}`);
  lines.push(`${bold('Verdict:')} ${d.verdict}${d.headline ? ` — ${d.headline}` : ''}`);
  if (d.stack.length) lines.push(`${bold('Recommended stack:')} ${d.stack.join(', ')}`);
  if (d.summary) lines.push('', d.summary);

  if (d.objectives.length) {
    lines.push('', bold('Customer objectives:'));
    d.objectives.forEach((item) => lines.push(bullet(item)));
  }

  if (d.challenges.length) {
    lines.push('', bold('Customer challenges:'));
    d.challenges.forEach((item) => lines.push(bullet(item)));
  }

  if (d.useCases.length) {
    lines.push('', bold('Priority use cases:'));
    d.useCases.forEach((item) => {
      lines.push(bullet(item.outcome ? `${item.name} — ${item.outcome}` : item.name));
    });
  }

  if (d.valueMappings.length) {
    lines.push('', bold('Adobe value:'));
    d.valueMappings.forEach((item) => lines.push(bullet(formatValueItem(item))));
  }

  if (d.conditions.length) {
    lines.push('', bold('Key conditions / risks:'));
    d.conditions.forEach((item) => lines.push(bullet(item)));
  }

  if (d.nextAction) lines.push('', `${bold('Next action:')} ${d.nextAction}`);

  if (d.link) {
    lines.push('', isSlack ? `<${d.link}|Open full Nash report>` : `[Open full Nash report](${d.link})`);
  }

  return lines.join('\n');
}

const SHARE_COUNT_KEY = 'nash-share-count';

export function getShareCount() {
  try {
    return Math.max(0, parseInt(localStorage.getItem(SHARE_COUNT_KEY) || '0', 10) || 0);
  } catch {
    return 0;
  }
}

export function recordShare() {
  try {
    const next = getShareCount() + 1;
    localStorage.setItem(SHARE_COUNT_KEY, String(next));
    return next;
  } catch {
    return 0;
  }
}

/**
 * Copies plain text to the clipboard using the async Clipboard API with a DOM fallback.
 * @param {string} text
 * @returns {Promise<boolean>}
 */
export async function copyText(text) {
  if (!text) return false;
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      recordShare();
      return true;
    }
  } catch {
    // fall through to legacy textarea copy
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    if (ok) recordShare();
    return Boolean(ok);
  } catch {
    return false;
  }
}

/**
 * Copies both rich HTML and plain text to the clipboard so pasting works cleanly
 * across Slack, Teams, Outlook, Docs, Notes, and plain-text fields.
 * @param {{ text: string, html?: string }} payload
 * @returns {Promise<boolean>}
 */
export async function copyRichText({ text = '', html = '' } = {}) {
  if (!text && !html) return false;
  try {
    if (html && navigator?.clipboard?.write && typeof ClipboardItem !== 'undefined') {
      const item = new ClipboardItem({
        'text/plain': new Blob([text], { type: 'text/plain' }),
        'text/html': new Blob([html], { type: 'text/html' }),
      });
      await navigator.clipboard.write([item]);
      recordShare();
      return true;
    }
  } catch {
    // fall through to plain text copy
  }
  return copyText(text);
}
