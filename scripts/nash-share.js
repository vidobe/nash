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

  const view = assessment.assessmentView || {};
  const executive = view.executive || {};
  const company = clean(assessment.opportunity || assessment.company) || 'Customer Qualification';
  const dr = clean(assessment.dr);
  const headline = clean(executive.headline);
  const summary = clean(executive.summary);
  const verdict = verdictLine(assessment, view);
  const stack = recommendedStack(assessment, view);
  const conditions = (Array.isArray(executive.conditions) ? executive.conditions : [])
    .map(clean).filter(Boolean).slice(0, 3);
  const useCases = (Array.isArray(view.useCases) ? view.useCases : [])
    .filter((item) => clean(item?.name))
    .slice(0, 3);
  const nextAction = clean(executive.nextAction);
  const link = shareUrl(assessment, url);

  const lines = [];
  lines.push(`${bold(`Nash Qualification: ${company}`)}${dr ? ` (DR ${dr})` : ''}`);
  lines.push(`${bold('Verdict:')} ${verdict}${headline ? ` — ${headline}` : ''}`);
  if (stack.length) lines.push(`${bold('Recommended stack:')} ${stack.join(', ')}`);
  if (summary) lines.push('', summary);

  if (conditions.length) {
    lines.push('', bold('Key conditions / risks:'));
    conditions.forEach((item) => lines.push(bullet(item)));
  }

  if (useCases.length) {
    lines.push('', bold('Priority use cases:'));
    useCases.forEach((item) => {
      const outcome = clean(item.outcome);
      lines.push(bullet(outcome ? `${clean(item.name)} — ${outcome}` : clean(item.name)));
    });
  }

  if (nextAction) lines.push('', `${bold('Next action:')} ${nextAction}`);

  if (link) {
    lines.push('', isSlack ? `<${link}|Open full Nash report>` : `[Open full Nash report](${link})`);
  }

  return lines.join('\n');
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
    return Boolean(ok);
  } catch {
    return false;
  }
}
